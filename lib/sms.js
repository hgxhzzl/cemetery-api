// 短信通道适配层(20261213 新增):提交(同步)与回执(异步)两个方向都封在这里,
// 业务侧(feeNotice/send.js、smsConfig/test.js)只认三种提交结果,服务商的差异不越过本文件。
//
// V1 只对接阿里云。不用 SendBatchSms:一次 100 个号码需要三个等长数组,
// 错一位就把 A 的短信发给 B,风险大于收益,故按条调用 SendSms。
// 也不引 @alicloud/* SDK:整包依赖只为一次 HTTP 调用,而且 SDK 版本与签名口径一变就要跟着升;
// RPC 签名 V1 用内置 crypto 三十行就能自证。

const crypto = require('crypto');
const https = require('https');

const PHONE_PATTERN = /^1[3-9]\d{9}$/;

// 阿里云返回码 → 中文原因(配置页「测试发送」直接把这句显示给园方,不再让操作员对着 isv.xxx 猜)
const ERROR_REASONS = {
  'isv.BUSINESS_LIMIT_CONTROL': '发送频率超限(服务商流控)',
  'isv.DAY_LIMIT_CONTROL': '当日发送量已达服务商上限',
  'isv.AMOUNT_NOT_ENOUGH': '短信账户余额不足,请充值后重试',
  'isv.ACCOUNT_ABNORMAL': '短信账户异常,请到阿里云控制台检查',
  'isv.MOBILE_NUMBER_ILLEGAL': '手机号格式不合法,请核实号码',
  'isv.SMS_TEMPLATE_ILLEGAL': '短信模板未审核通过或已失效,请到阿里云控制台核对模板 ID',
  'isv.SMS_SIGNATURE_ILLEGAL': '短信签名未审核通过或与模板不匹配,请核对签名',
  'isv.SIGN_NAME_ILLEGAL': '短信签名不合法,请核对签名',
  'isv.TEMPLATE_MISSING_PARAMETERS': '模板变量缺失,请核对模板变量名',
  'isv.INVALID_JSON_PARAM': '模板变量格式错误(需为 JSON 字符串)',
  'isv.PARAM_LENGTH_LIMIT': '模板变量超长,请缩短园区简称或编号',
  'isv.SMS_CONTENT_ILLEGAL': '短信内容含违规词,请修改模板文案',
  'isp.RAM_PERMISSION_DENY': 'RAM 子账号缺少 dysms:SendSms 权限,请在阿里云调整策略',
  'InvalidAccessKeyId.NotFound': 'AccessKey ID 不存在,请重新填写',
  'SignatureDoesNotMatch': 'AccessKey Secret 不正确,请重新填写',
};

// 这些码意味着“通道整体不可用”(余额/账号/权限/签名模板报错),不只是这一条发不出去,
// 页面要提示去配置页,而不是让操作员对着同一批名单反复点发送
const CHANNEL_BROKEN_CODES = [
  'isv.AMOUNT_NOT_ENOUGH',
  'isv.ACCOUNT_ABNORMAL',
  'isv.SMS_TEMPLATE_ILLEGAL',
  'isv.SMS_SIGNATURE_ILLEGAL',
  'isv.SIGN_NAME_ILLEGAL',
  'isp.RAM_PERMISSION_DENY',
  'InvalidAccessKeyId.NotFound',
  'SignatureDoesNotMatch',
];

function reasonOf(code) {
  const key = String(code || '').trim();
  if (!key) {
    return '服务商未返回原因';
  }
  return ERROR_REASONS[key] ? `${ERROR_REASONS[key]}(${key})` : `服务商拒绝(${key})`;
}

function isChannelBroken(code) {
  return CHANNEL_BROKEN_CODES.includes(String(code || '').trim());
}

// ==================== 阿里云 RPC 签名 V1 ====================
// 编码规则与官方文档逐字一致:先 encodeURIComponent,再修正 + * ~ 三个字符
function percentEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~');
}

function buildSignedBody(action, bizParams, conf) {
  const params = {
    AccessKeyId: conf.accessKeyId,
    Action: action,
    Format: 'JSON',
    RegionId: conf.regionId,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: crypto.randomBytes(16).toString('hex'),
    SignatureVersion: '1.0',
    // 时间戳必须是 UTC ISO8601(去掉毫秒),与服务商时钟偏差超过 15 分钟即被拒
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: conf.apiVersion,
    ...bizParams,
  };
  const canonical = Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`)
    .join('&');
  const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonical)}`;
  const signature = crypto
    .createHmac('sha1', `${conf.accessKeySecret}&`)
    .update(stringToSign, 'utf8')
    .digest('base64');
  return `${canonical}&Signature=${percentEncode(signature)}`;
}

function postForm(conf, body) {
  const payload = Buffer.from(body, 'utf8');
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: conf.endpoint,
        port: 443,
        path: '/',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': payload.length,
        },
        timeout: Math.max(1000, Number(conf.timeoutMs) || 10_000),
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    // 超时与网络错误一律按“结果未知”处理,不能当拒绝:请求可能已经在服务商那边受理了
    req.on('timeout', () => req.destroy(new Error('短信通道请求超时')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

/**
 * 提交单条短信
 * @param {object} input { phone, templateCode, params, conf }
 * @returns {Promise<{ok:true,msgId:string}|{ok:false,rejected:boolean,code:string,reason:string}>}
 *   ok:true = 服务商受理(accepted);rejected:true = 明确拒绝(可重发);
 *   rejected:false = 超时/无响应(uncertain,不自动重发,等回执或人工核实)
 */
async function submit(input) {
  const conf = (input && input.conf) || {};
  const phone = String((input && input.phone) || '').trim();
  const templateCode = String((input && input.templateCode) || '').trim();

  if (!PHONE_PATTERN.test(phone)) {
    return { ok: false, rejected: true, code: 'LOCAL_INVALID_PHONE', reason: '手机号格式不合法' };
  }
  // 演练模式:全链路照跑但不真发,5 秒后由调用方进程内模拟一条 delivered 回执。
  // 放在模板校验之前(20261214 调整):演练的承诺是「没有短信账号也能验收全链路」,
  // 而此时模板编号本就还没报备下来(先只上「到期前」、逾期待后补就是这种场景)
  if (conf.dryRun) {
    return { ok: true, msgId: `dryrun-${crypto.randomBytes(8).toString('hex')}`, dryRun: true };
  }
  if (!templateCode) {
    return { ok: false, rejected: true, code: 'LOCAL_NO_TEMPLATE', reason: '未配置对应的短信模板 ID' };
  }
  if (!conf.accessKeyId || !conf.accessKeySecret || !conf.signName) {
    return { ok: false, rejected: true, code: 'LOCAL_NO_CHANNEL', reason: '短信通道未配置完整(缺少 AK 或签名)' };
  }

  const body = buildSignedBody(
    'SendSms',
    {
      PhoneNumbers: phone,
      SignName: conf.signName,
      TemplateCode: templateCode,
      // TemplateParam 必须是字符串化的 JSON,直接传对象会报 isv.INVALID_JSON_PARAM
      TemplateParam: JSON.stringify(input && input.params ? input.params : {}),
    },
    conf,
  );

  let response;
  try {
    response = await postForm(conf, body);
  } catch (error) {
    return { ok: false, rejected: false, code: 'NETWORK_ERROR', reason: `短信通道无响应:${error.message}` };
  }

  const payload = parseJson(response.body);
  if (!payload) {
    // 5xx / 网关错误 / 非 JSON:都不能断言“没发出去”
    return {
      ok: false,
      rejected: false,
      code: `HTTP_${response.status}`,
      reason: `短信通道返回异常(HTTP ${response.status})`,
    };
  }
  if (String(payload.Code) === 'OK') {
    return { ok: true, msgId: String(payload.BizId || '') };
  }
  return {
    ok: false,
    rejected: true,
    code: String(payload.Code || ''),
    reason: reasonOf(payload.Code) || String(payload.Message || ''),
    channelBroken: isChannelBroken(payload.Code),
  };
}

// ==================== 回执归一 ====================
// 只认 err_code,不看 success:success 在不同报文里含义不一致(DELIVRD 之外也可能为 true)
function mapReportStatus(code) {
  const key = String(code || '').trim().toUpperCase();
  // 同一语义在两处拼写不同(20261214 修正):状态推送给 DELIVRD / UNDELIV,
  // 而 QuerySendDetails 给 DELIVERED / UNDELIVERED —— 只精确匹配前者会把「已送达」判成 unknown
  if (key.startsWith('UNDELIV')) {
    return 'undelivered';
  }
  if (key.startsWith('DELIV')) {
    return 'delivered';
  }
  if (key === 'EXPIRED') {
    return 'expired';
  }
  // REJECTD / UNKNOWN / 空:运营商没给明确结论,按 unknown 落库,页面提示电话核实
  return 'unknown';
}

function normalizeReportItem(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const msgId = String(raw.biz_id || raw.BizId || raw.msgId || '').trim();
  if (!msgId) {
    return null;
  }
  const code = String(raw.err_code || raw.ErrCode || '').trim();
  return {
    msgId,
    code,
    status: mapReportStatus(code),
    at: String(raw.report_time || raw.ReceiveDate || raw.send_time || '').trim() || null,
    phone: String(raw.phone_number || raw.PhoneNumber || '').trim(),
  };
}

/**
 * 解析服务商推送的回执报文
 * @param {object|string|Array} rawBody HTTP 推送体,可能是单个对象、数组或 JSON 字符串
 * @returns {Array<{msgId:string,status:string,code:string,at:string|null}>} 归一后的回执列表
 */
function parseReport(rawBody) {
  let body = rawBody;
  if (typeof body === 'string') {
    body = parseJson(body.trim());
  }
  if (!body) {
    return [];
  }
  const list = Array.isArray(body) ? body : [body];
  return list.map(normalizeReportItem).filter(Boolean);
}

// 补拉用:按 BizId 向服务商查询单条发送状态。查不到明确结论返回 null(下一轮再补)
async function queryStatus(input) {
  const conf = (input && input.conf) || {};
  const phone = String((input && input.phone) || '').trim();
  const msgId = String((input && input.msgId) || '').trim();
  const sendDate = String((input && input.sendDate) || '').trim();
  if (conf.dryRun || !msgId || msgId.startsWith('dryrun-') || !sendDate) {
    return null;
  }
  if (!conf.accessKeyId || !conf.accessKeySecret) {
    return null;
  }

  const body = buildSignedBody(
    'QuerySendDetails',
    {
      PhoneNumber: phone,
      SendDate: sendDate,
      BizId: msgId,
      PageSize: 1,
      CurrentPage: 1,
    },
    conf,
  );

  let response;
  try {
    response = await postForm(conf, body);
  } catch (error) {
    console.warn('[sms] 回执查询失败:', error.message);
    return null;
  }
  const payload = parseJson(response.body);
  if (!payload || String(payload.Code) !== 'OK') {
    return null;
  }
  const detail = payload.SmsSendDetailDTOs && payload.SmsSendDetailDTOs.SmsSendDetailDTO;
  const rows = Array.isArray(detail) ? detail : detail ? [detail] : [];
  const hit = rows.find((row) => String(row && row.BizId) === msgId) || rows[0];
  if (!hit) {
    return null;
  }
  const code = String(hit.ErrCode || '').trim();
  if (!code) {
    // 不看 Status(20261214 修正):实测同一条已送达的记录 Status 也是 3,
    // 而 3 曾被当成「失败」——把已送达标成未送达会让操作员重复打电话/重发,
    // 比停在 pending 代价大。没有 ErrCode 就不落终态,等下一轮或超时判 unknown
    return null;
  }
  return { msgId, code, status: mapReportStatus(code), at: hit.ReceiveDate || null };
}

module.exports = {
  PHONE_PATTERN,
  reasonOf,
  isChannelBroken,
  submit,
  parseReport,
  queryStatus,
  // 仅测试用:签名/归一都是纯函数,导出便于用例断言报文形状
  buildSignedBody,
  mapReportStatus,
  percentEncode,
};
