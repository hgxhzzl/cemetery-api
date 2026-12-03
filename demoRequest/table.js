// 演示预约表的幂等建表:与 loginState.ensureTable 同口径,启动时确保表存在,
// 存量库不导入 gm_data_000.sql 也能直接收线索(缺表时预约接口会 500)20261130 新建,
const pool = require('../database');

async function ensureTable() {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS gm_data_000.demo_request (' +
      "idDemoRequest int NOT NULL AUTO_INCREMENT COMMENT '预约ID', " +
      "cemeteryName varchar(50) NOT NULL COMMENT '墓园名称', " +
      "contactName varchar(20) NOT NULL COMMENT '联系人姓名', " +
      "phone varchar(11) NOT NULL COMMENT '联系手机号', " +
      "region varchar(50) DEFAULT '' COMMENT '所在地区', " +
      "remark varchar(200) DEFAULT '' COMMENT '需求说明', " +
      "source varchar(20) DEFAULT 'site' COMMENT '线索来源页:site=推广站', " +
      "ip varchar(45) DEFAULT '' COMMENT '提交来源IP(反代未开trust proxy时可能为127.0.0.1,仅作参考)', " +
      "createDate datetime DEFAULT NULL COMMENT '提交时间', " +
      'PRIMARY KEY (idDemoRequest), ' +
      'KEY idx_demo_request_phone (phone, createDate)' +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='推广站演示预约登记表'",
  );
}

module.exports = { ensureTable };
