import hljs from 'highlight.js/lib/core'
/**
 * md-editor-v3 的本地 highlight.js 实例。
 *
 * 为什么不能省：md-editor-v3 默认从 **jsdelivr CDN** 拉 highlight.js ——
 * 公网演示没事，部署到公司内网（见 README 部署章节：用户浏览器只连内网服务器）
 * 就变成代码块永远不高亮、控制台一堆脚本加载失败。
 *
 * 这里按需注册常用语言（core 版 + 逐语言 import，别引全量 highlight.js ——
 * 全量包把 190+ 种语言全打进来，体积翻好几倍），editRule.vue 在模块顶层
 * 同步调用 config()，logic.vue 的预览在异步组件就绪前调用，都早于首次渲染。
 */
import css from 'highlight.js/lib/languages/css'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'

const LANGUAGES = { xml, javascript, typescript, css, json, sql } as const

for (const [name, lang] of Object.entries(LANGUAGES)) {
  hljs.registerLanguage(name, lang)
}

export { default } from 'highlight.js/lib/core'
