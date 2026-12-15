// 欠费短信名单纯函数用例(20261213 新增):
// 本模块里真正会出事的只有两处——① 抢台账那两步 SQL(写错就是重复发短信/同一笔被改两次),
// ② 行状态归一(「发过」与「送到了」混成一个状态会让页面把失败当成功)。故这两处必须有独立断言钉住,
// 其余(窗口谓词、脱敏、模板变量)顺带覆盖,避免后续改口径时静默漂移。
const test = require('node:test');
const assert = require('node:assert');
const feeNotice = require('../lib/feeNotice');

test('feeNotice: 手机号脱敏只回前3后4,非法号码一律空串', () => {
  assert.strictEqual(feeNotice.maskPhone('13812341234'), '138****1234');
  assert.strictEqual(feeNotice.maskPhone(' 13812341234 '), '138****1234', '前后空格应被裁掉');
  assert.strictEqual(feeNotice.maskPhone('1381234123'), '', '10 位不是合法手机号');
  assert.strictEqual(feeNotice.maskPhone(''), '');
  assert.strictEqual(feeNotice.maskPhone(null), '');
});

test('feeNotice: 提醒范围缺省/未知一律按到期前30天,只有 after30 与 all 例外', () => {
  assert.strictEqual(feeNotice.resolveWindow(), 'before30');
  assert.strictEqual(feeNotice.resolveWindow('whatever'), 'before30');
  assert.strictEqual(feeNotice.resolveWindow('after30'), 'after30');
  assert.strictEqual(feeNotice.resolveWindow(' all '), 'all');
});

test('feeNotice: 候选名单把窗口谓词、迁出口径与轮次反推都放在库侧', () => {
  const { sql, params } = feeNotice.buildCandidateSql('gm_data_001', { noticeWindow: 'after30' });
  // 已迁出的墓位不再催缴(与 room 状态枚举同源,不另立一套字符串)
  assert.match(sql, /r\.transferOutStatus is null or r\.transferOutStatus <> 'statusType\.transferOutStatusEnum\.out'/);
  // 窗口用 curdate() 比较:应用进程时区与库时区不一致时不会偏移一天
  assert.match(sql, /date\(r\.endDate\) < curdate\(\)/);
  // 轮次必须由服务端按 endDate 反推,不采信前端传值(全部待办模式下前端根本不知道每一行是哪个轮次)
  assert.match(sql, /then 'before30' else 'after30' end\) as noticeType/);
  assert.match(sql, /from gm_data_001\.room r/);
  assert.deepStrictEqual(params, [], '无筛选条件时不应有占位参数');
});

test('feeNotice: 关键词与只发未提醒会各自追加条件与参数', () => {
  const { sql, params } = feeNotice.buildCandidateSql('gm_data_001', { keyword: '福东', onlyUnnotified: true });
  assert.match(sql, /\(r\.region like \? or r\.park like \? or r\.xyNumber like \? or r\.contacts like \?\)/);
  assert.match(sql, /ln\.lastNotice is null/);
  assert.deepStrictEqual(params, ['%福东%', '%福东%', '%福东%', '%福东%']);
});

test('feeNotice: 列表与统计必须共用同一份候选内层(否则统计 5 条、列表 4 条)', () => {
  const list = feeNotice.buildListStatements('gm_data_001', { noticeWindow: 'all' }, 2, 40);
  assert.match(list.countSql, /^select count\(\*\) as total from \(select r\.idRoom/);
  assert.match(list.listSql, /order by r\.endDate asc, r\.idRoom asc/);
  assert.match(list.listSql, /limit 40 offset 40/, '第 2 页应从第 41 条起');
  // 统计刻意丢掉关键词与“只发未提醒”(顶部是当前范围的全貌,不随后台搜索框跳动)
  const summary = feeNotice.buildSummaryStatements('gm_data_001', { keyword: '福东', onlyUnnotified: true });
  assert.doesNotMatch(summary.sql, /ln\.lastNotice is null/);
  assert.deepStrictEqual(summary.params, []);
  assert.match(summary.sql, /as deliveredCount/);
  assert.match(summary.sql, /as withoutPhone/);
});

test('feeNotice: 抢台账第一步只占位不更新(affectedRows 才能区分“我抢到”与“已被占”)', () => {
  const { sql } = feeNotice.buildClaimInsert('gm_data_001');
  assert.match(sql, /insert into gm_data_001\.fee_notice/);
  assert.match(sql, /on duplicate key update idNotice = idNotice/);
  // 一旦写成 modifyDate = now(),重复点击也会命中更新、affectedRows 恒为 2,等于没上锁
  assert.doesNotMatch(sql, /modifyDate\s*=\s*now\(\)/);
});

test('feeNotice: 抢台账第二步只回收被拒或在途超 10 分钟的行', () => {
  const { sql } = feeNotice.buildClaimUpdate('gm_data_001');
  assert.match(sql, /where idRoom = \? and noticeType = \? and anchorDate = \? and isDeleted = 0/);
  assert.match(sql, /submitStatus = 'rejected'/);
  assert.match(sql, /submitStatus = 'sending' and submitDate < date_sub\(now\(\), interval 10 minute\)/);
  // accepted/uncertain 可能已经送达,绝不能出现在可回收条件里
  assert.doesNotMatch(sql, /submitStatus = 'accepted'/);
  assert.doesNotMatch(sql, /submitStatus = 'uncertain'/);
  assert.match(sql, /retryCount = retryCount \+ 1/);
});

test('feeNotice: 回执落库只从 pending 前进,不改提交态', () => {
  const sql = feeNotice.buildApplyReportSql('gm_data_001');
  assert.match(sql, /set reportStatus = \?, reportCode = \?, reportDate = coalesce\(\?, now\(\)\)/);
  // uncertain(超时没拿到回包)也可能已经发出,回执比超时更权威,必须允许落库
  assert.match(sql, /submitStatus in \('accepted', 'uncertain'\)/);
  assert.match(sql, /reportStatus = 'pending'/);
  assert.doesNotMatch(sql, /submitStatus = \?/, '回执不得改写提交态');
});

test('feeNotice: 同号频控与日上限用库侧 curdate(),含在途行', () => {
  assert.match(feeNotice.buildTodayCountSql('gm_data_001'), /submitDate >= curdate\(\)/);
  const phoneSql = feeNotice.buildPhoneTodayCountSql('gm_data_001');
  assert.match(phoneSql, /where phone = \? and isDeleted = 0 and submitDate >= curdate\(\)/);
});

test('feeNotice: 九态归一的判定顺序钉住(发过 ≠ 送到了)', () => {
  const now = Date.parse('2026-12-13T10:00:00');
  assert.deepStrictEqual(feeNotice.deriveNoticeState(null, now), { state: 'none', canSelect: true });
  // 被拒可以立刻重发
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'rejected', reportStatus: 'unavailable' }, now),
    { state: 'rejected', canSelect: true },
  );
  // 在途 10 分钟内不可勾选(避免双击发两条),超过 10 分钟视为进程中断、允许重发
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'sending', reportStatus: 'pending', submitDate: '2026-12-13 09:55:00' }, now),
    { state: 'sending', canSelect: false },
  );
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'sending', reportStatus: 'pending', submitDate: '2026-12-13 09:30:00' }, now),
    { state: 'interrupted', canSelect: true },
  );
  // 已受理但回执未到 = accepted(不能显示“已送达”)
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'accepted', reportStatus: 'pending' }, now),
    { state: 'accepted', canSelect: false },
  );
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'accepted', reportStatus: 'delivered' }, now),
    { state: 'delivered', canSelect: false },
  );
  // 运营商明确失败(UNDELIV/EXPIRED)与“结果未知”是两种结论,后者要人工核实
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'accepted', reportStatus: 'undelivered' }, now),
    { state: 'undelivered', canSelect: false },
  );
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'accepted', reportStatus: 'unknown' }, now),
    { state: 'unknown', canSelect: false },
  );
  // 通道本身不可用(没配回执地址):短信可能已发出,但不给“已送达”的错觉
  assert.deepStrictEqual(
    feeNotice.deriveNoticeState({ submitStatus: 'accepted', reportStatus: 'unavailable' }, now),
    { state: 'unavailable', canSelect: false },
  );
});

test('feeNotice: 列表行模型把号码脱敏、并让服务端决定能否勾选', () => {
  const row = {
    idRoom: '12',
    region: '福东',
    park: '一园',
    xyNumber: 'A-01',
    endDate: '2026-12-20 00:00:00',
    noticeType: 'before30',
    contacts: '张三',
    phone: '13812341234',
    lastNotice: 'before30~|~rejected~|~unavailable~|~isv.MOBILE_NUMBER_ILLEGAL~|~2026-12-12 09:00:00~|~李四',
  };
  const model = feeNotice.toRowModel(row, Date.parse('2026-12-13T10:00:00'));
  assert.strictEqual(model.idRoom, 12, 'idRoom 必须是数值,前端才敢按主键回传');
  assert.strictEqual(model.phone, '138****1234', '明文号码不出后端');
  assert.strictEqual(model.phoneValid, true);
  assert.strictEqual(model.noticeState, 'rejected');
  assert.strictEqual(model.canSelect, true, '被拒的行应可再次勾选');
  assert.strictEqual(model.lastReportCode, 'isv.MOBILE_NUMBER_ILLEGAL', '原始错误码留给排障');
  assert.strictEqual(model.lastNoticeOperator, '李四');

  // 无有效号码的墓位永远不能勾选(否则点了“发送”只会得到一堆“无号码”)
  const noPhone = feeNotice.toRowModel({ ...row, phone: '', lastNotice: '' }, Date.now());
  assert.strictEqual(noPhone.phoneValid, false);
  assert.strictEqual(noPhone.canSelect, false);
  assert.strictEqual(noPhone.noticeState, 'none');
});

test('feeNotice: lastNotice 六段解析容忍空段与脏值', () => {
  assert.strictEqual(feeNotice.parseLastNotice(''), null);
  const parsed = feeNotice.parseLastNotice('before30~|~accepted~|~pending~|~~|~2026-12-12 09:00:00~|~张三');
  assert.strictEqual(parsed.submitStatus, 'accepted');
  assert.strictEqual(parsed.reportCode, '');
  assert.strictEqual(parsed.operator, '张三');
});

test('feeNotice: idRoom 入参去重并把非法值挡在 SQL 之外', () => {
  assert.deepStrictEqual(feeNotice.assertIdRooms([3, '3', 5, 5]), [3, 5]);
  assert.deepStrictEqual(feeNotice.assertIdRooms([]), []);
  // 拼接型注入/非数值一律抛错,而不是静默丢弃(静默丢弃会让“全选发送”少数几条而无人发现)
  assert.throws(() => feeNotice.assertIdRooms(['1 or 1=1']));
});

// 窗口天数从写死 30 改为可配(20261214):这里钉住三件事——默认值不变、自定义生效、
// 名单与发送前复核同源(两处天数不一致会出现“名单能勾、发送时被判已续缴”)
test('feeNotice: 窗口天数可配,默认仍为 30 天', () => {
  const byDefault = feeNotice.buildCandidateSql('gm_data_001', { noticeWindow: 'all' });
  assert.match(byDefault.sql, /date_add\(curdate\(\), interval 30 day\)/);
  assert.match(byDefault.sql, /date_sub\(curdate\(\), interval 30 day\)/);

  const custom = feeNotice.buildCandidateSql('gm_data_001', { noticeWindow: 'all', beforeDays: 60, afterDays: 15 });
  assert.match(custom.sql, /date_add\(curdate\(\), interval 60 day\)/);
  assert.match(custom.sql, /date_sub\(curdate\(\), interval 15 day\)/);

  const send = feeNotice.buildRoomForSendSql('gm_data_001', { beforeDays: 60, afterDays: 15 });
  assert.match(send, /interval 60 day/);
  assert.match(send, /interval 15 day/);
});

test('feeNotice: 天数归一拒绝非整数与越界值(归一后的值会直接拼进 SQL)', () => {
  assert.strictEqual(feeNotice.normalizeNoticeDays('45'), 45);
  assert.strictEqual(feeNotice.normalizeNoticeDays(1), 1);
  assert.strictEqual(feeNotice.normalizeNoticeDays(180), 180);
  assert.strictEqual(feeNotice.normalizeNoticeDays(0), 30);
  assert.strictEqual(feeNotice.normalizeNoticeDays(181), 30);
  assert.strictEqual(feeNotice.normalizeNoticeDays(-5), 30);
  assert.strictEqual(feeNotice.normalizeNoticeDays(''), 30);
  assert.strictEqual(feeNotice.normalizeNoticeDays(null), 30);
  assert.strictEqual(feeNotice.normalizeNoticeDays('1 or 1=1'), 30);
  // 调用方显式给兜底时按兜底走
  assert.strictEqual(feeNotice.normalizeNoticeDays(null, 7), 7);
});
