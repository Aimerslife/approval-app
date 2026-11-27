import { defineConfig, presetUno, transformerDirectives } from 'unocss'
import { presetVuetify } from 'unocss-preset-vuetify'

export default defineConfig({
  presets: [
    presetUno(),
    presetVuetify({
      font: {
        heading: 'Roboto, sans-serif',
        body: 'Roboto, sans-serif',
        mono: '"Roboto Mono", sans-serif',
      },
      typography: 'md3',
      elevation: 'md3',
    }),
  ],
  transformers: [
    transformerDirectives(),
  ],
  theme: {
    /* 字号令牌：接 src/styles/tokens.scss 的 --app-fs-* 阶梯，
     * 页面里用 text-app-* 取代 text-[12px] 这类魔法数 ——
     * 值仍由 tokens.scss 单一来源控制（后续调阶梯只改一处）。
     * ⚠️ 命名陷阱：unocss-preset-vuetify 会把「-(sm|md|lg|xl|xxl) 结尾」的类
     * 当断点变体吃掉（text-app-sm → sm 断点下的 text-app，产物为空），
     * 所以词尾避开断点名：12px 用 app-body、13px 用 app-head、11px 用 app-xs（无 xs 断点，安全） */
    fontSize: {
      'app-xs': ['var(--app-fs-xs)', '1.5'],
      'app-body': ['var(--app-fs-sm)', '1.5'],
      'app-head': ['var(--app-fs-md)', '1.5'],
    },
  },
  safelist: [
    ...Array.from({ length: 6 }, (_, i) => `elevation-${i}`),
    ...['', '-0', '-sm', '-lg', '-xl', '-pill', '-circle', '-shaped'].map(suffix => `rounded${suffix}`),
  ],
  outputToCssLayers: {
    cssLayerName: layer => layer === 'properties' ? null : `uno-${layer}`,
  },
})
