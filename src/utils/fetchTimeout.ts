/*
 * fetch 超时兜底（全项目统一口径）。
 *
 * 背景：项目里有 46 处 fetch，只有 2 处带超时。内网/弱网/第三方抖动时，
 * 没有超时的请求会长期挂起 —— 页面 loading 不消失、跑批不结束、删单卡在半路。
 * 这里统一包一层：默认 60 秒（覆盖 BI 同步/上传这类长请求），短请求可在 init 里传
 * timeoutMs 覆盖；调用方自带 signal（取消按钮等）时用 AbortSignal.any 合并，互不干扰。
 */

/** 默认超时：BI 全量同步 / Excel 上传可能到几十秒，60s 是「挡住挂起又不误伤」的折中 */
export const DEFAULT_FETCH_TIMEOUT_MS = 60_000

export interface FetchWithTimeoutInit extends RequestInit {
  /** 本次请求的超时毫秒数；默认 60s */
  timeoutMs?: number
}

export function fetchWithTimeout (
  input: string | URL,
  init: FetchWithTimeoutInit = {},
): Promise<Response> {
  const { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, signal, ...rest } = init
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  return fetch(input, { ...rest, signal: combined })
}
