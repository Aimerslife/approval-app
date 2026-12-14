import type http from 'node:http'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PUSH_RULES } from '@/utils/pushRules'

/*
 * POST /api/reminders/nudge 的路由级测试。
 *
 * 这个接口是**真的会给人发飞书消息**的边界：鉴权、id 形状校验、按人聚合、
 * 冷却去重、跳过原因全在服务端。这几个判断一旦退化，后果是"催错人"或"漏催"，
 * 纯函数测试（tests/nudgePlan.test.ts）覆盖不到，所以这里把外部依赖全部 mock 掉：
 *   · assertUser   —— 身份；
 *   · pbRequest    —— 读审批单；
 *   · sendFeishuText —— 发送（绝不真发）；
 *   · readPushRules  —— 冷却小时数 / 白名单。
 */

const assertUser = vi.fn()
const pbRequest = vi.fn()
const sendFeishuText = vi.fn()
const readPushRules = vi.fn()

vi.mock('@/../server/pbAdmin', () => ({ assertUser: (...args: unknown[]) => assertUser(...args) }))
vi.mock('@/../server/pb', () => ({ pbRequest: (...args: unknown[]) => pbRequest(...args) }))
vi.mock('@/../server/larkApi', () => ({ sendFeishuText: (...args: unknown[]) => sendFeishuText(...args) }))
vi.mock('@/../server/reminderRunner', () => ({
  readPushRules: () => readPushRules(),
  runReminderBatch: vi.fn(),
}))

const { reminderRoutes } = await import('@/../server/routes/reminders')
const { clearNudgeLog, readNudgeLog } = await import('@/../server/nudgeLog')

const ADMIN_TOKEN = 'token-admin'

/** 只提供 readBody 需要的流式接口：挂上 end 监听后再吐数据，避免与 await 抢跑 */
function mockReq (body: unknown, headers: Record<string, string> = {}) {
  const handlers: Record<string, Array<(chunk?: Buffer) => void>> = {}
  const req = {
    method: 'POST',
    url: '/api/reminders/nudge',
    headers,
    on (event: string, cb: (chunk?: Buffer) => void) {
      (handlers[event] ||= []).push(cb)
      if (event === 'end') {
        setTimeout(() => {
          for (const h of handlers.data ?? []) {
            h(Buffer.from(JSON.stringify(body)))
          }
          for (const h of handlers.end ?? []) {
            h()
          }
        }, 0)
      }
      return req
    },
  }
  return req as unknown as http.IncomingMessage
}

function mockRes () {
  const res = {
    status: 0,
    body: '',
    writeHead (status: number) {
      this.status = status
    },
    end (body?: string) {
      this.body = body ?? ''
    },
  }
  return res as unknown as http.ServerResponse & typeof res
}

async function postNudge (body: unknown, headers?: Record<string, string>) {
  const route = reminderRoutes.find(r => r.method === 'POST' && r.path === '/api/reminders/nudge')
  if (!route) {
    throw new Error('找不到 POST /api/reminders/nudge 路由')
  }
  const res = mockRes()
  await route.handle({
    req: mockReq(body, headers ?? { Authorization: ADMIN_TOKEN }),
    res,
    url: new URL('http://localhost/api/reminders/nudge'),
    match: null,
  } as never)
  return { status: res.status, payload: res.body ? JSON.parse(res.body) : null }
}

/** 一条仍在审批中的单：第一环两个人（其中一个带 open_id，另一个只有 email） */
function order (id: string, orderNo: string, waiting: Array<Record<string, unknown>>) {
  return {
    id,
    order_no: orderNo,
    status: 0,
    created: new Date(Date.now() - 10 * 3_600_000).toISOString(),
    chain: {
      chain: [[...waiting]],
      decisions: [],
    },
  }
}

const ID_A = 'aaaaaaaaaaaaaaa'
const ID_B = 'bbbbbbbbbbbbbbb'

beforeEach(() => {
  clearNudgeLog()
  vi.clearAllMocks()
  assertUser.mockResolvedValue({ id: 'u1', role: 'superAdmin', name: '管理员' })
  readPushRules.mockResolvedValue({ ...DEFAULT_PUSH_RULES, nudgeCooldownHours: 4, whitelist: [] })
  sendFeishuText.mockResolvedValue(undefined)
  pbRequest.mockResolvedValue({ status: 200, data: { items: [] } })
})

describe('POST /api/reminders/nudge', () => {
  it('身份校验失败 → 401，且不读单、不发消息', async () => {
    assertUser.mockRejectedValue(new Error('bad token'))
    const { status, payload } = await postNudge({ orderIds: [ID_A] })
    expect(status).toBe(401)
    expect(payload.code).toBe(-1)
    expect(pbRequest).not.toHaveBeenCalled()
    expect(sendFeishuText).not.toHaveBeenCalled()
  })

  it('非管理员 → 403，且不读单、不发消息', async () => {
    assertUser.mockResolvedValue({ id: 'u2', role: 'member', name: '普通用户' })
    const { status, payload } = await postNudge({ orderIds: [ID_A] })
    expect(status).toBe(403)
    expect(payload.msg).toContain('管理员')
    expect(pbRequest).not.toHaveBeenCalled()
    expect(sendFeishuText).not.toHaveBeenCalled()
  })

  it('orderIds 为空或形状不对 → 400（挡 filter 注入）', async () => {
    const { status } = await postNudge({ orderIds: ['', 'bad', 'x\' || id!=\'', 'ABCDEFGHIJKLMNO'] })
    expect(status).toBe(400)
    expect(pbRequest).not.toHaveBeenCalled()
  })

  it('一个人压两张单 → 一条消息；请求里的非法 id 被过滤掉', async () => {
    pbRequest.mockResolvedValue({
      status: 200,
      data: {
        items: [
          order(ID_A, 'NO-A', [{ type: 'manager', name: '张三', open_id: 'ou_zhangsan' }]),
          order(ID_B, 'NO-B', [{ type: 'manager', name: '张三', open_id: 'ou_zhangsan' }]),
        ],
      },
    })

    const { status, payload } = await postNudge({ orderIds: [ID_A, ID_B, 'not-an-id'] })
    expect(status).toBe(200)
    const data = payload.data
    expect(data.requested).toBe(2) // 非法 id 没算进 requested
    expect(data.pending).toBe(2)
    expect(data.sent).toBe(1)
    expect(data.deliveries).toHaveLength(1)
    expect(data.deliveries[0].orders.map((o: { orderNo: string }) => o.orderNo).sort()).toEqual(['NO-A', 'NO-B'])
    expect(sendFeishuText).toHaveBeenCalledTimes(1)
    // 发的是 open_id 通道，不是 email
    expect(sendFeishuText.mock.calls[0][0]).toBe('ou_zhangsan')
    expect(sendFeishuText.mock.calls[0][1]).toBe('open_id')
    // 冷却按人记一条，冷却值是「提醒设置」里那份独立配置
    expect(data.cooldownHours).toBe(4)
    expect(readNudgeLog().lastByPerson['open_id:ou_zhangsan']).toBeTruthy()
    expect(readNudgeLog().lastByOrder[ID_A]).toBeTruthy()
  })

  it('冷却期内同一人再来一次 → cooling，不重复发送', async () => {
    pbRequest.mockResolvedValue({
      status: 200,
      data: { items: [order(ID_A, 'NO-A', [{ type: 'manager', name: '张三', open_id: 'ou_zhangsan' }])] },
    })
    const first = await postNudge({ orderIds: [ID_A] })
    expect(first.payload.data.sent).toBe(1)

    const second = await postNudge({ orderIds: [ID_A] })
    expect(second.payload.data.sent).toBe(0)
    expect(second.payload.data.cooling).toBe(1)
    expect(sendFeishuText).toHaveBeenCalledTimes(1)
  })

  it('发送失败不占冷却：重试仍会尝试发送', async () => {
    pbRequest.mockResolvedValue({
      status: 200,
      data: { items: [order(ID_A, 'NO-A', [{ type: 'manager', name: '张三', open_id: 'ou_zhangsan' }])] },
    })
    sendFeishuText.mockRejectedValueOnce(new Error('feishu down'))

    const first = await postNudge({ orderIds: [ID_A] })
    expect(first.payload.data.failed).toBe(1)
    expect(first.payload.data.sent).toBe(0)
    expect(first.payload.data.errors).toHaveLength(1)
    expect(readNudgeLog().lastByPerson['open_id:ou_zhangsan']).toBeUndefined()

    const second = await postNudge({ orderIds: [ID_A] })
    expect(second.payload.data.sent).toBe(1)
    expect(sendFeishuText).toHaveBeenCalledTimes(2)
  })

  it('白名单 / 无联系方式分开计数，都不发送', async () => {
    readPushRules.mockResolvedValue({
      ...DEFAULT_PUSH_RULES,
      nudgeCooldownHours: 4,
      whitelist: [{ open_id: 'ou_boss' }],
    })
    pbRequest.mockResolvedValue({
      status: 200,
      data: {
        items: [
          order(ID_A, 'NO-A', [{ type: 'manager', name: '老板', open_id: 'ou_boss' }]),
          order(ID_B, 'NO-B', [{ type: 'manager', name: '无名' }]),
        ],
      },
    })

    const { payload } = await postNudge({ orderIds: [ID_A, ID_B] })
    expect(payload.data.whitelist).toBe(1)
    expect(payload.data.noContact).toBe(1)
    expect(payload.data.sent).toBe(0)
    expect(sendFeishuText).not.toHaveBeenCalled()
  })

  it('查不到 / 已办结的单如实进 skippedOrders', async () => {
    pbRequest.mockResolvedValue({
      status: 200,
      data: {
        items: [
          order(ID_A, 'NO-A', [{ type: 'manager', name: '张三', open_id: 'ou_zhangsan' }]),
          // 已办结：pendingStepOf 返回 null（没有待办人）
          { ...order(ID_B, 'NO-B', []), status: 0 },
        ],
      },
    })

    const { payload } = await postNudge({ orderIds: [ID_A, ID_B, ID_A] })
    const skipped = payload.data.skippedOrders as Array<{ orderNo: string }>
    expect(payload.data.requested).toBe(2) // 重复 id 被去重
    expect(skipped.map(s => s.orderNo)).toContain('NO-B')
    expect(payload.data.pending).toBe(1)
  })
})
