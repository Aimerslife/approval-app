/*
 * 开发期调试日志：只在 DEV 构建输出，生产产物里不打印。
 * 项目里此前散落的调试 console.log 多为调试残留（历史上甚至有直接打印 token 的），
 * 生产环境会暴露内部数据结构；统一换成这个入口，需要排查时在 dev 下照常可见。
 *
 * 错误/告警请用 console.warn / console.error —— 它们不受 DEV 开关影响。
 */
export function devLog (...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.log(...args)
  }
}
