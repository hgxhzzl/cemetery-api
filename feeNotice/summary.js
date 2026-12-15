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
  try {
    // 配置必须先于统计拿到(20261214 调整):统计内层的窗口天数来自 sms_config,
    // 原先两件事并发,导致统计只能写死 30 天、与名单口径分叉。getSmsConfig 有 30s 进程内缓存,这里不会多打库
    const conf = await smsConfig.getSmsConfig(dataBase);
    const options = {
      noticeWindow: feeNotice.resolveWindow(req.query.noticeWindow),
      beforeDays: conf.noticeBeforeDays,
      afterDays: conf.noticeAfterDays,
      region: rbac.buildRegionCondition(req, 'r.region'),
    };
    const statements = feeNotice.buildSummaryStatements(dataBase, options);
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
        // 窗口天数回给前端(20261214 新增):「到期前 N 天」「逾期 N 天内」的文案与筛选项
        // 必须跟着配置走,否则园方把天数改成 60、页面还写 30
        beforeDays: conf.noticeBeforeDays,
        afterDays: conf.noticeAfterDays,
        // 缺失项供页面直接列出“缺:签名、短信模板”,不让园方对着一个开关猜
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
