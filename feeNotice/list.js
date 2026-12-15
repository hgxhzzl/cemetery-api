// 欠费短信待发名单(20261213 新增,独立菜单 feeNotice)
// 只读:窗口谓词 + contacts 手机号子查询 + fee_notice 最近一次发送派生列;
// 区域按 rbac.buildRegionCondition 收窄(与其余查询页同口径,不吃前端传来的 region)
const express = require('express');
const router = express.Router();

const pool = require('../database');
const public = require('../public');
const rbac = require('../rbac');
const feeNotice = require('../lib/feeNotice');
const smsConfig = require('../lib/smsConfig');

module.exports = router;

// GET /api/feeNotice-list/list?noticeWindow=before30&keyword=&onlyUnnotified=1&current=1&pageSize=40
router.get('/list', async (req, res) => {
  const dataBase = req.data.dataBase;
  const current = Math.max(1, Math.floor(Number(public.parseNumericParam(req.query.current)) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(public.parseNumericParam(req.query.pageSize)) || 40)));
  // 前端传 1/true 都认,其余一律按关(默认关:已提醒行也列出来并置灰,操作员能确认“上周已经发过”)
  const onlyUnnotified = ['1', 'true', 'yes'].includes(String(req.query.onlyUnnotified || '').toLowerCase());

  // 窗口天数取当前配置(20261214 新增):名单与顶部统计、发送前复核必须同一套天数,
  // 否则会出现“列表里有 60 天内到期的行、发送时被当成已续缴跳过”
  let conf;
  try {
    conf = await smsConfig.getSmsConfig(dataBase);
  } catch (error) {
    return public.handleQueryError(res, error);
  }

  const options = {
    noticeWindow: feeNotice.resolveWindow(req.query.noticeWindow),
    beforeDays: conf.noticeBeforeDays,
    afterDays: conf.noticeAfterDays,
    region: rbac.buildRegionCondition(req, 'r.region'),
    keyword: String(req.query.keyword || '').trim(),
    onlyUnnotified,
  };

  const { countSql, listSql, params } = feeNotice.buildListStatements(dataBase, options, current, pageSize);
  try {
    const [total, rows] = await Promise.all([
      public.queryAggregate(pool.query, { database: dataBase, sql: countSql, params }),
      pool.query(listSql, params),
    ]);
    const now = Date.now();
    const list = (Array.isArray(rows) ? rows : []).map((row) => feeNotice.toRowModel(row, now));
    return res.json({ code: 0, message: '查询成功', data: { list, total: total.total, onlyUnnotified } });
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
