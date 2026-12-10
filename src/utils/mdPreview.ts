/**
 * md-editor-v3 预览组件的懒加载入口（目前 logic.vue 在用）。
 *
 * 为什么动态 import：md-editor-v3 本体几百 KB（编辑器 toolbar 一整套都在包里），
 * logic.vue 只用 MdPreview 一个组件 —— 静态 import 会把它整个拖进 logic 页 chunk。
 * defineAsyncComponent + 动态 import 让它独立成 chunk，进页面才拉。
 *
 * 同时把 highlight.js 指到本地实例（utils/mdHljs）—— md-editor-v3 默认从
 * jsdelivr CDN 拉 highlight.js，内网部署会高亮失效（见 utils/mdHljs.ts 头注释）。
 */
import type * as MdEditor from 'md-editor-v3'
import type { Component } from 'vue'
import { defineAsyncComponent } from 'vue'

let pending: Promise<typeof MdEditor> | null = null

/** 动态加载 md-editor-v3 并配置本地 hljs（重复调用只真正加载一次） */
export function loadMdEditor (): Promise<typeof MdEditor> {
  pending ??= Promise.all([
    import('md-editor-v3'),
    import('./mdHljs'),
    import('md-editor-v3/lib/preview.css'),
  ]).then(([md, { default: hljs }]) => {
    md.config({ editorExtensions: { highlight: { instance: hljs } } })
    return md
  })
  return pending
}

/** 异步预览组件：页面里 `const MdPreview = createMdPreview()` 即用 */
export function createMdPreview (): Component {
  return defineAsyncComponent(async () => {
    const md = await loadMdEditor()
    return md.MdPreview
  })
}
