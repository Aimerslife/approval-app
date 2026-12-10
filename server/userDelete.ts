import { fetchWithTimeout } from '../src/utils/fetchTimeout'
import { type AdminCaller, adminToken, assertSuperAdmin, PB_URL } from './pbAdmin'
import './env'

/**
 * 「删除成员」——**只有超级管理员**能调，删的是 `users`（`_pb_users_auth_`）里的一条账号。
 *
 * ## 为什么必须放在服务端
 *
 * users 的 `deleteRule` 仍是 auth 集合的默认值（本人才能删自己，见
 * pb_migrations/1792108800 那批迁移只放行了 list/view/update）——
 * 超管想删**别人**，浏览器直调 PB 必然 403。这里用**管理员凭据**执行，
 * 所以"调用者是不是 superAdmin"必须在服务端校验（pbAdmin.assertSuperAdmin：
 * 拿调用者自己的 token 去问 PB，前端说什么都不作数）。
 *
 * ## 为什么拦"删自己"
 *
 * 调用者必然是 superAdmin（上面校验过）。把唯一的超管账号删掉，
 * 「角色设置」整页就再也进不去、没人能再分配角色 —— 这是自锁。
 * 删**别的**超管（比如离职管理员）是合法操作，不拦。
 *
 * ## 级联与遗留
 *
 * · `user_preferences.user` 是 `cascadeDelete: true` 的 relation（迁移 1789400000），
 *   PB 删用户时**自动**清掉他的偏好设置，这里不用手动处理；
 * · 审批单、附件等**业务数据不属于用户**，不跟人走 —— 删的是账号，不是他经手过的单。
 *
 * ## 幂等
 *
 * 账号已经被删掉（404）时**返回成功**、`deleted: false` —— 与删审批单同一口径，
 * 连点两下第二个人看到的应该是"已删除"，而不是红色报错。
 */

export interface DeleteUserSummary {
  id: string
  /** 姓名（读取失败 / 已被删掉时为空串），回执与日志用 */
  name: string
  email: string
  /** 这次调用**真的删了**没有（false = 之前就已经不在了） */
  deleted: boolean
  /** 谁删的（服务端问 PB 问出来的，不是前端传的） */
  by: AdminCaller
}

/** PB 记录 id 的形状（15 位小写字母数字）——先卡一道，免得把 id 拼进 filter 时出意外 */
const RECORD_ID_RE = /^[a-z0-9]{15}$/

export async function deleteUser (opts: { token: string, id: string }): Promise<DeleteUserSummary> {
  // ① 身份：只有超级管理员（文案带上动作，与界面按钮对得上）
  const by = await assertSuperAdmin(opts.token, '删除成员')

  const id = String(opts.id ?? '').trim()
  if (!RECORD_ID_RE.test(id)) {
    throw new Error('成员 id 不合法')
  }

  // ② 防自杀：删掉自己是自锁（见文件头）
  if (id === by.id) {
    throw new Error('不能删除自己的账号')
  }

  const admin = await adminToken()

  // ③ 先把账号读出来：拿姓名/邮箱（写日志 / 回执），顺便判"是不是已经没了"
  const read = await fetchWithTimeout(new URL(`/api/collections/users/records/${id}`, PB_URL).toString(), {
    headers: { Authorization: admin },
  })
  if (read.status === 404) {
    return { id, name: '', email: '', deleted: false, by }
  }
  if (!read.ok) {
    throw new Error(`读取成员失败：HTTP ${read.status}`)
  }
  const record = await read.json() as { name?: unknown, email?: unknown, role?: unknown }

  // ④ 防锁死：删掉**最后一个** superAdmin 后，应用里再没有人能通过 assertSuperAdmin，
  //    「角色设置」整页进不去、删单/清数据等特权操作全部失效 —— 宁可拒删也别让人走进去。
  if (record.role === 'superAdmin') {
    const others = await fetchWithTimeout(
      new URL(`/api/collections/users/records?perPage=1&filter=${encodeURIComponent(`role = "superAdmin" && id != "${id}"`)}`, PB_URL).toString(),
      { headers: { Authorization: admin } },
    )
    if (!others.ok) {
      throw new Error(`检查其他超级管理员失败：HTTP ${others.status}`)
    }
    const body = await others.json() as { totalItems?: unknown }
    if (Number(body?.totalItems ?? 0) === 0) {
      throw new Error('这是最后一个超级管理员，删除后将无人能管理角色，已阻止')
    }
  }

  // ⑤ 删账号本身（偏好设置由 PB 级联清理）
  const del = await fetchWithTimeout(new URL(`/api/collections/users/records/${id}`, PB_URL).toString(), {
    method: 'DELETE',
    headers: { Authorization: admin },
  })
  if (!del.ok) {
    throw new Error(`删除成员失败：HTTP ${del.status}`)
  }

  return {
    id,
    name: record.name === undefined ? '' : String(record.name),
    email: record.email === undefined ? '' : String(record.email),
    deleted: true,
    by,
  }
}
