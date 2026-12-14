// 短信 AK Secret 的加解密(20261213 新增):gm_data_000.sms_config.accessKeySecret 只存密文,
// 主密钥走进程级环境变量 SMS_CONFIG_SECRET(每台机器不同、不进 git)。
//
// 为什么加密:租户业务库会整库导出、会被拷到开发机上,明文密钥进那里等于手工分发凭据;
// 而平台库里如果也存明文,备份文件一旦外流,园方的阿里云账号就等于公开了。
//
// 为什么解密失败只返回 null 而不抛异常:主密钥换过/丢失后,页面要能照常打开并提示
// “密钥解密失败,请重填 AK”,而不是整页 500 —— 配置页正是修复这个问题的唯一入口,
// 它自己不能因为数据坏了就进不去。

const crypto = require('crypto');

const config = require('../config');

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

// 主密钥派生:SMS_CONFIG_SECRET 允许 64 位 hex 或任意长度的口令串,
// 统一用 SHA-256 派生成 32 字节,避免“少一位就整个库解不开”这种手滑;
// 派生是确定性的,因此同一份 env 在同一台机器上总能解回同一把 key。
function resolveKey() {
  const raw = String((config.sms && config.sms.configSecret) || '').trim();
  if (!raw) {
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

// 主密钥是否已配置:保存接口据此拒绝写入密文,而不是存下一串谁也解不开的东西
function isConfigured() {
  return resolveKey() !== null;
}

/**
 * 加密 AK Secret
 * @param {string} plain 明文密钥
 * @returns {string|null} `iv:tag:cipher`(三段 base64);空串原样返回空串,主密钥缺失返回 null
 */
function encryptSecret(plain) {
  const text = String(plain === undefined || plain === null ? '' : plain);
  if (!text) {
    return '';
  }
  const key = resolveKey();
  if (!key) {
    return null;
  }
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

/**
 * 解密 AK Secret
 * @param {string} cipherText `iv:tag:cipher` 三段格式
 * @returns {string|null} 明文;格式不符/主密钥缺失/认证失败一律返回 null(不抛异常)
 */
function decryptSecret(cipherText) {
  const raw = String(cipherText || '').trim();
  if (!raw) {
    return '';
  }
  const key = resolveKey();
  if (!key) {
    return null;
  }
  const parts = raw.split(':');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const encrypted = Buffer.from(parts[2], 'base64');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      return null;
    }
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch (error) {
    // GCM 认证失败即“密文被改过或主密钥不是同一把”,两者都只能请园方重填,记一条告警即可
    console.warn('[smsCrypto] AK Secret 解密失败:', error.message);
    return null;
  }
}

// 掩码:配置页只回这串,密钥永不出后端。保留前 4 位便于园方核对是哪把 AK
function maskSecret(plain) {
  const text = String(plain || '');
  if (!text) {
    return '';
  }
  if (text.length <= 8) {
    return '****';
  }
  return text.slice(0, 4) + '****' + text.slice(-4);
}

// 32 位随机回执 Token:系统生成,不让人手填(手填的一定是 123456)
function generateReportToken() {
  return crypto.randomBytes(24).toString('hex');
}

module.exports = {
  isConfigured,
  encryptSecret,
  decryptSecret,
  maskSecret,
  generateReportToken,
};
