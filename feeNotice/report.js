// 短信送达回执回调(20261213 新增):服务商服务器直接调用,没有登录态。
//
// 本接口必须当成“可被伪造的公开写口”对待,故三重校验缺一不可:
// ① 库名:tenant.isAllowed(已登记租户库),库名来自 URL 路径,是唯一能定位租户库的依据
//     (回调没有 req.data,无法从身份反推);
// ② Token:URL 内 token 与 getSmsConfig(dataBase).reportToken 等值(会出现在服务商日志里,故不能单独用);
// ③ 来源 IP:白名单(SMS_REPORT_IP_WHITELIST)非空时逐条比对。
// 失败一律回同一个 403,不说明“哪一项不对”,避免被用来探 Token。
//
// 写入面只有 reportStatus / reportCode / reportDate 三列,且只允许 pending → 终态(只前进不回退);
// 重复推送、乱序推送、匹配不到台账,全部回 200 —— 否则服务商会无限重推。
const express = require('express');
const router = express.Router();

const public = require('../public');
const tenant = require('../tenant');
const config = require('../config');
const sms = require('../lib/sms');
const smsConfig = require('../lib/smsConfig');
const smsReportPull = require('../lib/smsReportPull');

module.exports = router;

// 有些服务商按 text/plain 推 JSON,全局 bodyParser.json 不会解析它;这里补一层文本解析,
// 已解析过(body-parser 会置 req._body)时 express.text 自动跳过,不影响 JSON 推送
router.use(express.text({ type: ['text/plain', 'text/*'], limit: '64kb' }));

// 取真实来源 IP:反代后必须读 X-Forwarded-For 第一段(Nginx 需 proxy_set_header X-Forwarded-For),
// 并把 IPv6 映射地址 ::ffff:1.2.3.4 归一成 IPv4 形态,否则白名单永远对不上
function clientIp(req) {
  const forwarded = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  const raw = forwarded || String((req.socket && req.socket.remoteAddress) || '');
  return raw.replace(/^::ffff:/i, '');
}

function isIpAllowed(req) {
  const whitelist = Array.isArray(config.sms && config.sms.reportIpWhitelist)
    ? config.sms.reportIpWhitelist
    : [];
  if (whitelist.length === 0) {
    // 未配白名单时不拦,但 Token 与库名两道仍在;部署文档要求生产环境必须配上
    return true;
  }
  return whitelist.includes(clientIp(req));
}

function respondForbidden(res) {
  return public.respondError(res, 403, 'forbidden');
}

// POST /api/sms-report/:dataBase?token=xxx
router.post('/:dataBase', async (req, res) => {
  const dataBase = String((req.params && req.params.dataBase) || '').trim();
  if (!dataBase || !tenant.isAllowed(dataBase)) {
    return respondForbidden(res);
  }

  let conf;
  try {
    conf = await smsConfig.getSmsConfig(dataBase);
  } catch (error) {
    // 配置读失败不是“凭证不对”,但对外同样回 403:回调方无从处理 500,重推只会持续失败
    console.warn('[sms-report] 读取短信配置失败:', error.message);
    return respondForbidden(res);
  }

  const token = String((req.query && req.query.token) || '');
  if (!conf.reportToken || token !== conf.reportToken) {
    return respondForbidden(res);
  }
  if (!isIpAllowed(req)) {
    console.warn('[sms-report] 来源 IP 不在白名单:', clientIp(req), dataBase);
    return respondForbidden(res);
  }

  const items = sms.parseReport(req.body);
  if (items.length === 0) {
    // 报文结构不认识时也回 200:回 4xx 只会让服务商按退避策略反复重推同一份无法解析的报文
    console.warn('[sms-report] 无法识别的回执报文:', dataBase);
    return res.json({ code: 0, message: 'ok', data: { received: 0 } });
  }

  let updated = 0;
  for (const item of items) {
    try {
      // applyReport 内部只前进不回退:已是终态的行 affectedRows 为 0,不是错误
      updated += await smsReportPull.applyReport({ dataBase, ...item });
    } catch (error) {
      // 单条失败不影响其余回执落库,也不回非 200(服务商会重推整批)
      console.warn('[sms-report] 回执落库失败:', dataBase, item.msgId, error.message);
    }
  }

  return res.json({ code: 0, message: 'ok', data: { received: items.length, updated } });
});
