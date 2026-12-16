import type { Route } from '../router'
import { errorMessage } from '../../src/utils/errorMessage'
import { json } from '../http'
import { deleteUser } from '../userDelete'
import { listDirectoryRoles } from '../userRoles'

/*
 * 成员账号的管理（仅超级管理员；权限判定见 server/pbAdmin.ts，都不采信前端字段）：
 *   · DELETE /api/users?id=xxx   删一个成员账号（连同 PB 级联清理的偏好设置）；
 *   · GET    /api/users/roles    列全员的角色与部门（「测试视角」切换身份的选人清单）。
 *
 *     请求头：Authorization: <调用者的 PB token>（服务端拿它去问 PB「这是谁、是不是 superAdmin」，
 *     不采信前端字段 —— users 的 list/delete 规则都不放行跨人操作，必须用管理员凭据代办）。
 */
export const userRoutes: Route[] = [
  {
    method: 'DELETE',
    path: '/api/users',
    async handle ({ req, res, url }) {
      try {
        const token = String(req.headers.authorization ?? '')
        const summary = await deleteUser({ token, id: url.searchParams.get('id') ?? '' })
        console.log(`[userDelete] ${summary.by.email ?? summary.by.id} 删除成员 ${summary.name || summary.id}（deleted=${summary.deleted}）`)
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[userDelete] 删除失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // 「测试视角」选人清单：全员的角色/部门，只有超级管理员能拉（读操作，无副作用）
    method: 'GET',
    path: '/api/users/roles',
    async handle ({ req, res }) {
      try {
        const token = String(req.headers.authorization ?? '')
        const summary = await listDirectoryRoles({ token })
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[userRoles] 列出人员权限失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
]
