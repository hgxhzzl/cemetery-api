const express = require('express');
const router = express.Router();
const pool = require('../database');
const public = require('../public');
module.exports = router;

// 删除墓位业务:业务形态仅软删本业务表记录,不回置墓位销售状态(与墓位销售完全独立) 20260923 新增,
// 预定形态(type=reserve):软删该墓位活动预定记录并回置未预定、清空限期副本(旧独立预定页下线后由本页承接) 20261023 调整,
// 下葬形态(type=buried):软删选中的下葬记录(按 idBuried),仅回置墓位下葬态,不再重排管理期限 20260923 新增, 20261212 收缩,
// 管理费形态(type=adminfee):软删选中的收款记录(按 idAdminfee),删后整链重排起止日期(旧独立收款页下线后由本页承接) 20261203 迁移,
router.post('/', async (req, res) => {
  const idRoom = public.parseNumericParam(public.readParam(req, 'idRoom'));
  if (idRoom === null) {
    return res.status(400).json({ error: 'idRoom参数错误!' });
  }

  // 销售删除与取消销售是同一功能:权限动作统一为 sale.delete,且只挂在取消销售接口;
  // 本接口遇到 type=sale 必须拒绝,否则持该动作的调用者会走下方默认分支误删业务记录 20261023 调整,
  if (public.readParam(req, 'type') === 'sale') {
    return public.respondError(res, 400, '销售删除请使用取消销售接口!');
  }

  // 预定形态(type=reserve):软删活动预定记录,墓位只回置未预定、销售状态不动(逻辑同旧预定删除接口) 20261023 新增,
  if (public.readParam(req, 'type') === 'reserve') {
    return deleteReserveRecord(req, res, idRoom);
  }

  // 下葬形态：删除单条下葬记录（参数与逻辑同下葬页删除接口，代码独立不复用 buried 模块路由）
  if (public.readParam(req, 'type') === 'buried') {
    return deleteBuriedRecord(req, res, idRoom);
  }

  // 联系人形态(type=contacts):按 idContacts 软删选中的联系人记录,同步 room.contacts 聚合(同墓位联系人页,代码独立) 20260924 新增,
  if (public.readParam(req, 'type') === 'contacts') {
    const idContacts = public.parseNumericParam(public.readParam(req, 'idContacts'));
    if (idContacts === null) {
      return res.status(400).json({ error: 'idContacts参数错误!' });
    }
    const json = {
      table: req.data.dataBase + '.contacts',
      idfield: 'idContacts',
      idvalue: idContacts,
      isDeleted: 1,
      operator: req.data.userName,
    };
    const statement = public.getSoftDeleteByIdStatement(json);
    return public.Transaction([statement, public.getRoomContactsSyncSql(req.data.dataBase, idRoom)], res);
  }

  // 管理费形态(type=adminfee):按 idAdminfee 软删选中的收款记录,删后重排管理期限 20261203 迁移,
  if (public.readParam(req, 'type') === 'adminfee') {
    return deleteAdminfeeRecord(req, res, idRoom);
  }

  // 业务形态:软删除该墓位的活动墓位业务记录(idRoom 已校验为纯数字,参数化传递)
  const json = {
    table: req.data.dataBase + '.graveplotbusiness',
    condition: { sql: 'idRoom = ? AND isDeleted = 0', params: [idRoom] },
    isDeleted: 1,
    operator: req.data.userName,
  };
  const sql = public.getSoftDeleteByConditionStatement(json);
  return public.Transaction([sql], res);
});

// 删除管理费收款:软删选中记录(按 idAdminfee),删除后按剩余活动收款记录做期限链式顺延
// (口径同收款新建/修改),room.endDate 取链尾;无剩余记录则按链首/下葬日回退 20261203 迁移,
// 先校验收款记录实际所属墓位与 body idRoom 一致：ownRoomScope 的归属判据是 body.idRoom,
// 不校验 idAdminfee 归属就能拎着他墓位的收款 id 穿过闸门 20261203 新增,
async function deleteAdminfeeRecord(req, res, idRoom) {
  const idAdminfee = public.parseNumericParam(public.readParam(req, 'idAdminfee'));
  if (idAdminfee === null) {
    return res.status(400).json({ error: 'idAdminfee参数错误!' });
  }

  const dataBase = req.data.dataBase;

  // 取该收款记录所属墓位用于归属校验与后续重排(活动收款行的读取与顺延重排仍全部在事务内) 20261021 审查修复中C,
  try {
    const results = await pool.query(
      `select idRoom from ${dataBase}.adminfee where idAdminfee = ? and isDeleted = 0 limit 1`,
      [idAdminfee],
    );
    const ownerIdRoom = results && results.length > 0 ? public.parseNumericParam(results[0].idRoom) : null;
    if (ownerIdRoom !== idRoom) {
      return res.status(400).json({ error: 'idAdminfee参数错误!' });
    }
  } catch (error) {
    return public.handleQueryError(res, error);
  }

  // 软删除选中的收款记录(idAdminfee 已校验为纯数字,拼接安全)
  const statement = public.getSoftDeleteByIdStatement({
    table: dataBase + '.adminfee',
    idfield: 'idAdminfee',
    idvalue: idAdminfee,
    isDeleted: 1,
    operator: req.data.userName,
  });

  const sqlList = [statement];

  // 删后顺延全部收进同一事务:先锁墓位行,再在事务内读剩余活动收款行——软删语句已在本事务内先执行,
  // 读到的行天然排除本次删除项 20261021 审查修复中C,
  // 无剩余记录→回到“无收款”态(链首按统一定义取 20261213 调整:优先 room.startDate,无则 sale.createDate → min(burialDate) →
  // 剩余记录最早开始日期,均无则置空);
  // 有剩余记录→以链首为基准整链重排,只回写 room.endDate=链尾(keepRoomStartDate:20261212 口径——链首与 room.startDate
  // 只由销售新建/管理期修改设定,删一笔收款不得冲掉人工开始日期) 20261018 口径不变, 20261212 改锚,
  sqlList.push(async (conn) => {
    await public.lockFeeChainRoot(conn, dataBase, idRoom);
    const remaining = await public.listActiveFeeRowsWith(conn, dataBase, idRoom);
    const earliestStart = remaining
      .map((row) => public.feeDayStr(row.startDate))
      .filter((s) => s !== '')
      .sort()[0];
    const anchorDay = await public.findFeePeriodAnchorWith(conn, dataBase, idRoom, earliestStart);
    if (!anchorDay && remaining.length > 0) {
      // 无法确定链首(无活动销售、剩余记录均无开始日期且无活动下葬、room.startDate 也为空):退回旧口径,结束日期取剩余记录最大结束日期 20261018 补充,
      await public.execWith(conn, [{
        sql: `update ${dataBase}.room set endDate = coalesce((select max(endDate) from ${dataBase}.adminfee where idRoom = ? and isDeleted = 0), startDate) where idRoom = ?`,
        params: [idRoom, idRoom],
      }]);
      return;
    }
    await public.applyFeePeriodRecascadeTx(conn, dataBase, idRoom, req.data.userName, anchorDay, remaining, { keepRoomStartDate: true });
  });

  return public.Transaction(sqlList, res);
}

// 删除预定记录:软删该墓位活动预定,并把墓位预定状态回置为未预定、清空预定限期副本,事务保证多表一致 20261023 新增,
// 销售状态一律不动:预定登记不动销售状态,取消自然也不动(否则会误把已销售墓位置成未销售),
function deleteReserveRecord(req, res, idRoom) {
  const reserveJson = {
    table: req.data.dataBase + '.reserve',
    condition: { sql: 'idRoom = ? AND isDeleted = 0', params: [idRoom] },
    isDeleted: 1,
    operator: req.data.userName,
  };
  const sqlReserve = public.getSoftDeleteByConditionStatement(reserveJson);

  // 墓位状态回置:只回预定状态,与置已预定互为逆操作 20261011 修正,
  const roomJson = {
    table: req.data.dataBase + '.room',
    operator: req.data.userName,
    idfield: 'idRoom',
    idvalue: idRoom,
    reserveStatus: 'statusType.reserveStatusEnum.unreserved',
  };
  const sqlRoom = public.getUpdateByIdStatement(roomJson);

  // 限期副本随预定一同清空:软删后已无活动预定记录,同步语句自然回 NULL 20261011 新增,
  const sqlReservationSync = public.getRoomReservationExpireSyncSql(req.data.dataBase, idRoom);

  return public.Transaction([sqlReserve, sqlRoom, sqlReservationSync], res);
}

// 删除下葬记录:软删选中记录(按 idBuried);若该墓位已无其他活动下葬记录,则把墓位下葬状态回置为未下葬,
// 事务保证多表一致 20260923 新增;20261212 口径再收紧后不再触碰管理费起止(见下方事务项),
async function deleteBuriedRecord(req, res, idRoom) {
  const idBuried = public.parseNumericParam(public.readParam(req, 'idBuried'));
  if (idBuried === null) {
    return res.status(400).json({ error: 'idBuried参数错误!' });
  }

  // 软删除选中的下葬记录(idBuried 已校验为纯数字,拼接安全)
  const buriedJson = {
    table: req.data.dataBase + '.buried',
    idfield: 'idBuried',
    idvalue: idBuried,
    isDeleted: 1,
    operator: req.data.userName,
  };
  const sqlBuried = public.getSoftDeleteByIdStatement(buriedJson);
  const sqlList = [sqlBuried];

  // 删除后该墓位是否仍有其他活动下葬记录:在事务内统计,不参与链首解析 20261021 调整, 20261212 收缩,

  let oldRow = null;
  try {
    // 先取删除前的联系人/电话,用于定位需同步软删的联系人
    const oldRows = await pool.query(
      `select contacts, contactsphone from ${req.data.dataBase}.buried where idBuried = ? and isDeleted = 0 limit 1`,
      [idBuried],
    );
    oldRow = oldRows && oldRows.length > 0 ? oldRows[0] : null;
  } catch (error) {
    return public.handleQueryError(res, error);
  }

  // 下葬删除只维护墓位下葬态:剩余活动下葬记录为零则回置未完成 20260923 保留;
  // 20261212 口径再收紧:删除下葬不再重写 room.startDate/endDate,也不再重排该墓位 adminfee 起止
  // (原“同下葬页删除”的整链重排随之移除 20261018 新增, 20261212 撤销),
  // 20261021 审查修复中C:计数与回置的读写仍一并收进同一事务(先锁墓位行),
  // 原先事务外读计数、事务内写回在并发删除时会拿旧快照覆写丢更新;计数在软删生效后统计,不把本次被删记录算进去,
  sqlList.push(async (conn) => {
    await public.lockFeeChainRoot(conn, req.data.dataBase, idRoom);
    const remainRows = await public.queryWith(
      conn,
      `select count(*) as cnt from ${req.data.dataBase}.buried where isDeleted = 0 and idRoom = ? and idBuried <> ?`,
      [idRoom, idBuried],
    );
    const remain = remainRows && remainRows.length > 0 ? Number(remainRows[0].cnt) : 0;
    if (remain > 0) {
      // 仍有其他活动下葬记录:下葬态保持已下葬,不写任何语句,
      return 0;
    }
    // 已无其他活动下葬记录:墓位下葬状态回置未完成 20260923 保留,
    return public.execWith(conn, [public.getUpdateByIdStatement({
      table: req.data.dataBase + '.room',
      operator: req.data.userName,
      idfield: 'idRoom',
      idvalue: idRoom,
      intoStatus: 'statusType.intoStatusEnum.incomplet',
    })]);
  });

  // 删除的下葬记录含联系人时,同步软删 contacts 中 同墓位/同名 的活动联系人(电话非空时一并匹配),并同步 room.contacts 聚合
  const oldContacts = oldRow ? oldRow.contacts : null;
  const oldPhone = oldRow ? oldRow.contactsphone : null;
  if (oldContacts !== null && oldContacts !== undefined && String(oldContacts).trim() !== '') {
    const conditionParts = ['idRoom = ?', 'contacts = ?', 'isDeleted = 0'];
    const conditionParams = [idRoom, String(oldContacts).trim()];
    if (oldPhone !== null && oldPhone !== undefined && String(oldPhone).trim() !== '') {
      conditionParts.push('contactsPhone = ?');
      conditionParams.push(String(oldPhone).trim());
    }
    sqlList.push(public.getSoftDeleteByConditionStatement({
      table: req.data.dataBase + '.contacts',
      condition: { sql: conditionParts.join(' AND '), params: conditionParams },
      isDeleted: 1,
      operator: req.data.userName,
    }));
    sqlList.push(public.getRoomContactsSyncSql(req.data.dataBase, idRoom));
  }

  // 安葬者聚合:软删后按剩余活动下葬记录 deceased 空格分隔同步到 room.deceased
  sqlList.push(public.getRoomDeceasedSyncSql(req.data.dataBase, idRoom));

  return public.Transaction(sqlList, res);
}

