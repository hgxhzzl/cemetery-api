// 短信配置保存(20261213 新增,功能级权限 smsConfig.setting)
//
// 四条硬规则(每条都对应一类真实事故):
// ① AK Secret 永不回显 —— 入参为空串即“不修改”,SQL 层面用 if(values(...)='', accessKeySecret, ...) 保住原值;
// ② AK Secret 加密存 —— 主密钥缺失时直接拒绝保存,不写下一串谁也解不开的东西;
// ③ 回执 Token 由系统生成,本接口不接收该字段(手填的一定是 123456),要换走 resetToken;
// ④ enabled=1 时必填项不足直接 400 并返回缺项字段名 —— 避免“开关打开了但实际发不出去”这种最难排的状态。
const express = require('express');
const router = express.Router();

const pool = require('../database');
const public = require('../public');
const smsConfig = require('../lib/smsConfig');
const { encryptSecret, isConfigured, generateReportToken } = require('../lib/smsCrypto');

module.exports = router;

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const HM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function text(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function toInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
}

function parseHm(value) {
  const raw = text(value);
  if (!HM_PATTERN.test(raw)) {
    return null;
  }
  const [hour, minute] = raw.split(':').map(Number);
  return hour * 60 + minute;
}

function isEnabled(value) {
  return value === true || Number(value) === 1 || String(value) === '1';
}

// 入参归一 + 逐项校验:返回 { values, errors }。
// 群校验一次把缺项全列出来,而不是让园方改一项提交一次
function normalize(body) {
  const errors = [];
  const enabled = isEnabled(body.enabled) ? 1 : 0;
  const values = {
    enabled,
    accessKeyId: text(body.accessKeyId).slice(0, 80),
    signName: text(body.signName).slice(0, 40),
    templateBefore: text(body.templateBefore).slice(0, 40),
    templateAfter: text(body.templateAfter).slice(0, 40),
    contactPhone: text(body.contactPhone).slice(0, 20),
    dailyMax: toInt(body.dailyMax, 500),
    unitPrice: Number(body.unitPrice),
    sendWindowStart: text(body.sendWindowStart) || '09:00',
    sendWindowEnd: text(body.sendWindowEnd) || '20:00',
    minIntervalHours: toInt(body.minIntervalHours, 24),
    retryMax: toInt(body.retryMax, 3),
    // 欠费提醒的窗口天数(20261214 新增):1–180,与 lib/feeNotice.js 的 NOTICE_DAYS_MIN/MAX 同范围
    noticeBeforeDays: toInt(body.noticeBeforeDays, 30),
    noticeAfterDays: toInt(body.noticeAfterDays, 30),
  };

  if (values.signName && (values.signName.length < 2 || values.signName.length > 12)) {
    errors.push({ field: 'signName', message: '短信签名需 2–12 个字' });
  }
  if (/管理费|催缴|逾期/.test(values.signName)) {
    errors.push({ field: 'signName', message: '短信签名不得含“管理费 / 催缴 / 逾期”等字样(签名是主体标识,不是催缴文案)' });
  }
  ['templateBefore', 'templateAfter'].forEach((field) => {
    const value = values[field];
    if (value && !value.startsWith('SMS_')) {
      errors.push({ field, message: '模板 ID 应以 SMS_ 开头,请到阿里云控制台核对' });
    }
  });
  if (values.contactPhone && !PHONE_PATTERN.test(values.contactPhone)) {
    errors.push({ field: 'contactPhone', message: '联系电话需为 11 位手机号' });
  }
  if (!Number.isFinite(values.unitPrice) || values.unitPrice < 0 || values.unitPrice > 1) {
    errors.push({ field: 'unitPrice', message: '预估单价需在 0–1 元之间' });
  }
  if (values.dailyMax < 1 || values.dailyMax > 2000) {
    errors.push({ field: 'dailyMax', message: '单日发送上限需在 1–2000 之间' });
  }
  const start = parseHm(values.sendWindowStart);
  const end = parseHm(values.sendWindowEnd);
  if (start === null || end === null) {
    errors.push({ field: 'sendWindowStart', message: '发送时段需为 HH:MM 格式' });
  } else if (start >= end) {
    errors.push({ field: 'sendWindowEnd', message: '发送时段的结束时间必须晚于开始时间' });
  }
  if (values.minIntervalHours < 1 || values.minIntervalHours > 720) {
    errors.push({ field: 'minIntervalHours', message: '同号最短间隔需在 1–720 小时之间' });
  }
  if (values.retryMax < 0 || values.retryMax > 10) {
    errors.push({ field: 'retryMax', message: '重发上限需在 0–10 次之间' });
  }
  // 上限 180 不是随便取的:再大等于把整园纳入名单,一次发送就会撞日上限被截断,
  // 而且“提前半年通知”与欠费催缴的本意也不符
  [
    ['noticeBeforeDays', '到期前提醒天数'],
    ['noticeAfterDays', '逾期催缴天数'],
  ].forEach(([field, label]) => {
    if (values[field] < 1 || values[field] > 180) {
      errors.push({ field, message: `${label}需在 1–180 天之间` });
    }
  });

  return { values, errors };
}

// POST /api/smsConfig-save/save
router.post('/save', async (req, res) => {
  const dataBase = req.data.dataBase;
  const operator = text(req.data.userName || req.data.phone).slice(0, 40);
  const body = req.body || {};
  const { values, errors } = normalize(body);

  let current;
  try {
    current = await smsConfig.getSmsConfig(dataBase);
  } catch (error) {
    return public.handleQueryError(res, error);
  }

  // 空串 = 不修改。只有非空才加密,且必须加密成功
  const rawSecret = text(body.accessKeySecret);
  let secretCipher = '';
  if (rawSecret) {
    if (!isConfigured()) {
      return public.respondError(res, 400, '未配置 SMS_CONFIG_SECRET(加解密主密钥),无法保存 AK Secret,请联系实施人员');
    }
    secretCipher = encryptSecret(rawSecret);
    if (!secretCipher) {
      return public.respondError(res, 400, 'AK Secret 加密失败,请检查 SMS_CONFIG_SECRET 配置');
    }
  }

  // enabled=1 的必填校验:密钥按“本次新填的”或“库里已存且能解密的”算
  // 「到期后 30 天模板」不在此列(20261214 调整):逾期催缴属第二阶段,园方先报备「到期前」一条即可开通;
  // 缺该模板时发送逾期轮次会逐条跳过并回原因,不会误用到期前文案
  if (values.enabled === 1) {
    const effectiveSecret = rawSecret || (current.secretError ? '' : current.accessKeySecret);
    const required = [
      ['accessKeyId', values.accessKeyId, 'AccessKey ID'],
      ['accessKeySecret', effectiveSecret, 'AccessKey Secret'],
      ['signName', values.signName, '短信签名'],
      ['templateBefore', values.templateBefore, '到期前 30 天模板'],
      ['contactPhone', values.contactPhone, '联系电话'],
    ];
    required.forEach(([field, value, label]) => {
      if (!value) {
        errors.push({ field, message: `${label}不能为空` });
      }
    });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      code: 400,
      message: errors[0].message,
      error: errors[0].message,
      fields: errors.map((item) => item.field),
      details: errors,
    });
  }

  // 回执 Token 不接收前端输入:已有则沿用,首次保存时由系统生成
  const reportToken = current.reportToken || generateReportToken();

  const sql = `insert into ${smsConfig.PLATFORM_DATABASE}.sms_config
      (idConfig, enabled, provider, accessKeyId, accessKeySecret, signName,
       templateBefore, templateAfter, contactPhone, dailyMax, unitPrice,
       sendWindowStart, sendWindowEnd, minIntervalHours, retryMax,
       noticeBeforeDays, noticeAfterDays, reportToken, operator,
       createDate, modifyDate)
    values (1, ?, 'aliyun', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(), now())
    on duplicate key update
      enabled = values(enabled),
      provider = values(provider),
      accessKeyId = values(accessKeyId),
      accessKeySecret = if(values(accessKeySecret) = '', accessKeySecret, values(accessKeySecret)),
      signName = values(signName),
      templateBefore = values(templateBefore),
      templateAfter = values(templateAfter),
      contactPhone = values(contactPhone),
      dailyMax = values(dailyMax),
      unitPrice = values(unitPrice),
      sendWindowStart = values(sendWindowStart),
      sendWindowEnd = values(sendWindowEnd),
      minIntervalHours = values(minIntervalHours),
      retryMax = values(retryMax),
      noticeBeforeDays = values(noticeBeforeDays),
      noticeAfterDays = values(noticeAfterDays),
      operator = values(operator),
      modifyDate = now()`;

  try {
    // 老库可能还没跑过迁移脚本,保存前先幂等建表
    await smsConfig.ensureTable();
    const result = await pool.query(sql, [
      values.enabled,
      values.accessKeyId,
      secretCipher,
      values.signName,
      values.templateBefore,
      values.templateAfter,
      values.contactPhone,
      values.dailyMax,
      Number(values.unitPrice.toFixed(4)),
      values.sendWindowStart,
      values.sendWindowEnd,
      values.minIntervalHours,
      values.retryMax,
      values.noticeBeforeDays,
      values.noticeAfterDays,
      reportToken,
      operator,
    ]);
    // 缓存必须立刻失效:否则 channelReady 要等 TTL(最长 30s)才生效,
    // 现场会表现成“保存成功了但发送按钮还是灰的”
    smsConfig.invalidate(dataBase);
    const conf = await smsConfig.getSmsConfig(dataBase);
    return res.json(
      public.buildSuccessBody(Number(result && result.affectedRows) || 1, {
        message: '保存成功',
        data: {
          channelReady: conf.channelReady,
          reportReady: conf.reportReady,
          missing: conf.missing,
          secretMask: conf.secretMask,
          secretError: conf.secretError,
          reportToken: conf.reportToken,
          reportUrl: smsConfig.buildReportUrl(dataBase, conf.reportToken, req),
        },
      }),
    );
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
