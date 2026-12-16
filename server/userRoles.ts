import { fetchWithTimeout } from '../src/utils/fetchTimeout'
import { type OrgTreeNode, readOrgTreeCache } from './pb'
import { type AdminCaller, adminToken, assertSuperAdmin, PB_URL } from './pbAdmin'
import './env'

/**
 * 「测试视角」的人员清单 —— 把 `users` 集合里每个人的**角色与部门**列出来，
 * 给超管在左下角「切换身份」时挑人用（见 stores/roleSimulation / App.vue）。
 *
 * ## 为什么必须放服务端
 *
 * `users` 的 `listRule` 是「本人才能读自己那一条」，超管在浏览器里也列不出**别人**的
 * role / department —— 与「删除成员」（server/userDelete.ts）同一个原因，必须用
 * **管理员凭据**代读；因此"调用者是不是 superAdmin"必须在服务端校验
 * （pbAdmin.assertSuperAdmin：拿调用者自己的 token 去问 PB，前端说什么都不作数）。
 *
 * ## users 之外，合并「仅通讯录」成员
 *
 * 大多数人**没有 PB 账号**（users 集合只有登录过的少数人），只列 users 的话弹窗里
 * 就只剩超管自己 —— 而测试视角的目的是"以普通员工的眼光看系统"，恰恰要看这些人。
 * 所以拉完全量 users 后再读**通讯录缓存**（org_tree_cache，见 pb.readOrgTreeCache /
 * larkApi.fetchOrgTreeFromFeishu，与前端 src/utils/orgDirectory.ts 同一套拍平口径），
 * 把没账号的成员补进来：role 置空串（前端 normalizeRole 归一为 normal）、
 * department / department_path 取树上的部门路径（`' / '` join，与 users 落库口径一致）。
 * 已有账号的人以 users 为准（role 只存在于 users 上），不覆盖。
 *
 * ## 只读
 *
 * 这里只 GET、不写任何字段 —— 它是"看"的接口，模拟状态只存在**前端 sessionStorage**，
 * 服务端不落任何"当前以谁的身份"的痕迹。
 */

/** 与前端 src/api/api.ts 的 DirectoryRoleEntry 同形（那边是消费方，这里是事实源） */
export interface DirectoryRoleEntry {
  id: string
  name: string
  email: string
  /** 飞书 open_id（前端拿它查头像，与 avatarDirectory 同一匹配口径） */
  open_id: string
  /** 原始角色值（superAdmin / approval / normal，前端负责 normalize） */
  role: string
  department: string
  department_path: string
}

export interface DirectoryRolesSummary {
  users: DirectoryRoleEntry[]
  /** 谁看的（服务端问 PB 问出来的，不是前端传的） */
  by: AdminCaller
}

/** 每页条数：PB 单页上限 500，取 200 留余量；按姓名排序让弹窗里的清单稳定 */
const PAGE_SIZE = 200

/** 树节点上的成员（larkApi.fetchOrgTreeFromFeishu 注入的 UserBrief，缓存里原样存着） */
interface TreeUser {
  open_id?: unknown
  name?: unknown
  email?: unknown
}

/**
 * 拍平组织架构树，抽出「仅通讯录」成员的部门信息（导出供 mineOrders 复用：
 * 被模拟者的 `org:` 占位 id 就靠它按 open_id 反查身份，见 readUserById）。
 *
 * 与前端 `src/utils/orgDirectory.ts` 的 walk 同一套口径：path 是"从根到当前节点"的
 * 名字栈，成员取所在节点的名字作 department、整条栈 `' / '` join 作 department_path。
 * 返回按 open_id 去重的索引（同一人挂多部门时**首次出现**的部门为准）。
 */
export function flattenDirectory (tree?: OrgTreeNode[] | null): Map<string, { name: string, email: string, department: string, departmentPath: string }> {
  const out = new Map<string, { name: string, email: string, department: string, departmentPath: string }>()
  const walk = (nodes?: OrgTreeNode[] | null, path: string[] = []) => {
    for (const node of nodes ?? []) {
      const here = [...path, String(node.name ?? '').trim()].filter(Boolean)
      for (const u of ((node as { users?: TreeUser[] }).users ?? [])) {
        const openId = String(u.open_id ?? '').trim()
        if (!openId || out.has(openId)) {
          continue
        }
        out.set(openId, {
          name: String(u.name ?? '').trim(),
          email: String(u.email ?? '').trim(),
          department: here.at(-1) ?? '',
          departmentPath: here.join(' / '),
        })
      }
      walk(node.children, here)
    }
  }
  walk(tree)
  return out
}

/**
 * 读通讯录缓存并拍平成「open_id → 成员」索引。
 *
 * 供两处共用：listDirectoryRoles 合并"仅通讯录"成员、mineOrders 按被模拟者解析
 * 身份（`org:` 前缀的占位 id 就从这里反查，见 mineOrders.readUserById）。
 * 缓存读不到会抛（调用方各自兜底降级）。
 */
export async function readDirectoryMembers (): Promise<ReturnType<typeof flattenDirectory>> {
  const cache = await readOrgTreeCache()
  return flattenDirectory(cache?.data?.tree)
}

export async function listDirectoryRoles (opts: { token: string }): Promise<DirectoryRolesSummary> {
  // ① 身份：只有超级管理员能看全员的角色与部门
  const by = await assertSuperAdmin(opts.token, '查看通讯录人员权限')

  const admin = await adminToken()
  const users: DirectoryRoleEntry[] = []

  // ② 分页拉全量（fields 白名单：只取展示需要的列，别把 token / passwordHash 带出去）
  let page = 1
  for (;;) {
    const url = new URL('/api/collections/users/records', PB_URL)
    url.searchParams.set('perPage', String(PAGE_SIZE))
    url.searchParams.set('page', String(page))
    url.searchParams.set('sort', 'name')
    url.searchParams.set('fields', 'id,name,email,open_id,role,department,department_path')
    const res = await fetchWithTimeout(url.toString(), { headers: { Authorization: admin } })
    if (!res.ok) {
      throw new Error(`读取成员列表失败：HTTP ${res.status}`)
    }
    const body = await res.json() as { items?: Array<Record<string, unknown>>, totalPages?: unknown }
    for (const rec of body.items ?? []) {
      users.push({
        id: String(rec.id ?? ''),
        name: String(rec.name ?? ''),
        email: String(rec.email ?? ''),
        open_id: String(rec.open_id ?? ''),
        role: String(rec.role ?? ''),
        department: String(rec.department ?? ''),
        department_path: String(rec.department_path ?? ''),
      })
    }
    const totalPages = Number(body.totalPages ?? 1)
    if (page >= totalPages) {
      break
    }
    page += 1
  }

  // ③ 合并「仅通讯录」成员：没有 PB 账号的人也要能被选进测试视角（role 空串 → 前端归一 normal）。
  //    读不到缓存（从未刷新过组织架构 / PB 异常）就只返回 users，不挡超管用弹窗。
  try {
    const cache = await readOrgTreeCache()
    const directory = flattenDirectory(cache?.data?.tree)
    for (const [openId, d] of directory) {
      if (users.some(u => u.open_id === openId)) {
        continue
      }
      // id 用 org: 前缀占位（没有 PB 记录 id），前端只拿它当 key / 头像匹配用 open_id
      users.push({
        id: `org:${openId}`,
        name: d.name,
        email: d.email,
        open_id: openId,
        role: '',
        department: d.department,
        department_path: d.departmentPath,
      })
    }
    users.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  } catch (error) {
    console.warn('[userRoles] 合并通讯录成员失败（仅返回 users）:', error instanceof Error ? error.message : error)
  }

  return { users, by }
}
