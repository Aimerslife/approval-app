import { errorMessage } from '../../src/utils/errorMessage'
import { json } from '../http'
import type { Route } from '../router'
import { readReminderRuns, type ReminderTrigger } from '../reminderLog'
import { runReminderBatch } from '../reminderRunner'

/*
 * 审批超时提醒：
 *   · GET  /api/reminders/log —— 「提醒设置」页的「执行日志」板块读它：最近几轮跑了什么、
 *     发了多少、被哪条规则挡掉、有没有失败。**只覆盖本次服务启动以来**（进程内缓冲，
 *     见 server/reminderLog.ts 里"为什么不落库"的说明）。
 *   · POST /api/reminders/run          —— 默认 **dry-run**（只算不发，返回"该提醒谁"）
 *   · POST /api/reminders/run?send=1   —— 真发消息
 *   生产建议用外部 cron 定时打这个地址（进程内定时默认关，见 index.ts）。
 */

export const reminderRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/reminders/log',
    handle ({ res }) {
      json(res, 200, { code: 0, data: readReminderRuns() })
    },
  },
  {
    method: 'POST',
    path: '/api/reminders/run',
    async handle ({ req, res, url }) {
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
