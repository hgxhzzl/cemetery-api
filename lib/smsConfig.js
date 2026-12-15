// 短信配置的唯一取值口(20261213 新增):list / summary / send / smsConfig-test / report / smsReportPull
// 全部经由 getSmsConfig(dataBase) 取配置,禁止直接读 process.env.SMS_*(只有本文件自己能读)。
//
// 三层合并:表值优先 → env 种子 → 内置默认值。
// 为什么要留层 env 种子:新装机器只要有一份 .env 就能起来,不必先手工往表里插一行;
// 而一旦园方在配置页 102107 改过,表值就永远盖住 env,换模板 ID 不必我方登服务器。
//
// 为什么要有 invalidate:CACHE_TTL_MS 内的缓存会让“改完配置必须重启才生效”成为这类
// “配置入库”功能最常见的交付事故,保存/重置 Token 后必须立刻清掉本进程缓存。

const pool = require('../database');
const config = require('../config');
const { decryptSecret, maskSecret } = require('./smsCrypto');

const PLATFORM_DATABASE = 'gm_data_000';
// 进程内缓存 30s:配置页保存会主动 invalidate,TTL 只是兜底(避免每个请求都打一次平台库)
const CACHE_TTL_MS = 30_000;
const CACHE_MAX = 200;

const cache = new Map();

// 单行表 DDL:与 gm_data_000.sql 里的定义保持一致(两处必须同步改),
// 建表放在 lib 里而不是只在脚本里,是因为“老库没跑过迁移脚本”表现为整页 500,
// 而这份 DDL 幂等,保存/重置 Token 与启动建表都可以直接复用
const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS ${PLATFORM_DATABASE}.sms_config (
  idConfig tinyint NOT NULL DEFAULT 1 COMMENT '固定 1，单行表',
  enabled tinyint NOT NULL DEFAULT 0 COMMENT '总开关',
  provider varchar(20) NOT NULL DEFAULT 'aliyun',
  accessKeyId varchar(80) NOT NULL DEFAULT '' COMMENT 'AK ID，非敏感，可明文',
  accessKeySecret varchar(500) NOT NULL DEFAULT '' COMMENT 'AES-256-GCM 密文(iv:tag:cipher base64)',
  signName varchar(40) NOT NULL DEFAULT '',
  templateBefore varchar(40) NOT NULL DEFAULT '',
  templateAfter varchar(40) NOT NULL DEFAULT '',
  contactPhone varchar(20) NOT NULL DEFAULT '',
  dailyMax int NOT NULL DEFAULT 500,
  unitPrice decimal(6,4) NOT NULL DEFAULT 0.0450,
  sendWindowStart varchar(5) NOT NULL DEFAULT '09:00',
  sendWindowEnd varchar(5) NOT NULL DEFAULT '20:00',
  minIntervalHours int NOT NULL DEFAULT 24,
  retryMax int NOT NULL DEFAULT 3,
  noticeBeforeDays int NOT NULL DEFAULT 30 COMMENT '到期前提醒提前天数(1-180)',
  noticeAfterDays int NOT NULL DEFAULT 30 COMMENT '逾期催缴覆盖天数(1-180)',
  reportToken varchar(64) NOT NULL DEFAULT '' COMMENT '系统生成，不手填',
  operator varchar(40) DEFAULT '',
  createDate datetime DEFAULT NULL,
  modifyDate datetime DEFAULT NULL,
  PRIMARY KEY (idConfig)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='短信提醒设置(单行)'`;

// 幂等建表:启动期与保存/重置 Token 前调用(线上老库缺表时自动补齐)
async function ensureTable() {
  await pool.query(CREATE_TABLE_SQL);
  await ensureColumns();
}

// 存量表补列(20261214 新增):CREATE TABLE IF NOT EXISTS 对已存在的表什么都不做,
// 而保存语句会显式引用新列 —— 老库直接报 Unknown column 'noticeBeforeDays'。
// 用 information_schema 判断后再 ALTER,幂等且不依赖手工跑迁移脚本
const REQUIRED_COLUMNS = [
  ['noticeBeforeDays', "int NOT NULL DEFAULT 30 COMMENT '到期前提醒提前天数(1-180)'"],
  ['noticeAfterDays', "int NOT NULL DEFAULT 30 COMMENT '逾期催缴覆盖天数(1-180)'"],
];

async function ensureColumns() {
  const rows = await pool.query(
    `select column_name as name from information_schema.columns
      where table_schema = ? and table_name = 'sms_config'`,
    [PLATFORM_DATABASE],
  );
  const existing = new Set((Array.isArray(rows) ? rows : []).map((item) => String(item.name || '').toLowerCase()));
  for (const [name, definition] of REQUIRED_COLUMNS) {
    if (!existing.has(name.toLowerCase())) {
      await pool.query(`alter table ${PLATFORM_DATABASE}.sms_config add column ${name} ${definition}`);
    }
  }
}

function seed() {
  return config.sms || {};
}

function envNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

// HH:MM 解析:非法值返回 null,交由调用方回落默认,避免 NaN 排进时段判断
function parseHm(value) {
  const matched = /^(\d{1,2}):(\d{2})$/.exec(text(value));
  if (!matched) {
    return null;
  }
  const hour = Number(matched[1]);
  const minute = Number(matched[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

// 时段拆分:表里存 sendWindowStart / sendWindowEnd 两列,env 种子是 "09:00-20:00",
// 两处形态不同,统一在这里归成一对字符串
function splitWindow(conf) {
  const raw = text(seed().sendWindow);
  const parts = raw.split('-');
  return {
    start: text(conf.sendWindowStart) || (parts.length === 2 ? text(parts[0]) : '') || '09:00',
    end: text(conf.sendWindowEnd) || (parts.length === 2 ? text(parts[1]) : '') || '20:00',
  };
}

// 表行读取失败(存量库还没建 sms_config 表)按“无记录”处理:
// 此时功能以 env 种子运行,配置页保存会先幂等建表,不会 500
async function readRow() {
  try {
    const rows = await pool.query(
      `select * from ${PLATFORM_DATABASE}.sms_config where idConfig = 1 limit 1`,
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch (error) {
    if (error && (error.code === 'ER_NO_SUCH_TABLE' || error.errno === 1146)) {
      return null;
    }
    throw error;
  }
}

// 合并单字段:表值非空即用表值,否则回落 env,再回落调用方给的默认值
function pick(row, key, envKey, fallback) {
  const rowValue = row ? text(row[key]) : '';
  if (rowValue !== '') {
    return rowValue;
  }
  const envValue = text(seed()[envKey]);
  return envValue !== '' ? envValue : fallback;
}

function pickNumber(row, key, envKey, fallback) {
  const rowValue = row ? Number(row[key]) : NaN;
  if (Number.isFinite(rowValue)) {
    return rowValue;
  }
  return envNumber(seed()[envKey], fallback);
}

// 提醒窗口天数归一(20261214 新增):与 lib/feeNotice.js 的 NOTICE_DAYS_MIN/MAX 同范围(1–180)。
// 不直接 require feeNotice 是为了不打反依赖方向(feeNotice 才是消费方);配置页回显的必须就是真正生效的值,
// 所以填 999 时这里先 clamp 成 180,而不是让页面显示 999 却按 180 跑
function clampNoticeDays(value) {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) {
    return 30;
  }
  return Math.max(1, Math.min(180, parsed));
}

// 派生项：channelReady / reportReady / dryRun 不是配置，不接受手填
// channelReady 把 dryRun 并进来是故意的：否则“没有短信账号也能验收全链路”
// 与“未配通道按钮置灰”两条互相矛盾，演练模式永远点不动
function derive(conf) {
  const missing = [];
  if (!conf.enabled) {
    missing.push('enabled');
  }
  if (!conf.accessKeyId) {
    missing.push('accessKeyId');
  }
  if (!conf.accessKeySecret) {
    missing.push('accessKeySecret');
  }
  if (!conf.signName) {
    missing.push('signName');
  }
  // 「园区简称」不再计入通道就绪(20261214 调整):一个部署下常有多园区(南山/佑福、南山/佑禄),
  // 固定一个简称会让全园短信都自称同一个名字,${park} 改为取该墓位自己的 room.park(该列 NOT NULL),
  // 这个配置项因此失去意义;存量表里的 shortName 列保留不动,新库不再建该列
  if (!conf.templateBefore) {
    missing.push('templateBefore');
  }
  if (!conf.contactPhone) {
    missing.push('contactPhone');
  }
  conf.missing = missing;
  conf.channelReady = conf.dryRun || missing.length === 0;
  // 「到期后」模板不并入 channelReady(20261214 调整):逾期催缴属第二阶段上线,园方常先只报备「到期前」一条,
  // 把它算进必填等于「到期前已验证完却不能开通」。缺哪条只让哪个轮次不可用(发送时按轮次再校验),
  // 绝不把「将于到期」的文案发给已逾期的人。
  conf.beforeReady = conf.dryRun || !!conf.templateBefore;
  conf.afterReady = conf.dryRun || !!conf.templateAfter;
  conf.reportReady = !conf.dryRun && conf.channelReady && conf.reportToken !== '';
  return conf;
}

/**
 * 取某租户库当前生效的短信配置(表值 → env 种子 → 默认值)
 * @param {string} dataBase 租户库名;本表为单行表,db 仅用于拼回执地址与日志口径
 * @returns {Promise<object>} 有效配置(含派生项 channelReady / reportReady / dryRun / missing)
 */
async function getSmsConfig(dataBase) {
  const key = text(dataBase) || PLATFORM_DATABASE;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value;
  }

  const row = await readRow();
  const window = splitWindow(row || {});
  const rawSecret = text(row && row.accessKeySecret);
  // 解密失败只置空 + secretError,不抛异常:配置页要能打开并提示重填 AK
  const secret = rawSecret ? decryptSecret(rawSecret) : '';
  const secretError = rawSecret !== '' && secret === null;

  const conf = {
    enabled: row ? Number(row.enabled) === 1 : !!seed().channelEnabled,
    provider: pick(row, 'provider', 'provider', 'aliyun'),
    accessKeyId: pick(row, 'accessKeyId', 'accessKeyId', ''),
    // 明文密钥只在服务端流转,查询接口一律用 secretMask
    accessKeySecret: secret === null ? '' : secret,
    secretMask: maskSecret(secret === null ? '' : secret),
    secretError,
    signName: pick(row, 'signName', 'signName', ''),
    templateBefore: pick(row, 'templateBefore', 'templateBefore', ''),
    templateAfter: pick(row, 'templateAfter', 'templateAfter', ''),
    contactPhone: pick(row, 'contactPhone', 'contactPhone', ''),
    dailyMax: pickNumber(row, 'dailyMax', 'dailyMax', 500),
    unitPrice: pickNumber(row, 'unitPrice', 'unitPrice', 0.045),
    sendWindowStart: window.start,
    sendWindowEnd: window.end,
    minIntervalHours: pickNumber(row, 'minIntervalHours', 'minIntervalHours', 24),
    retryMax: pickNumber(row, 'retryMax', 'retryMax', 3),
    // 欠费提醒的窗口天数(20261214 新增):原先写死在 lib/feeNotice.js 的两处 SQL 里,
    // 现在由配置决定;取不到时兜底 30,与建表默认值一致
    noticeBeforeDays: clampNoticeDays(pickNumber(row, 'noticeBeforeDays', 'noticeBeforeDays', 30)),
    noticeAfterDays: clampNoticeDays(pickNumber(row, 'noticeAfterDays', 'noticeAfterDays', 30)),
    reportToken: pick(row, 'reportToken', 'reportToken', ''),
    // 以下整机项只在 env,不开放给园方配置
    endpoint: text(seed().endpoint) || 'dysmsapi.aliyuncs.com',
    regionId: text(seed().regionId) || 'cn-hangzhou',
    apiVersion: text(seed().apiVersion) || '2017-05-25',
    timeoutMs: envNumber(seed().timeoutMs, 10_000),
    batchSize: envNumber(seed().batchSize, 200),
    dryRun: !!seed().dryRun,
    reportIpWhitelist: Array.isArray(seed().reportIpWhitelist) ? seed().reportIpWhitelist : [],
    reportTimeoutHours: envNumber(seed().reportTimeoutHours, 48),
    reportDailyCron: seed().reportDailyCron === undefined ? '03:20' : text(seed().reportDailyCron),
    rowExists: !!row,
    operator: row ? text(row.operator) : '',
    modifyDate: row ? row.modifyDate : null,
  };

  // 日上限代码硬上限 2000:防“模板配错一次发几千条”的物理熔断,熔断值不能交给页面无上限地改
  conf.dailyMax = Math.max(1, Math.min(2000, Math.floor(conf.dailyMax)));
  conf.batchSize = Math.max(1, Math.min(200, Math.floor(conf.batchSize)));

  derive(conf);

  if (cache.size >= CACHE_MAX) {
    cache.clear();
  }
  cache.set(key, { at: Date.now(), value: conf });
  return conf;
}

// 保存/重置 Token 后调用:下一次查询立即拿到新值(不清缓存就会出现“改完要重启才生效”)
function invalidate(dataBase) {
  if (dataBase === undefined || dataBase === null || text(dataBase) === '') {
    cache.clear();
    return;
  }
  cache.delete(text(dataBase));
}

// 发送时段判断:开始 > 结束视为跨零点时段(如 21:00-08:00 对某些园方是允许的),
// 非法配置直接视为“全天可发”,不让一处手滑把功能整体锁死
function isWithinSendWindow(conf, now) {
  const start = parseHm(conf && conf.sendWindowStart);
  const end = parseHm(conf && conf.sendWindowEnd);
  if (start === null || end === null || start === end) {
    return true;
  }
  const at = (now || new Date());
  const minutes = at.getHours() * 60 + at.getMinutes();
  if (start < end) {
    return minutes >= start && minutes < end;
  }
  return minutes >= start || minutes < end;
}

// 回执地址的对外基址:优先取 SMS_PUBLIC_BASE_URL(园方域名固定时最稳),
// 否则按本次请求的 X-Forwarded-* 推导——配置页看到的地址必须就是服务商能访问到的那一个
function resolvePublicBaseUrl(req) {
  const configured = text(seed().publicBaseUrl);
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (!req || !req.headers) {
    return '';
  }
  const forwardedProto = text(req.headers['x-forwarded-proto']).split(',')[0];
  const proto = forwardedProto || (req.protocol || 'http');
  const forwardedHost = text(req.headers['x-forwarded-host']).split(',')[0];
  const host = forwardedHost || text(req.headers.host);
  return host ? `${proto}://${host}` : '';
}

/**
 * 拼回执地址:https://{域名}/api/sms-report/{dataBase}?token={reportToken}
 * 由后端拼好回传,页面只读 + 复制——手改一个字符就是回执全量 403
 */
function buildReportUrl(dataBase, reportToken, req) {
  const base = resolvePublicBaseUrl(req);
  const prefix = base || '';
  const token = text(reportToken);
  return `${prefix}/api/sms-report/${encodeURIComponent(text(dataBase))}?token=${encodeURIComponent(token)}`;
}

module.exports = {
  PLATFORM_DATABASE,
  CREATE_TABLE_SQL,
  ensureTable,
  getSmsConfig,
  invalidate,
  isWithinSendWindow,
  buildReportUrl,
  resolvePublicBaseUrl,
};
