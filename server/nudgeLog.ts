/**
 * 手动催办的**执行记录与冷却状态**（进程内）。
 *
 * ## 为什么不落库
 *
 * 与 `server/reminderLog.ts` 同一个取舍：这里只需要"最近催过谁、什么时候"，
 * 落库要新建集合、定保留期、再用管理员凭据写 —— 为这点信息不划算。
 * 代价是**重启服务即清空**：重启后冷却窗口会丢，可能多收到一条手动催办；
 * 页面会显示「记录从服务启动时刻起」，免得看到空列表以为从没催过。
 *
 * ## 三份状态
 *
 *   · `entries`      —— 最近的催办批次（「催办记录」页签读它）；
 *   · `lastByPerson` —— 每个人上次**成功**收到手动催办的时刻（冷却判定）；
 *   · `lastByOrder`  —— 每张单上次被成功催办的时刻（表格「最近催办」列）。
 *
 * 失败**不写**后两者：失败不该占冷却，否则管理员重试时会被"刚催过"挡住。
 */

/** 一条催办投递的结果 */
export interface NudgeDeliveryRecord {
  personKey: string
  name: string
  orders: Array<{ orderId: string, orderNo: string }>
  /**
   * sent      = 已发出
   * cooling   = 冷却期内跳过
   * no-contact= 没有 open_id / email，发不出去
   * whitelist = 在提醒设置的白名单里
   * failed    = 飞书接口报错（不占冷却，可重试）
   */
  status: 'sent' | 'cooling' | 'no-contact' | 'whitelist' | 'failed'
  /** 这条结果产生的时刻（ISO） */
  at: string
  error?: string
}

/** 一批手动催办 */
export interface NudgeRunEntry {
  id: string
  at: string
  /** 谁点的（服务端从 token 问出来的姓名 / 邮箱） */
  by: string
  /** 请求里带了多少张单 */
  requested: number
  /** 其中仍处于审批中、能定位到当前环节的 */
  pending: number
  /** 成功发出的人数 */
  sent: number
  cooldownHours: number
  deliveries: NudgeDeliveryRecord[]
  /** 请求了但没催到的单（已办结 / 不存在） */
  skippedOrders: Array<{ orderNo: string, reason: string }>
  /** 批量层面的错误（读库失败等） */
  errors: string[]
}

const MAX_ENTRIES = 100
const MAX_DELIVERIES = 100

export const nudgeServerStartedAt = new Date().toISOString()

const entries: NudgeRunEntry[] = []
const lastByPerson = new Map<string, number>()
const lastByOrder = new Map<string, number>()

/** 冷却判定用：某人上次成功收到手动催办的时刻（毫秒） */
export function lastNudgeAtOf (personKey: string): number | undefined {
  return lastByPerson.get(personKey)
}

/**
 * 记一批催办。**先记再返回**，接口的汇总与「催办记录」读的是同一份数据 ——
 * 分开算的话会出现"提示说发了 3 人、记录里只有 2 条"这种对不上的情况。
 */
export function recordNudgeRun (entry: NudgeRunEntry): void {
  entries.unshift({ ...entry, deliveries: entry.deliveries.slice(0, MAX_DELIVERIES) })
  if (entries.length > MAX_ENTRIES) {
    entries.length = MAX_ENTRIES
  }
  for (const d of entry.deliveries) {
    if (d.status !== 'sent') {
      continue
    }
    const t = Date.parse(d.at)
    if (!Number.isFinite(t)) {
      continue
    }
    lastByPerson.set(d.personKey, t)
    for (const o of d.orders) {
      lastByOrder.set(o.orderId, t)
    }
  }
}

/**
 * 给接口读的快照。
 *
 * `lastByOrder` 让表格能直接显示「最近催办」；`lastByPerson` 目前只用于调试与页面提示，
 * 一并给出来省得以后要加"这个人上次被催是什么时候"时又改一次接口形状。
 */
export function readNudgeLog () {
  return {
    since: nudgeServerStartedAt,
    limits: { entries: MAX_ENTRIES, deliveries: MAX_DELIVERIES },
    items: entries,
    lastByOrder: Object.fromEntries([...lastByOrder].map(([id, t]) => [id, new Date(t).toISOString()])),
    lastByPerson: Object.fromEntries([...lastByPerson].map(([key, t]) => [key, new Date(t).toISOString()])),
  }
}

/** 只给测试用：清空记录与冷却 */
export function clearNudgeLog (): void {
  entries.length = 0
  lastByPerson.clear()
  lastByOrder.clear()
}
