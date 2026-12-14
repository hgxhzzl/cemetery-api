// 管理费期限链:日界解析与顺延计算、链式顺建语句、事务内费用链加锁与工具(由 public.js 拆出,审查修复 20261021 P1-7)。
// 对外口径不变:public.js 门面仍再导出本模块全部成员,调用点无需改动。

const { assertIdentifier, getSoftDeleteByConditionStatement, getUpdateByIdStatement } = require('./sqlBuilder');

// 空值安全转本地零点 Date：库列 datetime 经 mysql2 回传 Date、提交值为 YYYY-MM-DD 串；无效返回 null 20261018 新增,
// 日期字符串按本地时区逐段解析(审查修复 20261021 P1-6):`new Date('YYYY-MM-DD')` 按 ES 规定走 UTC 零点,
// 服务端时区为负偏移时会使整条管理费链日期少一天(池已改 dateStrings 后回传值一律是字符串),
const localDayPattern = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/;
function toFeeDay(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  const matched = localDayPattern.exec(String(value).trim());
  if (matched) {
    const local = new Date(
      Number(matched[1]),
      Number(matched[2]) - 1,
      Number(matched[3]),
      Number(matched[4] || 0),
      Number(matched[5] || 0),
      Number(matched[6] || 0),
    );
    return Number.isNaN(local.getTime()) ? null : local;
  }
  const parsed = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addFeeYears(dateObj, years) {
  const shifted = new Date(dateObj.getTime());
  shifted.setFullYear(shifted.getFullYear() + years);
  return shifted;
}

exports.fmtFeeDay = function (dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
}

// 空值安全的天级格式化，用于"库中现值 vs 链算目标值"的等值比较 20261018 新增,
exports.feeDayStr = function (value) {
  const d = toFeeDay(value);
  return d ? exports.fmtFeeDay(d) : '';
}

// 链式计算：orderedRows 须已按 createDate 升序且携带本次提交的最新年限值；
// 年限为空/≤0 的记录保留其原结束日期(晚于链起点时)否则结束=开始——防止无年限历史记录把整条链拽回 20261018 新增,
exports.computeFeePeriodCascade = function (anchorDay, orderedRows) {
  let cursor = anchorDay;
  const targets = [];
  orderedRows.forEach((row) => {
    const start = cursor;
    const years = Number(row.termYears) || 0;
    let end;
    if (years > 0) {
      end = addFeeYears(start, years);
    } else {
      const original = toFeeDay(row.endDate);
      end = original && original.getTime() > start.getTime() ? original : start;
    }
    targets.push({ row, startDate: exports.fmtFeeDay(start), endDate: exports.fmtFeeDay(end) });
    cursor = end;
  });
  return { targets, tailDate: exports.fmtFeeDay(cursor) };
}

// 管理费期限链的链首日期取值与活动收款行读取仅提供事务内版本(见下方“事务内费用链工具”),
// 杜绝“事务外读旧快照→事务内全量覆写”的丢失更新窗口 20261021 审查修复中C(原事务外版本 findFeePeriodAnchor/listActiveFeeRows 下线),

// 安全取多个日期值(可混合 Date/字符串/null)中的最早本地零点 Date；全无效返回 null 20261018 ⑤ 新增,
exports.feeMinDay = function (...values) {
  let earliest = null;
  values.forEach((v) => {
    const d = toFeeDay(v);
    if (d && (!earliest || d.getTime() < earliest.getTime())) {
      earliest = d;
    }
  });
  return earliest;
}

// (已下线)“无锚定下葬不可收款”(hasActiveBurial)与“有收款不可撤下葬”(hasActiveFee)两道成对前置校验及其辅助查询
// 自 20261212 一并拆除:两道校验的成立理由都是“管理费锚定首次下葬”,链首改为销售日期优先后
// 下葬日期退为事实登记,收款与下葬不再互为约束,两个辅助函数已无调用点,留着只会掩盖新口径 20261212 修改,

// 管理期限统一重排例程(⑤/Rule2):anchorDay 为调用方解析出的链首日期——
// 无链首(anchorDay 为空)时 room.endDate 置空,并软删该墓位全部活动收款记录(Rule2 归零即清款);
// 无活动收款记录时仅将 room.endDate 置 anchorDay(keepRoomStartDate 为假时 startDate 同置);
// 有收款记录时以 anchorDay 为链首整链重排 adminfee 起止,并回写 room.endDate=链尾 20261018 ⑤ 新增, 20261018 Rule2 归零软删 adminfee,
// 20261021 拆分:语句构造抽为纯函数(已读出的收款行为入参),事务外/事务内两个入口共用同一套重排口径;
// 20261212 新增 options.keepRoomStartDate:true 时本例程只维护 room.endDate 与 adminfee 起止,完全不写 room.startDate——
// 除“销售新建”与“管理期修改”两个定锚入口传 false 外,其余调用一律传 true;
// 同日再收紧:下葬增/删/改不再调用本例程(既不动 room 起止也不重排 adminfee) 20261212 修改;
// 20261213 链首口径再调整:收款新增/修改/删除的 anchorDay 改为优先取 room.startDate(详见 findFeePeriodAnchorWith),
// 即收款明细顺延起点与墓位管理开始日期保持同源,不再默认拉回销售日期,
function buildFeePeriodStatements(dataBase, idRoom, operator, anchorDay, feeRows, options) {
  const keepRoomStartDate = !!(options && options.keepRoomStartDate);
  if (!anchorDay) {
    return [
      getSoftDeleteByConditionStatement({
        table: dataBase + '.adminfee',
        condition: { sql: 'idRoom = ? AND isDeleted = 0', params: [idRoom] },
        isDeleted: 1,
        operator,
      }),
      keepRoomStartDate
        ? {
          sql: `update ${dataBase}.room set endDate = null where idRoom = ?`,
          params: [idRoom],
        }
        : {
          sql: `update ${dataBase}.room set startDate = null, endDate = null where idRoom = ?`,
          params: [idRoom],
        },
    ];
  }
  const anchorStr = exports.fmtFeeDay(anchorDay);
  if (!feeRows || feeRows.length === 0) {
    return [keepRoomStartDate
      ? {
        sql: `update ${dataBase}.room set endDate = ? where idRoom = ?`,
        params: [anchorStr, idRoom],
      }
      : {
        sql: `update ${dataBase}.room set startDate = ?, endDate = ? where idRoom = ?`,
        params: [anchorStr, anchorStr, idRoom],
      }];
  }
  const { targets, tailDate } = exports.computeFeePeriodCascade(anchorDay, feeRows);
  const statements = [];
  targets.forEach(({ row, startDate: startStr, endDate: endStr }) => {
    if (exports.feeDayStr(row.startDate) !== startStr || exports.feeDayStr(row.endDate) !== endStr) {
      statements.push(getUpdateByIdStatement({
        table: dataBase + '.adminfee',
        idfield: 'idAdminfee',
        idvalue: row.idAdminfee,
        startDate: startStr,
        endDate: endStr,
        operator,
      }));
    }
  });
  statements.push(keepRoomStartDate
    ? {
      sql: `update ${dataBase}.room set endDate = ? where idRoom = ?`,
      params: [tailDate, idRoom],
    }
    : {
      // room.startDate 一律取调用方解析出的链首锚点(仅定锚入口走到本分支:销售新建传本次销售日期、管理期修改传人工新开始日期),
      // 不在写库处二次回落 min(burialDate)——否则会出现“adminfee 链按链首顺延、room.startDate 却写回最早下葬日”的口径分叉 20261212 修改,
      sql: `update ${dataBase}.room set startDate = ?, endDate = ? where idRoom = ?`,
      params: [anchorStr, tailDate, idRoom],
    });
  return statements;
}

// ==================== 事务内费用链工具(审查修复 20261021 中C) ====================
// 背景:各下葬/销售/收款入口先在事务外读链首日期与活动收款行,再在事务内写重排结果;两请求并发时
// 后来者拿旧快照计算并全量覆写 adminfee/room 起止日期,导致丢失更新。以下工具把“读→算→写”收进同一事务,
// 并先以墓位行 FOR UPDATE 串行化同墓位的费用链事务 20261021 新增,

// 事务连接上的参数化查询:mysql2 Promise 连接返回 [rows, fields] 元组,此处统一取 rows 20261021 新增,
exports.queryWith = async function (connection, sql, params) {
  const result = await connection.query(sql, params || []);
  return Array.isArray(result) ? result[0] : result;
}

// 墓位行锁:仅作并发闸门不改数据;同一事务重复获取为无操作 20261021 新增,
exports.lockFeeChainRoot = async function (connection, dataBase, idRoom) {
  const db = assertIdentifier(dataBase, 'database');
  await connection.query(`select idRoom from ${db}.room where idRoom = ? for update`, [idRoom]);
}

// 事务内读取活动收款行并加行锁(阻止并发事务同墓位收款插入/修改) 20261021 新增,
exports.listActiveFeeRowsWith = async function (connection, dataBase, idRoom) {
  const db = assertIdentifier(dataBase, 'database');
  return exports.queryWith(
    connection,
    `select idAdminfee, termYears, startDate, endDate from ${db}.adminfee
      where idRoom = ? and isDeleted = 0 order by createDate asc, idAdminfee asc for update`,
    [idRoom],
  );
}

// 链首二级回落口径之一(20261213 调整:本函数不再是链首首选,仅在 room.startDate 为空时才参与解析):
// 取该墓位活动销售记录的最早一条销售日期 sale.createDate;多条活动销售(异常数据)同样取最早一条;
// 无活动销售记录(未售墓位)返回 null 由调用方继续回落 min(burialDate) 20261212 新增, 20261213 降为二级,
exports.findSaleAnchorWith = async function (connection, dataBase, idRoom) {
  const db = assertIdentifier(dataBase, 'database');
  const rows = await exports.queryWith(
    connection,
    `select createDate from ${db}.sale where idRoom = ? and isDeleted = 0 order by createDate asc limit 1`,
    [idRoom],
  );
  return rows && rows.length > 0 ? toFeeDay(rows[0].createDate) : null;
}

// 链首三级回落口径(20261213 起仅对“room.startDate 与销售日期均为空”的墓位生效):
// 取最早活动下葬日 min(burialDate),无则返回 null 由调用方继续回落兜底值/进归零分支
// (“只认有日期的下葬行”由 min() 天然忽略 null 保证);下葬增删改自 20261212 起不再触碰费用链,
// 原为下葬修改服务的 excludeIdBuried/extraDate 两个入参随之移除 20261212 新增,
exports.findEarliestBurialAnchorWith = async function (connection, dataBase, idRoom) {
  const db = assertIdentifier(dataBase, 'database');
  const rows = await exports.queryWith(
    connection,
    `select min(burialDate) as minBurial from ${db}.buried where idRoom = ? and isDeleted = 0`,
    [idRoom],
  );
  return exports.feeMinDay(rows && rows.length > 0 ? rows[0].minBurial : null);
}

// 事务内取链首日期(统一定义):①优先墓位管理开始日期 room.startDate(由销售新建/管理期修改两个定锚入口写入) 20261213 提到首位,
// ②无则回落该墓位最早活动销售日 sale.createDate ③回落最早活动下葬日 min(burialDate)(未售墓位上的历史下葬数据)
// ④回落调用方提供的兜底日期;均无则返回 null 由调用方兜底 20261021 审查修复中C, 20261212 改为销售日期优先, 20261213 改为 room.startDate 优先,
exports.findFeePeriodAnchorWith = async function (connection, dataBase, idRoom, fallbackDate) {
  const db = assertIdentifier(dataBase, 'database');
  const roomRows = await exports.queryWith(connection, `select startDate from ${db}.room where idRoom = ? limit 1`, [idRoom]);
  const roomStart = roomRows && roomRows.length > 0 ? toFeeDay(roomRows[0].startDate) : null;
  if (roomStart) {
    return roomStart;
  }
  const saleDay = await exports.findSaleAnchorWith(connection, db, idRoom);
  if (saleDay) {
    return saleDay;
  }
  const minBurial = await exports.findEarliestBurialAnchorWith(connection, db, idRoom);
  if (minBurial) {
    return minBurial;
  }
  return toFeeDay(fallbackDate);
}

// 事务内版重排:读→算→写同一连接同一快照;feeRows 为调用方已读出的活动收款行时可省一次查询 20261021 新增,
// options.keepRoomStartDate 透传给 buildFeePeriodStatements(为真时不写 room.startDate) 20261212 新增,
exports.applyFeePeriodRecascadeTx = async function (connection, dataBase, idRoom, operator, anchorDay, feeRows, options) {
  const rows = anchorDay ? (feeRows || (await exports.listActiveFeeRowsWith(connection, dataBase, idRoom))) : null;
  await exports.execWith(connection, buildFeePeriodStatements(dataBase, idRoom, operator, anchorDay, rows, options));
}

// 逐条执行语句集(字符串/{sql,params} 两种形态),供事务内工具与函数型事务项执行 20261021 新增,
// 返回累计真实影响行数(20261021 审查修复二轮 P0-2):函数型事务项原先一律 return undefined,
// 使“事务内自己执行”的写语句在回包里被计成 0 行,现在可把本返回值直接当作项返回值,
exports.execWith = async function (connection, statements) {
  let affectedRows = 0;
  for (const item of statements || []) {
    if (typeof item === 'function') {
      await item(connection);
      continue;
    }
    const result = typeof item === 'string' ? await connection.query(item) : await execStatement(connection, item);
    const packet = Array.isArray(result) ? result[0] : result;
    const count = Number(packet && packet.affectedRows);
    if (Number.isFinite(count)) {
      affectedRows += count;
    }
  }
  return affectedRows;
}

async function execStatement(connection, item) {
  if (item && typeof item.sql === 'string') {
    return connection.query(item.sql, Array.isArray(item.params) ? item.params : []);
  }
  throw new Error('Invalid statement item');
}

// (“下葬变动→管理期限”统一例程 runFeeChainTx 已于 20261212 移除:下葬增删改不再触碰 room 起止与 adminfee 链,
// 墓位下葬态的回置改由调用方在事务内直接统计活动下葬记录数完成,无须再为链首解析代一次 remain/min 查询),
