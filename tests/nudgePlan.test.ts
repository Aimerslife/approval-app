import { describe, expect, it } from 'vitest'
import { approvalProgressOf, stepStartedAt, stepWaitHours } from '../src/utils/approvalProgress'
import { contactOf, cooldownElapsed, type NudgeTask, nudgeTextOf, planNudges } from '../src/utils/nudgePlan'
import { normalizePushRules } from '../src/utils/pushRules'

describe('stepWaitHours（本环节等待）', () => {
  it('取所有已办时间里最晚的那条作为起点（与服务端跑批同一口径）', () => {
    const start = stepStartedAt(['2026-12-01 10:00:00', '2026-12-03 09:00:00'], '2026-11-30 08:00:00')
    expect(start?.toISOString()).toBe(new Date('2026-12-03 09:00:00').toISOString())
  })

  it('没有任何办理记录时从建单时间起算', () => {
    const start = stepStartedAt([undefined, ''], '2026-12-07 00:00:00')
    expect(start?.toISOString()).toBe(new Date('2026-12-07 00:00:00').toISOString())
  })

  it('周末不计（周五 18:00 → 周一 10:00 只有 16 个工作日小时）', () => {
    // 2026-12-04 是周五、12-07 是周一
    const hours = stepWaitHours([], '2026-12-04 18:00:00', new Date('2026-12-07 10:00:00'))
    expect(hours).toBe(16)
  })

  it('算不出起点时返回 0（宁可少报，也不把脏数据标成超时）', () => {
    expect(stepWaitHours([], undefined, new Date())).toBe(0)
    expect(approvalProgressOf(0, 48)).toBe('normal')
  })
})

describe('normalizePushRules 的手动催办冷却', () => {
  it('缺字段 / 非法值回落默认 4 小时', () => {
    expect(normalizePushRules({}).nudgeCooldownHours).toBe(4)
    expect(normalizePushRules({ nudgeCooldownHours: 0 }).nudgeCooldownHours).toBe(4)
    expect(normalizePushRules({ nudgeCooldownHours: Number.NaN }).nudgeCooldownHours).toBe(4)
  })

  it('合法值保留，超上限软收敛到 72', () => {
    expect(normalizePushRules({ nudgeCooldownHours: 8 }).nudgeCooldownHours).toBe(8)
    expect(normalizePushRules({ nudgeCooldownHours: 999 }).nudgeCooldownHours).toBe(72)
  })
})

describe('cooldownElapsed（催办冷却）', () => {
  const now = new Date('2026-12-11 12:00:00')

  it('没催过 = 可以发', () => {
    expect(cooldownElapsed(undefined, now, 4)).toBe(true)
  })

  it('3 小时前催过、冷却 4 小时 → 跳过', () => {
    expect(cooldownElapsed(now.getTime() - 3 * 3_600_000, now, 4)).toBe(false)
  })

  it('5 小时前催过、冷却 4 小时 → 可以再发', () => {
    expect(cooldownElapsed(now.getTime() - 5 * 3_600_000, now, 4)).toBe(true)
  })

  it('冷却值非法按 0 处理（不因为配错就永远发不出）', () => {
    expect(cooldownElapsed(now.getTime() - 1000, now, 0)).toBe(true)
  })
})

describe('planNudges（按审批人聚合）', () => {
  const now = new Date('2026-12-11 12:00:00')

  const tasks: NudgeTask[] = [
    {
      orderId: 'o1',
      orderNo: 'PO-1',
      stepIndex: 2,
      hours: 60,
      waiting: [{ name: '张三', open_id: 'ou_zhang' }],
    },
    {
      orderId: 'o2',
      orderNo: 'PO-2',
      stepIndex: 1,
      hours: 20,
      waiting: [{ name: '张三', open_id: 'ou_zhang' }],
    },
    {
      orderId: 'o3',
      orderNo: 'PO-3',
      stepIndex: 3,
      hours: 130,
      waiting: [{ name: '李四', email: 'li@example.com' }],
    },
    {
      orderId: 'o4',
      orderNo: 'PO-4',
      stepIndex: 1,
      hours: 50,
      waiting: [{ name: '王五' }],
    },
  ]

  it('同一个人一次只收到一条消息，正文列全部单（越久越靠前）', () => {
    const plan = planNudges(tasks, {
      now,
      cooldownHours: 4,
      lastAtOf: () => undefined,
    })
    expect(plan.deliveries).toHaveLength(2)
    const zhang = plan.deliveries.find(d => d.personKey === 'open_id:ou_zhang')
    expect(zhang?.orders.map(o => o.orderNo)).toEqual(['PO-1', 'PO-2'])
    expect(zhang?.text).toContain('你有 2 张单待处理')
    expect(zhang?.text).toContain('PO-1 · 第 2 环 · 已等待 60 个工作日小时')
    // 压得最久的（李四 130h）排在最前
    expect(plan.deliveries[0].personKey).toBe('email:li@example.com')
  })

  it('冷却期内的人整组跳过（而不是只跳过其中一张单）', () => {
    const plan = planNudges(tasks, {
      now,
      cooldownHours: 4,
      lastAtOf: key => (key === 'open_id:ou_zhang' ? now.getTime() - 3_600_000 : undefined),
    })
    expect(plan.deliveries.map(d => d.personKey)).toEqual(['email:li@example.com'])
    const cooling = plan.blocked.find(b => b.personKey === 'open_id:ou_zhang')
    expect(cooling?.reason).toBe('cooling')
    expect(cooling?.orders).toHaveLength(2)
  })

  it('没联系方式与白名单分别归类，且不发消息', () => {
    const plan = planNudges(tasks, {
      now,
      cooldownHours: 4,
      lastAtOf: () => undefined,
      whitelist: [{ name: '李四', email: 'li@example.com' }],
    })
    expect(plan.deliveries.map(d => d.personKey)).toEqual(['open_id:ou_zhang'])
    expect(plan.blocked.map(b => [b.personKey, b.reason])).toEqual([
      ['email:li@example.com', 'whitelist'],
      ['name:王五', 'no-contact'],
    ])
  })

  it('同一张单上重复出现的人只计一次', () => {
    const plan = planNudges([
      { orderId: 'o9', orderNo: 'PO-9', stepIndex: 1, hours: 10, waiting: [{ name: '张三', open_id: 'ou_zhang' }] },
      { orderId: 'o9', orderNo: 'PO-9', stepIndex: 1, hours: 12, waiting: [{ name: '张三', open_id: 'ou_zhang' }] },
    ], { now, cooldownHours: 4, lastAtOf: () => undefined })
    expect(plan.deliveries).toHaveLength(1)
    expect(plan.deliveries[0].orders).toHaveLength(1)
    // 保留等待更久的那条
    expect(plan.deliveries[0].orders[0].hours).toBe(12)
  })
})

describe('催办渠道与文案', () => {
  it('open_id 优先，其次 email，都没有返回 null', () => {
    expect(contactOf({ open_id: 'ou_x', email: 'a@b.c' })).toEqual({ id: 'ou_x', type: 'open_id' })
    expect(contactOf({ email: 'a@b.c' })).toEqual({ id: 'a@b.c', type: 'email' })
    expect(contactOf({ name: '只有名字' })).toBeNull()
  })

  it('文案包含张数、单号、环节与工作日小时', () => {
    const text = nudgeTextOf([
      { orderId: 'o1', orderNo: 'PO-1', stepIndex: 2, hours: 52.3 },
    ])
    expect(text).toContain('【审批催办】你有 1 张单待处理')
    expect(text).toContain('PO-1 · 第 2 环 · 已等待 52.3 个工作日小时')
  })
})
