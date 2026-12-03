// 推广站演示预约限流:同一手机号 10 分钟内只允许成功提交一次,并叠加进程级全局窗口(每分钟 30 条)兜底换号刷单。
// 计数键只用手机号、不按 req.ip:服务在 nginx 反代后未开 trust proxy 时 req.ip 恒为 127.0.0.1,
// 按 IP 计数会把全部访客归为同一来源导致集体误限,与 loginRateLimit.js 同口径 20261130 新建,
const PHONE_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_WINDOW_MS = 60 * 1000;
const GLOBAL_MAX = 30;
// 手机号维度的记录上限:正常推广期远低于该值,超过即整表清理,避免 Map 无界增长,
const PHONE_STORE_MAX = 5000;

// phone -> { firstAt }, 只记首次提交时间,窗口内重复提交直接拒绝(不累加计数,首次即上限),
const phoneStore = new Map();
// 进程级窗口:推广站单实例部署,一个计数器足够;多实例时每实例各限 30 条,仍可挡住脚本刷单,
const globalWindow = { firstAt: 0, count: 0 };

// 检查并占用一次提交额度:返回 { ok: true } 或 { ok: false, retryAfterSeconds }
function reserve(phone) {
  const now = Date.now();
  const record = phoneStore.get(phone);
  if (record && now - record.firstAt < PHONE_WINDOW_MS) {
    return { ok: false, retryAfterSeconds: Math.ceil((PHONE_WINDOW_MS - (now - record.firstAt)) / 1000) };
  }
  if (now - globalWindow.firstAt >= GLOBAL_WINDOW_MS) {
    globalWindow.firstAt = now;
    globalWindow.count = 0;
  }
  if (globalWindow.count >= GLOBAL_MAX) {
    return { ok: false, retryAfterSeconds: Math.ceil((GLOBAL_WINDOW_MS - (now - globalWindow.firstAt)) / 1000) };
  }
  if (phoneStore.size >= PHONE_STORE_MAX) {
    phoneStore.clear();
  }
  phoneStore.set(phone, { firstAt: now });
  globalWindow.count += 1;
  return { ok: true };
}

// 入库失败时释放本次占用:提交没成功就不该让访客等满窗口再试
function release(phone) {
  phoneStore.delete(phone);
  if (globalWindow.count > 0) {
    globalWindow.count -= 1;
  }
}

// 低频清理过期记录(与 loginRateLimit.js 的清理方式一致),
setInterval(() => {
  const now = Date.now();
  for (const [phone, record] of phoneStore) {
    if (now - record.firstAt >= PHONE_WINDOW_MS) {
      phoneStore.delete(phone);
    }
  }
}, 10 * 60 * 1000).unref();

module.exports = { reserve, release };
