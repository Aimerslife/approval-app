import { errorMessage } from '../../src/utils/errorMessage'
import { fetchWithTimeout } from '../../src/utils/fetchTimeout'
import http from 'node:http'
import https from 'node:https'
import { json, readBody } from '../http'
import { client } from '../larkApi'
import type { Route } from '../router'

/*
 * 飞书杂项路由：一言代理 / 头像代理 / 发送卡片消息。
 */

export const feishuMiscRoutes: Route[] = [
  {
    // ─── 随机一言（第三方接口代理）──────────────
    // POST /api/word         ← 我们自己的接口故意用 POST（前端 getWord 就是 POST，两边对齐）
    //
    // ⚠️ 为什么不用 GET：内容是**随机**的，GET 可能被浏览器 / 中间代理缓存，那就永远同一句。
    //    POST 天然不可缓存。**别把它和上游的方法混起来看** —— 上游用什么方法由对方文档决定。
    //
    // 上游：毒鸡汤（夏柔 API）
    //      https://v.api.aa1.cn/api/api-wenan-dujitang/index.php
    //      · 方式 GET（文档声明）
    //      · **参数 aa1 必填**：?aa1=json 回 JSON、?aa1=text 回纯文本；
    //        一个都不带会直接返回「缺少参数或参数错误」（实测过）
    //      · 我们取 aa1=text 拿纯文本 —— 比解析上游的 [{"dujitang":"…"}] 更不容易被改结构搞坏
    //      · 拿回来**统一成前端已认的形状**（data.hitokoto）→ 以后再换供应商，前端不用动
    //
    // 为什么放服务端而不是浏览器直连：
    //   1) 第三方接口基本不带 CORS 头，浏览器直连会被拦（登录页那句装饰文案就永远出不来）；
    //   2) 第三方抖动挡在服务端：5 秒超时 + 兜底文案，登录页不该被一串文案拖住；
    //   3) 以后想换供应商 / 加缓存，只改这一处，前端不用动。
    method: 'POST',
    path: '/api/word',
    async handle ({ res }) {
      try {
        const upstream = await fetchWithTimeout('https://v.api.aa1.cn/api/api-wenan-dujitang/index.php?aa1=text', {
          method: 'GET',
          signal: AbortSignal.timeout(5000),
        })
        const rawText = await upstream.text().catch(() => '')
        /*
         * 上游 aa1=text 返回的正文**带 HTML 标签**（实测形如 `<p>"……"</p>`，还可能有 &nbsp; 等实体）。
         * 不剥干净的话，登录页会把 "<p>" 当正文显示出来 —— 剥标签 + 还原常见实体 + 压平空白。
         */
        const text = rawText
          .replace(/<[^>]*>/g, '')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;|&apos;/gi, '\'')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&amp;/gi, '&')
          .replace(/\s+/g, ' ')
          .trim()
        if (!upstream.ok || !text) {
          throw new Error(`上游 HTTP ${upstream.status}`)
        }
        json(res, 200, {
          code: 200,
          msg: 'success',
          data: { hitokoto: text, author: '', source: '毒鸡汤' },
        })
      } catch (error) {
        /*
         * 上游挂了也要给一句话：这是**装饰文案**，登录页不该因为第三方接口出错就空着。
         * 兜底**用同样的字段名**（hitokoto/author/source），前端只认一套字段。
         * 不想要兜底就把下面的 json 换回 502 —— 前端允许拿不到（getWord 返回 undefined）。
         */
        console.warn('[Word] 获取一言失败，用内置兜底:', errorMessage(error))
        const words = [
          { hitokoto: '流水不争先，争的是滔滔不绝。', author: '内置兜底', source: '' },
          { hitokoto: '路虽远行则将至，事虽难做则必成。', author: '内置兜底', source: '' },
          { hitokoto: '把简单的事做到极致，就是不简单。', author: '内置兜底', source: '' },
        ]
        json(res, 200, {
          code: 200,
          msg: 'success',
          data: words[Math.floor(Math.random() * words.length)],
        })
      }
    },
  },
  {
    // GET /api/feishu/avatar?url=xxx
    // 飞书头像 URL 可能为内网地址，通过服务端代理转发，确保前端可加载
    method: 'GET',
    path: '/api/feishu/avatar',
    async handle ({ res, url }) {
      const avatarUrl = url.searchParams.get('url')
      if (!avatarUrl) {
        json(res, 400, { code: -1, msg: '缺少 url 参数' })
        return
      }
      try {
        const parsed = new URL(avatarUrl)
        console.log(`[Avatar] 代理请求: ${avatarUrl.slice(0, 100)}...`)
        const fetcher = parsed.protocol === 'https:' ? https : http
        const proxyReq = fetcher.request(avatarUrl, { method: 'GET' }, proxyRes => {
          if (proxyRes.statusCode && proxyRes.statusCode >= 400) {
            console.warn(`[Avatar] 上游返回 ${proxyRes.statusCode}: ${avatarUrl.slice(0, 80)}`)
            res.writeHead(proxyRes.statusCode)
            res.end()
            return
          }
          const contentType = proxyRes.headers['content-type'] || 'image/png'
          res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=86400',
          })
          proxyRes.pipe(res)
        })
        proxyReq.on('error', err => {
          console.warn(`[Avatar] 代理失败: ${err.message}, url=${avatarUrl.slice(0, 80)}`)
          res.writeHead(502)
          res.end()
        })
        proxyReq.end()
      } catch {
        console.warn(`[Avatar] 无效 URL: ${avatarUrl}`)
        json(res, 400, { code: -1, msg: '无效的 url' })
      }
    },
  },
  {
    // ─── 发送卡片消息 ──────────────────────────
    // POST /api/feishu/send-card
    method: 'POST',
    path: '/api/feishu/send-card',
    async handle ({ req, res }) {
      const body = await readBody(req)
      const { receive_id, receive_id_type = 'open_id', msg_type = 'interactive', content } = body
      if (!receive_id || !content) {
        json(res, 400, { code: -1, msg: '缺少必要参数: receive_id, content' })
        return
      }
      try {
        const result = await client.request({
          method: 'POST',
          url: `/open-apis/im/v1/messages?receive_id_type=${receive_id_type}`,
          data: {
            receive_id,
            msg_type,
            content: typeof content === 'string' ? content : JSON.stringify(content),
          },
        })
        console.log('[SendCard] 消息发送成功')
        json(res, 200, { code: 0, data: result })
      } catch (error) {
        console.error('[SendCard] 发送失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '发送失败') })
      }
    },
  },
]
