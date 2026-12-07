// 预定到期自动清理单测:mock 连接池注入,断言三条写语句的形状/谓词/参数与分批、多库、排程口径 20261207 新增,
const test = require('node:test');
const assert = require('node:assert');
const database = require('../database');
const config = require('../config');
const reserveExpire = require('../lib/reserveExpire');

// mock 连接池:记录全部 SQL 调用,SELECT 按 routes 子串路由返回预设行(未命中返回空行集) 20261207 新增,
function createMockPool(routes = []) {
  const calls = [];
  const resolveRows = (sql) => {
    const hit = routes.find(([pattern]) => String(sql).includes(pattern));
    return hit ? hit[1] : [];
  };
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return [resolveRows(sql)];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async query(sql, params) {
          calls.push({ sql, params });
          return [resolveRows(sql)];
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
    async end() {},
  };
}

// 取 SET 子句里某列绑定的实参(withTransaction 已把 $N 归一为 ?,参数与赋值项按出现顺序一一对应),
function findParam(call, field) {
  const assignments = call.sql.split(' set ')[1].split(' where ')[0].split(',');
  const index = assignments.findIndex((item) => item.trim().startsWith(`${field} =`));
  return index < 0 ? undefined : call.params[index];
}

test.afterEach(() => {
  reserveExpire.resetForTesting();
  database.resetPoolForTesting();
});

test('expireOverdueReserves: 过期预定按「取消预定」同口径落三条语句并留痕操作人', async () => {
  const mockPool = createMockPool([
    ['from gm_data_001.reserve res', [{ idRoom: 1000001, adminCreated: 0 }, { idRoom: 1000002, adminCreated: 0 }]],
  ]);
  database.setPoolForTesting(mockPool);

  const summary = await reserveExpire.expireOverdueReserves('gm_data_001');
  assert.strictEqual(summary.rooms, 2, '应按墓位统计待清理量');
  assert.strictEqual(summary.extended, 0, '本用例无管理员登记的行');
  assert.strictEqual(summary.chunks, 1, '两个墓位应落在同一批事务内');

  // 0. 读取带身份反查:操作员只存全局 gm_data_000.operator,靠「姓名 + 所属库 + isAccount=1」判定是否管理员登记,
  const readCall = mockPool.calls[0];
  assert.ok(readCall.sql.includes('left join gm_data_000.operator op'), '读取应联结全局操作员表反查身份');
  assert.ok(readCall.sql.includes("op.dataBaseName = 'gm_data_001'") && readCall.sql.includes('op.isAccount = 1'),
    '身份反查应限定本库的管理员账号');

  // 1. 预定软删:写保留列必须显式出现,且谓词内再判一次过期(读→写窗口内被续期的行不该被删),
  const softDelete = mockPool.calls.find((call) => /update gm_data_001\.reserve set/.test(call.sql));
  assert.ok(softDelete, '应发出预定软删语句');
  const setClause = softDelete.sql.split(' set ')[1].split(' where ')[0];
  assert.ok(/\bisDeleted = \?/.test(setClause), '软删语句应显式写 isDeleted 列');
  assert.ok(/\boperator = \?/.test(setClause), '软删语句应留痕操作人');
  assert.ok(/\bmodifyDate = \?/.test(setClause), '软删语句应刷新修改时间');
  assert.ok(softDelete.sql.includes('reservationExpireDate < CURDATE()'), '谓词必须带过期判据(限期当天仍算有效)');
  assert.ok(softDelete.sql.includes('reservationExpireDate is not null'), '限期为空的预定不得被清理');
  assert.strictEqual(findParam(softDelete, 'isDeleted'), 1);
  assert.ok(softDelete.params.includes('系统自动清理'), '操作人默认标记应可与人工作废区分');
  assert.ok(softDelete.sql.includes('idRoom in (1000001,1000002)'), '应按墓位集合批量下发');
  // 软删谓词本身也要再排一次管理员行(不能只靠事务外的读取结果),否则读→写窗口内被改成管理员登记的行会被误删,
  assert.ok(softDelete.sql.includes('not exists (select 1 from gm_data_000.operator op'), '软删谓词应带管理员豁免再判定');

  // 2. 墓位回置:只回预定状态,且带「该墓位已无活动预定」兜底;销售状态一律不得被本任务改写,
  const roomUpdate = mockPool.calls.find((call) => /update gm_data_001\.room set/.test(call.sql));
  assert.ok(roomUpdate, '应发出墓位预定态回置语句');
  assert.ok(roomUpdate.sql.includes('reserveStatus = ?'), '应回置 reserveStatus');
  assert.strictEqual(findParam(roomUpdate, 'reserveStatus'), 'statusType.reserveStatusEnum.unreserved');
  assert.ok(roomUpdate.sql.includes('not exists'), '回置须带“已无活动预定”兜底,避免打掉刚续期的预定态');
  assert.ok(!roomUpdate.sql.includes('saleStatus'), '不得越权写销售状态列');
  assert.ok(!roomUpdate.params.some((item) => String(item).includes('saleStatusEnum')), '不得写销售状态枚举值');

  // 3. 限期副本:复用墓位聚合同步模板(批量版),不手写常量,
  const expireSync = mockPool.calls.find((call) => call.sql.includes('set r.reservationExpireDate ='));
  assert.ok(expireSync, '应同步清空墓位预定限期副本');
  assert.ok(expireSync.sql.includes('r.idRoom in ('), '应按墓位集合批量同步');
  assert.ok(expireSync.sql.includes('select max(res.reservationExpireDate)'), '应复用聚合模板由子查询回 NULL');
});

test('expireOverdueReserves: 管理员创建的过期预定不删,改为限期顺延到当天明天(reserve + room 两张表)', async () => {
  const mockPool = createMockPool([
    ['from gm_data_001.reserve res', [
      { idRoom: 1000001, adminCreated: 1 },
      { idRoom: 1000002, adminCreated: 0 },
      { idRoom: 1000003, adminCreated: 1 },
    ]],
  ]);
  database.setPoolForTesting(mockPool);

  const summary = await reserveExpire.expireOverdueReserves('gm_data_001');
  assert.strictEqual(summary.rooms, 1, '只应清理普通操作员登记的那一穴');
  assert.strictEqual(summary.extended, 2, '管理员登记的穴应计数备查');
  assert.strictEqual(summary.chunks, 1, '清理走一批事务');
  assert.strictEqual(summary.extendChunks, 1, '顺延另走一批事务');

  // 1. 清理分支不得波及管理员登记的穴,
  const softDelete = mockPool.calls.find((call) => /update gm_data_001\.reserve set isDeleted/.test(call.sql));
  assert.ok(softDelete, '仍应发出一次软删语句');
  assert.ok(softDelete.sql.includes('idRoom in (1000002)'), '待清理集合应只含非管理员行');
  assert.ok(!softDelete.sql.includes('1000001') && !softDelete.sql.includes('1000003'), '管理员登记的墓位不得进入清理语句');
  // 软删谓词本身也要再排一次管理员行(不能只靠事务外的读取结果),否则读→写窗口内刚被管理员接手的行仍会被误删,
  assert.ok(/not exists \(select 1 from gm_data_000\.operator op where op\.name = reserve\.operator/.test(softDelete.sql),
    '软删谓词应按 reserve.operator 反查管理员身份');
  assert.ok(softDelete.sql.includes('op.isAccount = 1'), '管理员判定只认 isAccount=1 这一口径');

  // 2. 顺延分支:新限期是库侧 curdate()+1 的固定值(与 CURDATE() 判据同一个时钟),且只针对管理员登记的穴,
  const extend = mockPool.calls.find((call) => /date_add\(curdate\(\), interval 1 day\)/.test(call.sql));
  assert.ok(extend, '应下发一条限期顺延语句');
  // 钉住不得退回 date_add(reservationExpireDate, interval 1 day) 的累加写法:累加下早已逾期的行追不上今天,
  // 永远不计入首页有效预定且上线时的存量会永久顶着陈旧日期,
  assert.ok(!extend.sql.includes('date_add(reservationExpireDate'), '顺延必须写固定值而不是在原值上累加');
  assert.ok(extend.sql.includes('idRoom in (1000001,1000003)'), '顺延应覆盖全部管理员登记的穴');
  assert.ok(/exists \(select 1 from gm_data_000\.operator op/.test(extend.sql)
    && !extend.sql.includes('not exists (select 1 from gm_data_000.operator'), '顺延谓词应只命中管理员行');
  assert.ok(extend.sql.includes('reservationExpireDate < CURDATE()'), '顺延同样只动已过限期的行');
  // 以下两条只看 SET 段:谓词里的 isDeleted = 0 是「只动活动预定」的必要条件,不是写保留列,
  // 而 SET 里写 operator 会把登记人姓名冲掉(身份判定的依据),第二天这行就不再被认成管理员登记,
  const extendSet = extend.sql.slice(extend.sql.indexOf(' set ') + 5, extend.sql.indexOf(' where '));
  assert.ok(!extendSet.includes('operator ='), '顺延的 SET 不得写 operator 留痕(会抹掉管理员身份判定依据)');
  assert.ok(!extendSet.includes('isDeleted'), '顺延的 SET 不得碰软删标记');
  assert.strictEqual(extend.params.length, 1, '只绑一个 modifyDate 值');

  // 3. room 侧靠同一个聚合同步模板拿到新副本,不得手写日期,也不得回置预定态(只筛副本模板,不筛预定态回置那条),
  const sync = mockPool.calls.filter((call) => /update gm_data_001\.room r set/.test(call.sql));
  assert.strictEqual(sync.length, 2, '清理与顺延各一次副本同步(副本由 reserve 聚合反推)');
  const extendSync = sync[1];
  assert.ok(extendSync.sql.includes('select max(res.reservationExpireDate)'), '墓位副本应复用聚合模板');
  assert.ok(!extendSync.sql.includes('reserveStatus'), '管理员穴要保持已预定态,不得回置');
  assert.ok(extendSync.sql.includes('idRoom in (1000001,1000003)'), '副本同步应只针对顺延的穴');
});

test('expireOverdueReserves: 无过期记录时不下发任何写语句(每日空跑)', async () => {
  const mockPool = createMockPool([]);
  database.setPoolForTesting(mockPool);

  const summary = await reserveExpire.expireOverdueReserves('gm_data_001');
  assert.strictEqual(summary.rooms, 0);
  assert.strictEqual(summary.chunks, 0);
  assert.strictEqual(mockPool.calls.length, 1, '只应有一次读取,不得空发更新');
  assert.ok(mockPool.calls[0].sql.startsWith('select res.idRoom,'), '首条应为过期预定读取');
});

test('expireOverdueReserves: 重复执行幂等(第二次读不到过期记录即无写入)', async () => {
  let expired = [{ idRoom: 1000001, adminCreated: 0 }];
  const mockPool = createMockPool([['from gm_data_001.reserve res', []]]);
  mockPool.getConnection = async () => ({
    async beginTransaction() {},
    async query(sql, params) {
      mockPool.calls.push({ sql, params });
      return [expired];
    },
    async commit() {},
    async rollback() {},
    release() {},
  });
  mockPool.query = async (sql, params) => {
    mockPool.calls.push({ sql, params });
    return [sql.includes('from gm_data_001.reserve res') ? expired : []];
  };
  database.setPoolForTesting(mockPool);

  const first = await reserveExpire.expireOverdueReserves('gm_data_001');
  assert.strictEqual(first.rooms, 1);
  // 首轮已把该墓位的活动预定软删,次轮读取自然拿不到过期行 → 零写入(定时任务天天跑不会重复累积),
  expired = [];
  const second = await reserveExpire.expireOverdueReserves('gm_data_001');
  assert.strictEqual(second.rooms, 0);
  // 写语句计数用 `^update gm_data_001\.` 而不是 `... room set`:限期副本模板带表别名(room r set),
  // 早先的正则会把第三条漏数(计成 2 条),而该语句恰恰是最容易在重构中被丢掉的一条,
  assert.strictEqual(
    mockPool.calls.filter((call) => /^update gm_data_001\./.test(call.sql)).length, 3,
    '两轮合计只应有首轮那三条语句',
  );
});

test('expireOverdueReserves: 超过 batchSize 时分批提交,单事务不积压过多行', async () => {
  const rooms = [];
  for (let index = 0; index < 450; index += 1) {
    rooms.push({ idRoom: 1000000 + index, adminCreated: 0 });
  }
  const mockPool = createMockPool([['from gm_data_001.reserve res', rooms]]);
  let transactions = 0;
  const originGetConnection = mockPool.getConnection;
  mockPool.getConnection = async () => {
    transactions += 1;
    return originGetConnection();
  };
  database.setPoolForTesting(mockPool);

  const summary = await reserveExpire.expireOverdueReserves('gm_data_001', { batchSize: 200 });
  assert.strictEqual(summary.rooms, 450);
  assert.strictEqual(summary.chunks, 3, '450 个墓位按 200 一批应为 3 批');
  assert.strictEqual(transactions, 3, '应开 3 个事务');

  const deletes = mockPool.calls.filter((call) => /update gm_data_001\.reserve set/.test(call.sql));
  assert.strictEqual(deletes.length, 3);
  const firstBatch = deletes[0].sql.match(/idRoom in \(([^)]*)\)/)[1].split(',');
  assert.strictEqual(firstBatch.length, 200, '首批应打满 batchSize');
});

test('runExpireSweep: 逐库清理,单库异常(含非法库名)只告警不中断其余库', async () => {
  const mockPool = createMockPool([
    ['from gm_data_001.reserve res', [{ idRoom: 1000001, adminCreated: 0 }]],
    ['from gm_data_002.reserve res', []],
  ]);
  database.setPoolForTesting(mockPool);

  const results = await reserveExpire.runExpireSweep(['gm_data_001', 'gm_data_002', 'bad name;drop']);
  assert.strictEqual(results.length, 2, '非法库名应被跳过而不是带病拼进 SQL');
  assert.deepStrictEqual(results.map((item) => item.dataBase), ['gm_data_001', 'gm_data_002']);
  assert.strictEqual(results[0].rooms, 1);
  assert.strictEqual(results[1].rooms, 0);
  assert.ok(!mockPool.calls.some((call) => call.sql.includes('bad name')), '非法库名不得出现在任何语句里');
});

test('parseDailyAt: 非法配置逐级回落,不会排出 NaN 延迟', () => {
  assert.deepStrictEqual(reserveExpire.parseDailyAt('06:30', '00:10'), { hour: 6, minute: 30 });
  assert.deepStrictEqual(reserveExpire.parseDailyAt('25:00', '08:05'), { hour: 8, minute: 5 });
  assert.deepStrictEqual(reserveExpire.parseDailyAt('8:5', null), { hour: 8, minute: 5 });
  // 两级都非法时必须落到内置默认,旧写法在这里会无限递归(配置写错即栈溢出),
  assert.deepStrictEqual(reserveExpire.parseDailyAt('乱填', '也乱'), { hour: 0, minute: 10 });
  assert.deepStrictEqual(reserveExpire.parseDailyAt(undefined, undefined), { hour: 0, minute: 10 });
});

test('computeNextRunMs: 未到点排今天,已过点顺延明天', () => {
  const morning = new Date(2026, 11, 7, 0, 5, 0);
  assert.strictEqual(reserveExpire.computeNextRunMs(morning, '00:10'), 5 * 60 * 1000);
  const afternoon = new Date(2026, 11, 7, 13, 0, 0);
  assert.strictEqual(reserveExpire.computeNextRunMs(afternoon, '00:10'), 11 * 60 * 60 * 1000 + 10 * 60 * 1000);
  // 恰好落在执行点上视为本点已过(<= 判定),顺延一天,避免同一分钟内连跑两次,
  const exact = new Date(2026, 11, 7, 0, 10, 0);
  assert.strictEqual(reserveExpire.computeNextRunMs(exact, '00:10'), 24 * 60 * 60 * 1000);
});

test('startAutoExpire: 缺库名单回调直接抛错,关闭开关时不挂定时器', () => {
  assert.throws(() => reserveExpire.startAutoExpire({}), /listDatabases/);

  const origin = config.reserveExpire.enabled;
  config.reserveExpire.enabled = false;
  try {
    assert.strictEqual(reserveExpire.startAutoExpire({ listDatabases: () => [] }), null, '关闭后不应返回定时器');
  } finally {
    config.reserveExpire.enabled = origin;
  }

  // 正常挂载:两个定时器均 unref,不阻止测试进程退出;resetForTesting(afterEach)负责摘除,
  const timer = reserveExpire.startAutoExpire({ listDatabases: () => ['gm_data_001'] });
  assert.ok(timer, '应排上每日定时器');
  assert.strictEqual(reserveExpire.startAutoExpire({ listDatabases: () => [] }), timer, '重复调用应幂等');
});
