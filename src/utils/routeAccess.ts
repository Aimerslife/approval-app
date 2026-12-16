import type { AppRole } from '@/utils/permissions'
import { ref } from 'vue'

/**
 * **角色 → 可访问页面**的运行时覆盖表（「规则设置 → 权限设置」勾选写入）。
 *
 * 纯逻辑，不碰 PocketBase。数据源是 `role_route_rules` 集合（迁移 1797100000），
 * 一行一个角色：`paths` 是该角色**允许访问**的路由路径清单；没有这一行 = 该角色
 * 沿用 `utils/permissions` 的静态权限表（`ROUTE_ROLES`，原口径不动）。
 *
 * ## 口径翻转
 *
 * 静态表是「未登记放行」（fail-open，宁可漏拦别锁人）；一旦管理员**保存过勾选**，
 * 该角色的判定改为「**勾了才放行**」——勾选清单就是全部授权。两道保底防锁死：
 *   · 界面侧：`sanitizeRouteAccessPaths` 把保底页强制塞回勾选结果（界面上禁勾它们）；
 *   · 判定侧：`canAccess` 对 `PROTECTED_PATHS` 无条件放行（脏数据也锁不死入口）。
 *
 * 调用方：stores/routeAccess（取数 + 缓存后注册进这里）、utils/permissions 的 canAccess。
 */

/**
 * 各角色的「保底页面」：无论勾选结果如何都放行（防止把自己锁死）。
 * 顺序即入口页顺序（permissions.ts 的 entryPath 取第一个）：
 *   · superAdmin 入口 /home，权限管理页 /roleSetting 额外保底——它是唯一改配置的入口；
 *   · approval / approver / deptApprover 入口 /home；
 *   · normal 入口 /mine。
 */
export const PROTECTED_PATHS: Record<AppRole, string[]> = {
  superAdmin: ['/home', '/roleSetting'],
  approval: ['/home'],
  approver: ['/home'],
  deptApprover: ['/home'],
  normal: ['/mine'],
}

/** 一条覆盖规则：role 唯一；paths 已清洗（合法路径、去重） */
export interface RouteAccessRule {
  role: AppRole
  paths: string[]
}

/** 已生效的覆盖（role → paths）；空表 = 没有任何覆盖，全部回落静态表 */
const overrides = new Map<AppRole, string[]>()

/**
 * 覆盖表版本号（每次注册/清空自增）。
 *
 * 为什么要它：上面的 Map 是模块级普通变量，Vue 的 computed 追踪不到它的变化——
 * 「权限设置」保存后侧边栏菜单（App.vue 的 links computed）不会自己重算。
 * 消费方（如 App.vue）在 computed 里读一下这个 ref，注册新覆盖时菜单就会跟着重算；
 * canAccess 本身保持纯函数（守卫每次导航都新调，不需要响应性）。
 */
export const routeAccessVersion = ref(0)

/** 管理员是否保存过勾选（至少一条角色配置成功注册） */
export function hasRouteAccessOverrides (): boolean {
  return overrides.size > 0
}

/** 该角色当前的覆盖清单；null = 没有覆盖（调用方走静态表） */
export function routeAccessPathsOf (role: AppRole): string[] | null {
  return overrides.get(role) ?? null
}

/** 整表注册（load 后调用）；空清单 = 清掉全部覆盖，回落静态表 */
export function registerRouteAccessOverrides (rules: RouteAccessRule[]): void {
  overrides.clear()
  for (const rule of rules) {
    overrides.set(rule.role, [...rule.paths])
  }
  routeAccessVersion.value += 1
}

/** 清掉全部覆盖（读失败回退静态表时用） */
export function resetRouteAccessOverrides (): void {
  overrides.clear()
  routeAccessVersion.value += 1
}

/**
 * 清洗 PB 记录成规则：role 必须是五档之一，paths 必须是「以 / 开头、非协议相对」的
 * 路径数组（去重、保序）。role 非法 / paths 不是数组 → null（脏行直接丢弃）。
 */
export function normalizeRouteAccessRule (raw: unknown): RouteAccessRule | null {
  const record = (raw ?? {}) as Record<string, unknown>
  const role = record.role
  if (
    role !== 'superAdmin' && role !== 'approval'
    && role !== 'approver' && role !== 'deptApprover' && role !== 'normal'
  ) {
    return null
  }
  if (!Array.isArray(record.paths)) {
    return null
  }
  const seen = new Set<string>()
  for (const item of record.paths) {
    const path = String(item ?? '').trim()
    if (path.startsWith('/') && !path.startsWith('//')) {
      seen.add(path)
    }
  }
  return { role, paths: [...seen] }
}

/**
 * 把勾选结果整理成可落库 / 可生效的清单：
 *   · 只留 `knownPaths` 里的路径（路由表现有的业务路由，管理员勾的就是它们）；
 *   · 强制塞回该角色的保底页面（勾选界面禁勾它们，这里再兜一道）；
 *   · 按 `knownPaths` 的顺序输出（与路由表声明顺序一致，可读）。
 */
export function sanitizeRouteAccessPaths (role: AppRole, raw: string[], knownPaths: string[]): string[] {
  const known = new Set(knownPaths)
  const picked = new Set<string>()
  for (const item of raw) {
    const path = String(item ?? '').trim()
    if (path && known.has(path)) {
      picked.add(path)
    }
  }
  for (const path of PROTECTED_PATHS[role]) {
    picked.add(path)
  }
  return knownPaths.filter(path => picked.has(path))
}
