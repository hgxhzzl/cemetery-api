// 欠费短信待办台账的业务口径(20261213 新增):候选名单 SQL、手机号脱敏、
// 轮次(noticeType)反推、抢台账语句、回执落库语句。
//
// 语句一律做成纯函数(只返回 { sql, params }),不在这里执行:
// ① 便于单测断言语句形状(抢台账那两步是本方案唯一的并发安全点,写错就是重复发短信);
// ② 便于 send.js 把「读候选 → 抢台账 → 调通道 → 回写」四段分别纳入自己的错误处理。

const { assertIdentifier, assertNumericId } = require('./sqlBuilder');

// 台账 DDL:与 gm_data_000.sql 里的定义必须逐字一致(两处同步改)。
// 放在 lib 而不是只写在脚本里,是因为“存量库没跑过迁移脚本”表现为名单/发送整页 500,
// 而这份 DDL 幂等(IF NOT EXISTS),启动期与脚本可以复用同一份口径 20261213 新增,
function buildCreateTableSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `CREATE TABLE IF NOT EXISTS ${db}.fee_notice (
  idNotice bigint(20) NOT NULL AUTO_INCREMENT,
  idRoom bigint(20) NOT NULL,
  noticeType varchar(20) NOT NULL COMMENT '轮次:before30=到期前30天 / after30=到期后30天',
  anchorDate datetime NOT NULL COMMENT '本轮锚定的管理到期日(room.endDate 快照,续缴后变化即开启新一轮)',
  region varchar(20) DEFAULT NULL COMMENT '区域快照',
  park varchar(20) DEFAULT NULL COMMENT '园区快照',
  xyNumber varchar(20) DEFAULT NULL COMMENT '编号快照',
  contacts varchar(20) DEFAULT NULL COMMENT '收信人姓名快照',
  phone varchar(20) NOT NULL DEFAULT '' COMMENT '实际下发的手机号',
  submitStatus varchar(20) NOT NULL DEFAULT 'sending' COMMENT '提交态:sending/accepted/rejected/uncertain',
  submitDate datetime DEFAULT NULL COMMENT '提交服务商时间',
  providerMsgId varchar(64) DEFAULT NULL COMMENT '服务商提交回执ID(BizId),送达回执的匹配键',
  rejectReason varchar(200) DEFAULT NULL COMMENT '提交被拒原因(服务商返回码/说明)',
  reportStatus varchar(20) NOT NULL DEFAULT 'pending' COMMENT '送达态:pending/delivered/undelivered/expired/unknown/unavailable',
  reportCode varchar(64) DEFAULT NULL COMMENT '运营商原始状态码(排障用)',
  reportDate datetime DEFAULT NULL COMMENT '送达回执到达时间',
  retryCount tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '人工重发次数',
  operator varchar(40) NOT NULL DEFAULT '' COMMENT '发送操作员',
  createDate datetime NOT NULL,
  modifyDate datetime DEFAULT NULL,
  isDeleted smallint(1) unsigned zerofill NOT NULL DEFAULT '0',
  PRIMARY KEY (idNotice) USING BTREE,
  UNIQUE KEY uk_fee_notice_round (idRoom, noticeType, anchorDate) USING BTREE,
  UNIQUE KEY uk_fee_notice_msg (providerMsgId) USING BTREE,
  KEY idx_fee_notice_room (idRoom, submitStatus, submitDate) USING BTREE,
  KEY idx_fee_notice_report (reportStatus, submitDate) USING BTREE,
  KEY idx_fee_notice_send (phone, submitDate) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='管理费欠费短信发送台账'`;
}

// 与 room 表的口径保持一致:已迁出的墓位不再催缴
const TRANSFER_OUT_ENUM = 'statusType.transferOutStatusEnum.out';
const PHONE_PATTERN = /^1[3-9]\d{9}$/;

const NOTICE_TYPE = {
  before30: 'before30',
  after30: 'after30',
};

// 提醒窗口天数(20261214 配置化):原先两处 SQL 里写死 interval 30 day,而园方的提前量与催缴时长各不相同
// (续费要报批的园要提前 60 天开口,不想反复打扰的园可能逾期 15 天就收手),改由 sms_config 的两个列提供;
// 这里的 30 只是“取不到配置时的兜底”,与 gm_data_000.sms_config 的列默认值必须一致。
// 上限 180:再大等于把整个园纳入名单,一次点发送就会被日上限截断,也与“提前通知”的本意不符
const NOTICE_DAYS_DEFAULT = 30;
const NOTICE_DAYS_MIN = 1;
const NOTICE_DAYS_MAX = 180;

// 天数归一:非整数/超范围一律回落兜底值。归一后的值会直接拼进 SQL(与枚举值同一手法),
// 所以必须在拼之前就把形态钉死为整数,不能指望调用方传干净值
function normalizeNoticeDays(value, fallback) {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < NOTICE_DAYS_MIN || parsed > NOTICE_DAYS_MAX) {
    return fallback === undefined ? NOTICE_DAYS_DEFAULT : fallback;
  }
  return parsed;
}

// ============ 三个提醒范围 ============
// 窗口本身就是日期条件(页面没有日期控件,也就不存在与「开始日期为空」互斥的问题);
// 日期比较全部留在库侧 curdate(),不受应用进程时区影响(与 lib/reserveExpire.js 同一手法)。
// 轮次代号 before30/after30 里的 30 只是历史命名:它已落进 fee_notice.noticeType 并参与唯一键,
// 跟着天数改名会让存量台账的幂等键失配、对同一客户重复催缴,所以天数只在文案层体现
function buildWindowPredicates(days = {}) {
  const before = normalizeNoticeDays(days.beforeDays);
  const after = normalizeNoticeDays(days.afterDays);
  return {
    before30: `date(r.endDate) >= curdate() and date(r.endDate) <= date_add(curdate(), interval ${before} day)`,
    after30: `date(r.endDate) < curdate() and date(r.endDate) >= date_sub(curdate(), interval ${after} day)`,
  };
}

function resolveWindow(noticeWindow) {
  const key = String(noticeWindow || '').trim();
  return key === NOTICE_TYPE.after30 || key === 'all' ? key : NOTICE_TYPE.before30;
}

function windowPredicate(noticeWindow, days = {}) {
  const predicates = buildWindowPredicates(days);
  const key = resolveWindow(noticeWindow);
  if (key === 'all') {
    return `((${predicates.before30}) or (${predicates.after30}))`;
  }
  return predicates[key];
}

// 公共谓词:空值安全口径与首页到期名单同一套(dashboard/query.js 的 /expired-list)
function basePredicate() {
  return `r.isDeleted = 0 and r.endDate is not null
    and (r.transferOutStatus is null or r.transferOutStatus <> '${TRANSFER_OUT_ENUM}')`;
}

// 手机号脱敏:返回给前端的一律是 138****1234,真实号码只在服务端使用(台账里存完整号码)
function maskPhone(phone) {
  const text = String(phone || '').trim();
  if (!PHONE_PATTERN.test(text)) {
    return '';
  }
  return `${text.slice(0, 3)}****${text.slice(7)}`;
}

// 有效手机号的子查询:取该墓位第一个合法号码(不覆盖 room.contactsPhone 的多号拼接聚合列)
function phoneSubquery(db, column) {
  return `(select c.${column} from ${db}.contacts c
      where c.idRoom = r.idRoom and c.isDeleted = 0
        and c.contactsPhone regexp '^1[3-9][0-9]{9}$'
      order by c.idContacts asc limit 1)`;
}

// 「最近提醒」派生表:每个墓位取最近一次发送尝试
// group_concat + substring_index 是 5.7 下没有窗口函数时的标准写法;
// 排序 desc 保证被 group_concat_max_len 截断时保留的是最新那几条
function lastNoticeJoin(db) {
  return `left join (
      select idRoom,
             max(submitDate) as lastSubmitDate,
             substring_index(group_concat(
               concat(noticeType, '~|~', submitStatus, '~|~', reportStatus, '~|~',
                      ifnull(reportCode, ''), '~|~',
                      ifnull(date_format(submitDate, '%Y-%m-%d %H:%i:%s'), ''), '~|~',
                      ifnull(operator, ''))
               order by submitDate desc, idNotice desc separator '~#~'), '~#~', 1) as lastNotice
      from ${db}.fee_notice
      where isDeleted = 0
      group by idRoom
    ) ln on ln.idRoom = r.idRoom`;
}

function buildKeywordCondition(keyword) {
  const text = String(keyword || '').trim();
  if (!text) {
    return null;
  }
  const like = `%${text}%`;
  return {
    sql: `(r.region like ? or r.park like ? or r.xyNumber like ? or r.contacts like ?)`,
    params: [like, like, like, like],
  };
}

/**
 * 候选名单(列表 / 统计共用同一份内层查询,避免两处谓词写错一个就出现“统计 5 条、列表 4 条”)
 * @param {string} dataBase 租户库
 * @param {object} options { noticeWindow, beforeDays, afterDays, region, keyword, onlyUnnotified }
 */
function buildCandidateSql(dataBase, options = {}) {
  const db = assertIdentifier(dataBase, 'database');
  const conditions = [basePredicate(), windowPredicate(options.noticeWindow, options)];
  const params = [];

  if (options.region && options.region.sql) {
    conditions.push(options.region.sql);
    params.push(...(options.region.params || []));
  }
  const keyword = buildKeywordCondition(options.keyword);
  if (keyword) {
    conditions.push(keyword.sql);
    params.push(...keyword.params);
  }
  if (options.onlyUnnotified) {
    conditions.push('ln.lastNotice is null');
  }

  const sql = `select r.idRoom, r.region, r.park, r.xyNumber, r.endDate,
      ${phoneSubquery(db, 'contacts')} as contacts,
      ${phoneSubquery(db, 'contactsPhone')} as phone,
      (case when date(r.endDate) >= curdate() then '${NOTICE_TYPE.before30}' else '${NOTICE_TYPE.after30}' end) as noticeType,
      ln.lastNotice
    from ${db}.room r
    ${lastNoticeJoin(db)}
    where ${conditions.join('\n      and ')}`;
  return { sql, params };
}

function buildListStatements(dataBase, options = {}, current = 1, pageSize = 40) {
  const candidate = buildCandidateSql(dataBase, options);
  const offset = Math.max(0, (Math.max(1, Number(current) || 1) - 1) * Math.max(1, Number(pageSize) || 40));
  return {
    countSql: `select count(*) as total from (${candidate.sql}) t`,
    listSql: `${candidate.sql}\n    order by r.endDate asc, r.idRoom asc\n    limit ${Math.max(1, Number(pageSize) || 40)} offset ${offset}`,
    params: candidate.params,
  };
}

// 顶部统计:内层是同一份候选名单,外层按最近一次台账状态聚合。
// 「发过」与「送到了」是两个不同的结论,故 sentCount 按 submitStatus、deliveredCount 按 reportStatus,互不替代
function buildSummaryStatements(dataBase, options = {}) {
  const candidate = buildCandidateSql(dataBase, { ...options, keyword: '', onlyUnnotified: false });
  const inner = `(${candidate.sql}) t`;
  const submitStatus = `substring_index(substring_index(t.lastNotice, '~|~', 2), '~|~', -1)`;
  const reportStatus = `substring_index(substring_index(t.lastNotice, '~|~', 3), '~|~', -1)`;
  const sql = `select
      sum(case when t.lastNotice is null then 1 else 0 end) as pendingCount,
      sum(case when t.lastNotice is not null and ${submitStatus} in ('accepted', 'uncertain') then 1 else 0 end) as sentCount,
      sum(case when t.lastNotice is not null and ${reportStatus} = 'delivered' then 1 else 0 end) as deliveredCount,
      sum(case when t.lastNotice is not null and ${reportStatus} in ('undelivered', 'expired') then 1 else 0 end) as undeliveredCount,
      sum(case when t.lastNotice is not null and ${submitStatus} = 'rejected' then 1 else 0 end) as rejectedCount,
      sum(case when t.phone is null or t.phone = '' then 1 else 0 end) as withoutPhone,
      count(*) as totalCount
    from ${inner}`;
  return { sql, params: candidate.params };
}

// ==================== 抢台账(两步,每步一条单语句 + 只看 affectedRows)====================
// 不要写成“一条 on duplicate key update 顺带 modifyDate = now()”:那种写法下任何一次重复点击
// 都会命中幂等键且行一定有变更,affectedRows 恒为 2,等于没上锁,双击就会发两条。
function buildClaimInsert(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return {
    sql: `insert into ${db}.fee_notice
      (idRoom, noticeType, anchorDate, region, park, xyNumber, contacts, phone,
       submitStatus, submitDate, reportStatus, retryCount, operator, createDate, modifyDate)
    values (?, ?, ?, ?, ?, ?, ?, ?, 'sending', now(), 'pending', 0, ?, now(), now())
    on duplicate key update idNotice = idNotice`,
  };
}

// 第二步回收:只有 rejected 或被判定为僵尸的 sending 能被抢回;
// accepted/uncertain/已终态行永远匹配不上本 where,因为它们可能已经送达
function buildClaimUpdate(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return {
    sql: `update ${db}.fee_notice
       set submitStatus = 'sending',
           submitDate = now(),
           reportStatus = 'pending',
           providerMsgId = null,
           rejectReason = null,
           retryCount = retryCount + 1,
           operator = ?,
           phone = ?,
           modifyDate = now()
     where idRoom = ? and noticeType = ? and anchorDate = ? and isDeleted = 0
       and (submitStatus = 'rejected'
            or (submitStatus = 'sending' and submitDate < date_sub(now(), interval 10 minute)))`,
  };
}

// 提交结果回写:submitDate 已被抢台账写入,这里不重复
function buildSubmitResultSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `update ${db}.fee_notice
       set submitStatus = ?, providerMsgId = ?, rejectReason = ?, reportStatus = ?, modifyDate = now()
     where idNotice = ?`;
}

// 回执落库:只允许从 pending 进入终态,已是终态则忽略(重复/乱序推送都安全)。
// submitStatus 必须是 in ('accepted','uncertain')——uncertain 的含义是“没拿到明确回复”,
// 并不等于“没发出去”,回执恰恰是比超时更权威的答案;rejected 不可能有回执,来了也丢弃。
function buildApplyReportSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `update ${db}.fee_notice
       set reportStatus = ?, reportCode = ?, reportDate = coalesce(?, now())
     where providerMsgId = ?
       and submitStatus in ('accepted', 'uncertain')
       and reportStatus = 'pending'`;
}

function buildTodayCountSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `select count(*) as cnt from ${db}.fee_notice where isDeleted = 0 and submitDate >= curdate()`;
}

// 同号频控:该号码今日已发(含在途)条数
function buildPhoneTodayCountSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `select count(*) as cnt from ${db}.fee_notice
    where phone = ? and isDeleted = 0 and submitDate >= curdate()`;
}

function buildProviderMsgIdSql(dataBase) {
  const db = assertIdentifier(dataBase, 'database');
  return `select idNotice, phone, providerMsgId from ${db}.fee_notice where providerMsgId = ? limit 1`;
}

// ==================== 行状态归一 ====================
// lastNotice 的格式:noticeType~|~submitStatus~|~reportStatus~|~reportCode~|~submitDate~|~operator
function parseLastNotice(raw) {
  const text = String(raw || '');
  if (!text) {
    return null;
  }
  const parts = text.split('~|~');
  return {
    noticeType: parts[0] || '',
    submitStatus: parts[1] || '',
    reportStatus: parts[2] || '',
    reportCode: parts[3] || '',
    submitDate: parts[4] || '',
    operator: parts[5] || '',
  };
}

// 僵尸占位阈值:超过 10 分钟的 sending 视为进程中断/无响应,允许被下一次重发抢回
const ZOMBIE_MINUTES = 10;

function isZombieSending(submitDate, now) {
  const at = Date.parse(String(submitDate || '').replace(' ', 'T'));
  if (!Number.isFinite(at)) {
    return true;
  }
  return (now || Date.now()) - at > ZOMBIE_MINUTES * 60 * 1000;
}

/**
 * 行状态归一:前端只按这个字符串渲染文案与能否勾选,
 * 「发过」与「送到了」是不同结论,不能混成一个 status
 */
function deriveNoticeState(notice, now) {
  if (!notice) {
    return { state: 'none', canSelect: true };
  }
  if (notice.submitStatus === 'rejected') {
    return { state: 'rejected', canSelect: true };
  }
  if (notice.submitStatus === 'sending') {
    return isZombieSending(notice.submitDate, now)
      ? { state: 'interrupted', canSelect: true }
      : { state: 'sending', canSelect: false };
  }
  if (notice.reportStatus === 'delivered') {
    return { state: 'delivered', canSelect: false };
  }
  if (notice.reportStatus === 'undelivered' || notice.reportStatus === 'expired') {
    return { state: 'undelivered', canSelect: false };
  }
  if (notice.reportStatus === 'unknown') {
    return { state: 'unknown', canSelect: false };
  }
  if (notice.reportStatus === 'unavailable') {
    return { state: 'unavailable', canSelect: false };
  }
  if (notice.submitStatus === 'uncertain') {
    return { state: 'uncertain', canSelect: false };
  }
  return { state: 'accepted', canSelect: false };
}

// 列表行对外形状:手机号脱敏、台账列拆平、附 canSelect(服务端判定,前端只照做)
function toRowModel(row, now) {
  const notice = parseLastNotice(row.lastNotice);
  const phone = String(row.phone || '').trim();
  const phoneValid = PHONE_PATTERN.test(phone);
  const { state, canSelect } = deriveNoticeState(notice, now);
  return {
    idRoom: Number(row.idRoom),
    region: row.region || '',
    park: row.park || '',
    xyNumber: row.xyNumber || '',
    endDate: row.endDate || null,
    noticeType: row.noticeType || NOTICE_TYPE.before30,
    contacts: row.contacts || '',
    phone: maskPhone(phone),
    phoneValid,
    noticeState: state,
    lastNoticeType: notice ? notice.noticeType : '',
    lastSubmitStatus: notice ? notice.submitStatus : '',
    lastReportStatus: notice ? notice.reportStatus : '',
    lastReportCode: notice ? notice.reportCode : '',
    lastSubmitDate: notice ? notice.submitDate : '',
    lastNoticeOperator: notice ? notice.operator : '',
    // 无手机号的行永远不可勾选;其余按台账状态
    canSelect: phoneValid && canSelect,
  };
}

// 发送时按主键反查墓位:区域收窄、迁出/软删、本轮窗口、轮次全部在库侧算完,
// 不采信前端传来的 noticeType(否则「全部待办」模式下会把已过期的墓位全标成 before30);
// 窗口天数与名单同源(sms_config 两列),否则名单里能勾、发送时又被判“已续缴” 20261214 配置化
function buildRoomForSendSql(dataBase, days = {}) {
  const db = assertIdentifier(dataBase, 'database');
  const before = normalizeNoticeDays(days.beforeDays);
  const after = normalizeNoticeDays(days.afterDays);
  return `select r.idRoom, r.region, r.park, r.xyNumber, r.endDate, r.contacts,
      ${phoneSubquery(db, 'contactsPhone')} as phone,
      ${phoneSubquery(db, 'contacts')} as contactsName,
      (case when date(r.endDate) >= curdate() then '${NOTICE_TYPE.before30}' else '${NOTICE_TYPE.after30}' end) as noticeType,
      (case when date(r.endDate) >= curdate() and date(r.endDate) <= date_add(curdate(), interval ${before} day) then 1 else 0 end) as inBefore30,
      (case when date(r.endDate) < curdate() and date(r.endDate) >= date_sub(curdate(), interval ${after} day) then 1 else 0 end) as inAfter30
    from ${db}.room r
    where r.idRoom = ?
      and ${basePredicate()}
    limit 1`;
}

function assertIdRooms(idRooms) {
  return (Array.isArray(idRooms) ? idRooms : [])
    .map((id) => assertNumericId(id, 'idRoom'))
    .filter((id, index, list) => list.indexOf(id) === index);
}

module.exports = {
  NOTICE_TYPE,
  NOTICE_DAYS_DEFAULT,
  NOTICE_DAYS_MIN,
  NOTICE_DAYS_MAX,
  normalizeNoticeDays,
  PHONE_PATTERN,
  TRANSFER_OUT_ENUM,
  ZOMBIE_MINUTES,
  resolveWindow,
  maskPhone,
  parseLastNotice,
  deriveNoticeState,
  toRowModel,
  buildCreateTableSql,
  buildCandidateSql,
  buildListStatements,
  buildSummaryStatements,
  buildClaimInsert,
  buildClaimUpdate,
  buildSubmitResultSql,
  buildApplyReportSql,
  buildTodayCountSql,
  buildPhoneTodayCountSql,
  buildProviderMsgIdSql,
  buildRoomForSendSql,
  assertIdRooms,
};
