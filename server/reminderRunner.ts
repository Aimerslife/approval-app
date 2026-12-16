import { errorMessage } from '../src/utils/errorMessage'
import { type PushRules, pushRulesFromRecord } from '../src/utils/pushRules'
import { config } from './config'
import { orgAdmins, sendFeishuText } from './larkApi'
import { pbRequest } from './pb'
import { recordReminderRun, type ReminderTrigger } from './reminderLog'
import { runReminders } from './reminders'

/*
 * 超时提醒的「跑批」封装（原先堆在 index.ts）：读规则 → 跑 → 记执行日志。
 * 路由（POST /api/reminders/run）与进程内定时器共用这一个入口。
 */

/**
 * 读「提醒设置」页面保存的推送规则（取最新那条）。
 *
 * 读不到（表还没建、没配过、PB 抽风）→ 回落默认规则：超时提醒**绝不能**因为没有配置而停摆，
 * 默认规则就是改造前的行为（工作日 48h 起、每天催当前审批人）。所以这里不抛错。
 * 每次跑批现读、不缓存：跑批本来就不频繁，而"改了规则要等缓存过期才生效"属于最难排查的一类问题。
 */
export async function readPushRules (): Promise<PushRules> {
  try {
    const { status, data } = await pbRequest(
      'GET',
      '/api/collections/push_rules/records?perPage=1&sort=-updated',
    )
    if (status !== 200 || !data?.items?.length) {
      return pushRulesFromRecord(null)
    }
    return pushRulesFromRecord(data.items[0])
  } catch (error) {
    console.warn('[PushRules] 读取推送规则失败，按默认规则跑批:', errorMessage(error))
    return pushRulesFromRecord(null)
  }
}

/**
 * 跑一遍超时提醒（路由与定时任务共用）。规则现读现用，见 readPushRules。
 *
 * 每轮结果都会记一笔执行日志（**失败也记**）——「提醒设置」页的「执行日志」板块读的就是它。
 * 记在这里而不是各个调用点：定时与接口两条路都经过本函数，漏记一处日志就不可信了。
 */
export async function runReminderBatch (dryRun: boolean, now?: Date, trigger: ReminderTrigger = 'http') {
  const startedAt = Date.now()
  const at = new Date(startedAt).toISOString()
  try {
    const rules = await readPushRules()
    const report = await runReminders(
      {
        pbUrl: config.pbUrl,
        sendText: sendFeishuText,
        admins: orgAdmins,
        rules,
        // 深链前缀：超时提醒消息末尾的「👉 点击去处理」靠它（没配就不带链接）
        baseUrl: config.publicBaseUrl,
        log: console.log,
      },
      { dryRun, ...(now ? { now } : {}) },
    )
    recordReminderRun({ at, trigger, dryRun, ms: Date.now() - startedAt, report })
    return report
  } catch (error) {
    /*
     * 跑批本身抛异常（读规则挂了、读库挂了……）：也要留一条。
     * 不记的话页面上看起来像"压根没跑过"，而实际是每轮都失败 —— 那是最容易误判的情形。
     */
    recordReminderRun({
      at,
      trigger,
      dryRun,
      ms: Date.now() - startedAt,
      fatal: errorMessage(error),
    })
    throw error
  }
}
