/*
 Navicat Premium Data Transfer

 Source Server         : mysql
 Source Server Type    : MySQL
 Source Server Version : 80200
 Source Host           : your-mysql-host:3306
 Source Schema         : gm_data_000

 Target Server Type    : MySQL
 Target Server Version : 80200
 File Encoding         : 65001

 Date: 16/09/2026 12:51:01
*/

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
CREATE DATABASE IF NOT EXISTS `gm_data_000` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE `gm_data_000`;


-- ----------------------------
-- Table structure for account
-- ----------------------------
DROP TABLE IF EXISTS `account`;
CREATE TABLE `account` (
  `idAccount` bigint(20) unsigned NOT NULL AUTO_INCREMENT COMMENT '账户ID',
  `account` varchar(80) NOT NULL DEFAULT '' COMMENT '单位名称',
  `head` varchar(40) NOT NULL DEFAULT '' COMMENT '负责人名',
  `phone` varchar(40) NOT NULL DEFAULT '' COMMENT '账户电话',
  `password` varchar(100) NOT NULL DEFAULT '' COMMENT '账户密码(bcrypt哈希60字符) 20260916加宽',
  `enterpriseType` varchar(80) DEFAULT '' COMMENT '企业类型',
  `useStatus` varchar(80) DEFAULT '' COMMENT '使用状态',
  `startDate` datetime NOT NULL COMMENT '开始日期',
  `endDate` datetime NOT NULL COMMENT '结束日期',
  `address` varchar(200) DEFAULT '' COMMENT '单位地址',
  `dataBaseName` varchar(20) NOT NULL DEFAULT '' COMMENT '数据库名',
  `operator` varchar(40) NOT NULL DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime NOT NULL COMMENT '修改日期',
  `createDate` datetime NOT NULL COMMENT '创建日期',
  `isDeleted` smallint(1) unsigned zerofill NOT NULL DEFAULT '0' COMMENT '是否删除',
  `uuid` varchar(200) DEFAULT '',
  PRIMARY KEY (`idAccount`) USING BTREE,
  KEY `pk_id_gm_accout` (`idAccount`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of account
-- ----------------------------
INSERT INTO `account` VALUES (1000, '示例单位', '示例负责人', '13766891959', '$2a$10$JHmbFPcx68e.PJJFnkk7CeKDKR5ot7wlpyUpk0dy.DBTrTFNDs27e', 'statusType.enterpriseTypeEnum.privately', 'statusType.useStatusEnum.use', '2023-12-27 00:00:00', '2033-12-27 00:00:00', '示例地址', 'gm_data_000', '示例负责人', '2026-08-27 13:03:47', '2023-12-27 00:00:00', 0, '');

-- ----------------------------
-- Table structure for account_power
-- ----------------------------
DROP TABLE IF EXISTS `account_power`;
CREATE TABLE `account_power` (
  `idMenu` varchar(80) NOT NULL COMMENT '菜单ID',
  `useMenu` smallint(6) DEFAULT '0' COMMENT '使用',
  `operateCreate` smallint(6) DEFAULT '0' COMMENT '新建',
  `operateModify` smallint(6) DEFAULT '0' COMMENT '修改',
  `operateDelete` smallint(6) DEFAULT '0' COMMENT '删除',
  `operateExamine` smallint(6) DEFAULT '0' COMMENT '核对',
  `operateFinish` smallint(6) DEFAULT '0' COMMENT '完成',
  `operatePower` smallint(6) DEFAULT '0' COMMENT '权限',
  `menuName` varchar(100) DEFAULT '' COMMENT '名称',
  `dataBaseName` varchar(20) NOT NULL DEFAULT '' COMMENT '数据库名',
  `level` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '级别',
  `account` varchar(80) NOT NULL DEFAULT '' COMMENT '单位名称',
  `menuDescribe` varchar(200) DEFAULT NULL COMMENT '菜单描述',
  PRIMARY KEY (`idMenu`,`dataBaseName`) USING BTREE,
  KEY `pk_id_gm_accout` (`idMenu`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of account_power
-- ----------------------------
INSERT INTO `account_power` VALUES ('101100', 1, 0, 0, 0, 0, 0, 0, 'menu.user', 'gm_data_000', 1, '', 'menu.userDescribe');
INSERT INTO `account_power` VALUES ('101101', 1, 1, 1, 1, 0, 0, 0, 'menu.account', 'gm_data_000', 2, '', 'menu.accountDescribe');
INSERT INTO `account_power` VALUES ('101102', 1, 1, 1, 1, 0, 0, 0, 'menu.contract', 'gm_data_000', 2, '', 'menu.contractDescribe');
INSERT INTO `account_power` VALUES ('102100', 1, 0, 0, 0, 0, 0, 0, 'menu.set', 'gm_data_000', 1, '', 'menu.setDescribe');
INSERT INTO `account_power` VALUES ('102102', 1, 0, 0, 0, 0, 0, 0, 'menu.tagInfo', 'gm_data_000', 2, '', 'menu.tagInfoDescribe');
INSERT INTO `account_power` VALUES ('102103', 1, 0, 0, 0, 0, 0, 0, 'menu.park', 'gm_data_000', 2, '', 'menu.parkDescribe');
INSERT INTO `account_power` VALUES ('102104', 1, 1, 1, 1, 0, 0, 1, 'menu.operator', 'gm_data_000', 2, '', 'menu.operatorDescribe');
INSERT INTO `account_power` VALUES ('102105', 1, 0, 0, 0, 0, 0, 0, 'menu.receiptConfig', 'gm_data_000', 2, '', 'menu.receiptConfigDescribe');
INSERT INTO `account_power` VALUES ('102106', 1, 0, 0, 0, 0, 0, 0, 'menu.cardColor', 'gm_data_000', 2, '', 'menu.cardColorDescribe');
-- 102107 短信提醒设置 20261215 由查询统计(105100)迁入基础设置(102100):菜单 id 105109 -> 102107
-- (菜单树与账户权限页都按 id 升序渲染,只改 parent_id 会仍排在旧组末尾),授权位保持原值(仅 useMenu)
INSERT INTO `account_power` VALUES ('102107', 1, 0, 0, 0, 0, 0, 0, 'menu.smsConfig', 'gm_data_000', 2, '', 'menu.smsConfigDescribe');
INSERT INTO `account_power` VALUES ('103100', 1, 0, 0, 0, 0, 0, 0, 'menu.operate', 'gm_data_000', 1, '', 'menu.operateDescribe');
INSERT INTO `account_power` VALUES ('103101', 1, 1, 1, 1, 0, 0, 0, 'menu.gravePlotBusiness', 'gm_data_000', 2, '', 'menu.gravePlotBusinessDescribe');
INSERT INTO `account_power` VALUES ('103107', 1, 1, 1, 0, 0, 0, 0, 'menu.room', 'gm_data_000', 2, '', 'menu.roomDescribe');
INSERT INTO `account_power` VALUES ('103106', 1, 1, 1, 1, 0, 0, 0, 'menu.transferOut', 'gm_data_000', 2, '', 'menu.transferOutDescribe');
-- 104100 收费管理 权限行已随该一级菜单下线删除(账户权限页不再出现这一行),不要把本行加回
INSERT INTO `account_power` VALUES ('105100', 1, 0, 0, 0, 0, 0, 0, 'menu.query', 'gm_data_000', 1, '', 'menu.queryDescribe');
INSERT INTO `account_power` VALUES ('105101', 1, 0, 0, 0, 0, 0, 0, 'menu.saleQuery', 'gm_data_000', 2, '', 'menu.saleQueryDescribe');
INSERT INTO `account_power` VALUES ('105102', 1, 0, 0, 0, 0, 0, 0, 'menu.buriedQuery', 'gm_data_000', 2, '', 'menu.buriedQueryDescribe');
INSERT INTO `account_power` VALUES ('105103', 1, 0, 0, 0, 0, 0, 0, 'menu.adminfeeQuery', 'gm_data_000', 2, '', 'menu.adminfeeQueryDescribe');
INSERT INTO `account_power` VALUES ('105104', 1, 0, 0, 0, 0, 0, 0, 'menu.contactsQuery', 'gm_data_000', 2, '', 'menu.contactsQueryDescribe');
INSERT INTO `account_power` VALUES ('105105', 1, 1, 1, 1, 0, 0, 0, 'menu.transferOutQuery', 'gm_data_000', 2, '', 'menu.transferOutQueryDescribe');
-- 管理期限维护 20261204 由墓区业务(103100)迁入查询统计(105100):菜单 id 103109 -> 105107(菜单树/权限页按 id 升序渲染,排在本组末尾;
-- 取 105107 而非 105106:存量库的 105106 已被「墓位迁出查询」占用,105107 在种子与存量库两边都空闲),权限行随之改 idMenu,其余授权位保持原值(仅 useMenu/修改)
INSERT INTO `account_power` VALUES ('105107', 1, 0, 1, 0, 0, 0, 0, 'menu.managementPeriod', 'gm_data_000', 2, '', 'menu.managementPeriodDescribe');
-- 105108 欠费短信提醒 20261213 新增(功能级权限模板收 send;短信提醒设置 102107 的权限行见上「基础设置」组):
-- 两项权限必须分开——能发短信的前台不必能看 AK,改配置通常是园区负责人,
-- 存量库缺行时按种子 INSERT 手工补齐(注意 operator_power.idOperator 换成该库真实管理员编号),
INSERT INTO `account_power` VALUES ('105108', 1, 0, 0, 0, 0, 0, 0, 'menu.feeNotice', 'gm_data_000', 2, '', 'menu.feeNoticeDescribe');


-- ----------------------------
-- Table structure for contract
-- ----------------------------
DROP TABLE IF EXISTS `contract`;
CREATE TABLE `contract` (
  `idContract` bigint(20) NOT NULL AUTO_INCREMENT COMMENT 'ID',
  `contractName` varchar(100) DEFAULT '' COMMENT '合同名称',
  `contractNum` varchar(100) DEFAULT '' COMMENT '合同编号',
  `contractType` varchar(100) DEFAULT '0' COMMENT '合同类型',
  `payType` varchar(100) DEFAULT NULL COMMENT '收付方式',
  `partyA` varchar(100) DEFAULT NULL COMMENT '甲方',
  `partyB` varchar(100) DEFAULT NULL COMMENT '乙方',
  `paymentType` varchar(100) DEFAULT '0' COMMENT '付款类型',
  `contractAmount` varchar(100) DEFAULT '' COMMENT '合同金额',
  `contractStatus` varchar(100) DEFAULT NULL COMMENT '合同状态',
  `signDate` datetime DEFAULT NULL COMMENT '合同签订日期',
  `startDate` datetime DEFAULT NULL COMMENT '合同生效日期',
  `endDate` datetime DEFAULT NULL COMMENT '合同结束日期',
  `contracInfo` varchar(100) DEFAULT '' COMMENT '合同信息',
  `remark` varchar(200) DEFAULT NULL COMMENT '备注',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `files` varchar(255) DEFAULT '',
  PRIMARY KEY (`idContract`) USING BTREE,
  KEY `pk_id_gm_accout` (`idContract`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for menu
-- ----------------------------
DROP TABLE IF EXISTS `menu`;
CREATE TABLE `menu` (
  `id` varchar(80) NOT NULL COMMENT '菜单ID',
  `path` varchar(80) NOT NULL DEFAULT '' COMMENT '账户ID',
  `name` varchar(80) NOT NULL DEFAULT '' COMMENT '用户名称',
  `component` varchar(80) NOT NULL DEFAULT '' COMMENT '用户电话',
  `redirect` varchar(80) NOT NULL DEFAULT '' COMMENT '用户密码',
  `icon` varchar(80) DEFAULT '',
  `parent_id` varchar(80) DEFAULT '',
  `zh_CN` varchar(80) NOT NULL DEFAULT '',
  `en_US` varchar(80) NOT NULL DEFAULT '' COMMENT '修改日期',
  `powerConfig` json DEFAULT NULL COMMENT '功能级权限模板({功能名:[动作...]});NULL=不做功能级管控',
  PRIMARY KEY (`id`) USING BTREE,
  KEY `pk_id_gm_accout` (`id`) USING BTREE,
  KEY `idx_menu_name` (`name`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of menu
-- powerConfig(功能级权限模板):{功能名:[动作...]},单功能菜单功能键=菜单名;NULL=不做功能级管控 20261023 权限模板入库,
-- 新增/调整功能级菜单时直接改本列(或执行 scripts/add-menu-power-config.js),后端启动时加载,
-- ----------------------------
INSERT INTO `menu` VALUES ('101100', '/users', 'users', 'LAYOUT', '/users/base', 'user-setting', '0', '用户管理', 'Users', NULL);
INSERT INTO `menu` VALUES ('101101', 'account', 'account', '/account/index', '', NULL, '101100', '账户信息', 'Account', '{"account":["create","modify","delete"]}');
INSERT INTO `menu` VALUES ('101102', 'contract', 'contract', '/contract/index', '', NULL, '101100', '合同列表', 'Contract', '{"contract":["create","modify","delete"]}');
INSERT INTO `menu` VALUES ('102100', '/set', 'set', 'LAYOUT', '/set/base', '\r\n\r\nsetting-1', '0', '基础设置', 'Settings', NULL);
INSERT INTO `menu` VALUES ('102102', 'taginfo', 'tagInfo', '/taginfo/index', '', NULL, '102100', '选择设置', 'Selection Settings', '{"tagInfo":["setting"]}');
INSERT INTO `menu` VALUES ('102103', 'park', 'park', '/park/index', '', NULL, '102100', '园区设置', 'Park Settings', '{"park":["setting"]}');
INSERT INTO `menu` VALUES ('102104', 'operator', 'operator', '/operator/index', '', NULL, '102100', '操作人员', 'Operator', '{"operator":["create","modify","delete","power"]}');
INSERT INTO `menu` VALUES ('102105', 'receiptConfig', 'receiptConfig', '/receiptConfig/index', '', NULL, '102100', '收据配制', 'receipt Config', '{"receiptConfig":["setting"]}');
INSERT INTO `menu` VALUES ('102106', 'cardColor', 'cardColor', '/cardColor/index', '', NULL, '102100', '卡片颜色', 'Card Colors', '{"cardColor":["setting"]}');
-- 102107 短信提醒设置 20261215 由查询统计(105100)迁入基础设置(102100):id 105109 -> 102107,
-- 侧边栏按 id 升序排、权限页也靠 id 顺序归组,换组必须连 id 一起换;前端按菜单 name 取权限,换 id 安全
INSERT INTO `menu` VALUES ('102107', 'smsConfig', 'smsConfig', '/smsConfig/index', '', NULL, '102100', '短信提醒设置', 'SMS Settings', '{"smsConfig":["setting"]}');
INSERT INTO `menu` VALUES ('103100', '/operate', 'operate', 'LAYOUT', '/operate/base', 'assignment', '0', '墓区业务', 'Cemetery Business', NULL);
INSERT INTO `menu` VALUES ('103101', 'gravePlotBusiness', 'gravePlotBusiness', '/gravePlotBusiness/index', '', NULL, '103100', '墓位业务', 'Grave Plot Business', '{"sale":["create","modify","delete"],"buried":["create","modify","delete"],"contacts":["create","modify","delete"],"reserve":["create","modify","delete"],"adminfee":["create","modify","delete"],"certificate":["modify"],"remark":["modify"]}');
-- 103101 的 adminfee（管理费）由卡片「管理期」入口承接：旧独立「管理费用收款」页 103108 已下线，
-- 新增/修改/删除改走 /api/gravePlotBusiness-{save,delete}(body.type=adminfee)，
-- 存量库执行 README「下线管理费用收款页」小节的三条 DELETE 与模板补齐 SQL 20261203 新增,
-- 103101 的 certificate（安葬证设置）只保留 modify：首次保存也走修改入口（后端 update 在 idCert=0 时回落到插入），
-- 权限页不再提供“新建”勾选；存量库执行 npm run db:remove-certificate-create 清理模板与已授权行 20261023 调整,
-- 103101 的 business（默认业务形态）功能键已于 20261023 从模板移除：该形态在前端没有入口、也没有任何可配按钮，
-- 权限页不再渲染这一行；存量库执行 npm run db:remove-business-function 同步清理模板与已授权行,
INSERT INTO `menu` VALUES ('103107', 'room', 'room', '/room/index', '', NULL, '103100', '墓位设置', 'Cemetery Area Settings', '{"room":["create"]}');
-- 103102 墓区销售 / 103103 墓区下葬 / 103105 墓位联系 已于 20261021 三轮下线(功能由 103101 墓位业务的
-- 购墓人/下葬者/联系人形态承接),对应接口与前端页面同步删除,不要再把这三行菜单加回,
-- 103104 墓区预定 已于 20261023 下线(预定新建/修改/删除由 103101 墓位业务的「预定期」入口承接,
-- 功能级动作沿用上文 103101 菜单模板中的 reserve 项),对应写接口与前端页面同步删除,不要再把这行菜单加回,
INSERT INTO `menu` VALUES ('103106', 'transferOut', 'transferOut', '/transferOut/index', '', NULL, '103100', '墓位迁出', 'Plot Transfer Out', '{"transferOut":["create","modify","delete"]}');
-- 104100 收费管理 一级菜单 已于 20261203 下线(其下管理费用收款/管理期限维护 20260925 已迁入墓位管理,本行只剩无子项的空壳父级,
-- 对应 account_power/operator_power 记录同步删除,侧边栏与权限页均不再出现,不要把该行菜单加回,
-- 103108 管理费用收款 已于 20261203 下线(新增/修改/删除由 103101 墓位业务的「管理期」入口承接,
-- 功能级动作沿用上文 103101 菜单模板中的 adminfee 项),对应写接口与前端页面同步删除,不要再把这行菜单加回,
INSERT INTO `menu` VALUES ('105100', '/query', 'query', 'LAYOUT', '/query/base', '\r\nalarm-add', '0', '查询统计', 'Query Statistics', NULL);
INSERT INTO `menu` VALUES ('105101', 'saleQuery', 'saleQuery', '/saleQuery/index', '', '\r\n', '105100', '墓区销售查询', 'Cemetery Sale Query', NULL);
INSERT INTO `menu` VALUES ('105102', 'buriedQuery', 'buriedQuery', '/buriedQuery/index', '', '\r\n', '105100', '墓区下葬查询', 'Cemetery Burial Query', NULL);
INSERT INTO `menu` VALUES ('105103', 'adminfeeQuery', 'adminfeeQuery', '/adminfeeQuery/index', '', '\r\n', '105100', '管理收款查询', 'Admin Fee Query', NULL);
INSERT INTO `menu` VALUES ('105104', 'contactsQuery', 'contactsQuery', '/contactsQuery/index', '', '\r\n', '105100', '墓位联系查询', 'Plot Contact Query', NULL);
-- 组件指向独立查询页 pages/transferOutQuery（表格：区域/园区/位置/迁出日期/原因/联系人/联系人电话）;
-- 此前种子误抄成墓位迁出页 '/transferOut/index'，新库会把查询菜单开到卡片页而不是查询列表 20261204 修正,
INSERT INTO `menu` VALUES ('105105', 'transferOutQuery', 'transferOutQuery', '/transferOutQuery/index', '', '\r\n', '105100', '墓位迁出查询', 'Plot Transfer Out Query', NULL);
-- 103109 管理期限维护 已于 20261204 自墓区业务(103100)迁到查询统计(105100):与各查询页同属查询/维护入口,
-- 不再参与墓区业务的“区域二级+页面三级”重组(menu.js 的区域重组名单已同步移出),菜单 id 同步改为 105107 以排在本组末尾(105106 在存量库已被墓位迁出查询占用),
-- 名称取“管理期限查询”(与其余查询页的“XX查询”命名一致,也与 i18n menu.managementPeriod 一致),原先的“管理期限维护”仅是本表旧抄写,
INSERT INTO `menu` VALUES ('105107', 'managementPeriod', 'managementPeriod', '/managementPeriod/index', '', NULL, '105100', '管理期限查询', 'Management Period Query', '{"managementPeriod":["modify"]}');
-- 105108 欠费短信提醒:名单/统计只读,唯一写动作是“发送”(会产生真实短信费用且不可撤销),
-- 故功能级模板只收 send 20261213 新增(短信提醒设置 102107 见「基础设置」组)
INSERT INTO `menu` VALUES ('105108', 'feeNotice', 'feeNotice', '/feeNotice/index', '', NULL, '105100', '欠费短信提醒', 'Fee Notice', '{"feeNotice":["send"]}');

-- ----------------------------
-- Table structure for operator
-- ----------------------------
DROP TABLE IF EXISTS `operator`;
CREATE TABLE `operator` (
  `idOperator` bigint(20) NOT NULL AUTO_INCREMENT COMMENT '用户ID',
  `name` varchar(40) DEFAULT '' COMMENT '姓名',
  `phone` varchar(40) NOT NULL DEFAULT '' COMMENT '账户电话',
  `duties` varchar(40) DEFAULT '' COMMENT '职务',
  `team` varchar(40) DEFAULT NULL COMMENT '团队',
  `useStatus` varchar(80) DEFAULT '' COMMENT '使用状态',
  `password` varchar(100) NOT NULL DEFAULT '' COMMENT '账户密码(bcrypt哈希60字符) 20260916加宽',
  `region` varchar(255) DEFAULT '' COMMENT '区域',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `isAccount` smallint(6) DEFAULT NULL COMMENT '是否账户',
  `dataBaseName` varchar(20) NOT NULL DEFAULT '' COMMENT '数据库名',
  `joinDate` date DEFAULT NULL COMMENT '入职日期',
  `isMaintenance` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否运维',
  `termYears` varchar(255) DEFAULT '' COMMENT 'termYears',
  PRIMARY KEY (`idOperator`) USING BTREE,
  KEY `pk_id_gm_accout` (`idOperator`) USING BTREE,
  KEY `idx_operator_phone` (`phone`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of operator
-- ----------------------------
INSERT INTO `operator` VALUES (1000, '示例管理员', '13766891959', '职员', '销售', 'statusType.useStatusEnum.use', '$2a$10$JHmbFPcx68e.PJJFnkk7CeKDKR5ot7wlpyUpk0dy.DBTrTFNDs27e', '', '示例管理员', '2026-08-27 13:03:47', '2024-01-10 00:00:00', 0, 1, 'gm_data_000', '2026-08-01', 0, '');

-- ----------------------------
-- Table structure for operator_power
-- ----------------------------
DROP TABLE IF EXISTS `operator_power`;
CREATE TABLE `operator_power` (
  `idPower` bigint(20) NOT NULL AUTO_INCREMENT COMMENT 'ID权限',
  `idOperator` bigint(20) DEFAULT NULL COMMENT 'ID操作员',
  `idMenu` varchar(80) DEFAULT NULL COMMENT 'ID菜单',
  `useMenu` smallint(6) DEFAULT '0' COMMENT '使用',
  `powerConfig` json DEFAULT NULL COMMENT '功能权限白名单(NULL=不限/兼容旧行为;非NULL=仅列出的1放行)',
  PRIMARY KEY (`idPower`) USING BTREE,
  KEY `idx_operator_power` (`idOperator`, `idMenu`, `useMenu`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=200000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of operator_power
-- ----------------------------
-- powerConfig(功能权限白名单):存量行一律 NULL = 不限功能,与改造前(useMenu 全权)行为一致 20261023 动作列迁移(已移除 useCreate/useModify/useDelete/useExamine/useFinish/usePower 六列),
INSERT INTO `operator_power` VALUES (100001, 1000, '101100', 1, NULL);
INSERT INTO `operator_power` VALUES (100002, 1000, '101101', 1, NULL);
INSERT INTO `operator_power` VALUES (100003, 1000, '101102', 1, NULL);
INSERT INTO `operator_power` VALUES (100004, 1000, '102100', 1, NULL);
INSERT INTO `operator_power` VALUES (100005, 1000, '102102', 1, NULL);
INSERT INTO `operator_power` VALUES (100006, 1000, '102103', 1, NULL);
INSERT INTO `operator_power` VALUES (100007, 1000, '102104', 1, NULL);
INSERT INTO `operator_power` VALUES (100025, 1000, '102107', 1, NULL);
INSERT INTO `operator_power` VALUES (100008, 1000, '103100', 1, NULL);
INSERT INTO `operator_power` VALUES (100009, 1000, '103107', 1, NULL);
INSERT INTO `operator_power` VALUES (100014, 1000, '103106', 1, NULL);
-- 100015 对 104100 收费管理的授权已随该菜单下线删除
INSERT INTO `operator_power` VALUES (100018, 1000, '105100', 1, NULL);
INSERT INTO `operator_power` VALUES (100019, 1000, '105101', 1, NULL);
INSERT INTO `operator_power` VALUES (100020, 1000, '105102', 1, NULL);
INSERT INTO `operator_power` VALUES (100021, 1000, '105103', 1, NULL);
INSERT INTO `operator_power` VALUES (100022, 1000, '105104', 1, NULL);
INSERT INTO `operator_power` VALUES (100023, 1000, '105105', 1, NULL);
INSERT INTO `operator_power` VALUES (100017, 1000, '105107', 1, NULL);
INSERT INTO `operator_power` VALUES (100024, 1000, '105108', 1, NULL);


-- ----------------------------
-- Table structure for taginfo
-- ----------------------------
DROP TABLE IF EXISTS `taginfo`;
CREATE TABLE `taginfo` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `tagName` varchar(255) DEFAULT NULL,
  `tagType` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for tagset
-- ----------------------------
DROP TABLE IF EXISTS `tagset`;
CREATE TABLE `tagset` (
  `dutiesNumber` smallint(6) DEFAULT NULL,
  `teamNumber` smallint(6) DEFAULT NULL,
  `deceasedRelationNumber` smallint(6) DEFAULT NULL,
  `regionNumber` smallint(6) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of tagset
-- ----------------------------
INSERT INTO `tagset` VALUES (2, 3, 5, 4);


-- ----------------------------
-- Table structure for park
-- ----------------------------
DROP TABLE IF EXISTS `park`;
CREATE TABLE `park` (
  `idPark` bigint(20) NOT NULL AUTO_INCREMENT,
  `park` varchar(40) DEFAULT NULL,
  `region` varchar(40) DEFAULT NULL,
  PRIMARY KEY (`idPark`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;



-- ----------------------------
-- Table structure for room
-- ----------------------------
-- 20261019 性能优化: 业务表补二级索引,覆盖 idRoom 子表联查/区域卡片列表/编号查重/日期统计等高频过滤列;
-- 线上老库不重建,执行 npm run db:indexes (scripts/add-indexes.js) 幂等补齐
DROP TABLE IF EXISTS `room`;
CREATE TABLE `room` (
  `idRoom` bigint(20) NOT NULL AUTO_INCREMENT COMMENT 'ID房间',
  `region` varchar(20) NOT NULL COMMENT '区域名称',
  `park` varchar(20) NOT NULL COMMENT '园区名称',
  `roomType` varchar(100) NOT NULL COMMENT '房间类型',
  `xNum` smallint(6) NOT NULL COMMENT 'X编号',
  `yNum` smallint(6) NOT NULL COMMENT 'Y编号',
  `xyNumber` varchar(20) DEFAULT NULL COMMENT '编号',
  `specs` varchar(40) DEFAULT NULL COMMENT '规格',
  `price` int(11) DEFAULT NULL COMMENT '价格',
  `reserveStatus` varchar(100) DEFAULT NULL COMMENT '预定状态',
  `saleStatus` varchar(100) DEFAULT NULL COMMENT '销售状态',
  `repairStatus` varchar(100) DEFAULT NULL COMMENT '修复状态',
  `intoStatus` varchar(100) DEFAULT NULL COMMENT '入住状态',
  `serialNo` varchar(40) DEFAULT '' COMMENT '编号',
  `startDate` datetime DEFAULT NULL COMMENT '开始日期',
  `endDate` datetime DEFAULT NULL COMMENT '结束日期',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `buyer` varchar(20) DEFAULT NULL COMMENT '购墓人',
  `deceased` varchar(100) DEFAULT NULL COMMENT '安葬者',
  `contacts` varchar(200) DEFAULT NULL COMMENT '联系人',
  `transferOutStatus` varchar(100) DEFAULT NULL COMMENT '迁出状态',
  `remark` varchar(50) DEFAULT NULL COMMENT '备注',
  `reservationExpireDate` datetime DEFAULT NULL COMMENT '预定限期',
  `serialNoKey` varchar(40) GENERATED ALWAYS AS (nullif(`serialNo`, '')) VIRTUAL COMMENT '区内编号唯一约束载体(空编号为NULL不参与唯一)',
  `coordKey` varchar(80) GENERATED ALWAYS AS (case when (`isDeleted` = 0) and ((`transferOutStatus` is null) or (`transferOutStatus` <> _utf8mb4'statusType.transferOutStatusEnum.out')) then concat(`region`, _utf8mb4'|', `park`, _utf8mb4'|', `yNum`, _utf8mb4'|', `xNum`) else NULL end) VIRTUAL COMMENT '活动墓位坐标唯一约束载体(已删/已迁出为NULL不参与唯一)',
  PRIMARY KEY (`idRoom`) USING BTREE,
  KEY `idx_room_region_park` (`region`, `park`) USING BTREE,
  KEY `idx_room_coord` (`region`, `park`, `yNum`, `xNum`) USING BTREE,
  KEY `idx_room_serial` (`region`, `serialNo`) USING BTREE,
  KEY `idx_room_endDate` (`endDate`) USING BTREE,
  UNIQUE KEY `uk_room_region_serial` (`region`, `serialNoKey`) USING BTREE,
  UNIQUE KEY `uk_room_coord` (`coordKey`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=1000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for sale
-- ----------------------------
DROP TABLE IF EXISTS `sale`;
CREATE TABLE `sale` (
  `idSale` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `serialNo` varchar(6) DEFAULT NULL COMMENT '编号',
  `realPrice` int(11) DEFAULT NULL COMMENT '实际价格',
  `payee` varchar(20) DEFAULT NULL COMMENT '收款人',
  `payer` varchar(20) DEFAULT NULL COMMENT '付款人',
  `payerPhone` varchar(40) DEFAULT '' COMMENT '账户电话',
  `payerIDCard` varchar(40) DEFAULT NULL COMMENT '付款人身份证号',
  `remark` varchar(50) DEFAULT NULL COMMENT '备注',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `isDeleted` smallint(1) unsigned zerofill NOT NULL DEFAULT '0' COMMENT '是否删除',
  PRIMARY KEY (`idSale`) USING BTREE,
  KEY `idx_sale_idRoom` (`idRoom`, `isDeleted`) USING BTREE,
  KEY `idx_sale_createDate` (`createDate`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=2000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;



-- ----------------------------
-- Table structure for adminfee
-- ----------------------------
DROP TABLE IF EXISTS `adminfee`;
CREATE TABLE `adminfee` (
  `idAdminfee` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `termYears` int(11) DEFAULT NULL COMMENT '缴费年限',
  `startDate` datetime DEFAULT NULL COMMENT '开始日期',
  `endDate` datetime DEFAULT NULL COMMENT '结束日期',
  `payAmount` int(11) DEFAULT NULL COMMENT '收款金额',
  `payer` varchar(20) DEFAULT NULL COMMENT '付款人',
  `payePrhone` varchar(40) DEFAULT '' COMMENT '付款人电话',
  `payerIDCard` varchar(40) DEFAULT NULL COMMENT '付款人身份证号',
  `remark` varchar(50) DEFAULT NULL COMMENT '备注',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  PRIMARY KEY (`idAdminfee`) USING BTREE,
  KEY `idx_adminfee_idRoom` (`idRoom`, `isDeleted`, `createDate`) USING BTREE,
  KEY `idx_adminfee_createDate` (`createDate`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=4000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for buried
-- ----------------------------
DROP TABLE IF EXISTS `buried`;
CREATE TABLE `buried` (
  `idBuried` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `deceased` varchar(100) DEFAULT NULL COMMENT '安葬者',
  `deceasedIDCard` varchar(40) DEFAULT NULL COMMENT '安葬者身份证号',
  `deceasedRelation` varchar(20) DEFAULT NULL COMMENT '逝者关系',
  `burialDate` datetime DEFAULT NULL COMMENT '下葬日期',
  `deathDate` datetime DEFAULT NULL COMMENT '死亡日期',
  `contacts` varchar(20) DEFAULT NULL COMMENT '联系人',
  `contactsphone` varchar(40) DEFAULT '' COMMENT '联系人电话',
  `contactsIDCard` varchar(40) DEFAULT NULL COMMENT '联系人身份证号',
  `remark` varchar(255) DEFAULT NULL COMMENT '备注',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  PRIMARY KEY (`idBuried`) USING BTREE,
  KEY `idx_buried_idRoom` (`idRoom`, `isDeleted`) USING BTREE,
  KEY `idx_buried_burialDate` (`burialDate`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=3000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for contacts
-- ----------------------------
DROP TABLE IF EXISTS `contacts`;
CREATE TABLE `contacts` (
  `idContacts` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `contacts` varchar(20) DEFAULT NULL COMMENT '联系人',
  `contactsPhone` varchar(40) DEFAULT '' COMMENT '联系电话',
  `contactsIDCard` varchar(40) DEFAULT NULL COMMENT '身份证号',
  `remark` varchar(255) DEFAULT NULL COMMENT '备注',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  PRIMARY KEY (`idContacts`) USING BTREE,
  KEY `idx_contacts_idRoom` (`idRoom`, `isDeleted`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=5000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;


-- ----------------------------
-- Table structure for period_change
-- ----------------------------
DROP TABLE IF EXISTS `period_change`;
CREATE TABLE `period_change` (
  `idChange` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `oldStartDate` datetime DEFAULT NULL COMMENT '原开始日期',
  `newStartDate` datetime DEFAULT NULL COMMENT '新开始日期',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `reason` varchar(100) DEFAULT NULL COMMENT '原因',
  PRIMARY KEY (`idChange`) USING BTREE,
  KEY `idx_period_change_idRoom` (`idRoom`, `isDeleted`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=6000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for burial_cert
-- ----------------------------
DROP TABLE IF EXISTS `burial_cert`;
CREATE TABLE `burial_cert` (
  `idCert` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `serialNo` varchar(6) DEFAULT NULL COMMENT '编号',
  `certHolder` varchar(20) DEFAULT NULL COMMENT '持证人',
  `certHolderPhone` varchar(40) DEFAULT '' COMMENT '持证人电话',
  `deceasedRelation` varchar(20) DEFAULT NULL COMMENT '逝者关系',
  `burialDate` datetime DEFAULT NULL COMMENT '下葬日期',
  `jointBurialDate` datetime DEFAULT NULL COMMENT '合葬日期',
  `isDeleted` smallint(1) unsigned zerofill NOT NULL DEFAULT '0' COMMENT '是否删除',
  `deceasedA` varchar(100) DEFAULT NULL COMMENT '安葬者A',
  `deceasedB` varchar(100) DEFAULT NULL COMMENT '安葬者B',
  `deceasedC` varchar(100) DEFAULT NULL COMMENT '安葬者C',
  `deceasedD` varchar(100) DEFAULT NULL COMMENT '安葬者D',
  `workplace` varchar(100) DEFAULT NULL COMMENT '工作单位',
  `workPhone` varchar(20) DEFAULT NULL COMMENT '单位电话',
  `homeAddress` varchar(100) DEFAULT NULL COMMENT '住址',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `equalDivision` smallint(1) DEFAULT NULL COMMENT '等分',
  PRIMARY KEY (`idCert`) USING BTREE,
  KEY `idx_burial_cert_idRoom` (`idRoom`, `isDeleted`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for receipt_config
-- ----------------------------
DROP TABLE IF EXISTS `receipt_config`;
CREATE TABLE `receipt_config` (
  `idConfig` bigint(20) NOT NULL AUTO_INCREMENT,
  `prefix` varchar(40) DEFAULT NULL COMMENT '单据前缀',
  `region` varchar(40) DEFAULT NULL COMMENT '区域名称',
  `phone` varchar(40) DEFAULT '' COMMENT '账户电话',
  `address` varchar(200) DEFAULT '' COMMENT '单位地址',
  PRIMARY KEY (`idConfig`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=183 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for card_color
-- ----------------------------
DROP TABLE IF EXISTS `card_color`;
CREATE TABLE `card_color` (
  `idConfig` bigint(20) NOT NULL AUTO_INCREMENT,
  `configJson` varchar(1000) NOT NULL COMMENT '四态配色JSON:unsold/sold/buried/expired,每组 color/border/isEnabled',
  PRIMARY KEY (`idConfig`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Records of card_color
-- ----------------------------
-- 整库一套(同库多区域共用),恒一条记录且只做更新;初值 = 抽变量前四态硬编码色,保证上线前后视觉一致 20261011 新增
INSERT INTO `card_color` VALUES (1, '{"unsold":{"color":"#FCF6EF","border":"#FCA678","isEnabled":true},"sold":{"color":"#F4FEF9","border":"#00A870","isEnabled":true},"buried":{"color":"#F4F8FE","border":"#0052D9","isEnabled":true},"expired":{"color":"#FCE5E5","border":"#D54941","isEnabled":true}}');

-- ----------------------------
-- Table structure for fee_notice
-- 欠费短信发送台账(20261213 新增):每租户库一张(模板库同样建一份,新租户靠 CREATE TABLE LIKE 复制),
-- 结构唯一事实来源与 lib/feeNotice.js 的 buildCreateTableSql、scripts/add-fee-notice-table.js 逐字一致(三处同步改),
-- uk_fee_notice_round 是“同一墓位同一轮次只发一次”的幂等依据(续缴后 endDate 变→anchorDate 变→可再发一轮),
-- uk_fee_notice_msg 让回执重复推送直接冲突而不改错行;submitStatus(提交态)与 reportStatus(送达态)必须分开存,
-- 否“提交成功就显示已送达”会把服务商受理误当运营商报达,
-- ----------------------------
DROP TABLE IF EXISTS `fee_notice`;
CREATE TABLE `fee_notice` (
  `idNotice` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `noticeType` varchar(20) NOT NULL COMMENT '轮次:before30=到期前30天 / after30=到期后30天',
  `anchorDate` datetime NOT NULL COMMENT '本轮锚定的管理到期日(room.endDate 快照,续缴后变化即开启新一轮)',
  `region` varchar(20) DEFAULT NULL COMMENT '区域快照',
  `park` varchar(20) DEFAULT NULL COMMENT '园区快照',
  `xyNumber` varchar(20) DEFAULT NULL COMMENT '编号快照',
  `contacts` varchar(20) DEFAULT NULL COMMENT '收信人姓名快照',
  `phone` varchar(20) NOT NULL DEFAULT '' COMMENT '实际下发的手机号',
  `submitStatus` varchar(20) NOT NULL DEFAULT 'sending' COMMENT '提交态:sending/accepted/rejected/uncertain',
  `submitDate` datetime DEFAULT NULL COMMENT '提交服务商时间',
  `providerMsgId` varchar(64) DEFAULT NULL COMMENT '服务商提交回执ID(BizId),送达回执的匹配键',
  `rejectReason` varchar(200) DEFAULT NULL COMMENT '提交被拒原因(服务商返回码/说明)',
  `reportStatus` varchar(20) NOT NULL DEFAULT 'pending' COMMENT '送达态:pending/delivered/undelivered/expired/unknown/unavailable',
  `reportCode` varchar(64) DEFAULT NULL COMMENT '运营商原始状态码(排障用)',
  `reportDate` datetime DEFAULT NULL COMMENT '送达回执到达时间',
  `retryCount` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '人工重发次数',
  `operator` varchar(40) NOT NULL DEFAULT '' COMMENT '发送操作员',
  `createDate` datetime NOT NULL,
  `modifyDate` datetime DEFAULT NULL,
  `isDeleted` smallint(1) unsigned zerofill NOT NULL DEFAULT '0',
  PRIMARY KEY (`idNotice`) USING BTREE,
  UNIQUE KEY `uk_fee_notice_round` (`idRoom`,`noticeType`,`anchorDate`) USING BTREE,
  UNIQUE KEY `uk_fee_notice_msg` (`providerMsgId`) USING BTREE,
  KEY `idx_fee_notice_room` (`idRoom`,`submitStatus`,`submitDate`) USING BTREE,
  KEY `idx_fee_notice_report` (`reportStatus`,`submitDate`) USING BTREE,
  KEY `idx_fee_notice_send` (`phone`,`submitDate`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='管理费欠费短信发送台账';

-- ----------------------------
-- Table structure for sms_config
-- 短信提醒设置(20261213 新增):平台库 gm_data_000 下的**单行表**(与 receipt_config 同库同风格),
-- 一客户一台服务器时就是这一行;同机多租户将来再加 dataBase 列按库取(见方案 7.4 节),
-- accessKeySecret 存 AES-256-GCM 密文(iv:tag:cipher base64),主密钥在服务器环境变量 SMS_CONFIG_SECRET,
-- 查口只回掩码、永不回显明文;reportToken 由系统生成(页面只读 + 重置),不给人手填,
-- 结构唯一事实来源与 lib/smsConfig.js 的 CREATE_TABLE_SQL、scripts/add-sms-config-table.js 逐字一致,
-- ----------------------------
DROP TABLE IF EXISTS `sms_config`;
CREATE TABLE `sms_config` (
  `idConfig` tinyint NOT NULL DEFAULT 1 COMMENT '固定 1，单行表',
  `enabled` tinyint NOT NULL DEFAULT 0 COMMENT '总开关',
  `provider` varchar(20) NOT NULL DEFAULT 'aliyun',
  `accessKeyId` varchar(80) NOT NULL DEFAULT '' COMMENT 'AK ID，非敏感，可明文',
  `accessKeySecret` varchar(500) NOT NULL DEFAULT '' COMMENT 'AES-256-GCM 密文(iv:tag:cipher base64)',
  `signName` varchar(40) NOT NULL DEFAULT '',
  `templateBefore` varchar(40) NOT NULL DEFAULT '',
  `templateAfter` varchar(40) NOT NULL DEFAULT '',
  `contactPhone` varchar(20) NOT NULL DEFAULT '',
  `dailyMax` int NOT NULL DEFAULT 500,
  `unitPrice` decimal(6,4) NOT NULL DEFAULT 0.0450,
  `sendWindowStart` varchar(5) NOT NULL DEFAULT '09:00',
  `sendWindowEnd` varchar(5) NOT NULL DEFAULT '20:00',
  `minIntervalHours` int NOT NULL DEFAULT 24,
  `retryMax` int NOT NULL DEFAULT 3,
  `noticeBeforeDays` int NOT NULL DEFAULT 30 COMMENT '到期前提醒提前天数(1-180)',
  `noticeAfterDays` int NOT NULL DEFAULT 30 COMMENT '逾期催缴覆盖天数(1-180)',
  `reportToken` varchar(64) NOT NULL DEFAULT '' COMMENT '系统生成，不手填',
  `operator` varchar(40) DEFAULT '',
  `createDate` datetime DEFAULT NULL,
  `modifyDate` datetime DEFAULT NULL,
  PRIMARY KEY (`idConfig`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='短信提醒设置(单行)';

-- ----------------------------
-- Records of sms_config
-- ----------------------------
-- 默认行只保证“单行表有那一行”:enabled=0 + 各字段留空 → channelReady=false,配置页据此提示还缺哪几项,
-- 避免“看起来配好了其实发不出去”;具体 AK/签名/模板由园方在「短信提醒设置」页 102107 自行填写 20261213 新增,
-- 20261214 调整:园方常有多园区,短信 ${park} 改取每个墓位自己的 room.park,
-- 「园区简称」配置项废弃,本建表语句不再包含 shortName 列(存量库可保留该空列,不影响读写),
-- 20261214 再增:noticeBeforeDays / noticeAfterDays 为欠费提醒的窗口天数(原先在 lib/feeNotice.js 里写死 30 天),
-- 存量库无需手工加列——lib/smsConfig.js 的 ensureTable 会按 information_schema 幂等补列,
INSERT INTO `sms_config` VALUES (1, 0, 'aliyun', '', '', '', '', '', '', 500, 0.0450, '09:00', '20:00', 24, 3, 30, 30, '', '', '2026-12-13 00:00:00', '2026-12-13 00:00:00');

-- ----------------------------
-- Table structure for reserve
-- ----------------------------
DROP TABLE IF EXISTS `reserve`;
CREATE TABLE `reserve` (
  `idReserve` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `isDeleted` smallint(1) unsigned zerofill NOT NULL DEFAULT '0' COMMENT '是否删除',
  `liaison` varchar(20) DEFAULT NULL COMMENT '联系人',
  `liaisonPhone` varchar(20) NOT NULL DEFAULT '' COMMENT '联系人电话',
  `operator` varchar(40) NOT NULL DEFAULT '' COMMENT '操作人名',
  `remark` varchar(50) DEFAULT NULL COMMENT '备注',
  `modifyDate` datetime NOT NULL COMMENT '修改日期',
  `createDate` datetime NOT NULL COMMENT '创建日期',
  `reservationExpireDate` datetime DEFAULT NULL COMMENT '预定限期',
  PRIMARY KEY (`idReserve`) USING BTREE,
  KEY `idx_reserve_idRoom` (`idRoom`, `isDeleted`) USING BTREE,
  KEY `idx_reserve_expire` (`reservationExpireDate`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=7000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- Table structure for transfer_out
-- ----------------------------
DROP TABLE IF EXISTS `transfer_out`;
CREATE TABLE `transfer_out` (
  `idTransfer` bigint(20) NOT NULL AUTO_INCREMENT,
  `idRoom` bigint(20) NOT NULL,
  `transferOutDate` datetime DEFAULT NULL COMMENT '迁出日期',
  `destination` varchar(100) DEFAULT NULL COMMENT '迁往何处',
  `reason` varchar(100) DEFAULT NULL COMMENT '原因',
  `contacts` varchar(20) DEFAULT NULL COMMENT '联系人',
  `contactsphone` varchar(40) DEFAULT '' COMMENT '联系人电话',
  `contactsIDCard` varchar(40) DEFAULT NULL COMMENT '联系人身份证号',
  `isDeleted` smallint(1) unsigned zerofill DEFAULT '0' COMMENT '是否删除',
  `operator` varchar(40) DEFAULT '' COMMENT '操作人名',
  `modifyDate` datetime DEFAULT NULL COMMENT '修改日期',
  `createDate` datetime DEFAULT NULL COMMENT '创建日期',
  PRIMARY KEY (`idTransfer`) USING BTREE,
  KEY `idx_transfer_out_idRoom` (`idRoom`, `isDeleted`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=8000000 DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC;

-- ----------------------------
-- View structure for v_region_park
-- ----------------------------
DROP VIEW IF EXISTS `v_region_park`;
CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `v_region_park` AS select distinct `a`.`park` AS `park`,`a`.`region` AS `region` from `room` `a` order by `a`.`region`;

-- ----------------------------
-- Table structure for login_session
-- ----------------------------
DROP TABLE IF EXISTS `login_session`;
CREATE TABLE `login_session` (
  `phone` varchar(20) NOT NULL COMMENT '登录手机号',
  `exp` varchar(20) DEFAULT NULL COMMENT 'token到期时间戳',
  `updateTime` datetime DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (`phone`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='登录态会话表';

-- ----------------------------
-- Table structure for demo_request
-- ----------------------------
-- 推广站演示预约线索:全局表,不复制到租户库(createDataBase 只按模板库复制业务表);
-- 启动时 demoRequest/table.js 另有等价 CREATE TABLE IF NOT EXISTS 兜底,存量库不导 SQL 也能用 20261130 新增
DROP TABLE IF EXISTS `demo_request`;
CREATE TABLE `demo_request` (
  `idDemoRequest` int NOT NULL AUTO_INCREMENT COMMENT '预约ID',
  `cemeteryName` varchar(50) NOT NULL COMMENT '墓园名称',
  `contactName` varchar(20) NOT NULL COMMENT '联系人姓名',
  `phone` varchar(11) NOT NULL COMMENT '联系手机号',
  `region` varchar(50) DEFAULT '' COMMENT '所在地区',
  `remark` varchar(200) DEFAULT '' COMMENT '需求说明',
  `source` varchar(20) DEFAULT 'site' COMMENT '线索来源页:site=推广站',
  `ip` varchar(45) DEFAULT '' COMMENT '提交来源IP(反代未开trust proxy时可能为127.0.0.1,仅作参考)',
  `createDate` datetime DEFAULT NULL COMMENT '提交时间',
  PRIMARY KEY (`idDemoRequest`),
  KEY `idx_demo_request_phone` (`phone`, `createDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='推广站演示预约登记表';

-- ----------------------------
-- Table structure for device
-- ----------------------------
DROP TABLE IF EXISTS `device`;
CREATE TABLE `device` (
  `idDevice` int NOT NULL AUTO_INCREMENT COMMENT '设备ID',
  `deviceHash` varchar(64) NOT NULL COMMENT '设备哈希(SHA256:硬盘序列号+主板序列号+MachineGuid)',
  `deviceName` varchar(100) DEFAULT NULL COMMENT '电脑名',
  `useStatus` tinyint DEFAULT '1' COMMENT '启用状态:1启用/0停用',
  `createDate` datetime DEFAULT NULL COMMENT '登记时间',
  `updateDate` datetime DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (`idDevice`),
  UNIQUE KEY `uk_deviceHash` (`deviceHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 ROW_FORMAT=DYNAMIC COMMENT='登录设备白名单表';

SET FOREIGN_KEY_CHECKS = 1;
