import { isWhitelisted, personKeyOf, type PushPerson } from '@/utils/pushRules'

/**
 * 手动催办的**聚合与冷却**（纯函数：服务端接口与测试共用）。
 *
 * ## 为什么按「人」聚合，而不是按「单」逐条发
 *
 * 一个审批人手上常常压着好几张单。逐单发的话，管理员点一次「催全部超时」，
 * 这个人会在几秒内收到 5 条几乎一样的飞书消息 —— 既打扰人，也更容易被无视。
 * 所以这里先把任务翻过来按审批人分组，**一个人一条消息**，正文列他名下的所有单。
 *
 * ## 冷却与「定时提醒的推送间隔」是两回事
 *
 * 定时跑批的 `intervalHours` 管的是"超时之后多久自动再催一次"；
 * 这里的 `nudgeCooldownHours` 只管**管理员手动点催办**的防连点窗口。
 * 两者共用一个字段的话，改手动催办频率会连带改自动提醒节奏。
 *
 * 失败**不占**冷却：发送失败时调用方不记 `lastAt`，管理员重试时不会被告知"刚催过"。
 */

/** 一个审批人（与 PushPerson 同形，字段都可缺） */
export interface NudgePerson {
  name?: string
  open_id?: string
  email?: string
}

/** 消息里列的一条单 */
export interface NudgeOrderRef {
  orderId: string
  orderNo: string
  /** 第几环（从 1 开始，给人看的） */
  stepIndex: number
  /** 本环节已等待的工作日小时数 */
  hours: number
}

/** 服务端算好的「这一单该催谁」 */
export interface NudgeTask {
  orderId: string
  orderNo: string
  stepIndex: number
  hours: number
  waiting: NudgePerson[]
}

/** 真要发的一条消息（一个人一条） */
export interface NudgeDelivery {
  personKey: string
  person: NudgePerson
  orders: NudgeOrderRef[]
  text: string
}

/** 因为某种原因没发的（冷却 / 没联系方式 / 白名单）—— 结果汇总要逐类报出来 */
export type NudgeBlockReason = 'cooling' | 'no-contact' | 'whitelist'

export interface NudgeBlocked {
  personKey: string
  person: NudgePerson
  orders: NudgeOrderRef[]
  reason: NudgeBlockReason
  /** reason = cooling 时：上次催办的时刻（毫秒） */
  lastAt?: number
}

export interface NudgePlan {
  deliveries: NudgeDelivery[]
  blocked: NudgeBlocked[]
}

export interface NudgePlanOptions {
  now: Date
  /** 冷却小时数（来自「提醒设置」的 nudgeCooldownHours） */
  cooldownHours: number
  /** 查某人上次被催办的时刻（毫秒）；没有记录返回 undefined */
  lastAtOf: (personKey: string) => number | undefined
  /** 白名单：名单内的人一条都不发（与定时提醒同一口径） */
  whitelist?: readonly PushPerson[]
  /**
   * 每张单的直达链接（深链口径见 utils/approvalLink，服务端用 PUBLIC_BASE_URL 拼）：
   * 传了就在催办消息的每张单下面补一行「👉 点击去处理」；不传正文保持原样。
   */
  linkOf?: (orderNo: string) => string
}

/** 冷却过了没有 —— 没催过 / 冷却值非法 = 可以发 */
export function cooldownElapsed (
  lastAt: number | undefined,
  now: Date,
  cooldownHours: number,
): boolean {
  if (lastAt === undefined || !Number.isFinite(lastAt)) {
    return true
  }
  const hours = Number.isFinite(cooldownHours) && cooldownHours > 0 ? cooldownHours : 0
  return now.getTime() - lastAt >= hours * 3_600_000
}

/** 这个人有没有可发送的渠道（飞书 open_id 优先，老数据用 email 兜底） */
export function hasContact (person: NudgePerson): boolean {
  return !!String(person.open_id ?? '').trim() || !!String(person.email ?? '').trim()
}

/** 发送渠道：优先 open_id（成员瘦身后唯一稳定的标识），其次 email */
export function contactOf (person: NudgePerson): { id: string, type: 'open_id' | 'email' } | null {
  const openId = String(person.open_id ?? '').trim()
  if (openId) {
    return { id: openId, type: 'open_id' }
  }
  const email = String(person.email ?? '').trim()
  if (email) {
    return { id: email, type: 'email' }
  }
  return null
}

/** 单条催办消息的正文：一个人名下所有单编号列出，越久的排前面 */
export function nudgeTextOf (
  orders: readonly NudgeOrderRef[],
  /** 每张单的直达链接（见 utils/approvalLink）；不传就不拼，正文保持原样 */
  linkOf?: (orderNo: string) => string,
): string {
  const lines = orders.map((o, i) => {
    const base = `${i + 1}. ${o.orderNo} · 第 ${o.stepIndex} 环 · 已等待 ${o.hours} 个工作日小时`
    const link = linkOf?.(o.orderNo)
    // 飞书文本消息会把裸 URL 自动渲染成可点的蓝字；没配前缀就没有这一行
    return link ? `${base}\n   👉 点击去处理：${link}` : base
  })
  return [
    `【审批催办】你有 ${orders.length} 张单待处理`,
    ...lines,
    '请尽快办理，谢谢。',
  ].join('\n')
}

/**
 * 把「按单的任务」聚合成「按人的消息」。
 *
 * 分类顺序有意义：
 *   1. 白名单 → 不发（这是用户明确配的"别打扰"）；
 *   2. 没联系方式（既没 open_id 也没 email）→ 发不出去；
 *   3. 冷却中 → 跳过（防连点）。
 * 冷却放在最后判：白名单/无联系方式的人不该占掉冷却名额。
 */
export function planNudges (tasks: readonly NudgeTask[], opts: NudgePlanOptions): NudgePlan {
  const whitelist = opts.whitelist ?? []
  const grouped = new Map<string, { person: NudgePerson, orders: Map<string, NudgeOrderRef> }>()

  for (const task of tasks) {
    const ref: NudgeOrderRef = {
      orderId: task.orderId,
      orderNo: task.orderNo,
      stepIndex: task.stepIndex,
      hours: task.hours,
    }
    for (const person of task.waiting ?? []) {
      const key = personKeyOf(person)
      let entry = grouped.get(key)
      if (!entry) {
        entry = { person, orders: new Map() }
        grouped.set(key, entry)
      }
      // 同一个人在同一张单上（理论上）只出现一次；用 orderId 去重，重复的保留等待更久的那条
      const prev = entry.orders.get(task.orderId)
      if (!prev || ref.hours > prev.hours) {
        entry.orders.set(task.orderId, ref)
      }
    }
  }

  const deliveries: NudgeDelivery[] = []
  const blocked: NudgeBlocked[] = []

  for (const [personKey, entry] of grouped) {
    const orders = [...entry.orders.values()].sort((a, b) => b.hours - a.hours)
    if (isWhitelisted(entry.person, whitelist)) {
      blocked.push({ personKey, person: entry.person, orders, reason: 'whitelist' })
      continue
    }
    if (!hasContact(entry.person)) {
      blocked.push({ personKey, person: entry.person, orders, reason: 'no-contact' })
      continue
    }
    const lastAt = opts.lastAtOf(personKey)
    if (!cooldownElapsed(lastAt, opts.now, opts.cooldownHours)) {
      blocked.push({ personKey, person: entry.person, orders, reason: 'cooling', ...(lastAt === undefined ? {} : { lastAt }) })
      continue
    }
    deliveries.push({ personKey, person: entry.person, orders, text: nudgeTextOf(orders, opts.linkOf) })
  }

  // 压得最久的先发：越严重的越早被看到
  const worstHours = (orders: readonly NudgeOrderRef[]) => Math.max(...orders.map(o => o.hours), 0)
  deliveries.sort((a, b) => worstHours(b.orders) - worstHours(a.orders))
  blocked.sort((a, b) => worstHours(b.orders) - worstHours(a.orders))

  return { deliveries, blocked }
}
