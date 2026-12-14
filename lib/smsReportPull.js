// 短信回执补拉与超时判定(20261213 新增):每日定点跑一轮,一轮做三件事——
// ① 按 providerMsgId 向服务商补拉回执(推送丢失时的兜底);
// ② 超过 SMS_REPORT_TIMEOUT_HOURS 仍无回执的行判 unknown(不再永远挂“待回执”);
// ③ 僵尸 sending(进程崩溃/服务商无响应)转 uncertain(绝不转 rejected:客户可能已收到)。
//
// 依赖方向:本模块 → database / config / lib(sms, smsConfig, feeNotice)。
// 不 require tenant(tenant → public 会成环),租户库名单由 index.js 以回调注入,
// 定时器 unref,与 lib/reserveExpire.js 同一手法。

const pool = require('../database');
const config = require('../config');
const { assertIdentifier } = require('./sqlBuilder');
const { parseDailyAt, computeNextRunMs } = require('./reserveExpire');
const sms = require('./sms');
const smsConfig = require('./smsConfig');
const feeNotice = require('./feeNotice');

const PULL_LOOKBACK_HOURS = 2;
const PULL_LIMIT_PER_DB = 200;

/**
 * 回执落库(回调接口与补拉任务共用同一个函数)
 * @param {object} input { dataBase, msgId, status, code, at }
 * @returns {Promise<number>} affectedRows;0 表示重复推送/乱序推送/非可回写行,一律视为正常
 */
async function applyReport(input) {
  const dataBase = assertIdentifier((input && input.dataBase) || '', 'database');
  const msgId = String((input && input.msgId) || '').trim();
  const status = String((input && input.status) || '').trim();
  if (!msgId || !status) {
    return 0;
  }
  const at = String((input && input.at) || '').trim();
  const result = await pool.query(feeNotice.buildApplyReportSql(dataBase), [
    status,
    String((input && input.code) || '').slice(0, 64),
    // report_time 可能是空串:交给 coalesce 回落 now(),不要写进 '' 让列变成空日期
    at || null,
    msgId,
  ]);
  return Number(result && result.affectedRows) || 0;
}

// 超时判 unknown:只动还挂着 pending 的行
async function expirePendingReports(dataBase, hours) {
  const db = assertIdentifier(dataBase, 'database');
  const safeHours = Math.max(1, Number(hours) || 48);
  const result = await pool.query(
    `update ${db}.fee_notice
        set reportStatus = 'unknown', reportDate = now(), modifyDate = now()
      where reportStatus = 'pending' and isDeleted = 0
        and submitStatus in ('accepted', 'uncertain')
        and submitDate < date_sub(now(), interval ${safeHours} hour)`,
  );
  return Number(result && result.affectedRows) || 0;
}

// 僵尸占位:抢台账时写的是 sending + submitDate=now(),正常几秒内就会有回写;
// 超过 10 分钟还停在 sending,只能是进程在提交途中被杀(服务商结果未知 => uncertain)
async function resolveZombieSending(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  const result = await pool.query(
    `update ${db}.fee_notice
        set submitStatus = 'uncertain', modifyDate = now()
      where submitStatus = 'sending' and isDeleted = 0
        and submitDate < date_sub(now(), interval ${feeNotice.ZOMBIE_MINUTES} minute)`,
  );
  return Number(result && result.affectedRows) || 0;
}

async function listPendingAccepted(dataBase, limit) {
  const db = assertIdentifier(dataBase, 'database');
  const rows = await pool.query(
    `select idNotice, phone, providerMsgId,
            date_format(submitDate, '%Y%m%d') as sendDate
       from ${db}.fee_notice
      where submitStatus = 'accepted' and reportStatus = 'pending' and isDeleted = 0
        and submitDate < date_sub(now(), interval ${PULL_LOOKBACK_HOURS} hour)
      order by submitDate asc
      limit ${Math.max(1, Number(limit) || PULL_LIMIT_PER_DB)}`,
  );
  return Array.isArray(rows) ? rows : [];
}

/**
 * 单库一轮补拉
 * @returns {Promise<{dataBase:string,pulled:number,applied:number,unknown:number,zombie:number}>}
 */
async function runForDatabase(dataBase, options = {}) {
  const db = assertIdentifier(dataBase, 'database');
  const summary = { dataBase: db, pulled: 0, applied: 0, unknown: 0, zombie: 0 };

  // 先清障:僵尸 sending 不先转 uncertain,下一轮统计会一直把它算在“发送中”
  summary.zombie = await resolveZombieSending(db);

  const conf = options.conf || (await smsConfig.getSmsConfig(db));
  // 演练模式/通道未就绪时不去服务商查询:dryrun- 前缀的 msgId 根本不存在于服务商侧
  if (!conf.dryRun && conf.channelReady && conf.accessKeyId) {
    const rows = await listPendingAccepted(db, options.limit);
    summary.pulled = rows.length;
    for (const row of rows) {
      const msgId = String(row.providerMsgId || '').trim();
      if (!msgId || msgId.startsWith('dryrun-')) {
        continue;
      }
      try {
        // 逐条 try/catch:一条查询失败不中断整批,下一轮再补
        const report = await sms.queryStatus({ conf, msgId, phone: row.phone, sendDate: row.sendDate });
        if (report) {
          summary.applied += await applyReport({ dataBase: db, ...report });
        }
      } catch (error) {
        console.warn('[smsReportPull] 补拉失败:', db, msgId, error.message);
      }
    }
  }

  summary.unknown = await expirePendingReports(db, conf.reportTimeoutHours);
  return summary;
}

// 遍历租户库:单库失败只告警并继续,不让一个坏库打断整轮任务
async function runSweep(dataBases, options = {}) {
  const results = [];
  for (const dataBase of Array.isArray(dataBases) ? dataBases : []) {
    try {
      results.push(await runForDatabase(dataBase, options));
    } catch (error) {
      console.warn('[smsReportPull]', String(dataBase).slice(0, 40), '处理失败:', error.sqlMessage || error.message);
    }
  }
  return results;
}

let dailyTimer = null;
let startupTimer = null;

/**
 * 挂每日补拉定时器
 * @param {object} deps { listDatabases: () => string[] } 由 index.js 注入,避免 lib 反向依赖 tenant
 */
function start(deps = {}) {
  const conf = config.sms || {};
  // SMS_REPORT_DAILY_CRON 配空即整体关闭补拉(某些园方不走回执推送,只人工核实)
  if (!String(conf.reportDailyCron || '').trim()) {
    console.log('[smsReportPull] 回执补拉已关闭(SMS_REPORT_DAILY_CRON 为空)');
    return null;
  }
  if (typeof deps.listDatabases !== 'function') {
    throw new Error('smsReportPull.start 需要 listDatabases 回调(租户库名单由调用方注入)');
  }
  if (dailyTimer || startupTimer) {
    return dailyTimer;
  }

  const runOnce = async (reason) => {
    try {
      const results = await runSweep(await deps.listDatabases());
      const applied = results.reduce((sum, item) => sum + item.applied, 0);
      const unknown = results.reduce((sum, item) => sum + item.unknown, 0);
      const zombie = results.reduce((sum, item) => sum + item.zombie, 0);
      // 每日 0 条是常态,空结果不打日志(否则会淹没有效信息)
      if (applied > 0 || unknown > 0 || zombie > 0) {
        console.log(`[smsReportPull] ${reason}: 覆盖 ${results.length} 个租户库,回执回写 ${applied} 条,`
          + `超时判未知 ${unknown} 条,僵尸占位转未知 ${zombie} 条`);
      }
    } catch (error) {
      console.warn('[smsReportPull]', reason, '执行失败:', error.message);
    }
  };

  const scheduleNext = () => {
    const delay = computeNextRunMs(new Date(), conf.reportDailyCron);
    dailyTimer = setTimeout(() => {
      dailyTimer = null;
      runOnce('每日补拉');
      scheduleNext();
    }, delay);
    if (dailyTimer.unref) {
      dailyTimer.unref();
    }
  };

  // 启动补跑:与 reserveExpire 一样避开建池高峰,延迟 2 分钟(整日停机错过的定时点靠它补)
  startupTimer = setTimeout(() => {
    startupTimer = null;
    runOnce('启动补跑');
  }, 120_000);
  if (startupTimer.unref) {
    startupTimer.unref();
  }
  scheduleNext();
  return dailyTimer;
}

// 仅测试用:摘掉定时器,避免用例结束后仍有挂起的排程
function resetForTesting() {
  if (dailyTimer) {
    clearTimeout(dailyTimer);
    dailyTimer = null;
  }
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
}

module.exports = {
  applyReport,
  expirePendingReports,
  resolveZombieSending,
  runForDatabase,
  runSweep,
  start,
  resetForTesting,
  // 复用 reserveExpire 的每日时刻解析口径,导出便于用例直接断言
  parseDailyAt,
};
