/*
 * catch 块里取错误文案（替代 catch(error: any) 的写法）。
 * TS 4.4 起 catch 变量默认是 unknown，直接取 .message 编译不过；
 * 这里统一收口，避免每个 catch 各写一遍 instanceof 判断。
 */
export function errorMessage (error: unknown, fallback = '未知错误'): string {
  if (error instanceof Error) {
    return error.message || fallback
  }
  if (typeof error === 'string') {
    return error || fallback
  }
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message
    if (typeof msg === 'string' && msg) {
      return msg
    }
  }
  return fallback
}

/**
 * 取 PocketBase / axios 风格错误的「字段级校验详情」（error.response.data 或 error.data）。
 * 取不到时回落到 errorMessage(error)，再兜底 fallback。
 */
export function errorDetail (error: unknown, fallback = '未知错误'): string {
  const obj = error as { response?: { data?: unknown }, data?: unknown } | null | undefined
  const detail = obj?.response?.data ?? obj?.data
  if (detail !== undefined && detail !== null) {
    return typeof detail === 'string' ? detail : JSON.stringify(detail)
  }
  return errorMessage(error, fallback)
}

/** 取 Node 风格错误的 code（如 ENOENT），用于按错误类型分支 */
export function errorCode (error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}
