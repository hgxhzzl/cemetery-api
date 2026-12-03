// 推广站演示预约登记:免登录的公开写接口,只接收线索、不读任何业务数据 20261130 新建
// 挂载口径见 routeRegistry.js 的 /api/demo-request 条目与 index.js 的 AUTH_EXEMPT_PATHS:
// 两处都没有登记时,请求会先被鉴权闸门 401 挡掉,不会走到本文件。
const express = require('express');
const router = express.Router();
const pool = require('../database');
const pub = require('../public');
const limit = require('./limit');

module.exports = router;

// 来源页白名单:当前只有推广站首页,后续新增落地页时在此登记,不接受任意字符串
const SOURCE_WHITELIST = new Set(['site']);
// 与前端 DemoForm.vue 的校验口径保持一致;字段上限同时对应 demo_request 表列宽
const FIELD_LIMITS = {
  cemeteryName: 50,
  contactName: 20,
  region: 50,
  remark: 200,
};
const PHONE_PATTERN = /^1[3-9]\d{9}$/;

// 文本读取:非字符串(数字/对象/数组)一律判非法,避免 String({}) 变成 "[object Object]" 入库;
// 返回 null 表示类型或长度不合法,返回字符串表示已 trim 的结果
function readText(value, maxLength) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  return text.length > maxLength ? null : text;
}

// 校验全部字段:返回 { error } 表示拒绝,返回字段对象表示通过
function validate(body) {
  const cemeteryName = readText(body.cemeteryName, FIELD_LIMITS.cemeteryName);
  if (cemeteryName === null) return { error: `墓园名称请控制在 ${FIELD_LIMITS.cemeteryName} 字以内` };
  if (!cemeteryName) return { error: '请填写墓园名称' };

  const contactName = readText(body.contactName, FIELD_LIMITS.contactName);
  if (contactName === null) return { error: `联系人姓名请控制在 ${FIELD_LIMITS.contactName} 字以内` };
  if (!contactName) return { error: '请填写联系人姓名' };

  const phone = readText(body.phone, 11);
  if (phone === null || !PHONE_PATTERN.test(phone)) return { error: '请填写正确的 11 位手机号' };

  const region = readText(body.region, FIELD_LIMITS.region);
  if (region === null) return { error: `所在地区请控制在 ${FIELD_LIMITS.region} 字以内` };

  const remark = readText(body.remark, FIELD_LIMITS.remark);
  if (remark === null) return { error: `需求说明请控制在 ${FIELD_LIMITS.remark} 字以内` };

  const source = readText(body.source, 20);
  if (source === null || (source && !SOURCE_WHITELIST.has(source))) {
    return { error: '来源标识不合法' };
  }

  return { cemeteryName, contactName, phone, region, remark, source: source || 'site' };
}

router.post('/', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const checked = validate(body);
  if (checked.error) {
    return pub.respondError(res, 400, checked.error);
  }

  // 校验通过后才占用额度:非法请求不消耗访客的提交机会,避免他人用手机号乱填把真人锁在窗口外
  const gate = limit.reserve(checked.phone);
  if (!gate.ok) {
    return res.status(429).json({
      code: 429,
      message: `该手机号刚刚提交过，请 ${gate.retryAfterSeconds} 秒后再试`,
    });
  }

  try {
    const result = await pool.query(
      'INSERT INTO gm_data_000.demo_request ' +
        '(cemeteryName, contactName, phone, region, remark, source, ip, createDate) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, NOW())',
      [
        checked.cemeteryName,
        checked.contactName,
        checked.phone,
        checked.region,
        checked.remark,
        checked.source,
        // 反代未开 trust proxy 时这里恒为 127.0.0.1,仅作来源参考,不参与任何计数
        String(req.ip || ''),
      ],
    );
    return res.status(200).json({
      code: 0,
      message: '已收到预约',
      data: { id: Number(result && result.insertId) || 0 },
    });
  } catch (error) {
    // 入库失败释放额度:否则访客改完内容重试会被自己上一次失败占满窗口
    limit.release(checked.phone);
    return pub.handleQueryError(res, error);
  }
});
