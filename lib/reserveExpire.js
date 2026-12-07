// 预定到期自动清理:墓位预定过限期即按「取消预定」的同一口径落库——软删 reserve 行 +
// room.reserveStatus 回置未预定 + 清空 room.reservationExpireDate 副本,销售状态一律不动 20261207 新增;
// 管理员(operator.isAccount = 1)登记的预定不自动删,改为限期顺延到当天的明天(reserve 与 room 两张表同步,口径见 adminCreatedSubquery),
//
// 为什么落在库侧而不是在每个读出口判日期:卡片「已预定」(cardStatus.ts) 与墓位查询的已预定筛选
// 只看 room.reserveStatus,而首页有效预定另加「reservationExpireDate >= CURDATE()」——同一件事两套口径,
// 过期未清理的墓位会一直顶着已预定色块占位。把「过期」落成数据只需一处判定,改读出口则要铺满列表/卡片/
// 预填/闸门四处以上,漏一处即不一致(本仓库已为此踩过一次)。
//
// 依赖方向:reserveExpire → database / config / lib(sqlBuilder, roomSync)。本模块不 require tenant——
// tenant → public → (本模块) 会成环,故租户库名单由 index.js 以回调注入(见 startAutoExpire)。
// 也不写进 public.js 的 MODULES 再导出:本模块是带进程级定时器的服务而非工具函数,
// 且导出的 resetForTesting 会在门面里覆盖掉 countCache 的同名测试钩子(门面是 Object.assign 合并)。
// 触发载体:服务进程内定时器(线上 PM2 单实例,与 tenant.js 的周期刷新同为先例);
// 若将来改多实例部署,需在本模块补一层跨进程互斥(如平台库锁表),否则各实例会重复扫同一批行(重复执行本身幂等,只是白耗一次 IO)。

const pool = require('../database');
const config = require('../config');
const { getCurrentDateTime } = require('./common');
const {
  assertIdentifier,
  assertNumericId,
  getSoftDeleteByConditionStatement,
  getUpdateByConditionStatement,
} = require('./sqlBuilder');
const { getRoomReservationExpireSyncByIdRoomsSql } = require('./roomSync');

// room.reserveStatus 的枚举字符串值:置位与回退成对出现,写死一处避免与登记侧(save.js)拼错,
const RESERVED_ENUM = 'statusType.reserveStatusEnum.reserved';
const UNRESERVED_ENUM = 'statusType.reserveStatusEnum.unreserved';

// 全局操作员库:操作员(含 isAccount 管理员标志)只存 gm_data_000.operator 一份(口径同 login.js 的登录查询),
// 不按租户库复制;与 tenant.js 的 PLATFORM_DATABASE 同值,此处独立定义是为了不造成 lib → tenant → public 成环 20261207 新增,
const OPERATOR_DATABASE = 'gm_data_000';

// 过期判据(可按行别名加前缀):限期当天仍算有效(与首页有效预定、销售新建的预定闸门同源),故只清严格早于今天的行;
// 限期为 NULL 的活动预定无从判定过期,一律不动 20261207 新增,
function expiredCondition(alias) {
  return alias + 'isDeleted = 0 and ' + alias + 'reservationExpireDate is not null and '
    + alias + 'reservationExpireDate < CURDATE()';
}

// 管理员登记的预定不自动清理,而是限期顺延一天(20261207 口径): reserve 表没有操作人外键,只有 operator(操作人姓名)列,
// 故按「姓名 + 所属库」到全局 gm_data_000.operator 反查身份,命中 isAccount = 1(同 rbac.isAccountAdmin 的管理员定义)即归管理员登记;
// 三个刻意取的保守口径:
// ① 不加 op.isDeleted = 0——操作员被删除不改变“当时由管理员登记”这个事实,宁可因同名复用而少删也不要误删;
// ② 同库重名无法区分(两人都叫张三且其一是管理员),该穴会被一并归入管理员登记,属可接受的偏差方向;
// ③ 判定粒度是整穴而不是单行:预定口径为一穴一条,混着判会让墓位状态与残留记录的归属对不上,
//   因此只要本批候选里存在管理员登记的行,整穴走顺延分支而不走清理分支 20261207 新增,
function adminCreatedSubquery(dataBase, rowAlias) {
  assertIdentifier(dataBase, 'database');
  return 'select 1 from ' + OPERATOR_DATABASE + '.operator op where op.name = ' + rowAlias + '.operator'
    + " and op.dataBaseName = '" + String(dataBase).trim() + "' and op.isAccount = 1";
}

// 同一子句的两种极性成对提供,避免两处手写拼反(拼反等于把管理员的预定当成普通预定清掉),
function adminFreeCondition(dataBase, rowAlias) {
  return 'not exists (' + adminCreatedSubquery(dataBase, rowAlias) + ')';
}

function adminOwnedCondition(dataBase, rowAlias) {
  return 'exists (' + adminCreatedSubquery(dataBase, rowAlias) + ')';
}

function assertDataBase(dataBase) {
  assertIdentifier(dataBase, 'database');
  return String(dataBase).trim();
}

// 某库当前过期的活动预定所属墓位集合,按登记人身份分成两组(一穴一条,故按墓位统计即为待处理量);
// 按 idRoom 升序使分批边界稳定;本读取故意留在事务外(不把读锁带进多个短事务),
// 并发安全靠下面两条分支写语句的谓词再判定兜住 20261207 新增,
// LEFT JOIN 全局 operator 带出“是否管理员登记”标志而不是在 WHERE 里直接过滤:被豁免的穴也需要计数输出到日志,
// 否则管理员看不到“为什么自己那条预定还在”;联结后两表都有 isDeleted/operator 列,过期条件必须带别名避免列名歧义,
async function listExpiredRooms(dataBase) {
  const rows = await pool.query(
    'select res.idRoom, max(case when op.idOperator is not null then 1 else 0 end) as adminCreated'
      + ' from ' + dataBase + '.reserve res'
      + ' left join ' + OPERATOR_DATABASE + '.operator op'
      + " on op.name = res.operator and op.dataBaseName = '" + dataBase + "' and op.isAccount = 1"
      + ' where ' + expiredCondition('res.')
      + ' group by res.idRoom order by res.idRoom asc',
  );

  const idRooms = [];
  const adminRooms = [];
  (rows || []).forEach((row) => {
    const idRoom = Number(row && row.idRoom);
    if (!Number.isInteger(idRoom) || idRoom <= 0) {
      return;
    }
    if (Number(row.adminCreated) === 1) {
      adminRooms.push(idRoom);
      return;
    }
    idRooms.push(idRoom);
  });
  return { idRooms, adminRooms };
}

// 按墓位集合拼出清理的三条写语句(单独拆出供测试断言语句形状,也便于将来做一次性手工补跑入口);
// 三条语句的谓词都是「再判定一次」而不是沿用读取结果,使读→写窗口内的续期/取消不会造成误删误置 20261207 新增,
exports.buildExpireStatements = function (dataBase, idRooms, operator) {
  const list = (Array.isArray(idRooms) ? idRooms : []).map((idRoom) => assertNumericId(idRoom, 'idRoom'));
  if (list.length === 0) {
    throw new Error('过期预定清理需要非空的墓位集合');
  }
  const roomsIn = 'idRoom in (' + list.join(',') + ')';

  return [
    // 1. 软删过期预定记录:谓词带 isDeleted = 0 与过期条件——读与写之间该预定若被业务员续期或已被人工取消,本次不该再动它;
    //    写保留列 isDeleted 一律走 getSoftDeleteByConditionStatement 显式构造器(全站「谁写保留列」可检索的口径),
    getSoftDeleteByConditionStatement({
      table: dataBase + '.reserve',
      condition: {
        sql: roomsIn + ' and ' + expiredCondition('') + ' and ' + adminFreeCondition(dataBase, 'reserve'),
        params: [],
      },
      isDeleted: 1,
      operator,
    }),
    // 2. 墓位只回置预定状态:销售状态归销售/取消销售流程维护(历史上预定流程顺手写 saleStatus,
    //    造成「取消一个预定把已销售墓位打回未销售」);再加 NOT EXISTS 兜住并发——本批墓位此刻若已有新的活动预定
    //    (业务员刚续期/重新登记),就不回置,避免把别人刚置的已预定态打回去 20261207 新增,
    getUpdateByConditionStatement({
      table: dataBase + '.room',
      condition: {
        sql: roomsIn + " and reserveStatus = '" + RESERVED_ENUM + "'" +
          ' and not exists (select 1 from ' + dataBase + '.reserve rs where rs.idRoom = room.idRoom and rs.isDeleted = 0)',
        params: [],
      },
      reserveStatus: UNRESERVED_ENUM,
      operator,
    }),
    // 3. 限期副本清空:复用墓位聚合同步的同一个模板(活动预定已软删,子查询自然回 NULL),不在这里手写 SQL,
    getRoomReservationExpireSyncByIdRoomsSql(dataBase, list),
  ];
}

// 管理员登记的过期预定:不删除,而是把限期顺延到「执行当天的明天」(20261207 新增);
// 两条语句的口径:
// ① 新限期是固定值 date_add(curdate(), interval 1 day),而不是在原值上累加 date_add(列, interval 1 day):
//    累加写法有个算不上的缺陷——每日只推一天而判定基准也在同步前移,早已逾期 N 天的行逾期差值永远不变,
//    永远追不上今天,也就永远不计入首页有效预定(上线时的存量会永久顶着一个陈旧的逾期日期);
//    改成固定值后:存量一次追平,顺延期必然不早于今天(首页有效预定与卡片态回到同一口径),
//    且同一天重复执行完全幂等(写同一个值,不会累加);仍留在库侧算而不用应用算好的日期——
//    与 expiredCondition 把 CURDATE() 留在库侧同一个理由,不受应用进程时区影响;
// ② room 侧不手写日期,复用清理分支同一个聚合同步模板由本穴活动预定反推副本(真值只存一份),
//    且不动 room.reserveStatus——记录仍是活动预定,墓位仍显示已预定,这正是“不删”要的效果;
// ③ 谓词同样再判定一次(仍过期 + 归管理员登记),不沿用事务外读取结果:读→写窗口内被人工续期或改成
//    普通操作员登记的行本轮就不动(下一轮按新身份重判);
// ④ 本语句只写 reservationExpireDate/modifyDate,故意不写 operator:reserve.operator 就是身份判定的依据(登记人姓名),
//    而它在本表里兼做留痕列——按惯例写上“系统自动清理”会把管理员姓名冲掉,第二天这行就不再被认成管理员登记而被直接清掉,
//    与需求正好相反;可接受性:本行只改了到期日且仍是同一人的活动预定,留痕靠 modifyDate 推进即可;
//    现有 getUpdateByConditionStatement 只支持「列 = 绑定值」,无法表达日期表达式,
//    因此此处手拼语句,但表名/墓位 id 照走断言(与构造器同安全级别) 20261207 新增,
exports.buildExtendStatements = function (dataBase, idRooms) {
  const db = assertDataBase(dataBase);
  const list = (Array.isArray(idRooms) ? idRooms : []).map((idRoom) => assertNumericId(idRoom, 'idRoom'));
  if (list.length === 0) {
    throw new Error('过期预定顺延需要非空的墓位集合');
  }

  return [
    {
      sql: 'update ' + db + '.reserve set reservationExpireDate = date_add(curdate(), interval 1 day),'
        + ' modifyDate = $1'
        + ' where idRoom in (' + list.join(',') + ') and ' + expiredCondition('')
        + ' and ' + adminOwnedCondition(db, 'reserve'),
      params: [getCurrentDateTime()],
    },
    getRoomReservationExpireSyncByIdRoomsSql(db, list),
  ];
}

// 单库一轮处理:先读待处理墓位并按身份分组,再按 batchSize 分批走事务;
// 清理批与顺延批各自独立事务(两组墓位不交,分成两个阶段只是为了让单批事务尽量短);
// 无过期记录时不下发任何写语句 20261207 新增,
exports.expireOverdueReserves = async function (dataBase, options = {}) {
  const db = assertDataBase(dataBase);
  const conf = config.reserveExpire || {};
  const operator = String(options.operator || conf.operator || '系统自动清理').slice(0, 40);
  const batchSize = Math.max(1, Number(options.batchSize || conf.batchSize || 200));

  const { idRooms, adminRooms } = await listExpiredRooms(db);
  const summary = { dataBase: db, rooms: idRooms.length, extended: adminRooms.length, chunks: 0, extendChunks: 0 };
  for (let index = 0; index < idRooms.length; index += batchSize) {
    const chunk = idRooms.slice(index, index + batchSize);
    await pool.withTransaction(exports.buildExpireStatements(db, chunk, operator));
    summary.chunks += 1;
  }
  for (let index = 0; index < adminRooms.length; index += batchSize) {
    const chunk = adminRooms.slice(index, index + batchSize);
    await pool.withTransaction(exports.buildExtendStatements(db, chunk));
    summary.extendChunks += 1;
  }
  return summary;
}

// 遍历租户库列表逐库清理:单库失败(库不存在/无权限/表缺失)只告警并继续,不让一个坏库打断整轮任务;
// 库名未过标识符断言时同样只告警跳过(assertDataBase 在单库函数内抛错,这里统一兜住) 20261207 新增,
exports.runExpireSweep = async function (databases, options = {}) {
  const results = [];
  for (const dataBase of Array.isArray(databases) ? databases : []) {
    try {
      results.push(await exports.expireOverdueReserves(dataBase, options));
    } catch (error) {
      console.warn('[reserveExpire] ' + String(dataBase).slice(0, 40) + ' 清理失败:', error.sqlMessage || error.message);
    }
  }
  return results;
}

// 解析每日执行时刻 HH:mm:非法格式(含小时>23/分钟>59)逐级回落默认值——把 NaN 排进 setTimeout 会立即触发,
// 配置手滑就会变成忙循环;旧写法的递归回落在 fallback 也为非法时会无限递归,改为逐级 parse 兼底 20261207 新增,
exports.parseDailyAt = function (value, fallback) {
  const parse = (input) => {
    const matched = /^(\d{1,2}):(\d{1,2})$/.exec(String(input || '').trim());
    if (!matched) {
      return null;
    }
    const hour = Number(matched[1]);
    const minute = Number(matched[2]);
    if (!Number.isInteger(hour) || hour > 23 || !Number.isInteger(minute) || minute > 59) {
      return null;
    }
    return { hour, minute };
  };
  return parse(value) || parse(fallback) || { hour: 0, minute: 10 };
}

// 距下一个每日执行点的毫秒数:执行点当天已过则顺延到明天(按服务器本地时区,与 CURDATE() 同一时区口径) 20261207 新增,
exports.computeNextRunMs = function (now, dailyAt) {
  const at = exports.parseDailyAt(dailyAt, '00:10');
  const next = new Date(now.getTime());
  next.setHours(at.hour, at.minute, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime() - now.getTime();
}

let sweepTimer = null;
let startupTimer = null;

// 挂自动清理:每日定时跑一轮 + 启动后延迟补跑一轮(覆盖整日停机错过定时点的情形);
// 两个定时器均 unref,优雅停机时不必手工清理;重复调用幂等(index.js 只挂一次,测试里也靠它复位) 20261207 新增,
// deps.listDatabases:租户库名单回调,由 index.js 注入 (() => tenant.listTenantDatabases()),
exports.startAutoExpire = function (deps = {}) {
  const conf = config.reserveExpire || {};
  if (conf.enabled === false) {
    console.log('[reserveExpire] 预定到期自动清理已按配置关闭(RESERVE_EXPIRE_ENABLED=false)');
    return null;
  }
  if (typeof deps.listDatabases !== 'function') {
    throw new Error('startAutoExpire 需要 listDatabases 回调(租户库名单由调用方注入,避免 lib 反向依赖)');
  }
  if (sweepTimer || startupTimer) {
    return sweepTimer;
  }

  const runOnce = async (reason) => {
    try {
      const results = await exports.runExpireSweep(await deps.listDatabases());
      const rooms = results.reduce((sum, item) => sum + item.rooms, 0);
      const extended = results.reduce((sum, item) => sum + (item.extended || 0), 0);
      const extendChunks = results.reduce((sum, item) => sum + (item.extendChunks || 0), 0);
      // 每日 0 条是常态,空结果不打日志(与请求日志同流,无用行会淹没有效信息);
      // 但“有管理员预定被顺延”本身就是需要被看见的行为(该墓位永远不会被自动释放),即使本轮没清任何穴也要记一行,
      if (rooms > 0 || extended > 0) {
        const chunks = results.reduce((sum, item) => sum + item.chunks, 0);
        let message = '[reserveExpire] ' + reason + ': 清理 ' + results.length + ' 个租户库共 ' + rooms
          + ' 个墓位的过期预定(' + chunks + ' 批)';
        if (extended > 0) {
          message += ', 管理员创建的 ' + extended + ' 个限期顺延到明天(' + extendChunks + ' 批)';
        }
        console.log(message);
      }
    } catch (error) {
      console.warn('[reserveExpire] ' + reason + ' 执行失败:', error.sqlMessage || error.message);
    }
  };

  const scheduleNext = () => {
    const delay = exports.computeNextRunMs(new Date(), conf.dailyAt);
    sweepTimer = setTimeout(() => {
      sweepTimer = null;
      runOnce('每日定时');
      scheduleNext();
    }, delay);
    if (sweepTimer.unref) {
      sweepTimer.unref();
    }
  };

  const startDelay = Math.max(0, Number(conf.startDelayMs) || 0);
  startupTimer = setTimeout(() => {
    startupTimer = null;
    runOnce('启动补跑');
  }, startDelay);
  if (startupTimer.unref) {
    startupTimer.unref();
  }
  scheduleNext();
  return sweepTimer;
}

// 仅测试使用:摘掉定时器,避免用例结束后仍有挂起的排程,
exports.resetForTesting = function () {
  if (sweepTimer) {
    clearTimeout(sweepTimer);
    sweepTimer = null;
  }
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
};

