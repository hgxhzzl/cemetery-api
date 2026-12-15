// 声明式路由注册表(审查修复 20261021 P1-4):原 index.js 用两张彼此独立的手工清单维护接口——
// 「守卫挂载表」(区域归属 + 菜单权限,约 40 行)与「路由挂载表」(约 40 行),
// 二者的唯一约束是“守卫必须先于业务路由注册”,只能靠注释与人工纪律维持;
// 新增接口时漏写一行守卫,结果就是该接口无鉴权裸奔,且当时没有任何测试能发现。
// 本文件把“挂哪里 / 由哪个 router 处理 / 需要哪些守卫”收进单表 ROUTES,由 mountApiRoutes
// 按固定顺序(区域归属 → 菜单权限 → 业务路由)落挂载,调用方无需再关心顺序;
// 守卫覆盖由 tests/routes.test.js 遍历全表断言:写接口必须声明权限守卫,豁免项必须写明理由 20261021 新增,

const rbac = require('./rbac');
const device = require('./device');
const permissionTemplate = require('./lib/permissionTemplate');

// 合同路径
const contractDeleteROutes = require('./contract/delete');
const contractQueryROutes = require('./contract/query');
const contractSaveROutes = require('./contract/save');
// 账户路径
const accountDeleteROutes = require('./account/delete');
const accountQueryROutes = require('./account/query');
const accountSaveROutes = require('./account/save');
// 标签路径
const taginfoQueryROutes = require('./taginfo/query');
const taginfoSaveROutes = require('./taginfo/save');
// 操作员路径
const operatorDeleteROutes = require('./operator/delete');
const operatorQueryROutes = require('./operator/query');
const operatorSaveROutes = require('./operator/save');
// 操作员权限路径
const operatorPowerQueryROutes = require('./operatorPower/query');
const operatorPowerSaveROutes = require('./operatorPower/save');
// 园区路径
const parkQueryROutes = require('./park/query');
const parkSaveROutes = require('./park/save');
// 收据配制路径
const receiptConfigQueryROutes = require('./receiptConfig/query');
const receiptConfigSaveROutes = require('./receiptConfig/save');
// 卡片配色路径
const cardColorQueryROutes = require('./cardColor/query');
const cardColorSaveROutes = require('./cardColor/save');
// room 路径
const roomQueryROutes = require('./room/query');
const roomSaveROutes = require('./room/save');
const roomDeleteROutes = require('./room/delete');
// 销售取数路径(墓区销售登记页 103102 已于三轮下线,本前缀只保留墓位业务详情聚合与
// 销售查询页需要的按墓位取数,新建/修改/作废统一走 gravePlotBusiness 入口),
const saleQueryROutes = require('./sale/query');
// 销售统计查询路径
const saleQueryStatsRoutes = require('./saleQuery/query');
// 墓位业务路径(菜单 103101 墓位业务,数据表 graveplotbusiness,独立于销售)
const gravePlotBusinessSaveROutes = require('./gravePlotBusiness/save');
const gravePlotBusinessDeleteROutes = require('./gravePlotBusiness/delete');
const gravePlotBusinessQueryROutes = require('./gravePlotBusiness/query');
const gravePlotBusinessCancelSaleROutes = require('./gravePlotBusiness/cancelSale');
const buriedQueryStatsRoutes = require('./buriedQuery/query');
const adminfeeQueryStatsRoutes = require('./adminfeeQuery/query');
const contactsQueryStatsRoutes = require('./contactsQuery/query');
const roomQueryStatsRoutes = require('./roomQuery/query');
// 管理期限路径
const managementPeriodRoutes = require('./managementPeriod/query');
const managementPeriodSaveRoutes = require('./managementPeriod/save');
// 欠费短信提醒(独立菜单 105108):名单/统计/发送/回执四段,
// 回执 /api/sms-report 是运营商回调、不带 token,故走 loginOnly + 路由内 token/IP 校验 20261213 新增,
const feeNoticeListRoutes = require('./feeNotice/list');
const feeNoticeSummaryRoutes = require('./feeNotice/summary');
const feeNoticeSendRoutes = require('./feeNotice/send');
const feeNoticeReportRoutes = require('./feeNotice/report');
// 短信提醒设置(独立菜单 102107,20261215 从查询统计 105100 迁入基础设置 102100):通道参数入库、各园自行维护 20261213 新增,
const smsConfigQueryRoutes = require('./smsConfig/query');
const smsConfigSaveRoutes = require('./smsConfig/save');
const smsConfigTestRoutes = require('./smsConfig/test');
const smsConfigResetTokenRoutes = require('./smsConfig/resetToken');
// 首页路径
const dashboardQueryROutes = require('./dashboard/query');
// 下葬取数路径(墓区下葬登记页 103103 已于三轮下线,仅保留详情聚合取数),
const buriedQueryROutes = require('./buried/query');
// 迁出路径
const transferOutQueryROutes = require('./transferOut/query');
const transferOutSaveROutes = require('./transferOut/save');
const transferOutDeleteROutes = require('./transferOut/delete');
// 管理费收款取数路径(旧独立‘管理费用收款’页 103108 已下线:
// 新增/修改/删除改走 /api/gravePlotBusiness-{save,delete} 的 type=adminfee,本前缀仅保留取数) 20261203 调整,
const adminfeeQueryROutes = require('./adminfee/query');
// 墓位联系人取数路径(墓位联系登记页 103105 已于三轮下线,仅保留详情聚合取数),
const contactsQueryROutes = require('./contacts/query');
// 预定路径
const reserveQueryROutes = require('./reserve/query');
// 账户权限路径
const accountPowerQueryROutes = require('./accountPower/query');
const accountPowerSaveROutes = require('./accountPower/save');
// 公用路径
const userRoutes = require('./login');
const menuROutes = require('./menu');
// 推广站演示预约(免登录公开写口)20261130 新增
const demoRequestROutes = require('./demoRequest/create');

// 主键记录的区域归属校验作用域:room 表直查自身 region,其余业务表 JOIN room 取 region,
// 表名/主键字段/入参名均为代码侧固定字符串(不接受请求输入),迁移注册表时逐字保留原口径,
// 新建(/insert)同样挂 ownRoomScope:新记录尚无主键可查,但 body 里必带目标墓位 idRoom,
// 归属即按该墓位的 region 判定(与 /update 同口径);前端可选墓位已由区域名单收窄
// (墓位列表 region 等值 + 下拉 filterByOperatorRegions + 显式 region 参数由 requireRegionScope 拦),
// 因此本道闸只封住绕过界面直调接口的跳区代录,正常操作零行为变化(审查修复 20261021 三轮 P1-2),
const ownRoomScope = { table: 'room', idParam: 'idRoom' };
const ownTransferOutScope = { table: 'transfer_out', idField: 'idTransfer', idParam: 'idTransfer' };

// 守卫声明字段含义:
//   menu         - 需具备该菜单的 useMenu(整前缀或 at 指定的子路径)
//   openPaths    - 配合 menu:该前缀下的这些子路径仅需登录(参照数据不能要求页面菜单权限)
//   anyMenu      - 任一指命菜单具备 useMenu 即放行(业务页与对应查询页共用同一接口)
//   functionPower- 在菜单 useMenu 之上再按"功能×动作"白名单收口(gravePlotBusiness 的 sale/buried…);
//                  自带菜单校验,不得再重复声明 menu/anyMenu;{ menu, fn?, action },fn 缺省运行期按
//                  gm_data_000.menu.powerConfig 模板从 body/query 的 type 解析 20261023 新增/改造,
//   queryDetail  - 配合 menu 或 anyMenu:查询前缀专用口径,详情取数路径按“任一详情页菜单”放行
//                  (详情路径名单见 rbac.DETAIL_AGGREGATE_ROUTES,本表与之双向对账,详见 auditRouteRegistry) 20261021 二轮 P1-3,
//   platformOnly - 仅平台管理员(gm_data_000 租户账户)
//   adminOnly    - 仅管理员账号(isAccount=1,不限租户);只给“任一管理员都要能操作”的运维动作(如设备白名单),
//                  全局表条目用它时必须写明 globalScopeRelaxReason 20261026 新增
//   ownership    - 主键记录的区域归属校验;可单独出现(子路径归属校验,权限由同一条目的整前缀守卫担当),
//                  也可与上面任一权限同时出现
//   loginOnly    - 显式声明“仅需登录”,必须同时给出 reason(测试据此判定为有意豁免而非漏写)
// 条目字段 innerGuards:声明“该条目的 router 文件内部自己 router.use 了一道守卫”(名称表见 INNER_GUARD_KINDS)。
// 账户/账户权限五个 router 一直在文件顶部 router.use(rbac.requirePlatformAdmin),注册表条目却写着 loginOnly ——
// 同一个接口存在两套彼此不可见的口径:删掉文件里那一行、或改掉条目里那一行,语法与用例都不会报错,
// 现要求内部守卫必须在条目里显式登记,并由 router.stack 内省做双向对账(审查修复 20261021 二轮 P2-11),
// 条目字段 loginOnlyWrites:声明“该条目的写接口(POST/PUT/DELETE)历史上就只要求登录”,
// 必须写明理由;未声明的条目内出现未登记守卫的写接口会在启动时被 mountApiRoutes 拒绝,
// 这样“新增接口漏一行守卫”从线上的无鉴权裸奔变成启动即失败(审查修复 20261021 P1-4),
// 条目字段 globalScope:声明“该条目读写的是 gm_data_000 里的全局共享表(不按租户划分,通常也没有 region 列)”,
// 值填表名(如 gm_data_000.contract)。这类接口只要对租户开放一次,就是跨租户读写全平台数据,而“没给租户
// 勾该菜单”只是数据库里的一行配置,改一次配置即可绕过,故必须由代码兜底:体检要求条目存在一条整前缀
// platformOnly 守卫,并禁止再挂 ownership(全局表无从查 region,挂了也只会静默放行)。
// 「用户管理」子树(101101 账户信息 / 101102 合同列表)与设备白名单均属此类(审查修复 20261021 三轮 P1-1),
// 条目字段 insertOwnershipExempt:声明“本条目的 /insert 确实不能按区域归属收窄”,必须写明理由。
// 体检规则是“同条目 /update 已挂 ownership 时,/insert 不得空着”(三轮 P1-2),但批量建位的
// /insert 无主键可查、region 就在 body 里,属合法例外;声明了理由却已无需要豁免的 /insert 同样会报错,
// 避免理由与实际实现漂移,
// 区域归属校验在 index.js 里原本统一排在所有菜单权限之前,现按条目内顺序挂载:
// 同一前缀下“归属 → 权限”的相对顺序保持不变,跨前缀之间互不影响(Express 按挂载前缀各自匹配),
const ROUTES = [
  // ==================== 登录与全局接口 ====================
  {
    path: '/api/login',
    router: userRoutes,
    note: '登录(设备白名单/爆破防护在路由内部)',
    loginOnlyWrites: '登录/登出接口本身即鉴权入口,不存在上一层权限可依据',
    guards: [{ at: '', loginOnly: true, reason: '登录接口本身即鉴权入口,且在 index.js 的 AUTH_EXEMPT_PATHS 豁免名单内' }],
  },
  {
    path: '/api/get-menu-list-i18n',
    router: menuROutes,
    note: '菜单树:按当前身份过滤',
    guards: [{ at: '', loginOnly: true, reason: '菜单接口按登录身份过滤且免菜单权限,不含业务数据写口' }],
  },
  {
    path: '/api/demo-request',
    router: demoRequestROutes,
    note: '推广站演示预约登记(免登录公开写口,仅向 gm_data_000.demo_request 写入线索,不读写任何租户业务数据)',
    // 该前缀下只有一条 POST,访客通常尚未登录:没有上一层业务权限可依据,防刷由接口内按手机号窗口限流承担;
    // 条目与 index.js 的 AUTH_EXEMPT_PATHS 必须成对维护:只加注册表不加豁免会 401,只加豁免不加注册表则启动体检报错,
    loginOnlyWrites: '推广站面向未登录访客,表单提交本身就是获客入口,不存在上一层权限可依据;重复提交由接口内按手机号窗口限流拒绝',
    guards: [{ at: '', loginOnly: true, reason: '推广页访客无账号,接口已在 index.js 的 AUTH_EXEMPT_PATHS 豁免,只接收演示预约线索' }],
  },
  {
    // 设备白名单接口(登记/列表/停用) 20260924 新增;原口径由 device.js 内部 requireAdmin 判定,
    // 此处再挂一道同名守卫使权限口径在注册表里可见(审查修复 20261021 P1-1/P1-4),
    // 20261026 按用户要求放宽为 adminOnly(任一 isAccount=1 的管理员账号可登记本机):白名单是全局共用的
    // 一批指定电脑,园区管理员才是日常登记的人,platformOnly 会把园区管理员的“登记本机”恒挡成 403;
    // 放宽理由必须写在 globalScopeRelaxReason 里由体检校验,避免以后把锁换松了却没有痕迹,
    path: '/api/device',
    router: device.router,
    note: '登录设备白名单登记/列表/停用(任一管理员账号)',
    globalScope: 'gm_data_000.device',
    globalScopeRelaxReason:
      '设备白名单是全局共用的一批指定电脑,登记/停用是幂等运维动作且不触及任何租户业务数据,' +
      '园区管理员(isAccount=1)才是最常登记本机的人;仅平台管理员口径会使园区管理员点“登记本机”恒 403',
    guards: [{ at: '', adminOnly: true }],
  },

  // ==================== 合同(菜单 101102 合同列表,属「用户管理」子树,仅 gm_data_000 平台账户) ====================
  // contract 表在 gm_data_000 全局库,且查询/更新语句不带任何租户条件(contract/query.js 的整库 SELECT、
  // contract/save.js 的按 idContract 直改),此前条目只校验菜单权限——等价于“哪个租户被勾上合同列表,
  // 哪个租户就能读改全平台所有租户的合同”;现按同子树的 account/accountPower 口径收口为仅平台管理员,
  // 种子平台账户即 isAccount=1 + dataBaseName=gm_data_000(rbac.isPlatformAdmin 判据),故对既有可用者零行为变化,
  {
    path: '/api/contract-save',
    router: contractSaveROutes,
    note: '合同新建/修改(仅平台管理员,功能级权限)',
    globalScope: 'gm_data_000.contract',
    guards: [
      { at: '', platformOnly: true },
      { at: '/insert', functionPower: { menu: 'contract', action: 'create' } },
      { at: '/update', functionPower: { menu: 'contract', action: 'modify' } },
    ],
  },
  {
    path: '/api/contract-query',
    router: contractQueryROutes,
    note: '合同查询(仅平台管理员;contract 在 gm_data_000 全局库无租户与 region 列,不做区域归属)',
    globalScope: 'gm_data_000.contract',
    guards: [{ at: '', platformOnly: true }, { at: '', menu: 'contract' }],
  },
  {
    path: '/api/contract-delete',
    router: contractDeleteROutes,
    note: '合同删除(仅平台管理员,功能级权限)',
    globalScope: 'gm_data_000.contract',
    guards: [{ at: '', platformOnly: true }, { at: '', functionPower: { menu: 'contract', action: 'delete' } }],
  },

  // ==================== 账户(租户开户与资料:仅平台管理员) ====================
  // 权限口径实现在 account/*.js 文件顶部的 router.use(rbac.requirePlatformAdmin)(20260917 越权收口),
  // 注册表此前把它记成 loginOnly,与实现不符;现按真实口径登记并由 innerGuards 对账钉住(二轮 P2-11),
  // 双写(条目守卫 + router 内部)是有意的:行为不变,但口径在注册表里可见且互相对账,与 /api/device 同一手法,
  {
    path: '/api/account-save',
    router: accountSaveROutes,
    note: '账户新建/修改/建库(仅平台管理员)',
    globalScope: 'gm_data_000.account',
    innerGuards: ['platformAdmin'],
    guards: [{ at: '', platformOnly: true }],
  },
  {
    path: '/api/account-query',
    router: accountQueryROutes,
    note: '账户查询(仅平台管理员)',
    globalScope: 'gm_data_000.account',
    innerGuards: ['platformAdmin'],
    guards: [{ at: '', platformOnly: true }],
  },
  {
    path: '/api/account-delete',
    router: accountDeleteROutes,
    note: '账户注销(级联删除该租户操作员与授权,仅平台管理员)',
    globalScope: 'gm_data_000.account',
    innerGuards: ['platformAdmin'],
    guards: [{ at: '', platformOnly: true }],
  },

  // ==================== 标签(菜单 102102 选择设置) ====================
  {
    // /taginfo 作为业务页参考数据(墓位业务页“逝者关系”下拉)不要求“选择设置”菜单权限,
    // 否则未开该菜单的操作员表单里这个下拉会空;/tagset 仍属选择设置页自身功能,保持严格校验 20261010 修复,
    path: '/api/taginfo-save',
    router: taginfoSaveROutes,
    note: '标签保存(功能级权限:选择设置)',
    // 选择设置页保存按钮为“设置提交”,动作键用 setting(不再复用通用 modify)20261023 调整,
    guards: [{ at: '/insert', functionPower: { menu: 'tagInfo', action: 'setting' } }],
  },
  {
    path: '/api/taginfo-query',
    router: taginfoQueryROutes,
    note: '标签查询',
    guards: [{ at: '', menu: 'tagInfo', openPaths: ['/taginfo'] }],
  },

  // ==================== 操作员(菜单 102104 操作人员) ====================
  {
    path: '/api/operator-save',
    router: operatorSaveROutes,
    note: '操作员新建/修改/授权(功能级权限);改密为本人自助,仅需登录',
    // 改密(/password)是“登录用户改自己的密码”:原口径挂 operator.modify,普通操作员(只开墓位业务等业务菜单)
    // 没有“操作人员”菜单权限,点“修改密码”恒 403“缺少该菜单操作权限”;接口内部已用旧密码 + 本人 + 租户
    // 校验兜底,故此处只要求登录。管理员重置他人密码不走这里,而是 /update 的 password 字段 20261203 修复,
    loginOnlyWrites:
      '改密接口是登录用户修改本人密码的自助入口,权限依据是接口内的旧密码比对与本人/租户校验,不存在上一层菜单权限可依据',
    guards: [
      { at: '/insert', functionPower: { menu: 'operator', action: 'create' } },
      { at: '/update', functionPower: { menu: 'operator', action: 'modify' } },
      { at: '/password', loginOnly: true, reason: '改密是登录用户自助动作,旧密码与本人/租户校验在接口内完成,不应依赖“操作人员”菜单权限' },
      { at: '/power', functionPower: { menu: 'operator', action: 'power' } },
    ],
  },
  {
    path: '/api/operator-query',
    router: operatorQueryROutes,
    note: '操作员查询(/select 为墓位业务页收款人选择列表,按消费页菜单放行)',
    // /select 服务墓位业务页(销售形态)的“收款人-选择”:调用者通常只开通“墓位业务”而未开通“操作人员”,
    // 若沿整前缀的 operator 菜单校验会恒 403(与园区/标签参照数据同一类问题)。故该子路径按消费页菜单
    // gravePlotBusiness 放行，并只在整前缀守卫的 openPaths 中豁免 20261204 新增,
    guards: [
      { at: '/select', menu: 'gravePlotBusiness' },
      { at: '', menu: 'operator', openPaths: ['/select'] },
    ],
  },
  {
    path: '/api/operator-delete',
    router: operatorDeleteROutes,
    note: '操作员删除(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'operator', action: 'delete' } }],
  },
  {
    path: '/api/operatorPower-save',
    router: operatorPowerSaveROutes,
    note: '操作员权限保存(菜单总开关 useMenu + 功能级权限白名单,均需操作人员授权动作)',
    guards: [
      { at: '/power', functionPower: { menu: 'operator', action: 'power' } },
      { at: '/config', functionPower: { menu: 'operator', action: 'power' } },
    ],
  },
  {
    path: '/api/operatorPower-query',
    router: operatorPowerQueryROutes,
    note: '操作员权限查询',
    guards: [{ at: '', menu: 'operator' }],
  },

  // ==================== 园区(菜单 102103 园区设置) ====================
  {
    // 区域/园区下拉(/region /park)为各业务页与查询页共用的参照数据且已按 operator.region 收窄,
    // 不要求调用者具备“园区设置”菜单权限:未开该菜单的操作员会 403,表现为区域下拉空白 20261010 修复,
    path: '/api/park-save',
    router: parkSaveROutes,
    note: '园区/区域保存(功能级权限:园区设置-设置提交)',
    // 园区设置页保存按钮为“设置提交”,动作键用 setting(与选择设置同口径,不再复用通用 modify)20261023 调整,
    guards: [{ at: '/insert', functionPower: { menu: 'park', action: 'setting' } }],
  },
  {
    path: '/api/park-query',
    router: parkQueryROutes,
    note: '园区树与区域/园区下拉',
    guards: [{ at: '', menu: 'park', openPaths: ['/region', '/park'] }],
  },

  // ==================== 收据配制(菜单 102105 收据配制) ====================
  {
    path: '/api/receiptConfig-save',
    router: receiptConfigSaveROutes,
    note: '收据配制保存(功能级权限:收据配制-设置提交)',
    // 收据配制页保存按钮为“设置提交”,动作键用 setting(与选择设置/园区设置同口径,不再复用通用 modify)20261023 调整,
    guards: [{ at: '', functionPower: { menu: 'receiptConfig', action: 'setting' } }],
  },
  {
    path: '/api/receiptConfig-query',
    router: receiptConfigQueryROutes,
    note: '收据配制读取',
    guards: [{ at: '', menu: 'receiptConfig' }],
  },
  {
    // 打印票据读取前缀/地址/电话不属页面操作,仅需登录不校验菜单权限 20260922 新增,
    path: '/api/receiptConfig-print',
    router: receiptConfigQueryROutes,
    note: '打印取用票据抬头信息',
    guards: [{ at: '', loginOnly: true, reason: '打印抬头属展示型参照数据,历史口径仅需登录;写口在 receiptConfig-save 已把守' }],
  },

  // ==================== 卡片配色(菜单 name=cardColor 卡片颜色) ====================
  {
    // 查询不校验菜单权限:四态卡片色出现在墓位业务/墓位设置/管理费用/迁出等所有卡片页,未开“卡片颜色”
    // 菜单的操作员也应看到同事配好的色,权限只挡在保存上 20261011 新增,
    path: '/api/cardColor-query',
    router: cardColorQueryROutes,
    note: '卡片配色读取',
    guards: [{ at: '', loginOnly: true, reason: '配色为跨页共享展示数据,历史口径仅需登录;写口在 cardColor-save 已把守' }],
  },
  {
    path: '/api/cardColor-save',
    router: cardColorSaveROutes,
    note: '卡片配色保存(功能级权限:卡片颜色-设置提交)',
    // 卡片颜色页保存按钮为“设置提交”,动作键用 setting(与其它配置类菜单同口径,不再复用通用 modify)20261023 调整,
    guards: [{ at: '', functionPower: { menu: 'cardColor', action: 'setting' } }],
  },

  // ==================== 墓位设置(菜单 name=room) ====================
  {
    path: '/api/room-save',
    router: roomSaveROutes,
    note: '墓位新建(含批量建位,功能级权限)/修改(按菜单粗粒度:modify UI 按业务态门控,不按权限列)',
    insertOwnershipExempt: '新建墓位尚无主键可反查 region,而 body 直接携带 region,已由全局 requireRegionScope 按名单拦下(不在名单即 403)',
    partialFunctionMenu: true,
    guards: [
      { at: '/insert', functionPower: { menu: 'room', action: 'create' } },
      { at: '/update', menu: 'room', ownership: ownRoomScope },
    ],
  },
  {
    path: '/api/room-query',
    router: roomQueryROutes,
    note: '墓位卡片列表与详情取数',
    guards: [{ at: '/idList', ownership: ownRoomScope }, { at: '', menu: 'room', queryDetail: true }],
  },
  {
    path: '/api/room-delete',
    router: roomDeleteROutes,
    note: '墓位软删(按菜单粗粒度:delete UI 按业务态门控,不按权限列)',
    partialFunctionMenu: true,
    guards: [{ at: '', menu: 'room', ownership: ownRoomScope }],
  },

  // ==================== 销售取数(供墓位业务详情聚合与销售查询页) ====================
  // 墓区销售登记页(菜单 103102)已于三轮下线,其新建/修改/作废接口随之从注册表摘除:
  // 那条旁路既没有预定闸门也不派生下葬记录,与新页口径分叉(三轮 P1-3),销售写操作只保留
  // /api/gravePlotBusiness-save 与 /api/gravePlotBusiness-cancelSale 两个入口,
  // 本前缀只留详情取数,菜单改挂存活的「墓区销售查询」(105101)作为非详情路径的兜底口径,
  {
    path: '/api/sale-query',
    router: saleQueryROutes,
    note: '销售记录取数(详情聚合;登记页已下线)',
    guards: [{ at: '/get-by-room', ownership: ownRoomScope }, { at: '', menu: 'saleQuery', queryDetail: true }],
  },

  // ==================== 墓位业务(菜单 103101) ====================
  // 本菜单是"一页多功能"集成页(销售/下葬/联系人/预定/安葬证/备注…共用同一写接口,靠 body/query 的 type 分流),
  // 粗粒度 menu(useMenu)无法区分各功能,故写接口改走 functionPower:在 useMenu 之上再按"功能×动作"白名单收口;
  // 功能键运行期由 catalog 依 type 解析,动作由路由子路径显式声明。区域轴仍由 ownership(operator.region)把守,不动 20261023 新增,
  {
    path: '/api/gravePlotBusiness-save',
    router: gravePlotBusinessSaveROutes,
    note: '墓位业务新建/修改(功能级权限)',
    guards: [
      { at: '/insert', functionPower: { menu: 'gravePlotBusiness', action: 'create' }, ownership: ownRoomScope },
      { at: '/update', functionPower: { menu: 'gravePlotBusiness', action: 'modify' }, ownership: ownRoomScope },
    ],
  },
  {
    path: '/api/gravePlotBusiness-query',
    router: gravePlotBusinessQueryROutes,
    note: '墓位业务取数',
    guards: [{ at: '/get-by-room', ownership: ownRoomScope }, { at: '', menu: 'gravePlotBusiness' }],
  },
  {
    path: '/api/gravePlotBusiness-delete',
    router: gravePlotBusinessDeleteROutes,
    note: '墓位业务删除(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'gravePlotBusiness', action: 'delete' }, ownership: ownRoomScope }],
  },
  {
    // 销售删除(原“取消销售”):按钮已改名“删除”,功能级权限固定归 sale.delete;
    // 20261023 按权限矩阵开放到具体操作员,移除此前“仅平台管理员”的 platformOnly 口径,
    // 区域归属仍由 ownership(operator.region)把守;接口路径沿用 cancelSale 仅为兼容既有前端调用,
    path: '/api/gravePlotBusiness-cancelSale',
    router: gravePlotBusinessCancelSaleROutes,
    note: '删除销售/原取消销售(功能级权限)',
    guards: [
      { at: '', functionPower: { menu: 'gravePlotBusiness', fn: 'sale', action: 'delete' }, ownership: ownRoomScope },
    ],
  },

  // ==================== 查询统计(菜单 1051xx) ====================
  { path: '/api/saleQuery', router: saleQueryStatsRoutes, note: '销售统计查询', guards: [{ at: '', menu: 'saleQuery' }] },
  { path: '/api/buriedQuery', router: buriedQueryStatsRoutes, note: '下葬统计查询', guards: [{ at: '', menu: 'buriedQuery' }] },
  { path: '/api/adminfeeQuery', router: adminfeeQueryStatsRoutes, note: '管理费统计查询', guards: [{ at: '', menu: 'adminfeeQuery' }] },
  { path: '/api/contactsQuery', router: contactsQueryStatsRoutes, note: '联系人统计查询', guards: [{ at: '', menu: 'contactsQuery' }] },
  { path: '/api/roomQuery', router: roomQueryStatsRoutes, note: '墓位信息查询', guards: [{ at: '', menu: 'roomQuery' }] },

  // ==================== 管理期限(菜单 104102) ====================
  {
    path: '/api/managementPeriod-save',
    router: managementPeriodSaveRoutes,
    note: '管理期修改(功能级权限)',
    guards: [{ at: '/update', functionPower: { menu: 'managementPeriod', action: 'modify' }, ownership: ownRoomScope }],
  },
  {
    path: '/api/managementPeriod',
    router: managementPeriodRoutes,
    note: '管理期限查询',
    guards: [{ at: '', menu: 'managementPeriod' }],
  },

  // ==================== 欠费短信提醒(菜单 105108) ====================
  // 纯取数(名单/统计)只读,按菜单 useMenu 收口;
  // 发送是唯一会产生外部费用与不可撤销副作用的动作(短信一经提交无法撤回),故按功能级权限
  // feeNotice.send 收口——开通菜单不等于有群发按钮,避免“只读岗”误发 20261213 新增,
  {
    path: '/api/feeNotice-list',
    router: feeNoticeListRoutes,
    note: '欠费短信名单取数',
    guards: [{ at: '', menu: 'feeNotice' }],
  },
  {
    path: '/api/feeNotice-summary',
    router: feeNoticeSummaryRoutes,
    note: '欠费短信名单统计(含通道就绪状态)',
    guards: [{ at: '', menu: 'feeNotice' }],
  },
  {
    path: '/api/feeNotice-send',
    router: feeNoticeSendRoutes,
    note: '欠费短信发送(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'feeNotice', fn: 'feeNotice', action: 'send' } }],
  },
  {
    // 运营商回执推送口:调用方是阿里云 / 自建网关,不可能携带本系统 JWT,天然只能 loginOnly;
    // 真正的鉴权在路由内部(每租户独立的 reportToken 等值校验 + 可选 IP 白名单),
    // 故这里必须显式声明豁免理由,让注册表体检认得它不是漏写守卫 20261213 新增,
    path: '/api/sms-report',
    router: feeNoticeReportRoutes,
    note: '短信回执回调(免登录;路由内 token + IP 双重校验)',
    loginOnlyWrites: '运营商回执推送不带 JWT,鉴权由路由内的每租户 reportToken 与 IP 白名单承担',
    guards: [
      {
        at: '',
        loginOnly: true,
        reason: '第三方回执推送无法携带本系统 token,等价性校验在路由内完成(sms-report/:dataBase)',
      },
    ],
  },

  // ==================== 短信提醒设置(菜单 102107) ====================
  // 读(含脱敏后的现网配置)按菜单放行,便于普通操作员确认“签名/模板有没有配好”;
  // 写动作会改动通道凭证与回执 token(改错等于把全园提醒发到错号码/被别人顶替回执),
  // 统一按功能级权限 smsConfig.setting 收口,只给园区负责人 20261213 新增,
  {
    path: '/api/smsConfig-query',
    router: smsConfigQueryRoutes,
    note: '短信通道配置取数(密钥脱敏)',
    guards: [{ at: '', menu: 'smsConfig' }],
  },
  {
    path: '/api/smsConfig-save',
    router: smsConfigSaveRoutes,
    note: '短信通道配置保存(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'smsConfig', fn: 'smsConfig', action: 'setting' } }],
  },
  {
    path: '/api/smsConfig-test',
    router: smsConfigTestRoutes,
    note: '短信通道连通性测试(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'smsConfig', fn: 'smsConfig', action: 'setting' } }],
  },
  {
    path: '/api/smsConfig-resetToken',
    router: smsConfigResetTokenRoutes,
    note: '重生成回执 token(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'smsConfig', fn: 'smsConfig', action: 'setting' } }],
  },

  // ==================== 下葬取数(供墓位业务详情聚合与下葬查询页) ====================
  // 墓区下葬登记页(菜单 103103)已下线:单条下葬记录的增删改均走 /api/gravePlotBusiness-{save,delete},
  // 旧旁路不维护墓位锁定/联系人同步/管理期限重排,与新页双写只会让两套口径继续分叉,
  {
    path: '/api/buried-query',
    router: buriedQueryROutes,
    note: '下葬记录取数(详情聚合;登记页已下线)',
    guards: [{ at: '', menu: 'buriedQuery', queryDetail: true, ownership: ownRoomScope }],
  },

  // ==================== 墓位迁出(菜单 103106) ====================
  {
    path: '/api/transferOut-save',
    router: transferOutSaveROutes,
    note: '迁出新建/修改(功能级权限)',
    guards: [
      { at: '/insert', functionPower: { menu: 'transferOut', action: 'create' }, ownership: ownRoomScope },
      { at: '/update', functionPower: { menu: 'transferOut', action: 'modify' }, ownership: ownRoomScope },
    ],
  },
  {
    path: '/api/transferOut-query',
    router: transferOutQueryROutes,
    // 详情放行(二轮 P1-3):前端 useRoomDetail 并行拉的第七类即本前缀裸 /(按墓位查迁出记录),
    // 此前只登记了 anyMenu 严格口径,仅有其它墓位菜单的操作员点详情会因这一路 403 使整个详情打不开;
    // 同时补上 ownRoomScope:裸 / 只按 idRoom 取数,原口径缺归属校验,限定区域的操作员可读它区墓位的迁出记录,
    note: '迁出记录取数(业务页与迁出查询页共用,含墓位详情迁出卡片)',
    guards: [{ at: '', anyMenu: ['transferOut', 'transferOutQuery'], queryDetail: true, ownership: ownRoomScope }],
  },
  {
    path: '/api/transferOut-delete',
    router: transferOutDeleteROutes,
    note: '迁出记录作废(功能级权限)',
    guards: [{ at: '', functionPower: { menu: 'transferOut', action: 'delete' }, ownership: ownTransferOutScope }],
  },

  // ==================== 管理费收款取数(旧页 103108 已下线) ====================
  // 管理费的新增/修改/删除已迁入墓位业务卡片「管理期」入口,写操作统一走 /api/gravePlotBusiness-{save,delete}(body.type=adminfee),
  // 菜单与功能权限挂在存活的「墓位业务」(103101),本前缀只服务墓位业务页记录列表与墓位详情聚合 20261203 调整,
  {
    path: '/api/adminfee-query',
    router: adminfeeQueryROutes,
    note: '管理费记录取数(旧收款页已下线)',
    guards: [{ at: '', menu: 'gravePlotBusiness', queryDetail: true, ownership: ownRoomScope }],
  },

  // ==================== 联系人取数(供墓位业务详情聚合与联系人查询页) ====================
  // 墓位联系登记页(菜单 103105)已下线:联系人的新增/修改/删除均走 /api/gravePlotBusiness-{save,delete}(type=contacts),
  // 旧旁路不做同墓位重名拦截也不同步 room.contacts 聚合,
  {
    path: '/api/contacts-query',
    router: contactsQueryROutes,
    note: '联系人取数(详情聚合;登记页已下线)',
    guards: [{ at: '', menu: 'contactsQuery', queryDetail: true, ownership: ownRoomScope }],
  },

  // ==================== 预定取数(供墓位业务详情聚合) ====================
  // 墓区预定登记页(菜单 103104)已下线:预定的新建/修改/删除统一走 /api/gravePlotBusiness-{save,delete}(type=reserve),
  // 本前缀只留详情取数(旧独立预定页下线后由墓位业务页承接),菜单挂存活的「墓位业务」作为非详情路径的兜底口径 20261023 调整,
  {
    path: '/api/reserve-query',
    router: reserveQueryROutes,
    note: '预定记录取数(详情聚合;登记页已下线)',
    guards: [{ at: '/get-by-room', ownership: ownRoomScope }, { at: '', menu: 'gravePlotBusiness', queryDetail: true }],
  },

  // ==================== 账户权限与首页 ====================
  {
    path: '/api/accountPower-save',
    router: accountPowerSaveROutes,
    note: '账户(租户)菜单权限保存(仅平台管理员)',
    globalScope: 'gm_data_000.account',
    innerGuards: ['platformAdmin'],
    guards: [{ at: '', platformOnly: true }],
  },
  {
    path: '/api/accountPower-query',
    router: accountPowerQueryROutes,
    note: '账户菜单权限读取(仅平台管理员)',
    globalScope: 'gm_data_000.account',
    innerGuards: ['platformAdmin'],
    guards: [{ at: '', platformOnly: true }],
  },
  {
    path: '/api/dashboard-query',
    router: dashboardQueryROutes,
    note: '首页统计',
    guards: [{ at: '', loginOnly: true, reason: '首页统计为只读聚合且已按当前身份取数,历史口径仅需登录' }],
  },
];

// 拼接挂载全路径:at 为空即整前缀,否则前缀 + 子路径(与迁移前 index.js 里手写的字符串逐字一致),
function buildMountPath(path, at) {
  if (!at || at === '') {
    return path;
  }
  return path + at;
}

// 校验单个守卫项的口径合法性:注册表是安全配置的唯一事实来源,写法歧义(如同时给 menu 与 anyMenu、
// loginOnly 不给理由)必须在启动时立刻炸出来,而不是等到线上少了一道鉴权才发现 20261021 新增,
function assertGuardEntry(entry, guard) {
  const label = `${entry.path}${guard.at || ''}`;
  // 口径合法组合:page 级权限(menu / anyMenu 二选一)可与 platformOnly 叠加(如全局管理接口需“仅平台管理员
  // 且具备菜单权限”);loginOnly 与任何权限口径互斥(否则豁免意图不明),
  const hasMenu = Boolean(guard.menu);
  const hasAnyMenu = Boolean(guard.anyMenu);
  const hasFunctionPower = Boolean(guard.functionPower);
  const hasAdminOnly = Boolean(guard.adminOnly);
  // 两把管理员锁同时声明等于口径不可读(实际生效的是更严的 platformOnly),直接判为配置错误 20261026 新增,
  if (guard.platformOnly && hasAdminOnly) {
    throw new Error(`路由注册表守卫配置错误(${label}):platformOnly 与 adminOnly 不能同时声明`);
  }
  if (hasMenu && hasAnyMenu) {
    throw new Error(`路由注册表守卫配置错误(${label}):menu 与 anyMenu 不能同时声明`);
  }
  // functionPower 自带菜单(useMenu)校验,与 menu/anyMenu 同时声明属冗余(会出现两套菜单口径),
  if (hasFunctionPower && (hasMenu || hasAnyMenu)) {
    throw new Error(`路由注册表守卫配置错误(${label}):functionPower 已含菜单校验,不得再声明 menu/anyMenu`);
  }
  if (hasFunctionPower) {
    const fp = guard.functionPower;
    if (!fp.menu) {
      throw new Error(`路由注册表守卫配置错误(${label}):functionPower 必须声明 menu`);
    }
    if (!permissionTemplate.isFunctionMenu(fp.menu)) {
      throw new Error(`路由注册表守卫配置错误(${label}):functionPower 的 menu '${fp.menu}' 未纳入功能级管控(menu.powerConfig 模板)`);
    }
    if (fp.fn && !permissionTemplate.isValidFn(fp.menu, fp.fn)) {
      throw new Error(`路由注册表守卫配置错误(${label}):functionPower 的 fn '${fp.fn}' 不在菜单 '${fp.menu}' 的功能模板内`);
    }
    if (fp.fn && fp.action && !permissionTemplate.isValidAction(fp.menu, fp.fn, fp.action)) {
      throw new Error(`路由注册表守卫配置错误(${label}):functionPower 的 action '${fp.action}' 不属于 '${fp.menu}.${fp.fn}'`);
    }
    // fn 缺省时由运行期解析(墓位业务按 type,单功能菜单按菜单名),此处仍校验动作至少存在于该菜单某个功能内,
    // 防止注册表写进模板里根本不存在的动作(如 create 拼成 creat)而要到运行期才静默放行,
    if (!fp.fn && fp.action) {
      const actionKnown = permissionTemplate
        .getFunctions(fp.menu)
        .some((fn) => permissionTemplate.getFunctionActions(fp.menu, fn).includes(fp.action));
      if (!actionKnown) {
        throw new Error(`路由注册表守卫配置错误(${label}):functionPower 的 action '${fp.action}' 不属于菜单 '${fp.menu}' 的任何功能`);
    }
    }
  }
  if (guard.loginOnly && (hasMenu || hasAnyMenu || hasFunctionPower || guard.platformOnly || hasAdminOnly)) {
    throw new Error(`路由注册表守卫配置错误(${label}):loginOnly 不得与权限口径同时声明`);
  }
  const hasPermission = hasMenu || hasAnyMenu || hasFunctionPower || Boolean(guard.platformOnly) || hasAdminOnly;
  if (!hasPermission && !guard.loginOnly) {
    // 允许“纯归属校验”的守卫项(无权限字段),但必须锁定具体子路径,否则等于整前缀无权限声明,
    if (!guard.ownership || !guard.at) {
      throw new Error(`路由注册表守卫配置错误(${label}):无权限口径的守卫必须带 ownership 且指定非空 at`);
    }
  }
  if (guard.queryDetail && !guard.menu && !guard.anyMenu) {
    throw new Error(`路由注册表守卫配置错误(${label}):queryDetail 必须搭配 menu 或 anyMenu 使用`);
  }
  if (guard.openPaths && !guard.menu) {
    throw new Error(`路由注册表守卫配置错误(${label}):openPaths 必须搭配 menu 使用`);
  }
  if (guard.loginOnly && !guard.reason) {
    throw new Error(`路由注册表守卫配置错误(${label}):loginOnly 豁免必须写明 reason`);
  }
  if (guard.at && guard.at !== '' && !guard.at.startsWith('/')) {
    throw new Error(`路由注册表守卫配置错误(${label}):at 必须以 / 开头或为空串`);
  }
}

// 由守卫声明构造实际中间件链:区域归属排在权限之前(与迁移前挂载顺序一致),
// loginOnly 返回空链(全局登录闸门已在 index.js 完成)20261021 新增,
function buildGuardMiddlewares(guard) {
  const middlewares = [];
  if (guard.ownership) {
    middlewares.push(rbac.requireRegionOwnership(guard.ownership));
  }
  if (guard.platformOnly) {
    middlewares.push(rbac.requirePlatformAdmin);
  }
  // 管理员账号锁:不限租户的 isAccount=1,与上一把的区别见文件头 adminOnly 说明 20261026 新增,
  if (guard.adminOnly) {
    middlewares.push(rbac.requireAccountAdmin);
  }
  if (guard.queryDetail) {
    middlewares.push(rbac.requireQueryPowerWithDetail(guard.menu || guard.anyMenu));
  } else if (guard.anyMenu) {
    middlewares.push(rbac.requirePowerByAnyMenuName(...guard.anyMenu));
  } else if (guard.menu) {
    middlewares.push(rbac.requirePowerByMenuName(guard.menu, guard.openPaths));
  } else if (guard.functionPower) {
    // fn 缺省时由 rbac 运行期按 catalog 从 body/query 的 type 解析;action 由注册表按子路径显式声明,
    middlewares.push(rbac.requireFunctionPower(guard.functionPower.menu, {
      fn: guard.functionPower.fn,
      action: guard.functionPower.action,
    }));
  }
  return middlewares;
}

// 枚举一个 Express Router 内部真实声明的路由(路径 + 方法),用于把“注册表声明的守卫”与
// “路由实际提供的接口”逐条比对——否则在 room/save.js 里新增一个 POST 接口而忘了在注册表登记守卫,
// 静态看表仍然完全成立 20261021 新增,
function listRouterRoutes(router) {
  const stack = (router && router.stack) || [];
  return stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      subPath: layer.route.path,
      methods: Object.keys(layer.route.methods).map((method) => method.toUpperCase()),
    }));
}

// 路由内部守卫的名称表(审查修复 20261021 二轮 P2-11):条目 innerGuards 写的是左边这种与实现无关的口径名,
// 右边是它在 rbac 里的函数名;内省靠函数名比对(具名函数声明的 .name 不会被 require/导出搬运丢掉),
// 只涵盖 router.use(fn) 形态;handler 体内自行判定的写法(如 device.js 的 requireAdmin)不在栈上、检测不到,
// 那类口径必须由条目自己的 guards 声明承担(本机制的局限,已在注释里如实写明),
const INNER_GUARD_KINDS = {
  platformAdmin: 'requirePlatformAdmin',
};
const INNER_GUARD_NAMES = new Set(Object.values(INNER_GUARD_KINDS));

// 内省一个 router 文件里自己 router.use 上去的守卫(返回已识别的口径名升序列表),
function listRouterInnerGuards(router) {
  const stack = (router && router.stack) || [];
  const kinds = new Set();
  stack.forEach((layer) => {
    if (layer.route) {
      return;
    }
    const handle = layer.handle;
    if (typeof handle !== 'function' || !INNER_GUARD_NAMES.has(handle.name)) {
      return;
    }
    Object.keys(INNER_GUARD_KINDS).forEach((kind) => {
      if (INNER_GUARD_KINDS[kind] === handle.name) {
        kinds.add(kind);
      }
    });
  });
  return [...kinds].sort();
}

// 写接口口径以方法定为准(而非路径名正则):P0-1 已将破坏性 GET 全部改为 POST,
// 因此 POST/PUT/PATCH/DELETE/all 均视为写,只有 GET/HEAD/OPTIONS 算读 20261021 新增,
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE', 'ALL'];

function isWriteMethod(methods) {
  return methods.some((method) => WRITE_METHODS.includes(method));
}

// 去掉末尾斜杠后比对路径(路由内部 router.post('/',…) 的 layer.path 就是 '/'),
function normalizePath(path) {
  const text = String(path || '');
  return text.length > 1 && text.endsWith('/') ? text.slice(0, -1) : text;
}

// 守卫挂载路径是否罩住该实际接口:完全相等,或作为其路径前缀(app.use('/api/room-save', mw)
// 同样拦得住 /api/room-save/insert,这与 Express 实际匹配行为一致),
function guardCoversRoute(guardMountPath, routeFullPath) {
  const guardPath = normalizePath(guardMountPath);
  const routePath = normalizePath(routeFullPath);
  return routePath === guardPath || routePath.startsWith(guardPath + '/');
}

// 是否属于“真实权限口径”:adminOnly(isAccount=1,不限租户)也是管理员锁,漏算会让设备白名单
// 的三个写接口在启动体检里被当成“仅登录即可调用”而报错 20261026 补充,
function guardHasRealPermission(guard) {
  return (
    Boolean(guard.menu) ||
    Boolean(guard.anyMenu) ||
    Boolean(guard.platformOnly) ||
    Boolean(guard.adminOnly) ||
    Boolean(guard.functionPower)
  );
}

// 详情聚合放行名单与注册表逐项对账(审查修复 20261021 二轮 P1-3):两张表任一侧单独改动都会造成口径不一致 ——
// 白名单登了前缀但该前缀没挂 queryDetail(详情仍打不开),或挂了 queryDetail 却无白名单条目(宽松口径泄向非详情路径),
// 其中“白名单指向未挂载前缀”需要全表视角,故仅在体检真实注册表整体时运行(测试注入的 fixture 清单不含这些前缀,不应误报),
// 反向两项逐条目即可判定,对 fixture 同样生效,保留给反向用例做“牙齿” 20261021 二轮调整,
function auditDetailAggregateRoutes(routes, mountedPaths, isFullRegistry) {
  const violations = [];
  const detailRoutes = rbac.DETAIL_AGGREGATE_ROUTES || [];
  const queryDetailPaths = new Set();
  for (const entry of routes) {
    for (const guard of entry.guards || []) {
      if (guard.queryDetail) {
        queryDetailPaths.add(normalizePath(entry.path));
      }
    }
  }
  const detailPrefixes = new Set(detailRoutes.map((rule) => normalizePath(rule.prefix)));
  if (isFullRegistry) {
    detailPrefixes.forEach((prefix) => {
      if (!mountedPaths.has(prefix)) {
        violations.push(`详情白名单指向未挂载的前缀:${prefix}`);
      }
      if (!queryDetailPaths.has(prefix)) {
        violations.push(`详情白名单前缀未在注册表登记 queryDetail 守卫:${prefix}`);
      }
    });
  }
  queryDetailPaths.forEach((prefix) => {
    if (!detailPrefixes.has(prefix)) {
      violations.push(`挂了 queryDetail 的前缀没有对应的详情白名单条目:${prefix}`);
    }
  });
  // 白名单里每个 prefix+path 必须真实存有一条 GET 路由,否则登记的是死路径(宽松口径永远不命中,排障时很难看出),
  detailRoutes.forEach((rule) => {
    const entry = routes.find((item) => normalizePath(item.path) === normalizePath(rule.prefix));
    if (!entry) {
      return;
    }
    const expectedPath = normalizePath(rule.prefix + rule.path);
    const hasRoute = listRouterRoutes(entry.router).some(
      (route) => route.methods.includes('GET') && normalizePath(entry.path + route.subPath) === expectedPath,
    );
    if (!hasRoute) {
      violations.push(`详情白名单条目没有对应的 GET 路由:${rule.prefix}${rule.path}`);
    }
  });
  return violations;
}

// 注册表体检:返回全部配置违规描述(空数组即合格)。启动与测试都跑这一套断言,
// 目的是把“守卫必须先注册”与“写接口必须有权”从人工纪律上升为不可绕过的前置条件 20261021 新增,
function auditRouteRegistry(routes = ROUTES) {
  const violations = [];
  const mountedPaths = new Set();
  for (const entry of routes) {
    if (!entry.path || !entry.router) {
      violations.push(`条目缺少 path 或 router:${JSON.stringify({ path: entry.path, note: entry.note })}`);
      continue;
    }
    if (!entry.note) {
      violations.push(`条目缺少 note 说明(该接口做什么/权限口径来源):${entry.path}`);
    }
    if (mountedPaths.has(normalizePath(entry.path))) {
      violations.push(`同一前缀重复挂载:${entry.path}`);
    }
    mountedPaths.add(normalizePath(entry.path));
    const guards = Array.isArray(entry.guards) ? entry.guards : [];
    if (guards.length === 0) {
      violations.push(`条目未声明任何守卫(至少需显式 loginOnly + reason):${entry.path}`);
      continue;
    }
    for (const guard of guards) {
      try {
        assertGuardEntry(entry, guard);
      } catch (error) {
        violations.push(error.message);
      }
    }
    // 路由内部守卫与条目 innerGuards 声明双向对账(二轮 P2-11):
    // router 里 router.use 了一道已知守卫而条目没写 → 权限口径在注册表(唯一事实来源)里隐形,
    // 条目写了却 router 里找不到 → 声明已与实际实现漂移(多半是内部那行被删了),两个方向都必须报错,
    const declaredInner = Array.isArray(entry.innerGuards) ? entry.innerGuards.map((kind) => String(kind)) : [];
    declaredInner
      .filter((kind) => !Object.prototype.hasOwnProperty.call(INNER_GUARD_KINDS, kind))
      .forEach((kind) => violations.push(`条目 ${entry.path} 声明了未知的 innerGuards:${kind}(名称表见 INNER_GUARD_KINDS)`));
    const actualInner = listRouterInnerGuards(entry.router);
    const undeclaredInner = actualInner.filter((kind) => !declaredInner.includes(kind));
    if (undeclaredInner.length > 0) {
      violations.push(`条目 ${entry.path} 的 router 内部存在未登记的守卫:${undeclaredInner.join(',')}(权限口径必须在注册表可见)`);
    }
    const ghostInner = declaredInner.filter((kind) => !actualInner.includes(kind));
    if (ghostInner.length > 0) {
      violations.push(`条目 ${entry.path} 声明的 innerGuards 在 router 内部并不存在:${ghostInner.join(',')}(口径已与实际实现漂移)`);
    }
    // 全局共享表入口对账(审查修复 20261021 三轮 P1-1):字段含义见条目字段 globalScope 说明——
    // “租户没被授该菜单”是数据层配置,改一行就能绕过;将其升为启动期硬约束,新登记一个全局表接口
    // 却忘收权限时直接启动失败,而不是等到线上发生跨租户读取才发现,
    if (entry.globalScope) {
      const scopeLabel = String(entry.globalScope);
      const hasPlatformLock = guards.some((guard) => !guard.at && guard.platformOnly);
      const hasAdminLock = guards.some((guard) => !guard.at && guard.adminOnly);
      if (!hasPlatformLock && !hasAdminLock) {
        violations.push(`条目 ${entry.path} 读写全局共享表 ${scopeLabel},却未按整前缀声明 platformOnly/adminOnly(全局表接口漏一道锁即是跨租户读写全平台数据)`);
      }
      // 放宽口径(adminOnly:不限租户的管理员)允许,但必须写明理由:“把锁换松”本身不报错,
      // 等于悄悄扩大全局表的可写人群,故要求留下痕迹 20261026 新增,
      if (hasAdminLock && !hasPlatformLock) {
        const relaxReason = typeof entry.globalScopeRelaxReason === 'string' ? entry.globalScopeRelaxReason.trim() : '';
        if (!relaxReason) {
          violations.push(`条目 ${entry.path} 把全局共享表 ${scopeLabel} 的整前缀锁放宽为 adminOnly(不限租户),必须用条目字段 globalScopeRelaxReason 写明理由`);
        }
      }
      guards
        .filter((guard) => guard.ownership)
        .forEach((guard) =>
          violations.push(
            `条目 ${entry.path}${guard.at || ''} 为全局共享表 ${scopeLabel},不得声明 ownership(全局表没有 region 列可查,区域归属校验只会静默放行)`,
          ),
        );
    }
    // 新建与修改的区域归属必须成对(审查修复 20261021 三轮 P1-2 的机器约束):二轮收口水平越权时
    // 只给 /update、/delete 挂了 ownership,/insert 集体漏着——“能改不能查”堵了,
    // “不能改但能给别区新增”还开着。四个业务条目已补齐,本规则保证以后新模块再漏时启动即失败,
    // 而不是靠人记住同一张表要改两处;全局表条目本就无 region 可查(上方已禁止 ownership),跳过,
    if (!entry.globalScope) {
      const ownedUpdateGuard = guards.find((guard) => /\/update$/.test(guard.at || '') && guard.ownership);
      const unownedInserts = guards.filter((guard) => /\/insert$/.test(guard.at || '') && !guard.ownership);
      const hasExempt = typeof entry.insertOwnershipExempt === 'string' && entry.insertOwnershipExempt.length > 0;
      if (ownedUpdateGuard && unownedInserts.length > 0 && !hasExempt) {
        unownedInserts.forEach((guard) =>
          violations.push(
            `条目 ${entry.path}${guard.at} 未声明 ownership,而同条目 ${ownedUpdateGuard.at} 已按区域归属收窄:跨区新建等于绕开同一道闸(确有豁免理由请写进条目字段 insertOwnershipExempt)`,
          ),
        );
      }
      // 反向对账:豁免理由不得长驻——一旦 /insert 补上了归属或条目本就无新建,理由就该跟着删掉,
      if (hasExempt && (unownedInserts.length === 0 || !ownedUpdateGuard)) {
        violations.push(`条目 ${entry.path} 声明了 insertOwnershipExempt 但已无需要豁免的 /insert(豁免理由已与实际实现漂移)`);
      }
    }
    for (const route of listRouterRoutes(entry.router)) {
      const routeFullPath = normalizePath(entry.path + route.subPath);
      const covered = guards.filter((guard) => guardCoversRoute(buildMountPath(entry.path, guard.at), routeFullPath));
      if (covered.length === 0) {
        violations.push(`接口 ${route.methods.join('|')} ${routeFullPath} 未登记任何守卫,将无鉴权裸奔`);
        continue;
      }
      if (isWriteMethod(route.methods) && !covered.some((guard) => guardHasRealPermission(guard)) && !entry.loginOnlyWrites) {
        violations.push(`写接口 ${route.methods.join('|')} ${routeFullPath} 仅靠登录即可调用:要么补权限守卫,要么在条目里写明 loginOnlyWrites 理由`);
      }
      // 纳入功能级管控(menu.powerConfig 模板非空)的菜单,其写接口必须走功能级权限(functionPower),不得回退到粗粒度
      // menu(useMenu 全权),否则又会出现"开通菜单=该菜单所有动作可用"的失控;取数(query)为只读不受约束 20261023 新增,
      // 泛化自原先仅 gravePlotBusiness 的断言,现覆盖 transferOut/adminfee/managementPeriod/operator 等单功能菜单,
      if (isWriteMethod(route.methods) && !covered.some((guard) => guard.functionPower)) {
        // 部分菜单按设计只对“新建”做功能级收口(如 room 仅 create 按钮受权限列控制),其余写接口仍按菜单粗粒度
        // 守卫(其 modify/delete UI 按业务态而非权限列门控,收紧会让可见按钮 403),条目声明 partialFunctionMenu 显式豁免,
        if (entry.partialFunctionMenu) {
          continue;
        }
        const declaredMenus = new Set();
        covered.forEach((guard) => {
          if (guard.menu) {
            declaredMenus.add(guard.menu);
          }
          (guard.anyMenu || []).forEach((name) => declaredMenus.add(name));
        });
        const functionMenu = [...declaredMenus].find((name) => permissionTemplate.isFunctionMenu(name));
        if (functionMenu) {
          violations.push(`功能级管控菜单 '${functionMenu}' 的写接口 ${route.methods.join('|')} ${routeFullPath} 必须走 functionPower(功能级权限),不得仅用 menu`);
        }
      }
    }
  }
  // 详情聚合放行名单与注册表逐项对账(审查修复 20261021 二轮 P1-3):需要对全表视角的部分只在体检真实注册表时运行,
  // 其余反向对账对 fixture 清单也成立,详见 auditDetailAggregateRoutes 注释 20261021 新增,
  violations.push(...auditDetailAggregateRoutes(routes, mountedPaths, routes === ROUTES));
  return violations;
}

// 单表驱动挂载:每个条目先挂守卫再挂业务路由,因此“守卫必须先注册”这一隐式约束
// 从此由代码保证而非人工纪律;条目之间互不干扰(Express 按各自前缀匹配)20261021 新增,
function mountApiRoutes(app, routes = ROUTES) {
  // 启动即体检:注册表是全站鉴权的唯一事实来源,配置歧义必须在启动时炸掉,而不是留到线上少一道鉴权,
  const violations = auditRouteRegistry(routes);
  if (violations.length > 0) {
    throw new Error(`路由注册表校验未通过:\n- ${violations.join('\n- ')}`);
  }
  for (const entry of routes) {
    for (const guard of entry.guards || []) {
      const middlewares = buildGuardMiddlewares(guard);
      if (middlewares.length > 0) {
        app.use(buildMountPath(entry.path, guard.at), ...middlewares);
      }
    }
    app.use(entry.path, entry.router);
  }
  return app;
}

module.exports = {
  ROUTES,
  mountApiRoutes,
  auditRouteRegistry,
  listRouterRoutes,
  isWriteMethod,
  guardCoversRoute,
  normalizePath,
  buildMountPath,
  // 导出供用例复用:详情聚合放行(P1-3)的矩阵用例必须跑注册表里真实的守卫条目,
  // 而不是在测试里重抄一遍“先归属后菜单”的组装顺序,否则测试只能证明自己, 20261021 二轮新增,
  buildGuardMiddlewares,
  // 导出供用例与审计脚本内省路由内部守卫(二轮 P2-11),
  listRouterInnerGuards,
  INNER_GUARD_KINDS,
};
