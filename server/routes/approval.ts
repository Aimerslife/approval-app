import type { Route } from '../router'
import { errorMessage } from '../../src/utils/errorMessage'
import { json, readBody } from '../http'
import { readMineOrders } from '../mineOrders'
import { deleteApprovalOrder, deleteOrdersByScope } from '../orderDelete'

/*
 * 审批单的删 / 查（仅超级管理员可删；权限判定都在各自模块里用调用者的 PB token 核实）：
 *   · DELETE /api/approval/order   删一张单（连带附件）
 *   · DELETE /api/approval/orders  按 scope 批量清空（history / pending，?dryRun=1 只统计）
 *   · GET    /api/mine/orders      「我的审批」按 tab 懒加载
 */

export const approvalRoutes: Route[] = [
  {
    // ─── 删除审批单（仅超级管理员） ─────────────
    //   请求头：Authorization: <调用者的 PB token>（服务端拿它去问 PB「这是谁、是不是 superAdmin」）
    //
    // 为什么权限判定在服务端：approval_chain / approval_files 的 deleteRule 是空的
    // （只有管理员能删），浏览器直删会被 PB 拒；这里用管理员凭据执行，
    // 所以"调用者是不是 superAdmin"必须由服务端核实（见 server/orderDelete.ts 的说明）。
    method: 'DELETE',
    path: '/api/approval/order',
    async handle ({ req, res, url }) {
      try {
        const token = String(req.headers.authorization ?? '')
        const summary = await deleteApprovalOrder({ token, id: url.searchParams.get('id') ?? '' })
        console.log(`[orderDelete] ${summary.by.email ?? summary.by.id} 删除审批单 ${summary.order_no || summary.id}（附件 ${summary.filesDeleted} 个，deleted=${summary.deleted}）`)
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[orderDelete] 删除失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 批量清空审批单（仅超级管理员） ─────────────
    // DELETE /api/approval/orders?scope=history   清空已办结的单（默认）
    // DELETE /api/approval/orders?scope=pending   清空**进行中**的单（首页「当前审批单」的清空）
    // DELETE /api/approval/orders?scope=...&dryRun=1   只统计数量（确认框先用它把数字摆出来）
    //
    // 权限、按 scope 取 id、先删附件再删单、幂等全部在 server/orderDelete.ts；
    // 这里只负责读参数并回执（前端文案里的"命中多少 / 删了多少"就是它）。
    method: 'DELETE',
    path: '/api/approval/orders',
    async handle ({ req, res, url }) {
      try {
        const token = String(req.headers.authorization ?? '')
        const scopeParam = url.searchParams.get('scope')
        const scope = scopeParam === 'pending' ? 'pending' as const : 'history' as const
        const dryRun = url.searchParams.get('dryRun') === '1' || url.searchParams.get('dryRun') === 'true'
        const summary = await deleteOrdersByScope({ token, scope, dryRun })
        if (!dryRun) {
          console.log(`[orderDelete] ${summary.by.email ?? summary.by.id} 清空${summary.scope === 'pending' ? '进行中' : '历史'}审批单 ${summary.deletedOrders} 张（附件 ${summary.filesDeleted} 个）`)
        }
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[orderDelete] 批量清空失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 我的审批（按 tab 懒加载）────────────────
    // GET /api/mine/orders?tab=pending|approved|cc|created|history[&as=<PB用户id>]
    //   请求头：Authorization: <调用者的 PB token>（服务端据此问 PB「这是谁」，不采信前端字段）
    //   `as` 仅「测试视角」用：模拟激活时前端带被模拟者的 PB 用户 id，服务端校验
    //   调用者真实角色是 superAdmin 后按他算四档（门禁与回落口径见 mineOrders.ts）。
    //   返回 { tab, counts: 五档条数, rows: 该档整单 }：左栏角标要五档全量，所以一起算。
    //
    // 为什么不在前端算：四档都要按 flow + decisions 重算链路，PB 的 filter 表达不了；
    // 前端算就必须先把全部单拉回来 —— 那正是"一次性拉全量"要改掉的老问题。
    method: 'GET',
    path: '/api/mine/orders',
    async handle ({ req, res, url }) {
      try {
        const data = await readMineOrders({
          token: String(req.headers.authorization ?? ''),
          tab: url.searchParams.get('tab') ?? 'pending',
          as: url.searchParams.get('as') ?? undefined,
        })
        json(res, 200, { code: 0, data })
      } catch (error) {
        console.error('[mineOrders] 读取失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '读取失败') })
      }
    },
  },
]
