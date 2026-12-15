// 短信配置·测试发送(20261213 新增,功能级权限 smsConfig.setting)
//
// 这页最有用的功能:输入一个手机号,用**表单里当前的值(不落库)**真发一条。
// 返回 OK → 签名、模板、变量顺序、余额、RAM 权限一次全通;
// 返回错误码 → 直接显示中文原因(按 lib/sms 的映射表),不让园方对着 isv.xxx 猜。
//
// 测试发送不写 fee_notice 台账(它不是催缴,不占幂等键),只打应用日志(不得含 Secret 明文)。
const express = require('express');
const router = express.Router();

const public = require('../public');
const sms = require('../lib/sms');
const smsConfig = require('../lib/smsConfig');

module.exports = router;

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const RATE_LIMIT_MS = 60_000;
// 同操作员 1 分钟 1 次:测试短信是真金白银,连点就是重复扣费
const lastSentAt = new Map();

function text(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function formatDay(offsetDays) {
  const day = new Date();
  day.setDate(day.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function pickRateKey(req) {
  return `${text(req.data.dataBase)}:${text(req.data.userId) || text(req.data.phone)}`;
}

// POST /api/smsConfig-test/test { phone, templateType, ...当前表单值 }
router.post('/test', async (req, res) => {
  const dataBase = req.data.dataBase;
  const body = req.body || {};
  const rateKey = pickRateKey(req);
  const last = Number(lastSentAt.get(rateKey)) || 0;
  if (Date.now() - last < RATE_LIMIT_MS) {
    const remain = Math.ceil((RATE_LIMIT_MS - (Date.now() - last)) / 1000);
    return public.respondError(res, 429, `测试短信 1 分钟只能发 1 条,请 ${remain} 秒后再试`);
  }

  const phone = text(body.phone);
  if (!PHONE_PATTERN.test(phone)) {
    return public.respondError(res, 400, '请输入 11 位手机号');
  }

  let current;
  try {
    current = await smsConfig.getSmsConfig(dataBase);
  } catch (error) {
    return public.handleQueryError(res, error);
  }

  // 用入参覆盖当前配置,但整机项(dryRun/超时/终点)一律以服务端为准:
  // 否则前端传一个 dryRun=true 就能把“测试发送”变成假成功
  const conf = {
    ...current,
    accessKeyId: text(body.accessKeyId) || current.accessKeyId,
    // 密钥留空代表“沿用已保存的”;填写了就用表单值,不落库
    accessKeySecret: text(body.accessKeySecret) || current.accessKeySecret,
    signName: text(body.signName) || current.signName,
    templateBefore: text(body.templateBefore) || current.templateBefore,
    templateAfter: text(body.templateAfter) || current.templateAfter,
    contactPhone: text(body.contactPhone) || current.contactPhone,
  };

  const templateCode = text(body.templateType) === 'after30'
    ? conf.templateAfter
    : conf.templateBefore;
  if (!conf.dryRun) {
    const missing = [];
    if (!conf.accessKeyId) {
      missing.push('AccessKey ID');
    }
    if (!conf.accessKeySecret) {
      missing.push('AccessKey Secret');
    }
    if (!conf.signName) {
      missing.push('短信签名');
    }
    if (!templateCode) {
      missing.push('短信模板');
    }
    if (missing.length > 0) {
      return public.respondError(res, 400, `测试发送缺少:${missing.join('、')}`);
    }
  }

  const submitResult = await sms.submit({
    phone,
    templateCode: templateCode || 'SMS_TEST',
    conf,
    params: {
      // 变量与报备模板逐字一致(当前 room / date 两个,20261214 去掉 park / tel):
      // 测试发送没有具体墓位,${room} 用占位文案;${date} 按当前配置的提前天数算,
      // 这样测试短信里的日期与真实催缴短信同一口径(天数改了测试短信也跟着变)
      room: '测试园区测试区A-01',
      date: formatDay(Number(conf.noticeBeforeDays) || 30),
    },
  });

  // 无论结果都计入限流:超时(uncertain)时短信很可能已经发出,若不计入,
  // 操作员会以为“没发出去”反复点,反而放大重复扣费风险
  lastSentAt.set(rateKey, Date.now());
  if (lastSentAt.size > 1000) {
    lastSentAt.clear();
  }

  if (submitResult.ok) {
    return res.json({
      code: 0,
      message: '发送成功,请查看手机',
      data: { status: 'ok', msgId: submitResult.msgId || '', dryRun: !!submitResult.dryRun },
    });
  }
  if (submitResult.rejected) {
    return public.respondError(res, 400, submitResult.reason || '服务商拒绝发送');
  }
  // 超时/无响应:不能说“失败”,客户可能已经收到
  return res.json({
    code: 0,
    message: '结果未知,短信可能已发出,请勿连续点击',
    data: { status: 'uncertain', reason: submitResult.reason || '' },
  });
});
