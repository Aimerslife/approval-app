import { fileURLToPath, URL } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import AutoImport from 'unplugin-auto-import/vite'
import Fonts from 'unplugin-fonts/vite'
import { defineConfig } from 'vite'
import Vuetify, { transformAssetUrls } from 'vite-plugin-vuetify'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    AutoImport({
      imports: [
        'vue',
        'vue-router',
        'vue-i18n',
        '@vueuse/core',
        'pinia',
      ],
      dts: 'types/auto-imports.d.ts', // 使用typescript，需要指定生成对应的d.ts文件或者设置为true,生成默认导入d.ts文件
      dirs: ['src/stores', 'src/composables', 'src/hooks'],
    }),
    Vue({
      template: { transformAssetUrls },
    }), // https://github.com/vuetifyjs/vuetify-loader/tree/master/packages/vite-plugin#readme
    Vuetify({
      autoImport: true,
      styles: {
        configFile: 'src/styles/settings.scss',
      },
    }), Fonts({
      fontsource: {
        families: [
          {
            name: 'Roboto Mono',
            weights: [400, 700],
          },
          {
            name: 'Roboto',
            weights: [100, 300, 400, 500, 700, 900],
            styles: ['normal', 'italic'],
          },
        ],
      },
    }), UnoCSS()],
  define: { 'process.env': {} },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('src', import.meta.url)),
    },
    extensions: [
      '.js',
      '.json',
      '.jsx',
      '.mjs',
      '.ts',
      '.tsx',
      '.vue',
    ],
  },
  optimizeDeps: {
    // dayjs 的 plugin/locale 是 UMD 格式，Vite 预构建做 CJS→ESM interop 时，
    // 增量构建可能生成错误的具名导入（import { t } from 'dayjs'），
    // 运行时报 "does not provide an export named 't'"。
    // 显式列出，让它们在同一批次内一起预构建，避免产物版本错配。
    include: [
      'dayjs',
      /*
       * dayjs/plugin/duration 同款坑（2026-12-04 实锤复现）：它被 src/utils/utils.ts
       * 静态 import，但 utils.ts 只被 approvalPage / home / mine 等页面引用 ——
       * 冷启动扫描不到它，首次进审批办理页才被发现 → 中途重新预构建
       * → 旧 browserHash（?v=）全部作废，该时刻前后其它页面的 chunk 请求失败
       * → 命中 router/index.ts 的 chunk 失败兜底 window.location.reload()
       * → 用户看到的「路由跳转一直整页重载」。
       * 修复 = 显式列入，启动时与 dayjs 同批预构建（relativeTime 同理预防性列出）。
       */
      'dayjs/plugin/duration',
      'dayjs/plugin/relativeTime',
      'dayjs/locale/zh-cn',
      /*
       * xlsx 与 pinyin 是**动态** import 的（分别见 utils/utils.ts 的 exportExcel、
       * utils/pinyin.ts）—— 静态扫描看不到它们，于是 Vite 会在"第一次用到时"才去预构建。
       *
       * 中途重新预构建会**批量作废已有的模块 URL**（旧的 /node_modules/.vite/deps/*.js?v=<hash>
       * 直接 404），表现就是用户看到的：
       *   Failed to fetch dynamically imported module: http://localhost:3001/src/pages/xxx.vue?t=...
       * ——报错指的是那个页面 chunk，真正 404 的却是它内部引用的依赖。
       * 显式列进来，让它们和上面那批在同一批次里预构建，就不会中途重建了。
       *
       * 2026-12-04：pinyin 已换成 tiny-pinyin（见 utils/pinyin.ts，词典从 7.2MB 缩到 12KB），
       * 动态 import('tiny-pinyin') 同样扫描不到，必须跟着换进来 —— 留着旧包名等于白占位，
       * 新包名不列的话首次算姓名首字母时又会触发一次中途重新预构建。
       */
      'xlsx',
      'tiny-pinyin',
      /*
       * html2canvas / jspdf / md-editor-v3 同款坑（2026-12-04 预防性列入）：
       * 都是**动态** import（分别见 components/approval/ApprovalSummaryTable.vue 导出 PDF、
       * utils/mdPreview.ts 文档预览），首次用到才被发现 → 中途重新预构建 → 整页 reload。
       */
      'html2canvas',
      'jspdf',
      'md-editor-v3',
      /*
       * v-empty-state 同款坑（2026-11-26）：analyze.vue 用了 v-empty-state，
       * vite-plugin-vuetify 按需转换出的 import 在**运行时**才被发现 → 中途重新预构建
       * → 旧 hash 的 dep URL 一律 504（Outdated Optimize Dep），且新 chunk 没落盘
       * → 懒加载 /analyze 失败，路由导航中断，表象是「侧边栏点分析跳不过去」。
       * 以后凡新增 Vuetify 组件出现「页面跳不过去/白屏 + 504 Outdated Optimize Dep」，
       * 都是同一个原因：把组件加进这份 include 清单 + 删 node_modules/.vite 重启。
       */
      'vuetify/components/VEmptyState',
      /*
       * apexcharts 同款坑（2026-11-26）：analyze.vue 局部 import VueApexCharts，
       * 该依赖此前从未被任何页面引用，首次进 /analyze 时才被发现 → 中途重新预构建
       * → 旧 hash dep URL 504，页面挂掉。预防性列入，与上面批次一起预构建。
       * 注意：apexcharts v4+ 的样式是独立 CSS（apexcharts/dist/apexcharts.css），
       * 需要在页面里单独 import（见 main.ts 注释——刻意不挂全局）。
       */
      'apexcharts',
      'vue3-apexcharts',
    ],
  },
  server: {
    port: 3001,
    /*
     * 允许哪些域名访问。不配的话 vite 只应答 localhost，其它 Host 一律 403 ——
     * 报错就是「Blocked request. This host ("…") is not allowed.」。
     *
     * 这里是给**内网穿透演示**用的（cpolar 分配的 xxx.r17.cpolar.top）：
     *   · 用前导点写法 `.cpolar.top` = 该域**及其所有子域**都放行 —— 隧道域名每次重启都会变，
     *     写死某一个（如 556d2544.r17.cpolar.top）下次换个隧道又得改一次配置；
     *   · 以后换别的穿透服务，按同样写法补一条即可（如 '.ngrok-free.app'、'.trycloudflare.com'）。
     *
     * ⚠️ 这条校验的本意是防 **DNS rebinding**：放行之后，**任何知道该域名的人**都能打开这个
     *    开发服务 —— 连带下面三个代理前缀（/api、/files、/_/），也就是 PocketBase 的数据接口
     *    与**后台登录页**都会一起暴露出去。演示完请把隧道关掉；开着的时候别用弱口令超管账号。
     */
    allowedHosts: ['.cpolar.top'],
    watch: {
      ignored: [
        '**/auth-state.json',
        '**/pocketbase/**',
        /*
         * 运行期数据目录：app server 会写 data/people.json（角色设置 → 人员配置），
         * 而 utils/organazation.ts 静态 import 了它 —— 不排除的话，**页面里每次保存
         * （改部门 / 新增团队 / 恢复默认）都会在写盘瞬间触发 vite 热更新**，正在操作
         * 的页面被整页 reload：刚弹出的成功提示被刷掉，表象是「保存成功但看不到提示」。
         * 页面数据本来就走 /api/people 接口，不依赖这层热更新。
         */
        '**/data/**',
      ],
    },
    proxy: {
      '/api/feishu': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      '/api/org-tree': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // BI 上传/同步要打到 app server（3002），**必须声明在下面的 '/api' 之前**：
      // 代理是按声明顺序匹配前缀的，'/api' 那个会把 /api/bi/* 一起转给 PocketBase(8091)。
      '/api/bi': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 一言（第三方接口代理）也要打到 app server（3002），
      // 同样**必须声明在下面的 '/api' 之前** —— 否则会被兜底规则转给 PocketBase(8091) 而 404
      '/api/word': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 清空 BI 数据（POST /api/admin/purge）也在 app server 上。
      // 这一条就是上面两次踩过的同一个坑：漏了它就会被兜底规则转给 PocketBase(8091)，
      // 而 PB 没有这个路由 —— 界面上看到的就是"清空失败：HTTP 404"。
      '/api/admin': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 删除审批单（DELETE /api/approval/order）同样在 app server（3002）上 ——
      // 又是上面那个坑：**必须声明在下面的 '/api' 之前**，否则会被转给 PocketBase(8091)，
      // 那边没有这个路由，界面上看到的就是"删除失败：HTTP 404"。
      '/api/approval': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 超时提醒（跑批 / 执行日志）也在 app server（3002）上 —— 同上面几条，
      // **必须声明在下面的 '/api' 之前**，否则会被兜底规则转给 PocketBase(8091)：
      // 「提醒设置」页读执行日志、点「立即试算」都会 404。
      '/api/reminders': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 人员配置（data/people.json 的读写）也在 app server（3002）上 ——
      // 同上面几条，**必须声明在下面的 '/api' 之前**，否则会被转给 PocketBase(8091) 而 404：
      // 表现就是「人员配置」表空、新增团队保存失败。
      '/api/people': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 「我的审批」按档懒加载（/api/mine/orders）也在 app server 上 ——
      // 同上面几条，**必须声明在下面的 '/api' 之前**，否则会被转给 PocketBase(8091) 而 404：
      // 表现是 mine 页每一档都报"读取失败"。
      '/api/mine': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      // 删除成员（DELETE /api/users?id=xxx）也在 app server（3002）上 ——
      // 同上面几条，**必须声明在下面的 '/api' 之前**：否则会被兜底转给 PocketBase(8091)，
      // 那边有同形的 records REST 路由但权限对不上，界面上看到的是"删除失败"。
      '/api/users': {
        target: 'http://127.0.0.1:3002',
        changeOrigin: true,
      },
      '/api': 'http://127.0.0.1:8091',
      'files': 'http://127.0.0.1:8091',
      /*
       * PocketBase **自带后台界面**（顶栏「Collection」要跳的那个）。
       * 它和 `/api`、`/files` 是**同一个 PB 实例**的不同路径（0.23+ 是 `/_/`），
       * 所以这里只多开一条前缀，目标还是 8091。
       * 不代理的话，`/_/` 会落到 vite 的 SPA 兜底上 —— 打开看到的是前端首页而不是后台。
       */
      '/_/': 'http://127.0.0.1:8091',
    },
  },
})
