// quiet: dotenv v17 默认会在每次加载时向 stdout 打一行“injected env … // tip: …”推广文案,
// 本服务的启动日志与请求日志同流,这行会混进日志采集并被多次打印(每个 require('dotenv') 入口一次),
// 现静默加载(不影响任何取值,旧版 dotenv 不认该选项也会安全忽略)(审查修复 20261021 二轮 P2-19),
require('dotenv').config({ quiet: true });

function toNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// 敏感配置检测:必须通过环境变量提供,不允许内置默认值;缺失即拒绝启动,避免误连远端真实数据库 20260917 凭据收口,
// warnings 为软告警(不阻断启动,由 index.js 启动时输出):原实现恒为空数组,消费方的告警形同虚设,
// 这里把实际可降级的安全开关挂上去使其真正生效 20261021 审查修复 低,
function buildSecurityWarnings() {
  const warnings = [];
  const fatal = [];
  if (!process.env.JWT_SECRET) {
    fatal.push('JWT_SECRET 未配置,必须通过环境变量提供,不允许内置默认密钥');
  }
  if (!process.env.MYSQL_PASSWORD && !process.env.DB_PASSWORD) {
    fatal.push('MYSQL_PASSWORD 未配置,必须通过环境变量提供,不允许内置默认密码');
  }
  if (!process.env.MYSQL_HOST && !process.env.DB_HOST) {
    fatal.push('MYSQL_HOST 未配置,必须通过环境变量提供');
  }
  if (!process.env.MYSQL_USER && !process.env.DB_USER) {
    fatal.push('MYSQL_USER 未配置,必须通过环境变量提供');
  }
  if (!process.env.MYSQL_DATABASE && !process.env.DB_NAME) {
    fatal.push('MYSQL_DATABASE 未配置,必须通过环境变量提供');
  }
  if (process.env.DEVICE_CHECK_ENABLED === 'false') {
    warnings.push('设备白名单校验已整体关闭(DEVICE_CHECK_ENABLED=false)，操作员可在任意电脑登录');
  }
  if (process.env.LOGIN_RATE_LIMIT_ENABLED === 'false') {
    warnings.push('登录爆破防护已关闭(LOGIN_RATE_LIMIT_ENABLED=false)，登录接口可被持续穷举');
  }
  const corsOrigin = process.env.CORS_ORIGIN || '';
  if (corsOrigin === '*' || corsOrigin.split(',').some((item) => item.trim() === 'null')) {
    warnings.push('CORS_ORIGIN 过于宽松: ' + corsOrigin);
  }
  // 短信通道的两个软告警(20261213 新增):都不会阻断启动,但两者均会造成“看起来能用、实际发不出/发错”,
  // ① 缺主密钥时配置页能打开却存不进去(加密即失败),已有密文也无法解密 → 页面会提示重填 AK;
  //    只在“已摆过短信相关变量”时告警,新装的纯本地环境不会被打扰,
  if (!process.env.SMS_CONFIG_SECRET && (process.env.SMS_ACCESS_KEY_ID || process.env.SMS_CHANNEL_ENABLED === 'true')) {
    warnings.push('SMS_CONFIG_SECRET 未配置:短信提醒设置的 AK 无法加密保存/解密,请补齐并进备份清单');
  }
  // ② 演练模式开着时短信不会真的发出,现场却会收到“已提醒”的台账 → 上线环境务必确认为 false,
  if (process.env.SMS_DRY_RUN === 'true') {
    warnings.push('SMS_DRY_RUN=true:短信演练模式开启,不会真发短信(台账仍会写入“已提交”,适合培训/验收)');
  }
  return { warnings, fatal };
}

const security = buildSecurityWarnings();

const config = {
  app: {
    port: toNumber(process.env.PORT, 3000),
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3002',
    // 请求体上限(审查修复 20261021 P2):原写法 bodyParser.json() 未设 limit,单个请求可塞入任意大 JSON,
    // 解析阶段即打满内存且绕过所有业务校验;本系统最大批量建位请求为千级条目,100kb 足够富余,
    // 可环境变量 BODY_LIMIT 覆盖,批量建位上限另由 ROOM_BATCH_MAX 控制,
    bodyLimit: process.env.BODY_LIMIT || '100kb',
    // 优雅停机等待在途请求的超时(毫秒),超时后强制退出,避免连接被长期占满导致进程杀不掉,
    shutdownTimeoutMs: toNumber(process.env.SHUTDOWN_TIMEOUT_MS, 10_000),
    // gzip 压缩阈值字节(审查修复 20261021 二轮 P2-13):墓位/业务列表整行 JSON 动辄数百 KB,
    // 全站此前没有任何压缩;小于该值的响应不压(反而多一次 CPU 与首字节延迟),
    // GZIP_MIN_BYTES 可调,置 1 等于全部响应都压,置极大等于关闭,本服务不为此新增 compression 依赖(用 node 自带 zlib),
    gzipMinBytes: toNumber(process.env.GZIP_MIN_BYTES, 1024),
    // 传输层超时(审查修复 20261021 二轮 P2-23):本服务此前完全没设过 HTTP 超时,
    // 默认 requestTimeout=300s 意味着一个发一半的慢请求(或 Slowloris 式只发头)可以占住连接五分钟,
    // 三个阈值均按“本服务实际最慢的正常请求”取宽容量,均可环境变量覆盖;0 表示沿用 Node 默认值,
    requestTimeoutMs: toNumber(process.env.HTTP_REQUEST_TIMEOUT_MS, 60_000),
    headersTimeoutMs: toNumber(process.env.HTTP_HEADERS_TIMEOUT_MS, 15_000),
    keepAliveTimeoutMs: toNumber(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS, 5_000),
    // 慢请求告警阈值:本层无权中断已在数据库里执行的语句(那需要库侧 MAX_EXECUTION_TIME),
    // 因此硬超时只管连接层(上面的三个阈值),超过该耗时的请求记一条带请求号的 warn 供排障,
    // 与 database.js 的慢查询告警形成两层时间线(库侧慢语句 / 整条请求链路),
    slowRequestMs: toNumber(process.env.SLOW_REQUEST_MS, 3_000),
  },
  // 登录设备白名单总开关:默认开启,环境变量 DEVICE_CHECK_ENABLED=false 时整体关闭回退 20260924 新增,
  deviceCheck: {
    enabled: process.env.DEVICE_CHECK_ENABLED !== 'false',
  },
  // 登录爆破防护(审查修复 20261021 中A):滑动窗口内失败达 maxAttempts 即临时锁定 lockMs;默认开启,
  // LOGIN_RATE_LIMIT_ENABLED=false 可整体关闭(如内网压测场景),阈值均可环境变量覆盖,
  loginRateLimit: {
    enabled: process.env.LOGIN_RATE_LIMIT_ENABLED !== 'false',
    maxAttempts: toNumber(process.env.LOGIN_MAX_ATTEMPTS, 5),
    windowMs: toNumber(process.env.LOGIN_WINDOW_MS, 10 * 60 * 1000),
    lockMs: toNumber(process.env.LOGIN_LOCK_MS, 15 * 60 * 1000),
  },
  // 墓位批量新建上限(审查修复 20261021 P1-3):排×号的跨度乘积就是待建行数,原写法无任何上限,
  // 一次提交 300×300=9 万条语句会把事务内未提交行/内存全部打满,超限直接 400 拒绝分批登记;
  // 可环境变量 ROOM_BATCH_MAX 覆盖(如大型墓区一次性建档时临时调高),
  roomBatch: {
    maxCreate: toNumber(process.env.ROOM_BATCH_MAX, 1000),
  },
  // 预定到期自动清理(20261207 新增):预定限期一过即按「取消预定」同口径软删记录并回置墓位预定态。
  // 默认开启,RESERVE_EXPIRE_ENABLED=false 可整体关闭(如现场想改为人工处理时);
  // dailyAt 为每日执行时刻(HH:mm,按服务器本地时区,非法值回落 00:10),startDelayMs 为启动补跑延迟
  // (服务可能整日停机错过定时点,拉起后迟一会儿再跑一次,避开建池与登录高峰),
  // batchSize 为单次事务处理的墓位数上限(分批提交,避免首次上线时历史积压撑成长事务),
  // operator 为清理留痕的操作人列取值(与人工取消的用户名区分,便于事后追溯),
  reserveExpire: {
    enabled: process.env.RESERVE_EXPIRE_ENABLED !== 'false',
    dailyAt: process.env.RESERVE_EXPIRE_DAILY_AT || '00:10',
    startDelayMs: toNumber(process.env.RESERVE_EXPIRE_START_DELAY_MS, 60_000),
    batchSize: toNumber(process.env.RESERVE_EXPIRE_BATCH_SIZE, 200),
    operator: process.env.RESERVE_EXPIRE_OPERATOR || '系统自动清理',
  },
  // 短信通道(20261213 新增):本块只是 lib/smsConfig.js 的**首次初始化种子**。
  // 标“随租户”的 15 项真正存于 gm_data_000.sms_config(配置页 102107 由各园自行维护),
  // 表里无记录/该字段为空时才回落这里的同名项;禁止业务代码直接读 process.env.SMS_*,
  // 只能经 getSmsConfig(dataBase) 取值——两处读同一件事必然分叉。
  // 整机项(endpoint/regionId/apiVersion/timeoutMs/batchSize/dryRun/reportTimeoutHours/reportDailyCron)
  // 不开放给园方:演练模式被误开会被当成“发了但没收到”。
  sms: {
    provider: process.env.SMS_PROVIDER || 'aliyun',
    endpoint: process.env.SMS_ENDPOINT || 'dysmsapi.aliyuncs.com',
    regionId: process.env.SMS_REGION_ID || 'cn-hangzhou',
    apiVersion: process.env.SMS_API_VERSION || '2017-05-25',
    // 随租户项的 env 种子
    accessKeyId: process.env.SMS_ACCESS_KEY_ID || '',
    accessKeySecret: process.env.SMS_ACCESS_KEY_SECRET || '',
    signName: process.env.SMS_SIGN_NAME || '',
    templateBefore: process.env.SMS_TEMPLATE_BEFORE || '',
    templateAfter: process.env.SMS_TEMPLATE_AFTER || '',
    contactPhone: process.env.SMS_CONTACT_PHONE || '',
    channelEnabled: process.env.SMS_CHANNEL_ENABLED === 'true',
    dailyMax: toNumber(process.env.SMS_DAILY_MAX, 500),
    unitPrice: toNumber(process.env.SMS_UNIT_PRICE, 0.045),
    sendWindow: process.env.SMS_SEND_WINDOW || '09:00-20:00',
    minIntervalHours: toNumber(process.env.SMS_MIN_INTERVAL_HOURS, 24),
    retryMax: toNumber(process.env.SMS_RETRY_MAX, 3),
    // 欠费提醒窗口天数(20261214 新增):原先写死在 lib/feeNotice.js 的 30 天,
    // 现由配置页决定;env 只作首次初始化种子
    noticeBeforeDays: toNumber(process.env.SMS_NOTICE_BEFORE_DAYS, 30),
    noticeAfterDays: toNumber(process.env.SMS_NOTICE_AFTER_DAYS, 30),
    reportToken: process.env.SMS_REPORT_TOKEN || '',
    // 整机项
    reportIpWhitelist: String(process.env.SMS_REPORT_IP_WHITELIST || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    reportTimeoutHours: toNumber(process.env.SMS_REPORT_TIMEOUT_HOURS, 48),
    // 空字符串是“关闭补拉”的合法配置,不能用 || 取默认值
    reportDailyCron: process.env.SMS_REPORT_DAILY_CRON === undefined ? '03:20' : String(process.env.SMS_REPORT_DAILY_CRON),
    dryRun: process.env.SMS_DRY_RUN === 'true',
    // 单批提交条数也是单次提交上限(方案 §6.1:前端限制 + 后端再校验)
    batchSize: toNumber(process.env.SMS_BATCH_SIZE, 200),
    timeoutMs: toNumber(process.env.SMS_TIMEOUT_MS, 10_000),
    // 加解密 sms_config.accessKeySecret 的 AES-256-GCM 主密钥(每台机器不同、不进 git);
    // 丢了不崩(页面提示重填 AK),但所有租户的 AK 都要重来,故必须进备份清单
    configSecret: process.env.SMS_CONFIG_SECRET || '',
    // 回执地址对外基址;为空时按请求头 X-Forwarded-* 推导
    publicBaseUrl: process.env.SMS_PUBLIC_BASE_URL || '',
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET,
    tokenExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
    // 活跃登录态校验缓存时长(审查修复 20261021 二轮 P1-5):原口径每个带 token 的请求都要查一次
    // login_session,现按此 TTL 缓存“活跃”结论;登出/改密会主动失效本实例缓存,
    // 多实例部署时其他实例最多延后这么久生效,SESSION_CHECK_CACHE_MS 可调(0 等于关闭缓存),
    sessionCheckCacheMs: toNumber(process.env.SESSION_CHECK_CACHE_MS, 5000),
  },
  database: {
    host: process.env.MYSQL_HOST || process.env.DB_HOST,
    port: toNumber(process.env.MYSQL_PORT || process.env.DB_PORT, 3306),
    user: process.env.MYSQL_USER || process.env.DB_USER,
    password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD,
    database: process.env.MYSQL_DATABASE || process.env.DB_NAME,
    // 连接池参数(审查修复 20261021 P2 性能):原写法 connectionLimit=20 写死且无等待队列上限,
    // 数据库抖动时上游请求全部无界排队、整站表现为“卡住”,现按环境变量可调:
    // DB_POOL_LIMIT 连接上限,DB_POOL_QUEUE_LIMIT 等待队列上限(0=不限),DB_CONNECT_TIMEOUT_MS 获连超时,SLOW_QUERY_MS 慢查询告警阈值,
    pool: {
      connectionLimit: toNumber(process.env.DB_POOL_LIMIT, 20),
      queueLimit: toNumber(process.env.DB_POOL_QUEUE_LIMIT, 200),
      connectTimeout: toNumber(process.env.DB_CONNECT_TIMEOUT_MS, 10_000),
      slowQueryMs: toNumber(process.env.SLOW_QUERY_MS, 500),
      // 分页总数复用时长毫秒(审查修复 20261021 二轮 P2-14):同一筛选条件下翻页时总数不变,
      // 而原口径每页都要重跑一次 COUNT(*)(销售/收款查询还附带 SUM),大表上是整片扫描;
      // 现按「库名 + 语句 + 参数」缓存该结果并在任何写语句时主动作废对应库的条目,0 等于关闭,
      countCacheMs: toNumber(process.env.COUNT_CACHE_MS, 10_000),
    },
  },
  securityWarnings: security.warnings,
  // 敏感配置缺失项:非空时启动必须拒绝(process.exit) 20260917 凭据收口,
  securityFatal: security.fatal,
};

module.exports = config;