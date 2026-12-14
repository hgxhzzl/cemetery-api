// 短信回执 Token 重置(20261213 新增,功能级权限 smsConfig.setting)
//
// 重置后旧地址立即失效,必须同步去阿里云控制台换成新地址——故页面要二次确认,
// 本接口只负责换 Token 并回新地址,不改动其余配置。
const express = require('express');
const router = express.Router();

const pool = require('../database');
const public = require('../public');
const smsConfig = require('../lib/smsConfig');
const { generateReportToken } = require('../lib/smsCrypto');

module.exports = router;

// POST /api/smsConfig-resetToken/reset
router.post('/reset', async (req, res) => {
  const dataBase = req.data.dataBase;
  const operator = String(req.data.userName || req.data.phone || '').trim().slice(0, 40);
  const reportToken = generateReportToken();

  try {
    await smsConfig.ensureTable();
    // 单行表 upsert:没有行时先落一行(其余列取默认值),有行时只换 Token
    const result = await pool.query(
      `insert into ${smsConfig.PLATFORM_DATABASE}.sms_config
          (idConfig, enabled, provider, reportToken, operator, createDate, modifyDate)
        values (1, 0, 'aliyun', ?, ?, now(), now())
        on duplicate key update
          reportToken = values(reportToken),
          operator = values(operator),
          modifyDate = now()`,
      [reportToken, operator],
    );
    // 旧 Token 必须立刻失效(进程内缓存里还留着上一串)
    smsConfig.invalidate(dataBase);
    return res.json(
      public.buildSuccessBody(Number(result && result.affectedRows) || 1, {
        message: '回执 Token 已重置,请到短信服务商控制台更新回执地址',
        data: {
          reportToken,
          reportUrl: smsConfig.buildReportUrl(dataBase, reportToken, req),
        },
      }),
    );
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
