import { errorMessage } from '../src/utils/errorMessage'
import type http from 'node:http'
import { config } from './config'
import { json } from './http'

/*
 * 极简路由表（原先 index.ts 里是一条 700+ 行的 if 链）：
 *   · 每条路由 = { method, path, handle }，path 为精确串或正则（正则的捕获组在 ctx.match 里）；
 *   · dispatch 只负责 CORS / OPTIONS / 异常兜底 / 未命中回落健康检查，
 *     不认识任何具体业务 —— 加路由只改 routes/ 下的模块，这里不用动。
 */

export interface RouteCtx {
  req: http.IncomingMessage
  res: http.ServerResponse
  url: URL
  /** path 为正则时的捕获结果（精确匹配恒为 null） */
  match: RegExpMatchArray | null
}

export interface Route {
  method: string
  path: string | RegExp
  handle: (ctx: RouteCtx) => Promise<void> | void
}

export function dispatch (routes: Route[]) {
  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${config.port}`)
    const pathname = url.pathname

    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    try {
      for (const route of routes) {
        if (route.method !== req.method) {
          continue
        }
        /*
         * 字符串路径：相等才算命中（match 恒为 null，只作占位）；
         * 正则路径：pathname.match() 命中给捕获组、未命中给 null —— 两者用 undefined 区分「没命中」。
         */
        let match: RegExpMatchArray | null
        if (typeof route.path === 'string') {
          if (pathname !== route.path) {
            continue
          }
          match = null
        } else {
          match = pathname.match(route.path)
          if (!match) {
            continue
          }
        }
        await route.handle({ req, res, url, match })
        return
      }

      // ─── 健康检查（未命中任何路由时的兜底，与拆分前行为一致） ───
      res.writeHead(200, { 'Content-Type': 'text/plain;charset=utf-8' })
      res.end('feishu ws running')
    } catch (error) {
      console.error(`[API Error] ${req.method} ${pathname}`, errorMessage(error))
      json(res, 500, { code: -1, msg: errorMessage(error) })
    }
  }
}
