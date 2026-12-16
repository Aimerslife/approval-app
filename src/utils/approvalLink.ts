/**
 * 审批单**深链**的统一口径（前端与服务端共用 —— 服务端本就引 src/utils 的纯模块，
 * 与 pushRules / workingHours 同一模式；这里不能带任何副作用 import）。
 *
 * ## 为什么需要它
 * 飞书里发的几类消息（到达通知 / 超时提醒 / 手动催办 / 催办卡片）原来只有单号是**纯文本**，
 * 收件人得自己打开系统再翻到那张单。把 `/approvalPage?order_no=…&from=feishu`
 * 这条深链拼进消息，点一下直达该单的办理页（路由守卫对未登录的人会把
 * `order_no` 参数原样带进登录回跳，见 router/index.ts 的 redirect 说明）。
 *
 * ## 前缀从哪来
 *   · 前端：构建期 `VITE_PUBLIC_BASE_URL`（deploy/env.example 里有说明）；
 *     没配就退回当前页面的 origin —— 与 approvalPage.vue 催办卡片原来的写法同一条口径。
 *   · 服务端：进程环境 `PUBLIC_BASE_URL`（server/config.ts 读进 config.publicBaseUrl），
 *     Node 里没有 window，必须在部署时配好；没配就不拼链接（宁缺勿错，不猜域名）。
 */

/** 拼一张单的深链：`{base}/approvalPage?order_no=…&from=feishu`（与催办卡片同一条路径） */
export function approvalDeepLink (orderNo: string, base: string): string {
  const trimmed = String(base ?? '').trim().replace(/\/+$/, '')
  return `${trimmed}/approvalPage?order_no=${encodeURIComponent(orderNo)}&from=feishu`
}

/**
 * 前端可用的链接前缀：`VITE_PUBLIC_BASE_URL` 优先，缺了退回当前页面的 origin。
 *
 * ⚠️ 这里必须同时兼容 Node（服务端会 import 本模块）：
 * `import.meta.env` 在 Node 里是 undefined、`window` 不存在，都按"没配"处理 ——
 * 服务端**永远**应该走自己的 `config.publicBaseUrl`，不要用这个函数的兜底值。
 */
export function frontendBaseUrl (): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
  const fromEnv = String(env?.VITE_PUBLIC_BASE_URL ?? '').trim()
  if (fromEnv) {
    return fromEnv
  }
  /*
   * 用 globalThis 而不是直接写 window：服务端（tsx / tsc.server）没有 DOM lib，
   * 代码里出现 `window` 这个名字本身就编译不过 —— globalThis 处处可用，
   * 浏览器里它就是 window，取 location.origin 等价。
   */
  const glob = globalThis as unknown as { location?: { origin?: string } }
  return glob.location?.origin ?? ''
}
