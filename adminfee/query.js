const express = require('express');
const router = express.Router();
const pool = require('../database');
const public = require('../public');
module.exports = router;

// 按墓位查询全部活动管理费收款记录(供墓位业务页「管理期」记录列表),按 idAdminfee DESC,[0] 为最新 20260909 新增,
// 旧独立‘管理费用收款’页下线后(/api/adminfee-save、/api/adminfee-delete 与 /room 列表接口一并摘除),
// 本前缀仅保留墓位详情聚合与墓位业务页取数 20261203 调整,
router.get('/', async (req, res) => {
  const idRoom = public.parseNumericParam(req.query.idRoom);
  if (idRoom === null) {
    return res.status(400).json({ error: 'idRoom参数错误!' });
  }

  const sql = `SELECT * FROM ${req.data.dataBase}.adminfee WHERE isDeleted = 0 AND idRoom = ? ORDER BY idAdminfee DESC`;
  try {
    const results = await pool.query(sql, [idRoom]);
    return public.respondList(res, results);
  } catch (error) {
    return public.handleQueryError(res, error);
  }
});
