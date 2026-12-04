import type http from 'node:http'

/*
 * HTTP 处理共用的小工具（原先堆在 index.ts 的 handler 里）。
 * 路由模块（server/routes/*）与 index.ts 都从这里拿，谁都不用再自己写一份。
 */

/** 统一的 JSON 回包（Content-Type 带上 charset，中文才不会乱码） */
export function json (res: http.ServerResponse, statusCode: number, data: unknown) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json;charset=utf-8' })
  res.end(JSON.stringify(data))
}

/** 读 JSON 请求体；解析失败按空对象处理（与拆分前行为一致） */
export function readBody (req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString()))
      } catch {
        resolve({})
      }
    })
    req.on('error', reject)
  })
}

/** 读整数 query 参数（非法 / 缺失回落默认值） */
export function intParam (url: URL, name: string, def: number): number {
  const v = url.searchParams.get(name)
  return v == null ? def : (Number.parseInt(v) || def)
}

/**
 * 读枚举 query 参数：合法才展开成 `{ name: value }`，不合法给空对象 ——
 * 调用点直接 `...pickEnumParam(url, ...)` 摊进 lark 的 params，不用各自判空。
 */
export function pickEnumParam<T extends string> (
  url: URL,
  name: string,
  valid: readonly T[],
): { [K in string]: T } | Record<string, never> {
  const v = url.searchParams.get(name)
  return v && valid.includes(v as T) ? { [name]: v as T } : {}
}
