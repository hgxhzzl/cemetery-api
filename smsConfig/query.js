// 短信配置读取(20261213 新增,菜单 smsConfig):AK Secret 只回掩码,回执地址由后端拼好回传
const express = require('express');
const router = express.Router();

const public = require('../public');
const smsConfig = require('../lib/smsConfig');

module.exports = router;

// GET /api/smsConfig-query/query
router.get('/query', async (req, res) => {
  const dataBase = req.data.dataBase;
  try {
    const conf = await smsConfig.getSmsConfig(dataBase);
    return res.json({
      code: 0,
      message: '查询成功',
      data: {
        enabled: conf.enabled,
        provider: conf.provider,
        accessKeyId: conf.accessKeyId,
        // 密钥永不出后端:页面只拿掩码当 placeholder,输入框永远留空
        secretMask: conf.secretMask,
        secretError: conf.secretError,
        signName: conf.signName,
        shortName: conf.shortName,
        templateBefore: conf.templateBefore,
        templateAfter: conf.templateAfter,
        contactPhone: conf.contactPhone,
        dailyMax: conf.dailyMax,
        unitPrice: conf.unitPrice,
        sendWindowStart: conf.sendWindowStart,
        sendWindowEnd: conf.sendWindowEnd,
        minIntervalHours: conf.minIntervalHours,
        retryMax: conf.retryMax,
        reportToken: conf.reportToken,
        // 园方拿这串去阿里云控制台粘贴,不手拼、不抄错
        reportUrl: smsConfig.buildReportUrl(dataBase, conf.reportToken, req),
        channelReady: conf.channelReady,
        // 按轮次就绪(20261214 新增):两条模板分别就绪,页面据此提示“逾期催缴暂不可用”
        beforeReady: conf.beforeReady,
        afterReady: conf.afterReady,
        reportReady: conf.reportReady,
        dryRun: conf.dryRun,
        missing: conf.missing,
        operator: conf.operator,
        modifyDate: conf.modifyDate,
        // 整机项只读回显,供页面说明“这些由服务端固定”,不提供编辑入口
        endpoint: conf.endpoint,
        reportTimeoutHours: conf.reportTimeoutHours,
      },
    });
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
