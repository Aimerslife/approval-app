import type http from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { dispatch, type Route, type RouteCtx } from '@/../server/router'

/** 最小 res mock：只记录 writeHead / end，够断言路由分发行为 */
function mockRes () {
  const res = {
    status: 0, headers: {} as Record<string, string>, body: '',
    setHeader (k: string, v: string) {
      this.headers[k] = v
    },
    writeHead (status: number, headers?: Record<string, string>) {
      this.status = status
      Object.assign(this.headers, headers ?? {})
    },
    end (body?: string) {
      this.body = body ?? ''
    },
  }
  return res as unknown as http.ServerResponse & typeof res
}

function call (url: string, method: string, routes: Route[]) {
  const req = { url, method, headers: {} } as unknown as http.IncomingMessage
  const res = mockRes()
  return dispatch(routes)(req, res).then(() => res)
}

describe('server dispatch', () => {
  it('OPTIONS 预检返回 204 并带 CORS 头', async () => {
    const res = await call('/api/people', 'OPTIONS', [])
    expect(res.status).toBe(204)
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
  })

  it('精确路径命中并交给对应 handle', async () => {
    const handle = vi.fn(({ res }: RouteCtx) => {
      res.writeHead(200)
      res.end('hit')
    })
    const res = await call('/api/people', 'GET', [{ method: 'GET', path: '/api/people', handle }])
    expect(handle).toHaveBeenCalledOnce()
    expect(res.body).toBe('hit')
  })

  it('正则路径传捕获组；未命中不误触发（回归：null 曾被当成命中）', async () => {
    const handle = vi.fn(({ res, match }: RouteCtx) => {
      res.writeHead(200)
      res.end(match?.[1] ?? 'none')
    })
    const routes: Route[] = [{ method: 'GET', path: /^\/users\/([^/]+)$/, handle }]
    expect((await call('/users/abc', 'GET', routes)).body).toBe('abc')
    expect(handle).toHaveBeenCalledTimes(1)
    // 未命中应落到健康检查，而不是触发 handle 后抛 match[1] 错
    const res = await call('/api/other', 'GET', routes)
    expect(handle).toHaveBeenCalledTimes(1)
    expect(res.body).toBe('feishu ws running')
  })

  it('handler 抛错时统一 500 JSON', async () => {
    const routes: Route[] = [{ method: 'GET', path: '/boom', handle: () => {
      throw new Error('kaboom')
    } }]
    const res = await call('/boom', 'GET', routes)
    expect(res.status).toBe(500)
    expect(JSON.parse(res.body)).toEqual({ code: -1, msg: 'kaboom' })
  })

  it('未命中任何路由回落健康检查文本', async () => {
    const res = await call('/whatever', 'GET', [])
    expect(res.status).toBe(200)
    expect(res.body).toBe('feishu ws running')
  })
})
