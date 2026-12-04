/**
 * 中文姓名 → 拼音首字母（审批时间线那个小圆点里的两个字母，如「张三」→「zs」）。
 *
 * 为什么单独一个模块、而且是**动态** import：
 * 之前用的 pinyin 包把整个词典内联在入口文件里（7.2MB 的 JS + 60MB 的 node_modules），
 * 而这点东西只用来给一个头像位置算两个字母。换成 tiny-pinyin 后词典只有 12KB、
 * 利用浏览器 Intl.Collator 排序能力，产物从 5.8MB 降到几十 KB。
 * 仍保留异步加载：它不出现在 home / mine / approvalPage 等页面的关键路径上。
 *
 * 用法：
 *   · 先同步调 pinyinInitials() —— 词典没就绪时退回姓名首字（「张」），不会空着；
 *   · 同时 await ensurePinyin()，加载完再调一次拿到拼音结果（调用方负责更新界面）。
 */

type ConvertFn = (str: string, separator?: string, lowerCase?: boolean) => string

let convertFn: ConvertFn | null = null
let loading: Promise<void> | null = null

/** 加载词典；重复调用只会真正加载一次 */
export function ensurePinyin (): Promise<void> {
  loading ??= import('tiny-pinyin')
    .then(mod => {
      /* CJS 包在 Vite 下可能挂在 default 上，也可能直接是具名导出 —— 两处都认 */
      const m = (mod as Record<string, unknown>).default ?? mod as Record<string, unknown>
      const api = m as {
        convertToPinyin?: ConvertFn,
        isSupported?: (force?: boolean) => boolean,
      }
      if (typeof api.isSupported === 'function' && !api.isSupported()) {
        console.warn('[pinyin] 当前环境 Intl.Collator 不支持中文排序，姓名将只显示首字')
        return
      }
      if (typeof api.convertToPinyin !== 'function') {
        console.warn('[pinyin] 没找到可调用的导出，姓名将只显示首字')
        return
      }
      convertFn = api.convertToPinyin.bind(api)
    })
    .catch(error => {
      /* 加载失败不抛：只影响头像上的两个字母，不值得让整个时间线报错 */
      console.warn('[pinyin] 词典加载失败，姓名将只显示首字:', error)
    })
  return loading
}

/**
 * 姓名首字母：'张三' → 'zs'（最多两位，与原实现一致）。
 * 词典未就绪时退回首字，保证界面不出现空白。
 */
export function pinyinInitials (name?: string | null, separator = ''): string {
  const n = name?.trim()
  if (!n) {
    return ''
  }
  if (!convertFn) {
    return n.slice(0, 1)
  }
  try {
    const out: string[] = []
    /* 逐字转换：避免「张」→ zhang 被误当成两个字母，也保持「最多两位」口径 */
    for (const ch of n) {
      if (out.length >= 2) {
        break
      }
      const py = convertFn(ch, '', true).trim()
      const initial = py[0]
      if (initial) {
        out.push(initial)
      }
    }
    return out.join(separator) || n.slice(0, 1)
  } catch (error) {
    /*
     * 转换失败：退回首字，绝不把异常抛给调用方 ——
     * 这个函数只用来渲染头像上的两个字母，为它让整条时间线报错不值得。
     */
    console.warn('[pinyin] 取首字母失败，退回姓名首字:', error)
    convertFn = null
    return n.slice(0, 1)
  }
}
