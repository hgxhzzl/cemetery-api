const express = require('express');
const router = express.Router();
const public = require('../public');
module.exports = router;

// 管理期修改：period_change 新增开始日期变更记录，并以新开始日期为链首整链顺延该墓位活动收款记录，同事务保证一致 20260915 新增,
// 20261212 由「只改 room.endDate、不联动收款」改为「改 room.startDate 并联动收款链顺延」：登记维度由结束日期换成开始日期，
// 收款明细的起止必须跟着新起点走，否则明细与墓位期限两处数据长期对不上；顺延复用下葬/收款共用的链重排例程，不另写一套算法,
router.post('/update', async (req, res) => {
  public.normalizeBodyDates(req.body);
  const idRoom = public.parseNumericParam(req.body.idRoom);
  if (idRoom === null) {
    return res.status(400).json({ error: 'idRoom参数错误!' });
  }

  const newStartDate = String(req.body.newStartDate || '').trim();
  if (!newStartDate) {
    return res.status(400).json({ error: 'newStartDate参数错误!' });
  }

  const dataBase = req.data.dataBase;

  // 变更记录：idRoom/新旧开始日期/原因，operator 取当前登录操作人名，modifyDate/createDate 由公共函数自动填充 20260915 新增
  // isDeleted 不再由入参写：新记录默认就是活动行，保留列交由语句构造器统一把守 20261021 审查修复 P0-2,
  const changeBody = {
    table: dataBase + '.period_change',
    idRoom: Number(idRoom),
    oldStartDate: req.body.oldStartDate || null,
    newStartDate,
    operator: req.data.userName,
    reason: String(req.body.reason || '').trim(),
  };
  const changeStatement = public.getInsertStatement(changeBody);

  // 以人工录入的新开始日期为锚，走统一收款链顺延：adminfee 按 createDate 升序逐条重排起止，
  // 并回写 room.startDate=新开始日期、room.endDate=顺延后的链尾日期(结束日期由收款期限派生，不再由本页直写)；
  // 无活动收款记录时例程把 startDate/endDate 同置为新开始日期；
  // 读→算→写全部收进本事务并先锁墓位行，避免与并发的收款/下葬重排互相覆盖(同 20261021 审查修复中C 口径)；
  // 20261212 调整：本页与销售新建是全站仅有的两个“定锚入口”——显式传 keepRoomStartDate:false 才允许重写 room.startDate;
  // 其余链写入(收款增删改、下葬增删改、销售修改/删除)一律 keepRoomStartDate:true,只动 room.endDate,
  // 因此本例录入的人工开始日期不会被后续任何一次业务保存冲掉(旧版“人工值仅生效一次”的已知局限已消除),
  const feeChainStatement = async (conn) => {
    await public.lockFeeChainRoot(conn, dataBase, idRoom);
    await public.applyFeePeriodRecascadeTx(
      conn,
      dataBase,
      idRoom,
      req.data.userName,
      public.feeMinDay(newStartDate),
      null,
      { keepRoomStartDate: false },
    );
  };

  return public.Transaction([changeStatement, feeChainStatement], res);
});
