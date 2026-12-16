/**
 * 前端权限的**唯一事实源**。
 *
 * 为什么要有这个文件：在此之前，`users.role` 只在「角色设置」页里读写，
 * 别处**没有任何地方消费它** —— 没有守卫、没有菜单过滤，等于没有权限管理。
 * 这里把「角色 → 能去哪」收敛成一张表，**路由守卫和侧边栏菜单共用它**，
 * 避免"菜单藏了但直链能进"或"守卫拦了但菜单还在"这类两处口径不一致的问题。
 *
 * 数据来源：`users.role`（text 字段，PB 迁移 1788261869 新增 / 1789118612 设默认 `normal`）。
 */

// 页面级授权的运行时覆盖表（「规则设置 → 权限设置」勾选保存后生效，见 utils/routeAccess）。
// 放这里而不是各消费方：守卫 / 菜单 / 角色设置页的 canAccess 自动同口径，不会两处跑偏。
import { PROTECTED_PATHS, routeAccessPathsOf } from '@/utils/routeAccess'

/**
 * 权限档位（即 `users.role` 里存的值）。
 * 与「角色设置」页 `roleSetting.vue` 的 roleList 一一对应：
 *   superAdmin = 超级管理员 / approval = 管理员 / approver = 审批人员 /
 *   deptApprover = 部门审批人 / normal = 一般员工
 *
 * 审批人员 / 部门审批人的**单据范围**由 approverIdentity（utils/approverIdentity：
 * 人员配置 + 覆盖表）自动判定，不占档位；档位只管**页面访问** ——
 * 两档 = 一般员工的页面范围 ∪ 审批工作台（/home），用于办流到手上的单。
 */
export type AppRole = 'superAdmin' | 'approval' | 'approver' | 'deptApprover' | 'normal'

/** 档位中文名（提示文案 / 日志用） */
export const ROLE_LABELS: Record<AppRole, string> = {
  superAdmin: '超级管理员',
  approval: '管理员',
  approver: '审批人员',
  deptApprover: '部门审批人',
  normal: '一般员工',
}

/**
 * 把 `users.role` 的原始值收敛成五档。
 *
 * ⚠️ 未知值、空值、字段没设（历史用户）**一律按最低档** `normal` 处理 ——
 *    权限判断必须 fail-closed：宁可少给，不能因为数据脏就放行。
 */
export function normalizeRole (raw?: string | null): AppRole {
  return raw === 'superAdmin' || raw === 'approval' || raw === 'approver' || raw === 'deptApprover'
    ? raw
    : 'normal'
}

/** 五档都有权限的路由（写全，避免下面重复） */
const ALL_ROLES: AppRole[] = ['superAdmin', 'approval', 'approver', 'deptApprover', 'normal']
/** 管理员及以上（超级管理员 + 管理员） */
const ADMIN_UP: AppRole[] = ['superAdmin', 'approval']
/**
 * 审批链路上的人员（管理员 + 审批人员 + 部门审批人）：
 * 只比「一般员工」多一个审批工作台（/home），编排类页面仍不给 —— 那是 ADMIN_UP 的领地。
 */
const APPROVER_UP: AppRole[] = ['superAdmin', 'approval', 'approver', 'deptApprover']

/**
 * 路由路径 → 允许的档位。
 *
 * 口径（按需求）：
 *   · 超级管理员：全部，含「角色设置」；
 *   · 管理员：除「角色设置」外全部；
 *   · 审批人员/部门审批人：一般员工的页面 + 审批工作台（/home，办自己名下的单）；
 *   · 一般员工：我的审批单 / 分析 / 数据 / 设置 / 说明文档
 *     （外加从"我的审批单"点进去的审批详情页，否则员工连自己的单子都打不开）。
 *
 * ⚠️ 未列出的路由**不拦**：宁可漏拦一个新页面，也不要因为忘了登记就把人锁在外面。
 *    新增页面时，请在这里补一行。
 * ⚠️ 键必须与 `router/index.ts` 里的 `path` **完全一致**（如子路由是 `/home/newStream`）。
 */
const ROUTE_ROLES: Record<string, AppRole[]> = {
  // 只有超级管理员
  '/roleSetting': ['superAdmin'],

  // 审批链路上的人员都能进工作台（审批人员/部门审批人要在这里办流到手上的单）；
  // 编排类页面（newStream/workStream 等）仍只给管理员及以上
  '/home': APPROVER_UP,
  '/home/newStream': ADMIN_UP,
  '/workStream': ADMIN_UP,
  // 「测算」页（/lossCalc）：从工作流表格行内进入，权限随 workStream 同档
  '/lossCalc': ADMIN_UP,
  '/approvalModel': ADMIN_UP,
  '/createStream': ADMIN_UP,
  '/editStream': ADMIN_UP,
  '/editRule': ADMIN_UP,
  // 「模拟运行」（/mockRun）：只读演练审批流，但会摊开模板编排/审批人/条件 —— 与审批模板页同档
  '/mockRun': ADMIN_UP,
  // 「费用设置」（/feeSettings）：运营参考费率表（FBA 配送费），管理员及以上维护/查看
  '/feeSettings': ADMIN_UP,

  // 五档都能进
  '/': ALL_ROLES,
  '/mine': ALL_ROLES,
  '/analyze': ALL_ROLES,
  '/setDatas': ALL_ROLES,
  '/userSetting': ALL_ROLES,
  '/logic': ALL_ROLES,
  // 「我的审批单」点进去的详情/审批页：员工必须能进
  '/approvalPage': ALL_ROLES,
  '/approvalDetail': ALL_ROLES,
  // 「独立审批」办理页（表格视图）：独立审批的办理人往往是普通员工
  '/singleJudge': ALL_ROLES,
}

/** 没权限时往哪送：取该档位的**首页**，避免又落在一个它进不去的地方（会来回跳） */
const ENTRY_PATH: Record<AppRole, string> = {
  superAdmin: '/home',
  // 审批人员/部门审批人也从工作台进（那里有他们名下的在办单）
  approval: '/home',
  approver: '/home',
  deptApprover: '/home',
  // 员工看不到「所有审批单」，落在「我的审批单」
  normal: '/mine',
}

/**
 * 该档位能不能进这个路径。
 *
 * 判定顺序：
 *   1. 运行时覆盖（「权限设置」勾选保存过该角色）：**勾了才放行**——勾选清单就是
 *      全部授权；保底页（各角色入口页 + 超管的 /roleSetting，见 utils/routeAccess
 *      的 PROTECTED_PATHS）无条件放行，防止把人锁死在门外；
 *   2. 没有覆盖 → 静态表原口径：未登记的路由放行（fail-open，见 ROUTE_ROLES 说明）。
 *
 * 覆盖表由「规则设置 → 权限设置」保存后经 stores/routeAccess 注册（registerRouteAccessOverrides）；
 * 读失败/没配过时这里自然回落静态表，守卫、菜单、按钮门控共用同一判定。
 */
export function canAccess (role: AppRole, path: string): boolean {
  const allowed = routeAccessPathsOf(role)
  if (allowed) {
    return allowed.includes(path) || PROTECTED_PATHS[role].includes(path)
  }
  return !ROUTE_ROLES[path] || ROUTE_ROLES[path].includes(role)
}

/** 该档位的入口页（登录后跳转、以及被拦后的兜底） */
export function entryPath (role: AppRole): string {
  return ENTRY_PATH[role]
}

/**
 * 操作级权限（动作 → 允许的档位）。
 *
 * 为什么还要一张表：`ROUTE_ROLES` 管的是"能不能进这个页面"，而**同一个页面里
 * 往往还有更敏感的动作** —— 「数据」页三档都能进（员工要能查数据），
 * 但上传 BI 数据不该给他们：上传会按唯一键**删掉库里多出来的旧行**
 * （`uploadBiRows` 的 `prune`），是整库级别的写操作。
 * 别把"能进页面"当成"页面里什么都能做"。
 *
 * ⚠️ 口径与 `ROUTE_ROLES` **相反**：路由表里"未登记"是**放行**（宁可漏拦一个新页面，
 *    也别因为忘了登记把人锁在外面）；这里"未登记"必须**拒绝** ——
 *    漏登记一个动作等于悄悄给所有人开了个高权限操作，那是更糟的方向。
 */
const ACTION_ROLES = {
  /** 上传 BI 数据到库（会按唯一键删旧行） */
  'bi:upload': ADMIN_UP,
  /**
   * 清空 BI 数据（`bi_rows`）：只给超级管理员。
   *
   * 比上传更狠一档：上传还要选一个文件、还只替换文件覆盖到的行，这里是把整张表清空。
   * 好在 `bi_rows` 是 BI 的**镜像**，可以再同步回来；但一天之内全公司看不了数据，
   * 所以按"整库级操作"对待。
   * 服务端还会再校验一次（server/purgeData.ts 拿 token 问 PB 的 role），
   * 所以这张表是"界面别给人看到"，不是"权限的最终防线"。
   */
  'bi:purge': ['superAdmin'],

  /**
   * 同步快照（把 `bi_rows` 的真实列回填进 `data`）：只给超级管理员。
   *
   * 为什么给它单独一个动作、而不是并进 `bi:upload`：
   *   上传是"用一份文件替换数据"，快照同步是"把列的值搬进快照"——
   *   后者会**按列覆盖掉 data 里已有的值时可能把值写成 0**（金额类列实测与快照差 25%~70%，
   *   见 server/snapshotSync.ts 的 zeroOverwrites），是整库级的写操作，
   *   但没有"删行"的风险，所以与 `bi:purge`（清空）同档：超级管理员。
   */
  'bi:snapshot': ['superAdmin'],

  /**
   * 管理**所有**审批单（管理员及以上）：不受"这张单是不是我名下的"限制。
   *
   * 目前用在审批页右上角的「上一个 / 下一个」：一般员工只在自己名下的在办单里翻
   * （见 pages/approvalPage 的 queueAnchor），管理员及以上则在**所有在办单**里翻 ——
   * 需求口径是"管理员对所有的审批单有权限，不该有限制"。
   *
   * 为什么单列一个动作而不是并进 `approval:delete`：两者风险差着量级 ——
   * 这个只影响"能翻到哪些单"（看 / 跳转），删单是**不可恢复**的业务记录操作。
   */
  'approval:manageAll': ADMIN_UP,

  /**
   * 独立审批「代批」：只给超级管理员。
   *
   * 与 `approval:manageAll`（能**看到**所有独立审批环）刻意分开一档：
   * 代批会把结论**记到环内未提交成员名下**（pushIndependent 按 by=成员姓名对号回填），
   * 是替人做决定的写操作，风险高于"看得到"——与 `approval:delete` 同档，不给「管理员」。
   *
   * 留痕口径：意见统一标注「超级管理员某人代批」（见 useNodeSubmit 的 useIndependentSubmit）。
   */
  'approval:independent': ['superAdmin'],

  /**
   * 删除审批单（整条 `approval_chain` + 它的附件）：只给超级管理员。
   *
   * 比「清空 BI 数据」更要小心：`bi_rows` 是 BI 的镜像，删了还能再同步回来；
   * 审批单是**业务过程记录**，删了就真没了（没有回收站）。所以连"管理员"都不给。
   *
   * ⚠️ 同 `bi:purge`：这只是**界面礼貌**，真正的拦截在服务端
   * （server/orderDelete.ts 拿调用者的 token 去问 PocketBase role，
   *  而且这两个集合的 deleteRule 是空的，浏览器直删本来也删不掉）。
   */
  'approval:delete': ['superAdmin'],

  /**
   * 打开 PocketBase **自带后台**（顶栏「Collection」入口）：只给超级管理员。
   *
   * 后台里能直接浏览 / 修改**所有集合** —— users、审批单、BI 镜像全在里面，
   * 口径比 `bi:purge`（只清 `bi_rows`）还宽，所以与 `approval:delete` 同档，连"管理员"都不给。
   *
   * ⚠️ 这只是**界面礼貌**：后台本身要 PB 超管账号才能登录，而 PB 的 `_superusers`
   * 与应用里的 `users.role` **是两套东西**（服务端那些特权写操作用的 PB_ADMIN_* 就是前者）。
   * 这里拦的是"别让普通用户在界面上看见这个入口"，不是"拦住能进后台的人"。
   */
  'pb:admin': ['superAdmin'],
} as const

export type AppAction = keyof typeof ACTION_ROLES

/**
 * 操作的**展示元信息**（中文名 + 一句话说明）。
 *
 * 与 `ACTION_ROLES` 放在同一处维护：档位判定和给人看的说明只有一份事实源，
 * 「角色设置」页的「权限设置」区块直接消费它，不抄第二份。
 * Record 强制全键覆盖 —— 往 `ACTION_ROLES` 加了新动作却忘了补说明，类型检查直接报错。
 */
export const ACTION_META: Record<AppAction, { title: string, desc: string }> = {
  'bi:upload': { title: '上传 BI 数据', desc: '把 Excel 数据导入 BI 库（会按唯一键删掉库里多出来的旧行）' },
  'bi:purge': { title: '清空 BI 数据', desc: '清空整张 BI 镜像表，全公司当天看不了数据（可再从 BI 同步回来）' },
  'bi:snapshot': { title: '同步快照', desc: '把 BI 库的真实列回填进业务数据快照（按列覆盖，可能盖掉已有值）' },
  'approval:manageAll': { title: '管理所有审批单', desc: '不受"是不是我名下"限制：审批页可在所有在办单里查看与流转' },
  'approval:independent': { title: '独立审批代批', desc: '替未提交的环成员代为提交结论（意见留痕标注代批人）' },
  'approval:delete': { title: '删除审批单', desc: '删除整条审批单及其附件，业务过程记录不可恢复' },
  'pb:admin': { title: '打开数据库后台', desc: '打开 PocketBase 自带后台，可直接浏览与修改所有集合' },
}

/**
 * 该档位能不能做这个动作。
 * 未知动作返回 **false**（fail-closed，理由见 `ACTION_ROLES` 的说明）——
 * 传错动作名的后果是"少给了权限"，而不是"悄悄放行"。
 */
export function canAct (role: AppRole, action: AppAction): boolean {
  const allowed: readonly AppRole[] | undefined = ACTION_ROLES[action]
  return allowed ? allowed.includes(role) : false
}

/**
 * 该档位允许的**全部动作**（带中文名与说明）。
 *
 * 「角色设置」页「权限设置」区块的取数口：页面不去翻 `ACTION_ROLES`，
 * 只按角色问这一层。顺序即 `ACTION_ROLES` 的声明顺序（上传/清空/快照 → 审批三动作 → 后台）。
 */
export function allowedActionsOf (role: AppRole): Array<{ key: AppAction, title: string, desc: string }> {
  return (Object.keys(ACTION_ROLES) as AppAction[])
    .filter(key => canAct(role, key))
    .map(key => ({ key, ...ACTION_META[key] }))
}

/**
 * 登录后能不能回跳到这个地址：**只接受站内路径**，否则返回空串。
 *
 * 用途：路由守卫拦下未登录用户时会带上 `?redirect=<原地址>`，登录页据此回跳
 * （飞书卡片深链 `/approvalPage?order_no=…` 靠它保住参数）。
 *
 * 两道检查缺一不可：
 *   1. 必须以 `/` 开头 —— 否则 `redirect=https://evil.com` 就能把人带去外部站点；
 *   2. 不能以 `//` 开头 —— `//evil.com` 是**协议相对地址**，浏览器会当成外部站点，
 *      只查第 1 条会被它绕过。
 */
export function safeRedirectPath (raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  return s.startsWith('/') && !s.startsWith('//') ? s : ''
}
