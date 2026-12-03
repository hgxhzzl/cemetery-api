const express = require('express');
const router = express.Router();
const pool = require('../database');
const public = require('../public');
const config = require('../config');
module.exports = router;

router.post('/insert', async (req, res) => {

  public.normalizeBodyDates(req.body);
  let json= all(req);
  if (json === null) {
    return res.status(400).json({ error: '房位坐标参数错误!' });
  }
  delete req.body.idRoom;
  let table = req.data.dataBase+".room";
  let region = req.body.region;
  let park = req.body.park;

  // 批量上限(审查修复 20261021 P1-3):排×号的跨度乘积即待建行数由前端任意给定,原写法不设上限,
  // 一次提交数万条语句会打满事务未提交行与内存,超限直接 400 要求分批登记,
  const planCount = (json.yNumTo - json.yNum + 1) * (json.xNumTo - json.xNum + 1);
  if (planCount > config.roomBatch.maxCreate) {
    return res.status(400).json({
      error: `单次新建墓位 ${planCount} 个超过上限 ${config.roomBatch.maxCreate} 个，请缩小范围分批登记!`,
    });
  }

  const summary = { created: 0, skipped: 0 };
  // 已迁出的墓位坐标视为空位，允许新建（迁出后该位置可重新登记墓穴）20260921 新增
  // 审查修复 20261021 P1-3:已有坐标的读取与新建语句的生成一并收进同一事务,并先对本区本园区范围内活动墓位 FOR UPDATE,
  // 原「事务外读快照 + 每个待建坐标线性扫描已有行」在万级存量下批量建位直接卡死,
  // 且两个窗口同时提交同一批坐标会双双通过校验造成重复墓位(现在锁后重读,后一个事务看到前一个的结果),
  const sqlList = [async (connection) => {
    // 批量建位=范围内缺失坐标补建，写库编排与多条修改共用 applyRoomRangeWrite(20261203 收敛),
    // 不再在新建/修改各写一份“锁占用→判缺失→多值 INSERT”
    const { created } = await applyRoomRangeWrite(connection, {
      table,
      region,
      park,
      payload: req.body,
      plan: json,
    });
    summary.created = created;
    // 范围内已存在被跳过的坐标数
    summary.skipped = planCount - created;
    // 返回本事务项自己执行的写入行数(withTransaction 不累计函数型事务项的影响行数)
    return created;
  }];

  try {
    const result = await pool.withTransaction(sqlList);
    return public.respondTransaction(res, result, { data: summary });
  } catch (error) {
    // 库层坐标唯一索引 uk_room_coord 作为并发兜底,命中时转友好 400 而非 500(审查修复 20261021 P1-3),
    if (error && error.code === 'ER_DUP_ENTRY' && /uk_room_coord/.test(String(error.message))) {
      return res.status(400).json({ error: '部分墓位坐标已被并发占用，请刷新墓位列表后重新提交!' });
    }
    return public.handleQueryError(res, error);
  }
});

router.post('/update', async (req, res) => {
  public.normalizeBodyDates(req.body);
  let idRoom = req.body.idRoom
  let modify =req.body.modify
  let json= all(req);
  if (json === null) {
    return res.status(400).json({ error: '房位坐标参数错误!' });
  }

  if (modify==='1'){
    idRoom = public.parseNumericParam(idRoom);
    if (idRoom === null) {
      return res.status(400).json({ error: 'idRoom参数错误!' });
    }

    req.body.idfield ="idRoom";
    req.body.idvalue =idRoom;
    try {
      // 语句构造纳入 try：body 含非法键名时 assertIdentifier 抛错转 500 应答而非悬空请求（审查修复 20261021 ②）
      const statement = public.getUpdateByIdStatement(req.body);
      const results = await pool.query(statement.sql, statement.params);
      return public.respondAffectedRows(res, results);
    } catch (error) {
      return public.handleQueryError(res, error);
    }
  }
  if (modify==='2'){

    const region = req.body.region;
    const park = req.body.park;
    const table = req.body.table;
    const operator = req.body.operator;
    const updatePayload = { ...req.body };
    delete updatePayload.region;
    delete updatePayload.park;
    delete updatePayload.yNum;
    delete updatePayload.xNum;
    delete updatePayload.table;
    delete updatePayload.operator;
    // 多条修改不更新编号，避免范围内墓位被覆写为同一编号 20260831 新增,
    delete updatePayload.xyNumber;
    // 区内编号 serialNo 带唯一索引 uk_room_region_serial，整行回传时它只代表“某一行”的编号，
    // 写给范围内全部行(以及待补建的多行)会共用同一编号直接撞索引，故多条修改不写编号 20261203 新增,
    delete updatePayload.serialNo;
    updatePayload.operator = operator;

    // 多条修改 = 范围内已有墓位更新 + 缺失坐标补建(20261203 新增):修改页不再另设“补建”入口,
    // 排×号范围内的空位按本次提交的字段一并建位，使“先建 1-2 排 1-4 号、再按 1-3 排 1-6 号修改”
    // 一次提交即可同时改写 8 个旧墓位并补齐 10 个新墓位;
    // 跨度乘积仍受批量上限约束(审查修复 20261021 二轮 P1-10):原写法这条 UPDATE 对跨度不作限制,
    // 排/号从 1 填到 99999 相当于一条语句锁住并改写全库活动墓位,
    const spanCount = (json.yNumTo - json.yNum + 1) * (json.xNumTo - json.xNum + 1);
    if (spanCount > config.roomBatch.maxCreate) {
      return res.status(400).json({
        error: `单次修改墓位范围 ${spanCount} 个超过上限 ${config.roomBatch.maxCreate} 个，请缩小范围分批提交!`,
      });
    }

    const summary = { updated: 0, created: 0 };
    // 多条修改=已有记录更新+缺失坐标补建(20261203):写库编排全部复用新建的 applyRoomRangeWrite,
    // 与新建唯一的不同是“先更新已有记录”，故这里只描述更新条件，不再重复写锁占用/补建/多值 INSERT;
    // 事务外读快照再写会让两个窗口对同一空位重复补建，只能等 uk_room_coord 报 500,
    const sqlList = [async (connection) => {
      const { updated, created } = await applyRoomRangeWrite(connection, {
        table,
        region,
        park,
        payload: updatePayload,
        plan: json,
        // 条件与占用判定同源：已删/已迁出的行不再被改
        updateCondition: {
          sql:
            'xNum >= ? and xNum <= ? and yNum >= ? and yNum <= ? and region = ? and park = ?' +
            ' and isDeleted = 0' +
            ` and (transferOutStatus IS NULL OR transferOutStatus <> 'statusType.transferOutStatusEnum.out')`,
          params: [json.xNum, json.xNumTo, json.yNum, json.yNumTo, region, park],
        },
      });
      summary.updated = updated;
      summary.created = created;
      return updated + created;
    }];

    try {
      const result = await pool.withTransaction(sqlList);
      return public.respondTransaction(res, result, { data: summary });
    } catch (error) {
      // 库层坐标唯一索引 uk_room_coord 作为并发兜底,命中时转友好 400 而非 500
      if (error && error.code === 'ER_DUP_ENTRY' && /uk_room_coord/.test(String(error.message))) {
        return public.respondError(res, 400, '部分墓位坐标已被并发占用，请刷新墓位列表后重新提交!');
      }
      return public.handleQueryError(res, error);
    }
  }
  return res.status(400).json({ error: 'modify参数错误!' });
});



function all(req) {
  let xNum = public.parseNumericParam(req.body.xNum);
  let xNumTo = public.parseNumericParam(req.body.xNumTo);
  let yNum = public.parseNumericParam(req.body.yNum);
  let yNumTo = public.parseNumericParam(req.body.yNumTo);

  if (xNum === null || xNumTo === null || yNum === null || yNumTo === null) {
    return null;
  }

  xNum = Number(xNum);
  xNumTo = Number(xNumTo);
  yNum = Number(yNum);
  yNumTo = Number(yNumTo);
  

  if (xNum > xNumTo) {
      let temp = xNumTo;
      xNumTo = xNum;
      xNum = temp;
  }
  if (yNum > yNumTo) {
    let temp = yNumTo;
    yNumTo = yNum;
    yNum = temp;
  }
  req.body.table = req.data.dataBase+".room";
  req.body.operator = req.data.userName;

  // price 可能为空(未填写时前端不传),判空守卫避免对 undefined 调 toString 使 async 路由崩溃 20260910 修复
  if (req.body.price !== undefined && req.body.price !== null && req.body.price !== '') {
    req.body.price = String(req.body.price).replace(/,/g, '');
  } else {
    delete req.body.price;
  }
 

  delete req.body.idRoom;
  delete req.body.yNumTo;
  delete req.body.modify;
  delete req.body.xNumTo;
  let json= {};

  json.xNum=xNum;
  json.xNumTo=xNumTo;
  json.yNum=yNum;
  json.yNumTo=yNumTo;

  return json;

}

/**
 * 排×号范围写入执行器(新建与多条修改共用一份实现 20261203)
 * - 事务内先锁定范围内已有活动墓位坐标(FOR UPDATE):两个窗口不会对同一空位重复建位，
 *   已软删/已迁出的坐标按空位处理，与原批量建位口径一致
 * - 传入 updateCondition 时先把已有记录统一更新(多条修改)；不传则只补建(新建)
 * - 未被占用的坐标按 payload 补建，编号缺省 yNum排xNum号，payload 已填写则沿用(20260831 口径)
 * - 待建行攒成数组后发多值 INSERT，而不是逐行往返(审查修复 20261021 二轮 P1-9)
 * @param {Object} connection 事务连接
 * @param {Object} input
 * @param {string} input.table 目标表(库名.room)
 * @param {string} input.region 区域
 * @param {string} input.park 园区
 * @param {Object} input.payload 写入列模板(新建为 req.body，多条修改为表单更新列)
 * @param {Object} input.plan { xNum, xNumTo, yNum, yNumTo } 已归一为正序的排号范围
 * @param {Object} [input.updateCondition] 已有记录的更新条件 { sql, params }，不传则只补建
 * @returns {Promise<{updated:number, created:number}>} 更新行数与补建行数
 */
async function applyRoomRangeWrite(connection, { table, region, park, payload, plan, updateCondition }) {
  const occupiedRows = await public.queryWith(
    connection,
    `select yNum, xNum from ${table}` +
      ' where isDeleted = 0 and region = ? and park = ?' +
      ' and yNum >= ? and yNum <= ? and xNum >= ? and xNum <= ?' +
      ` and (transferOutStatus IS NULL OR transferOutStatus <> 'statusType.transferOutStatusEnum.out')` +
      ' for update',
    [region, park, plan.yNum, plan.yNumTo, plan.xNum, plan.xNumTo],
  );
  // 坐标集合一次性建为 Set:待建坐标判定从 O(已有行数) 降为 O(1)
  const occupied = new Set((occupiedRows || []).map((item) => `${item.yNum}:${item.xNum}`));
  const matched = occupied.size;

  // 已有记录:一条范围 UPDATE 统一改(仅多条修改需要，新建不传 updateCondition)
  if (updateCondition && matched > 0) {
    await public.execWith(connection, [
      public.getUpdateByConditionStatement({ ...payload, table, condition: updateCondition }),
    ]);
  }

  // 缺失坐标:以 payload 为模板生成待建行
  const pendingRows = [];
  for (let i = plan.yNum; i < plan.yNumTo + 1; i++) {
    for (let j = plan.xNum; j < plan.xNumTo + 1; j++) {
      const coordKey = `${i}:${j}`;
      if (occupied.has(coordKey)) {
        continue;
      }
      occupied.add(coordKey);

      const row = {
        ...payload,
        table,
        region,
        park,
        yNum: i,
        xNum: j,
      };
      if (row.xyNumber === undefined || row.xyNumber === null || row.xyNumber === '') {
        row.xyNumber = `${i}排${j}号`;
      }
      pendingRows.push(row);
    }
  }
  if (pendingRows.length > 0) {
    await public.execWith(connection, public.getMultiRowInsertStatements({ table, payloads: pendingRows }));
  }

  return { updated: updateCondition ? matched : 0, created: pendingRows.length };
}