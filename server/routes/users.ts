import type { Route } from '../router'
import { errorMessage } from '../../src/utils/errorMessage'
import { json } from '../http'
import { deleteUser } from '../userDelete'

/*
 * 成员账号的删（仅超级管理员可删；权限判定见 server/userDelete.ts / server/pbAdmin.ts）：
 *   · DELETE /api/users?id=xxx  删一个成员账号（连同 PB 级联清理的偏好设置）。
 *
 *     请求头：Authorization: <调用者的 PB token>（服务端拿它去问 PB「这是谁、是不是 superAdmin」，
 *     不采信前端字段 —— users 的 deleteRule 不放行超管，必须用管理员凭据代删）。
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
]
