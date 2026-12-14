const express = require('express');
const router = express.Router();
const pool = require('../database');
const public = require('../public');
const rbac = require('../rbac');
module.exports = router;

// 管理期限查询：room 表 endDate 落在时间段内的墓位，支持区域/园区/结束日期时间段过滤与服务端分页 20260915 新增
// 「开始日期为空」开关 20261213 新增：见下方 emptyStartDate 分支
router.get('/list', async (req, res) => {
    // 已迁出的墓位不展示（迁出为终态，与前端卡片列表页规则一致）20260921 新增
    const conditions = [
        'r.isDeleted = 0',
        'r.endDate IS NOT NULL',
        '(r.transferOutStatus IS NULL OR r.transferOutStatus <> \'statusType.transferOutStatusEnum.out\')',
    ];
    const params = [];

    // 「开始日期为空」(待补建)开关：取值 1/true 生效 20261213 新增。
    // 背景：收款链首自 20261213 改为优先取 room.startDate，但历史存量墓位多未走过“销售新建/管理期修改”
    // 两个定锚入口，startDate 为 NULL；本开关用于把这批墓位单独捞出来逐条人工补建。
    // 勾选时同时接管结束日期与销售维度：
    // ① 不要求 endDate 非空也不套用所选日期(否则 endDate 为 NULL 的完全未定锚墓位进不了列表)；
    // ② 只列已销售墓位——未开单与已取消销售的墓位本来就没有管理期(取消销售会把 saleStatus 回置 unsold
    //    并清空 startDate/endDate)，列出来只会干扰人工处理 20261213 补充,
    const emptyStartDate = ['1', 'true'].includes(String(req.query.emptyStartDate || '').trim().toLowerCase());
    if (emptyStartDate) {
        // 按下列名而不是数组下标剔除,避免后续条件重排时默默删错一项,
        const endDateNotNull = conditions.indexOf('r.endDate IS NOT NULL');
        if (endDateNotNull >= 0) {
            conditions.splice(endDateNotNull, 1);
        }
        // 已销售判定沿用系统其余列表页(roomQuery/dashboard)的同一口径:直读 room.saleStatus 列,
        // 该列只由销售/取消销售流程维护(预定流程不得改写),故它即代表“有活动销售记录”,
        conditions.push("r.saleStatus = 'statusType.saleStatusEnum.sold'");
        conditions.push('r.startDate IS NULL');
    }

    // 区域条件由 rbac 统一构造:指定区域走等值;未指定但操作员有区域名单时按名单 IN 收窄,
    // 堵住"省略 region 参数即取到全部区域数据"的越权口子 20261010 硬隔离,
    const regionCond = rbac.buildRegionCondition(req, 'r.region');
    if (regionCond) {
        conditions.push(regionCond.sql);
        params.push(...regionCond.params);
    }

    const park = String(req.query.park || '').trim();
    if (park) {
        conditions.push('r.park = ?');
        params.push(park);
    }

    // 单日期筛选：查询结束日期早于所选日期的墓位 20260915 调整；
    // 勾选「开始日期为空」时不套用(所选日期会把 endDate 为空的完全未定锚墓位全部滤掉) 20261213 修改,
    const endDate = String(req.query.endDate || '').trim();
    if (!emptyStartDate && /^\d{4}-\d{2}-\d{2}/.test(endDate)) {
        conditions.push('r.endDate < ?');
        params.push(endDate.slice(0, 10) + ' 00:00:00');
    }

    // 分页参数：current 从 1 起，pageSize 限制 1-100 防止恶意大页 20260915 新增
    const current = Math.max(parseInt(req.query.current, 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 20, 1), 100);
    const whereSql = conditions.join(' AND ');

    // 联系人电话：room 表无电话列，从墓位联系人表聚合活动记录电话(空格分隔)，与 room.contacts 聚合模式一致 20260915 新增
    const countSql = 'SELECT COUNT(*) AS total FROM ' + req.data.dataBase + '.room r WHERE ' + whereSql;

    try {
        // startDate 一并返回：筛选与列表展示仍按结束日期，但修改弹窗的「原开始日期」需代入墓位当前开始日期 20261212 新增,
        const dataSql = 'SELECT r.idRoom, r.region, r.park, r.xyNumber, r.startDate, r.endDate, r.contacts, ' +
            '(SELECT LEFT(GROUP_CONCAT(c.contactsPhone ORDER BY c.idContacts ASC SEPARATOR \' \'), 200) ' +
            'FROM ' + req.data.dataBase + '.contacts c WHERE c.idRoom = r.idRoom AND c.isDeleted = 0) AS contactsPhone ' +
            'FROM ' + req.data.dataBase + '.room r ' +
            'WHERE ' + whereSql + ' ' +
            'ORDER BY r.endDate DESC, r.idRoom DESC ' +
            'LIMIT ? OFFSET ?';

        // 总数短 TTL 复用并与取数并发发出(审查修复 20261021 二轮 P2-14):同一筛选条件下翻页时总数不会变,
        // 而本页取数每行还要走一次联系人电话聚合子查询,串行两段就是白等一个往返, 20261021 改造,
        const [aggregate, results] = await Promise.all([
            public.queryAggregate(pool.query, { database: req.data.dataBase, sql: countSql, params }),
            pool.query(dataSql, [...params, pageSize, (current - 1) * pageSize]),
        ]);
        // 分页结果：list 当前页数据，total 总记录数供前端滚动加载使用 20260915 新增
        return res.json({ code: 0, data: { list: results, total: aggregate.total } });
    } catch (error) {
        return public.handleQueryError(res, error);
    }
});
