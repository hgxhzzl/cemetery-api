// 短信通道适配 + AK 加密用例(20261213 新增):
// 这两块都是“写错了不会报错、只会在现场悄悄坏事”的类型——
//   ① AK 加解密:解回来的不是原文/把密钥写进日志,都属于事故,必须有往返断言;
//   ② 阿里云 RPC 签名:字符编码错一个就全是 SignatureDoesNotMatch,而错在服务商侧只回一句英文错误码;
//   ③ 回执归一:DELIVRD 判错就是把“没送到”当“已送达”汇报给园方。
// 主密钥属于进程级配置,故在 require 之前先摆好(与 config.js 读取 env 的时机一致)。
process.env.SMS_CONFIG_SECRET = 'unit-test-secret-before-require';

const test = require('node:test');
const assert = require('node:assert');
const config = require('../config');
const smsCrypto = require('../lib/smsCrypto');
const sms = require('../lib/sms');

test('smsCrypto: 密文三段可解回原文,且密文里不含明文', () => {
  const plain = 'LTAI5tThisIsASecretValue0001';
  const cipher = smsCrypto.encryptSecret(plain);
  assert.match(cipher, /^[^:]+:[^:]+:[^:]+$/, '必须是 iv:tag:cipher 三段 base64');
  assert.ok(!cipher.includes(plain), '密文不得包含明文子串');
  assert.strictEqual(smsCrypto.decryptSecret(cipher), plain);
  // 随机 IV:同一明文两次加密的密文必须不同(否则密文可比对,等于没加密)
  assert.notStrictEqual(smsCrypto.encryptSecret(plain), cipher);
});

test('smsCrypto: 空串/畸形密文/被篡改的密文一律安全降级,绝不抛异常', () => {
  assert.strictEqual(smsCrypto.encryptSecret(''), '', '空串保存表示“不修改密钥”,不能当成要加密的内容');
  assert.strictEqual(smsCrypto.decryptSecret(''), '', '空密文解出空串,调用方据此判定“未配置”');
  assert.strictEqual(smsCrypto.decryptSecret('not-a-cipher'), null, '格式不符返回 null');
  assert.strictEqual(smsCrypto.decryptSecret('AAAA:BBBB'), null, '段数不足返回 null');
  const cipher = smsCrypto.encryptSecret('secret-value');
  const parts = cipher.split(':');
  // 改掉密文最后一个字符:GCM 认证会失败,必须返回 null 而不是抛出(配置页要能照常打开)
  const tampered = [parts[0], parts[1], `${parts[2].slice(0, -2)}AA`].join(':');
  assert.strictEqual(smsCrypto.decryptSecret(tampered), null);
});

test('smsCrypto: 只回掩码,前4后4用于核对是哪把 AK', () => {
  assert.strictEqual(smsCrypto.maskSecret(''), '');
  assert.strictEqual(smsCrypto.maskSecret('12345678'), '****', '短密钥整段打码,免得掩码本身就是明文');
  assert.strictEqual(smsCrypto.maskSecret('LTAI5tSecretValue'), 'LTAI****alue');
});

test('smsCrypto: 主密钥缺失时拒绝加密(宁可 400,也不存一串谁也解不开的密文)', () => {
  assert.strictEqual(smsCrypto.isConfigured(), true);
  const backup = config.sms.configSecret;
  try {
    config.sms.configSecret = '';
    assert.strictEqual(smsCrypto.isConfigured(), false);
    assert.strictEqual(smsCrypto.encryptSecret('secret-value'), null);
    // 已有密文在缺少主密钥时解不开:页面据此提示“密钥解密失败,请重填 AK”
    const cipher = smsCrypto.encryptSecret('x');
    assert.strictEqual(cipher, null);
  } finally {
    config.sms.configSecret = backup;
  }
});

test('smsCrypto: 回执 Token 是 48 位 hex 且每次不同(不允许手填)', () => {
  const first = smsCrypto.generateReportToken();
  const second = smsCrypto.generateReportToken();
  assert.match(first, /^[0-9a-f]{48}$/);
  assert.notStrictEqual(first, second);
});

test('sms: percentEncode 按阿里云 RPC V1 修正三个字符', () => {
  assert.strictEqual(sms.percentEncode('a b'), 'a%20b', '空格必须是 %20 而不是 +');
  assert.strictEqual(sms.percentEncode('a*b'), 'a%2Ab');
  assert.strictEqual(sms.percentEncode('a~b'), 'a~b', '~ 必须还原,不能被编码成 %7E');
  // 签名里的 + 若保留成 +,服务商侧解码后变成空格 → SignatureDoesNotMatch
  assert.strictEqual(sms.percentEncode('a+b'), 'a%2Bb');
});

test('sms: 签名字段齐备且每次 nonce 不同(防重放),Signature 参与最终报文', () => {
  const conf = { accessKeyId: 'LTAI-test', accessKeySecret: 'secret', regionId: 'cn-hangzhou', apiVersion: '2017-05-25' };
  const body = sms.buildSignedBody('SendSms', { PhoneNumbers: '13812341234', SignName: '示例', TemplateCode: 'SMS_0001' }, conf);
  assert.match(body, /Action=SendSms/);
  assert.match(body, /SignatureMethod=HMAC-SHA1/);
  assert.match(body, /SignatureVersion=1\.0/);
  assert.match(body, /Format=JSON/);
  assert.match(body, /Version=2017-05-25/);
  assert.match(body, /&Signature=[^&]+$/);
  assert.match(body, /PhoneNumbers=13812341234/);
  const second = sms.buildSignedBody('SendSms', { PhoneNumbers: '13812341234' }, conf);
  assert.notStrictEqual(body, second, 'SignatureNonce/Timestamp 变化应导致整串不同');
  // 时间戳必须是秒级 UTC(带毫秒会被服务商判定格式非法)
  assert.match(body, /Timestamp=\d{4}-\d{2}-\d{2}T\d{2}%3A\d{2}%3A\d{2}Z/);
});

test('sms: 回执状态码只认 err_code,DELIVRD/UNDELIV/EXPIRED 之外的都算结果未知', () => {
  assert.strictEqual(sms.mapReportStatus('DELIVRD'), 'delivered');
  assert.strictEqual(sms.mapReportStatus('UNDELIV'), 'undelivered');
  assert.strictEqual(sms.mapReportStatus('EXPIRED'), 'expired');
  assert.strictEqual(sms.mapReportStatus('REJECTD'), 'unknown');
  assert.strictEqual(sms.mapReportStatus(''), 'unknown');
  // 20261214 补:QuerySendDetails 的拼写比推送多一个 E,只精确匹配会把已送达判成未知
  assert.strictEqual(sms.mapReportStatus('DELIVERED'), 'delivered');
  assert.strictEqual(sms.mapReportStatus('UNDELIVERED'), 'undelivered');
  assert.strictEqual(sms.mapReportStatus('delivered'), 'delivered', '大小写不敏感');
});

test('sms: 回执报文兼容单对象/数组/JSON 字符串三种形态,缺 biz_id 的条目丢弃', () => {
  const single = sms.parseReport({ biz_id: 'biz-1', err_code: 'DELIVRD', report_time: '2026-12-13 10:00:00', phone_number: '13812341234' });
  assert.deepStrictEqual(single, [
    { msgId: 'biz-1', code: 'DELIVRD', status: 'delivered', at: '2026-12-13 10:00:00', phone: '13812341234' },
  ]);

  const list = sms.parseReport(
    JSON.stringify([
      { biz_id: 'biz-1', err_code: 'UNDELIV' },
      { err_code: 'DELIVRD' },
      { BizId: 'biz-2', ErrCode: 'DELIVRD', ReceiveDate: '2026-12-13 11:00:00' },
    ]),
  );
  assert.strictEqual(list.length, 2, '缺 biz_id 的条目无法匹配台账,必须丢弃');
  assert.deepStrictEqual(list.map((item) => item.msgId), ['biz-1', 'biz-2']);
  assert.strictEqual(list[1].status, 'delivered', '兼容阿里云首字母大写的 QuerySendDetails 形态');

  assert.deepStrictEqual(sms.parseReport('not json'), []);
  assert.deepStrictEqual(sms.parseReport(''), []);
});

test('sms: 通道级故障码要能把“这一条发不出”升级成“停手去改配置”', () => {
  // 余额/账号/签名模板/权限属于通道整体不可用,继续批量点发送只会得到一片同样的失败
  assert.strictEqual(sms.isChannelBroken('isv.AMOUNT_NOT_ENOUGH'), true);
  assert.strictEqual(sms.isChannelBroken('isp.RAM_PERMISSION_DENY'), true);
  assert.strictEqual(sms.isChannelBroken('isv.MOBILE_NUMBER_ILLEGAL'), false, '单个号码不合法不该中断整批');
  assert.match(sms.reasonOf('isv.AMOUNT_NOT_ENOUGH'), /余额不足/);
  assert.match(sms.reasonOf('isv.AMOUNT_NOT_ENOUGH'), /isv\.AMOUNT_NOT_ENOUGH/, '原始码要保留下来供排障');
  assert.match(sms.reasonOf('isv.SOMETHING_NEW'), /服务商拒绝\(isv\.SOMETHING_NEW\)/, '未知码也要给出可读文案');
});
