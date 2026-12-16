import type { Route } from '../router'
// 深链：催办消息里每张单的「👉 点击去处理」直达链接（前缀来自 config.publicBaseUrl）
import { approvalDeepLink } from '../../src/utils/approvalLink'
import { errorMessage } from '../../src/utils/errorMessage'
import { contactOf, type NudgeTask, planNudges } from '../../src/utils/nudgePlan'
import { config } from '../config'
import { json, readBody } from '../http'
import { sendFeishuText } from '../larkApi'
import { lastNudgeAtOf, type NudgeDeliveryRecord, readNudgeLog, recordNudgeRun } from '../nudgeLog'
import { pbRequest } from '../pb'
import { assertUser } from '../pbAdmin'
import { readReminderRuns, type ReminderTrigger } from '../reminderLog'
import { readPushRules, runReminderBatch } from '../reminderRunner'
import { pendingStepOf, type ReminderOrder, workingHoursBetween } from '../reminders'

/*
 * 审批提醒与**手动催办**：
 *   · GET  /api/reminders/log        —— 「提醒设置」页的「执行日志」板块读它
 *   · POST /api/reminders/run        —— 默认 **dry-run**（只算不发）
 *   · POST /api/reminders/run?send=1 —— 真发消息
 *   · GET  /api/reminders/nudge/log  —— 主页「催办记录」页签与「最近催办」列读它
 *   · POST /api/reminders/nudge      —— 主页上的手动催办（按审批人聚合成一人一条）
 *
 * 生产建议用外部 cron 定时打 /api/reminders/run?send=1（进程内定时默认关，见 index.ts）。
 */

/** 手动催办单次最多处理多少张单 —— 结果、日志与飞书发送都要有上限，避免误传一个大列表把接口拖死 */
const NUDGE_MAX_ORDERS = 200

/** PocketBase 的 id 是 15 位小写字母数字：只放行这个形状，天然挡住 filter 注入 */
const PB_ID_RE = /^[a-z0-9]{15}$/

export const reminderRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/reminders/log',
    handle ({ res }) {
      json(res, 200, { code: 0, data: readReminderRuns() })
    },
  },
  {
    method: 'GET',
    path: '/api/reminders/nudge/log',
    handle ({ res }) {
      json(res, 200, { code: 0, data: readNudgeLog() })
    },
  },
  {
    method: 'POST',
    path: '/api/reminders/nudge',
    async handle ({ req, res }) {
      /*
       * 手动催办会真的给人发飞书消息，所以必须：
       *   ① 校验调用者身份（token 问 PB，不采信前端字段）；
       *   ② 只有管理员及以上能催（主页 /home 本来也是这两档）。
       * 逐单的当前审批人也由服务端从链上**重新算**，不采信前端传来的收件人。
       */
      const token = String(req.headers.authorization ?? '')
      let caller: Awaited<ReturnType<typeof assertUser>>
      try {
        caller = await assertUser(token)
      } catch (error) {
        json(res, 401, { code: -1, msg: errorMessage(error, '登录凭据无效，请重新登录') })
        return
      }
      if (caller.role !== 'superAdmin' && caller.role !== 'approval') {
        json(res, 403, { code: -1, msg: '只有管理员及以上可以催办审批单' })
        return
      }

      const body = await readBody(req)
      const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : []
      const ids = [...new Set(rawIds.map(v => String(v ?? '').trim()).filter(v => PB_ID_RE.test(v)))]
        .slice(0, NUDGE_MAX_ORDERS)
      if (ids.length === 0) {
        json(res, 400, { code: -1, msg: '没有可催办的审批单（orderIds 为空或格式不对）' })
        return
      }

      const startedAt = Date.now()
      const at = new Date(startedAt).toISOString()
      try {
        const rules = await readPushRules()
        // 只查仍在审批中的单：已办结 / 已删除的自然查不到，下面的 skippedOrders 会如实报出来
        const filter = `status=0 && (${ids.map(id => `id='${id}'`).join(' || ')})`
        const { status, data } = await pbRequest(
          'GET',
          `/api/collections/approval_chain/records?perPage=${NUDGE_MAX_ORDERS}&filter=${encodeURIComponent(filter)}`,
        )
        if (status !== 200) {
          json(res, 502, { code: -1, msg: `读取审批单失败：HTTP ${status}` })
          return
        }
        const orders = (data?.items ?? []) as ReminderOrder[]
        const found = new Set(orders.map(o => o.id))
        const skippedOrders = ids
          .filter(id => !found.has(id))
          .map(id => ({ orderNo: id, reason: '已办结或已不存在' }))

        /*
         * 服务端自己定位「当前待办环节」与「已等待多久」（与超时跑批同一个口径），
         * 前端只说"催哪几张单"，不说"催谁" —— 用户可能开着旧列表点了催办，
         * 那期间单子已经被人办掉了，按前端传来的审批人发消息就会催错人。
         */
        const now = new Date()
        const tasks: NudgeTask[] = []
        for (const order of orders) {
          const pending = pendingStepOf(order)
          if (!pending) {
            skippedOrders.push({ orderNo: order.order_no || order.id, reason: '已办结或已不在审批中' })
            continue
          }
          const hours = Math.round(workingHoursBetween(pending.since, now) * 10) / 10
          tasks.push({
            orderId: order.id,
            orderNo: order.order_no || order.id,
            stepIndex: pending.index,
            hours,
            waiting: pending.waiting.map(m => ({ name: m.name, email: m.email, open_id: m.open_id })),
          })
        }

        const plan = planNudges(tasks, {
          now,
          cooldownHours: rules.nudgeCooldownHours,
          lastAtOf: lastNudgeAtOf,
          whitelist: rules.whitelist,
          /*
           * 每张单一条深链：收件人点单号行下的「👉 点击去处理」直达该单办理页
           * （口径见 src/utils/approvalLink）。没配 PUBLIC_BASE_URL 就不传 ——
           * planNudges 不拼链接行，消息保持原样。
           */
          ...(config.publicBaseUrl
            ? { linkOf: (orderNo: string) => approvalDeepLink(orderNo, config.publicBaseUrl) }
            : {}),
        })

        const deliveries: NudgeDeliveryRecord[] = []
        const errors: string[] = []
        for (const blocked of plan.blocked) {
          deliveries.push({
            personKey: blocked.personKey,
            name: blocked.person.name || blocked.person.email || '未命名',
            orders: blocked.orders.map(o => ({ orderId: o.orderId, orderNo: o.orderNo })),
            status: blocked.reason === 'whitelist'
              ? 'whitelist'
              : (blocked.reason === 'no-contact' ? 'no-contact' : 'cooling'),
            at: new Date().toISOString(),
          })
        }
        for (const delivery of plan.deliveries) {
          const contact = contactOf(delivery.person)
          if (!contact) {
            deliveries.push({
              personKey: delivery.personKey,
              name: delivery.person.name || '未命名',
              orders: delivery.orders.map(o => ({ orderId: o.orderId, orderNo: o.orderNo })),
              status: 'no-contact',
              at: new Date().toISOString(),
            })
            continue
          }
          const thisAt = new Date().toISOString()
          try {
            await sendFeishuText(contact.id, contact.type, delivery.text)
            deliveries.push({
              personKey: delivery.personKey,
              name: delivery.person.name || contact.id,
              orders: delivery.orders.map(o => ({ orderId: o.orderId, orderNo: o.orderNo })),
              status: 'sent',
              at: thisAt,
            })
          } catch (error) {
            deliveries.push({
              personKey: delivery.personKey,
              name: delivery.person.name || contact.id,
              orders: delivery.orders.map(o => ({ orderId: o.orderId, orderNo: o.orderNo })),
              status: 'failed',
              at: thisAt,
              error: errorMessage(error),
            })
            errors.push(`催办 ${delivery.person.name || contact.id} 失败：${errorMessage(error)}`)
          }
        }

        const summary = {
          at,
          ms: Date.now() - startedAt,
          by: caller.name || caller.email || '管理员',
          cooldownHours: rules.nudgeCooldownHours,
          requested: ids.length,
          pending: tasks.length,
          sent: deliveries.filter(d => d.status === 'sent').length,
          cooling: deliveries.filter(d => d.status === 'cooling').length,
          noContact: deliveries.filter(d => d.status === 'no-contact').length,
          whitelist: deliveries.filter(d => d.status === 'whitelist').length,
          failed: deliveries.filter(d => d.status === 'failed').length,
          skippedOrders,
          errors,
          deliveries,
        }
        recordNudgeRun({ id: `nudge_${startedAt}`, ...summary })
        if (summary.sent > 0) {
          console.log(`[Nudge] ${summary.by} 催办 ${summary.sent} 人（${tasks.length} 张单，冷却跳过 ${summary.cooling} 人）`)
        }
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[Nudge] 催办失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '催办失败') })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/reminders/run',
    async handle ({ req, res, url }) {
      // req 在签名里供类型对齐；真发/试算只看 query
      void req
      const dryRun = url.searchParams.get('send') !== '1'
      /*
       * ?src=manual 是页面「立即试算」按钮带的标记：外部 cron 打的记 'http'、页面手点的记 'manual'。
       * 执行日志里两种混在一起时能分清"定时任务真跑过"和"有人手动点过"——
       * 否则看着有记录，会误以为定时器在正常工作。只影响记录，不影响行为。
       */
      const trigger: ReminderTrigger = url.searchParams.get('src') === 'manual' ? 'manual' : 'http'
      /*
       * ?now=<ISO> 把"现在"挪一下 —— 用来在**真实单据**上验证"到点会不会被提醒"
       * （不用真等到 48 小时后）。只在 dry-run 下认这个参数：
       * 真发的时候调时间，等于绕过"工作日 48h"这道业务约束，绝不能给这个口子。
       */
      const nowIso = url.searchParams.get('now')
      const now = dryRun && nowIso ? new Date(nowIso) : undefined
      if (now && Number.isNaN(now.getTime())) {
        json(res, 400, { code: -1, msg: `now 不是合法时间：${nowIso}` })
        return
      }
      try {
        const report = await runReminderBatch(dryRun, now, trigger)
        if (!dryRun) {
          console.log(`[Reminders] 已发 ${report.sent} 条（扫描 ${report.scanned}，应提醒 ${report.due}）`)
        }
        json(res, 200, { code: 0, dryRun, now: now?.toISOString(), ...report })
      } catch (error) {
        console.error('[Reminders] 跑批失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '跑批失败') })
      }
    },
  },
]
