// 欠费短信顶部统计与通道状态(20261213 新增,菜单 feeNotice)
// 只读:不改名单。统计按“当前区域名单”收窄(与 list 共用同一份候选 SQL,避免两处谓词漂移)
const express = require('express');
const router = express.Router();

const pool = require('../database');
const public = require('../public');
const rbac = require('../rbac');
const feeNotice = require('../lib/feeNotice');
const smsConfig = require('../lib/smsConfig');

module.exports = router;

const SUMMARY_COLUMNS = [
  'pendingCount',
  'sentCount',
  'deliveredCount',
  'undeliveredCount',
  'rejectedCount',
  'withoutPhone',
  'totalCount',
];

// GET /api/feeNotice-summary/summary?noticeWindow=before30
router.get('/summary', async (req, res) => {
  const dataBase = req.data.dataBase;
  const options = {
    noticeWindow: feeNotice.resolveWindow(req.query.noticeWindow),
    region: rbac.buildRegionCondition(req, 'r.region'),
  };
  try {
    // 通道状态与名单统计并发:前者读平台库单行,后者扫租户库,互不依赖
    const [statements, conf] = await Promise.all([
      Promise.resolve(feeNotice.buildSummaryStatements(dataBase, options)),
      smsConfig.getSmsConfig(dataBase),
    ]);
    const counts = await public.queryAggregate(pool.query, {
      database: dataBase,
      sql: statements.sql,
      params: statements.params,
      columns: SUMMARY_COLUMNS,
    });
    return res.json({
      code: 0,
      message: '查询成功',
      data: {
        ...counts,
        // 未配置通道时 channelReady=false,前端发送按钮置灰并提示“未配置短信通道”,绝不假装可用
        channelReady: conf.channelReady,
        // 按轮次就绪(20261214 新增):到期前/到期后各自独立,只报备了一条模板时
        // 前端可把对应「提醒范围」置灰,而不是让园方勾完一批才在发送结果里看到跳过
        beforeReady: conf.beforeReady,
        afterReady: conf.afterReady,
        reportReady: conf.reportReady,
        dryRun: conf.dryRun,
        // 缺失项供页面直接列出“缺:签名、模板(后 30 天)”,不让园方对着一个开关猜
        missing: conf.missing,
        unitPrice: conf.unitPrice,
        dailyMax: conf.dailyMax,
        sendWindowStart: conf.sendWindowStart,
        sendWindowEnd: conf.sendWindowEnd,
      },
    });
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
