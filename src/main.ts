/**
 * main.ts
 *
 * Bootstraps Vuetify and other plugins then mounts the App`
 */

// Composables
import { createApp } from 'vue'

// Plugins
import { registerPlugins } from '@/plugins'
/*
 * 人员配置（团队 → 默认审批人）：数据在 data/people.json，运行期以 app server 那份为准。
 * 这里在**挂载之前**拉一次（见文件末尾的说明）。
 * 审批人覆盖值（角色设置「更换」）与团队表分开维护，登录后再拉（未登录读不到 PB 表）。
 */
import { hydratePeopleConfig } from '@/utils/peopleConfig'
import { hydrateApproverOverrides } from '@/utils/peopleOverrides'
import App from './App.vue'
/*
 * ApexCharts / v-md-editor / vxe-table 都已移出全局（apexcharts 更早，2026-12 摘了后两个）：
 * 全局 app.use 等于让每个用户首屏都白下这几 MB 的 chunk ——
 *   · v-md-editor + codemirror + highlight.js：全站只剩 logic.vue 一处预览，
 *     已换成 md-editor-v3 的 MdPreview（页面局部异步引入，见 utils/mdPreview.ts）；
 *   · vxe-table + vxe-pc-ui：唯一使用方 detail.vue 已删除（死页面，路由从未注册），
 *     依赖一并移除；若将来要表格库，在用到它的页面里局部/异步引入，别再挂回全局。
 */
// Styles
import 'unfonts.css'
import 'virtual:uno.css'
import './styles/main.scss'

const app = createApp(App)

registerPlugins(app)

/*
 * 先取一次最新的团队表，再挂应用。
 *
 * 为什么必须在挂载**之前**：团队表是**同步读取**的（utils/organazation 的 groupManage），
 * 首屏就可能用到它 —— 人员配置表、模板里的「选择接收团队」候选、动态审批人解析。
 * 挂载后再补的话，这些地方会先按打包快照渲染一遍，得刷新一次才正常。
 *
 * hydrate 内部有 1.5s 超时且不抛错：服务没起 / 文件没了都照常启动（用打包里的快照），
 * 不会因为这份"锦上添花"的数据把整个应用卡住白屏。
 */
void (async () => {
  await hydratePeopleConfig()
  // 覆盖值读的是 PB（未登录 401），失败静默降级到文件默认值，不阻塞挂载
  void hydrateApproverOverrides()
  app.mount('#app')
})()
