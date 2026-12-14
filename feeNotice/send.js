// 欠费短信发送(20261213 新增,功能级权限 feeNotice.send)
//
// 逐条重算而不是信任列表:
// 列表是几秒前的快照,点发送时该墓位可能刚续缴、刚迁出、号码刚被改掉。
// 任一条件不满足就跳过并回原因,绝不“按名单一把梭”。
//
// 区域隔离必须在本接口内做:批量发送没有单个 idRoom 可挂 ownership 守卫,
// 因此候选读取与逐条反查都用操作员区域名单收窄(不吃前端传来的 region)。
const express = require('express');
const router = express.Router();

const pool = require('../database');
const public = require('../public');
const feeNotice = require('../lib/feeNotice');
const sms = require('../lib/sms');
const smsConfig = require('../lib/smsConfig');
const smsReportPull = require('../lib/smsReportPull');

module.exports = router;

const { PHONE_PATTERN } = feeNotice;
// 每 50 条为一批串行下发:批内也是逐条 await,只是在这里留一个节奏边界,
// 将来要限速/打点只需改这一处,不必在业务循环里再散落计时逻辑
const CHUNK_SIZE = 50;

function text(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

// 模板变量 {3}:用 2027-01-12 而不是 2027年01月12日,省 1 字,在 67 字/条的边界上很关键
function formatDay(value) {
  const matched = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text(value));
  if (!matched) {
    return text(value).slice(0, 10);
  }
  return `${matched[1]}-${matched[2].padStart(2, '0')}-${matched[3].padStart(2, '0')}`;
}

// 模板变量 {4}:receipt_config.phone 按区域匹配 → 兜底配置页 contactPhone
// (park 表只有 idPark/park/region,没有电话列;receipt_config 恰好有 phone + region,直接复用)
async function resolveContactPhone(dataBase, region, fallback) {
  const key = text(region);
  if (!key) {
    return fallback;
  }
  try {
    const rows = await pool.query(
      `select phone from ${dataBase}.receipt_config where region = ? limit 1`,
      [key],
    );
    const phone = rows && rows.length > 0 ? text(rows[0].phone) : '';
    return phone || fallback;
  } catch (error) {
    // 收据配置缺表/查不到都不该阻断发送,用配置页的兜底号码
    return fallback;
  }
}

// POST /api/feeNotice-send/send { idRooms: [] }
router.post('/send', async (req, res) => {
  const dataBase = req.data.dataBase;
  const operator = text(req.data.userName || req.data.phone).slice(0, 40) || '未知操作员';
  const allowedRegions = Array.isArray(req.operatorRegions) ? req.operatorRegions : [];

  let idRooms;
  try {
    idRooms = feeNotice.assertIdRooms(req.body && req.body.idRooms);
  } catch (error) {
    return public.respondError(res, 400, error.message);
  }
  if (idRooms.length === 0) {
    return public.respondError(res, 400, '请先勾选要提醒的墓位!');
  }

  let conf;
  try {
    conf = await smsConfig.getSmsConfig(dataBase);
  } catch (error) {
    return public.handleQueryError(res, error);
  }
  if (idRooms.length > conf.batchSize) {
    return public.respondError(res, 400, `单次最多发送 ${conf.batchSize} 条,请分批操作!`);
  }
  if (!conf.channelReady) {
    return public.respondError(res, 400, '未配置短信通道,请先到「短信提醒设置」完成配置!');
  }
  if (!smsConfig.isWithinSendWindow(conf)) {
    return public.respondError(res, 400, `当前不在允许发送时段(${conf.sendWindowStart}-${conf.sendWindowEnd}),请稍后再试!`);
  }

  let sentToday = 0;
  try {
    const rows = await pool.query(feeNotice.buildTodayCountSql(dataBase));
    sentToday = Number(rows && rows.length > 0 && rows[0].cnt) || 0;
  } catch (error) {
    return public.handleQueryError(res, error);
  }
  if (sentToday >= conf.dailyMax) {
    return public.respondError(res, 400, `今日发送量已达上限(${conf.dailyMax} 条),请明天再试!`);
  }

  const result = {
    total: idRooms.length,
    accepted: 0,
    rejected: 0,
    uncertain: 0,
    skipped: 0,
    results: [],
  };
  // 通道级故障(余额/权限/模板/签名)一旦出现,后续每一条都只会得到同一个拒绝:
  // 立即停止下发并回明确原因,不让操作员对着剩余几十条反复点
  let brokenReason = '';

  const skip = (idRoom, reason) => {
    result.skipped += 1;
    result.results.push({ idRoom, status: 'skipped', reason });
  };

  for (let start = 0; start < idRooms.length; start += CHUNK_SIZE) {
    const chunk = idRooms.slice(start, start + CHUNK_SIZE);
    for (const idRoom of chunk) {
      if (brokenReason) {
        skip(idRoom, brokenReason);
        continue;
      }
      if (sentToday >= conf.dailyMax) {
        skip(idRoom, `已达当日发送上限(${conf.dailyMax} 条)`);
        continue;
      }

      try {
        const rows = await pool.query(feeNotice.buildRoomForSendSql(dataBase), [idRoom]);
        const room = rows && rows.length > 0 ? rows[0] : null;
        if (!room) {
          skip(idRoom, '墓位已失效');
          continue;
        }
        // 区域隔离:只开 A 区的操作员不能批量给 B 区客户发短信,比越权读数据严重
        if (allowedRegions.length > 0 && !allowedRegions.includes(text(room.region))) {
          skip(idRoom, '无该区域权限');
          continue;
        }
        // 轮次由 room.endDate 反推:只要不在本轮窗口内,就是刚续缴/刚调过期限
        if (Number(room.inBefore30) !== 1 && Number(room.inAfter30) !== 1) {
          skip(idRoom, '已续缴,无需提醒');
          continue;
        }
        const phone = text(room.phone);
        if (!PHONE_PATTERN.test(phone)) {
          skip(idRoom, '无有效手机号');
          continue;
        }

        // 同号频控放在抢台账之前:若先抢到占位再跳过,这一行会停在 sending,
        // 10 分钟后被清成 uncertain,对账时看起来像“发了但不知道结果”
        const phoneRows = await pool.query(feeNotice.buildPhoneTodayCountSql(dataBase), [phone]);
        if (Number(phoneRows && phoneRows.length > 0 && phoneRows[0].cnt) > 0) {
          skip(idRoom, '今日已提醒该号码');
          continue;
        }

        const noticeType = text(room.noticeType) || feeNotice.NOTICE_TYPE.before30;
        // 按轮次校验模板(20261214 调整):只配了「到期前」时逾期行在这里就跳过。
        // 必须放在抢台账之前——先占位再跳会停在 sending,10 分钟后被清成 uncertain,对账时像「发了但不知道结果」
        const templateCode = noticeType === feeNotice.NOTICE_TYPE.after30 ? conf.templateAfter : conf.templateBefore;
        if (!templateCode && !conf.dryRun) {
          skip(idRoom, noticeType === feeNotice.NOTICE_TYPE.after30 ? '未配置到期后提醒模板' : '未配置到期前提醒模板');
          continue;
        }
        const anchorDate = room.endDate;
        const claimParams = [
          idRoom, noticeType, anchorDate, text(room.region), text(room.park), text(room.xyNumber),
          text(room.contactsName), phone, operator,
        ];
        const inserted = await pool.query(feeNotice.buildClaimInsert(dataBase).sql, claimParams);
        let claimed = Number(inserted && inserted.affectedRows) === 1;
        if (!claimed) {
          // 第二步回收:只有 rejected 或超过 10 分钟的僵尸 sending 能被抢回
          const reclaimed = await pool.query(feeNotice.buildClaimUpdate(dataBase).sql, [
            operator, phone, idRoom, noticeType, anchorDate,
          ]);
          claimed = Number(reclaimed && reclaimed.affectedRows) === 1;
        }
        if (!claimed) {
          skip(idRoom, '该轮次已提醒过');
          continue;
        }
        sentToday += 1;

        const idRows = await pool.query(
          `select idNotice from ${dataBase}.fee_notice
            where idRoom = ? and noticeType = ? and anchorDate = ? and isDeleted = 0 limit 1`,
          [idRoom, noticeType, anchorDate],
        );
        const idNotice = idRows && idRows.length > 0 ? idRows[0].idNotice : null;
        if (!idNotice) {
          skip(idRoom, '台账写入异常');
          continue;
        }

        const tel = await resolveContactPhone(dataBase, room.region, conf.contactPhone);
        const submitResult = await sms.submit({
          phone,
          templateCode,
          conf,
          // 模板变量名必须与报备模板逐字一致(park/room/date/tel)
          params: {
            // ${park} 取该墓位自己的园区名(20261214 调整):一个部署下常有多园区(南山/佑福、南山/佑禄),
            // 原先取配置页的固定简称,会让全园短信都自称同一个名字;room.park 为 NOT NULL,
            // 后两级只是防脏数据兜底,不依赖已废弃的 shortName
            park: text(room.park) || text(room.region) || '本园',
            room: `${text(room.region)}${text(room.park)}${text(room.xyNumber)}`,
            date: formatDay(room.endDate),
            tel,
          },
        });

        let submitStatus = 'uncertain';
        if (submitResult.ok) {
          submitStatus = 'accepted';
        } else if (submitResult.rejected) {
          submitStatus = 'rejected';
        }
        // rejected 不可能有回执,直接记 unavailable;uncertain 要留着 pending 等权威回执把它救回来
        let reportStatus = 'pending';
        if (submitResult.ok && !conf.reportReady && !conf.dryRun) {
          reportStatus = 'unavailable';
        } else if (submitStatus === 'rejected') {
          reportStatus = 'unavailable';
        }

        await pool.query(feeNotice.buildSubmitResultSql(dataBase), [
          submitStatus,
          submitResult.ok ? text(submitResult.msgId).slice(0, 64) : null,
          submitResult.ok ? null : text(submitResult.reason).slice(0, 200),
          reportStatus,
          idNotice,
        ]);

        if (submitStatus === 'accepted') {
          result.accepted += 1;
        } else if (submitStatus === 'rejected') {
          result.rejected += 1;
        } else {
          result.uncertain += 1;
        }
        result.results.push({
          idRoom,
          status: submitStatus,
          reason: submitResult.ok ? '' : text(submitResult.reason),
        });

        // 演练模式:5 秒后进程内模拟一条 delivered 回执,证明“台账→回执→页面状态”整条链通
        if (submitResult.ok && submitResult.dryRun && submitResult.msgId) {
          const timer = setTimeout(() => {
            smsReportPull
              .applyReport({ dataBase, msgId: submitResult.msgId, status: 'delivered', code: 'DELIVRD', at: null })
              .catch((error) => console.warn('[feeNotice] 演练回执写入失败:', error.message));
          }, 5000);
          if (timer.unref) {
            timer.unref();
          }
        }

        if (submitResult.channelBroken) {
          brokenReason = '短信通道异常(余额/模板/签名/权限),请先到「短信提醒设置」处理';
        }
      } catch (error) {
        console.error('[feeNotice] 发送失败:', idRoom, error.sqlMessage || error.message);
        skip(idRoom, '发送异常,请稍后重试');
      }
    }
  }

  const message = `已提交 ${result.accepted + result.uncertain} 条,被拒 ${result.rejected} 条,跳过 ${result.skipped} 条`;
  return res.json({ code: 0, message, data: result });
});

