<template>
  <!-- ig 网格背景容器（indigo-grid.scss）：网格与光晕只铺内容区，不穿透左侧导航 -->
  <div ref="pageEl" class="ig-page">
    <!-- 设计系统页头：渐变短线 + 眉标胶囊 + 主标题（规范见 indigo-grid-design-system.md §7） -->
    <header class="ig-header">
      <div class="ig-header-main">
        <div class="ig-hero-line" />
        <span class="ig-eyebrow"><span class="ig-pulse" />审批工作台</span>
        <h1 class="ig-title">审批单<span class="ig-hl">速览</span></h1>
        <p class="ig-sub">当前待办与已办结的审批单一览，点击行查看链路详情。</p>

        <div class="ig-meta-row">
          <span class="ig-pill">在办 {{ pendingList.length }}</span>
          <span class="ig-pill">已办结 {{ historyList.length }}</span>
        </div>
      </div>

      <!--
        圆弧按钮组页签（原 v-tabs 改造，样式 ig-seg 见 indigo-grid.scss）：置于页面最顶部。
        页签定义收拢成 segTabs，与下方吸顶横条（ig-seg-dock）共用——加页签只改一处。
      -->
      <nav ref="segNav" aria-label="审批单切换" class="ig-seg" role="tablist">
        <button
          v-for="t in segTabs"
          :key="t.value"
          :aria-selected="tab === t.value"
          class="ig-seg-btn"
          :class="{ 'ig-seg-btn--on': tab === t.value }"
          role="tab"
          type="button"
          @click="setSegTab(t.value)"
        >
          <v-icon :icon="t.icon" size="16" />
          {{ t.label }}
        </button>
      </nav>
    </header>

    <!--
      吸顶横条：「划到表格顶部」（页头胶囊被固定系统栏盖住）时出现的全宽切换条。
      本体 fixed 定位，left/width/top 由 syncSegDock 按内容列精确写入（避开左侧固定导航）；
      出现/收起由 IntersectionObserver 盯页头胶囊决定（不挂 scroll 监听）。
      外壳负责裁剪（滑入滑出动画不越过系统栏），真正的横条样式在 .ig-seg-dock-bar。
    -->
    <div
      ref="segBar"
      class="ig-seg-dock"
      :class="{ 'ig-seg-dock--show': segDocked }"
    >
      <div class="ig-seg-dock-bar">
        <nav aria-label="审批单切换（吸顶横条）" class="ig-seg" role="tablist">
          <button
            v-for="t in segTabs"
            :key="t.value"
            :aria-selected="tab === t.value"
            class="ig-seg-btn"
            :class="{ 'ig-seg-btn--on': tab === t.value }"
            role="tab"
            type="button"
            @click="setSegTab(t.value)"
          >
            <v-icon :icon="t.icon" size="16" />
            {{ t.label }}
          </button>
        </nav>
      </div>
    </div>

    <v-tabs-window v-model="tab">
      <v-tabs-window-item value="home">
        <v-container class="ig-page h-[calc(100vh-80px)]" fluid>
          <v-sheet class="overflow-hidden mt-3 p-4 ig-card">
            <div class="d-flex align-center justify-space-between">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">01</div>
                <div><h2>审批信息</h2></div>
              </div>
              <!-- 清空**进行中**的单：确认框里要先输入「删除」，权限由服务端校验 -->
              <v-btn
                v-if="canDelete"
                color="error"
                prepend-icon="mdi-delete-sweep-outline"
                size="small"
                variant="text"
                @click="pendingClearDialog?.open()"
              >
                清空
              </v-btn>
            </div>
            <!-- 当前审批单：同一个 `approver` 字段在在办单里是「当前审批人」（表格已不摆这一列，筛选仍可按它挑单） -->
            <ApprovalFilterBar
              :dirty="pendingDirty"
              :filters="pendingDraft"
              :options="filterOptionsMap"
              :select-labels="{ approver: '当前审批人' }"
              @apply="applyPendingFilters"
              @patch="patchPendingFilters"
              @reset="resetPendingFilters"
            />
            <!-- 表头上的生效筛选：草稿改了没按「搜索」不会出现在这里（口径与表格筛选一致） -->
            <div v-if="pendingChips.length > 0" class="d-flex flex-wrap align-center ga-1 mt-2">
              <span class="text-app-xs text-medium-emphasis">生效筛选</span>

              <v-chip
                v-for="chip in pendingChips"
                :key="chip.key"
                closable
                label
                size="x-small"
                variant="tonal"
                @click:close="removePendingFilter(chip.patch)"
              >
                {{ chip.label }}：{{ chip.text }}
              </v-chip>
            </div>

            <v-divider class="mt-3" />
            <!-- 首屏 / 刷新时：一条细进度条（表格自带的 loading 遮罩只盖住表体，顶部这条更显眼） -->
            <!-- <v-progress-linear v-if="loading" class="mt-2" color="primary" height="2" indeterminate /> -->
            <v-data-table
              v-model:page="pendingPage"
              border
              class="text-app-body"
              density="compact"
              fixed-footer
              fixed-header
              :headers="pendingHeaders"
              hover
              :items="pendingListWithResp"
              :items-per-page="itemsPerPage"
              items-per-page-text="每页条数"
              :loading="loading"
              striped="odd"
              @click:row="handleRowClick"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState
                  :error="error"
                  :filter-count="pendingChips.length"
                  hint="当前没有在办的审批单"
                  @clear-filters="resetPendingFilters"
                  @retry="load"
                />
              </template>

              <template #item.order_no="{ item }">
                <span class="d-inline-flex align-center ga-1">
                  <span class="font-bold">{{ item.order_no }}</span>
                  <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
                  <FlowScopeChip :scope="item.flowScope" />
                </span>
              </template>

              <template #bottom>
                <div class="text-center pt-2">
                  <v-pagination v-model="pendingPage" :length="pendingPageCount" />
                </div>
              </template>

              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" label size="x-small">{{ item.statusText }}</v-chip>
              </template>
              <!-- 责任划分：本单原因对应的各部门摊责（「运营承担40%，开发承担60%」；没配规则时空） -->
              <template #item.respText="{ item }">
                <span :title="item.respText">{{ item.respText }}</span>
              </template>

              <template #item.created="{ value }">
                {{ formatDate(value) }}
              </template>

              <template #item.actions="{ item }">
                <v-btn color="primary" variant="text" @click.stop="goApproval(item)">
                  <span class="text-app-head">审批</span>
                </v-btn>

                <!-- 删除审批单：按钮里自带权限判断（只有超级管理员看得见）与确认框 -->
                <DeleteOrderButton :row="item" @deleted="onOrderDeleted" @error="onDeleteFailed" />
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>

      <v-tabs-window-item value="history">
        <v-container class="ig-page h-[calc(100vh-80px)]" fluid>
          <v-sheet class="p-3 mt-3 ig-card">
            <div class="d-flex align-center justify-space-between">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">02</div>
                <div><h2>历史审批单</h2></div>
              </div>
              <!-- 清空**已办结**的单（通过 / 驳回）；进行中的单不在此列，见服务端的 HISTORY_FILTER -->
              <v-btn
                v-if="canDelete"
                color="error"
                prepend-icon="mdi-delete-sweep-outline"
                size="small"
                variant="text"
                @click="historyClearDialog?.open()"
              >
                清空
              </v-btn>
            </div>

            <ApprovalFilterBar
              :dirty="historyDirty"
              :filters="historyDraft"
              :options="filterOptionsMap"
              :select-labels="{ approver: '最后办理人' }"
              @apply="applyHistoryFilters"
              @patch="patchHistoryFilters"
              @reset="resetHistoryFilters"
            />

            <div v-if="historyChips.length > 0" class="d-flex flex-wrap align-center ga-1 mt-2">
              <span class="text-app-xs text-medium-emphasis">生效筛选</span>

              <v-chip
                v-for="chip in historyChips"
                :key="chip.key"
                closable
                label
                size="x-small"
                variant="tonal"
                @click:close="removeHistoryFilter(chip.patch)"
              >
                {{ chip.label }}：{{ chip.text }}
              </v-chip>
            </div>

            <v-divider class="mt-3" />

            <v-data-table
              v-model:page="historyPage"
              border
              class="text-app-body"
              density="compact"
              fixed-footer
              fixed-header
              :headers="historyHeaders"
              hover
              :items="historyListWithResp"
              :items-per-page="itemsPerPage"
              :items-per-page-options="[20, 50, 100, 200]"
              items-per-page-text="每页条数"
              :loading="loading"
              striped="odd"
              @click:row="handleRowClick"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState
                  :error="error"
                  :filter-count="historyChips.length"
                  hint="当前没有已办结的审批单"
                  @clear-filters="resetHistoryFilters"
                  @retry="load"
                />
              </template>

              <template #bottom>
                <div class="text-center pt-2">
                  <v-pagination v-model="historyPage" :length="historyPageCount" />
                </div>
              </template>

              <template #item.order_no="{ item }">
                <span class="d-inline-flex align-center ga-1">
                  <span class="font-bold">{{ item.order_no }}</span>
                  <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
                  <FlowScopeChip :scope="item.flowScope" />
                </span>
              </template>
              <!-- 与当前审批单 tab 用同一套状态映射（原来两个 tab 的驳回一个 warning 一个 error） -->
              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" size="small">{{ item.statusText }}</v-chip>
              </template>
              <!-- 责任划分：本单原因对应的各部门摊责（「运营承担40%，开发承担60%」；没配规则时空） -->
              <template #item.respText="{ item }">
                <span :title="item.respText">{{ item.respText }}</span>
              </template>

              <template #item.created="{ value }">
                {{ formatDate(value) }}
              </template>
              <!-- 最后的审批结论：只有走完流程的单有内容；悬浮看办理人 / 意见 / 时间 -->
              <template #item.conclusion="{ item }">
                <span :title="item.conclusionDetail">{{ item.conclusion }}</span>
              </template>

              <template #item.actions="{ item }">
                <DeleteOrderButton :row="item" @deleted="onOrderDeleted" @error="onDeleteFailed" />
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>
    </v-tabs-window>
  </div>

  <v-navigation-drawer
    v-model="setOpen"
    location="right"
    permanent
    temporary
    width="1200"
  >
    <!--
      抽屉内容 = 与「我的审批单」右栏**共用同一个组件**（头部 / 单据信息 / 时间线 / 办理栏）。
      原来这块是手写的一份，和 my 的右栏各写一套口径，改一处就漂。
      外层只负责给宽高与关闭行为，内部自己排「头部固定 + 内容滚 + 办理栏贴底」。
    -->
    <ApprovalDetailView
      :closable="true"
      :has-next="hasNextStep"
      :has-prev="hasPrevStep"
      :index="selectedIndex + 1"
      :order="selectedOrder"
      :total="visibleRows.length"
      @close="setClose"
      @next="nextStep"
      @prev="backStep"
      @select="handleSelect"
      @submit="onDrawerSubmit"
      @submit-independent="onDrawerIndependentSubmit"
    />
  </v-navigation-drawer>

  <!--
    两个「清空」确认框：同一个组件、只换 scope（清的是哪一类由服务端按 status 精确筛）。
    实例分开挂（而不是一个实例切 scope）：一起打开时状态不会互相串。
  -->
  <DeleteAllOrdersDialog
    ref="pendingClearDialog"
    scope="pending"
    @deleted="onOrdersCleared"
    @error="onDeleteFailed"
  />

  <DeleteAllOrdersDialog
    ref="historyClearDialog"
    scope="history"
    @deleted="onOrdersCleared"
    @error="onDeleteFailed"
  />
</template>

<script setup lang="ts">
  import type { DeleteHistorySummary, DeleteOrderSummary } from '@/api/api'
  import type { IndependentSubmitPayload } from '@/composables/useNodeSubmit'
  import type { ApprovalChainItem, NodeSubmitPayload } from '@/types/approval'
  // 与「我的审批单」右栏**共用同一个组件**：头部 / 单据信息 / 时间线 / 办理栏都在里面
  import ApprovalDetailView from '@/components/approval/ApprovalDetailView.vue'
  // 订单号旁的「内部 / 外部流转」标识（可见范围与判定口径见组件与 utils/approvalRuntime）
  import FlowScopeChip from '@/components/approval/FlowScopeChip.vue'
  import ApprovalFilterBar from '@/components/ApprovalFilterBar.vue'
  // 批量清空确认框（同一个组件按 scope 清「进行中」或「历史」，见其文件头）
  import DeleteAllOrdersDialog from '@/components/DeleteAllOrdersDialog.vue'
  // 操作栏的「删除审批单」：按钮内置权限判断与确认框（两个页面共用同一个组件）
  import DeleteOrderButton from '@/components/DeleteOrderButton.vue'
  // 表格空态/骨架：区分读取失败 / 筛选无结果 / 真没数据，并提供重试与清空筛选
  import TableEmptyState from '@/components/TableEmptyState.vue'
  // 抄送 / 转办的落库逻辑，与审批页共用同一份
  import { useApprovalSelect } from '@/composables/useApprovalSelect'
  // 取数 / 组装行 / 筛选：与 mine.vue 共用（原先两页各写一份，加一列要改两处）
  import { useApprovalTable } from '@/composables/useApprovalTable'
  import { drawerSet } from '@/composables/useEditorFullscreen'
  // 环节办理的落库逻辑与审批页共用同一份（原先这里只关弹窗+跳页，用户填的内容被丢弃）
  import { useIndependentSubmit, useNodeSubmit } from '@/composables/useNodeSubmit'
  import { useAppStore } from '@/stores/app'
  // 责任划分规则的全局缓存（表格「责任划分」列的句子从这里查；进场拉一次，多页共用）
  import { useResponsibilityStore } from '@/stores/responsibility'
  // 权限判定（清空按钮只给能删的角色看；真正拦住人的是服务端）
  import { useUserStore } from '@/stores/user'
  import {
    applyApprovalFilters,
    applyFilterPatch,
    type ApprovalFilters,
    createApprovalFilters,
    type FilterPatch,
    filtersEqual,
    isoDay,
    resetApprovalFilters,
    SELECT_FILTERS,
  } from '@/utils/approvalFilters'
  import { APPROVAL_TABLE_HEADERS, type ApprovalRow, toApprovalRow } from '@/utils/approvalRows'
  // 重算链路：只为了把 chain / stepIds / currentStep 交给 useApprovalSelect（详情视图内部自己算展示）
  import { runtimeOf } from '@/utils/approvalRuntime'
  import { canAct } from '@/utils/permissions'
  import { formatDate } from '@/utils/utils'

  // 两个 tab 就是同一批数据的两个切面：当前 = 未结束，历史 = 已结束。
  // 切换入口是页头右上角的圆弧按钮组（ig-seg），v-tabs-window 仍由这个 ref 驱动。
  const tab = ref<'home' | 'history'>('home')

  /*
   * 页签入口统一（页头胶囊 + 吸顶横条共用）：定义收拢成 segTabs，切换走 setSegTab。
   */
  const segTabs = [
    { icon: 'mdi-home', label: '当前审批单', value: 'home' },
    { icon: 'mdi-history', label: '历史审批单', value: 'history' },
  ] as const

  function setSegTab (value: 'home' | 'history') {
    tab.value = value
    // 两个 tab 的页码各自保存；切 tab 一律从第 1 页看起（避免切回来停在筛选后才存在的页）
    pendingPage.value = 1
    historyPage.value = 1
  }

  /*
   * 吸顶横条（「划到表格顶部时变换为横条切换」）：
   * 页头里的胶囊滚出视口顶（被固定系统栏盖住）时，页顶滑入一条全宽横条接管切换；
   * 滚回顶部后横条滑出，交互回到页头胶囊。出现时机用 IntersectionObserver 盯着
   * 页头胶囊本身（rootMargin 把视口顶收进系统栏高度），不挂 scroll 监听；
   * 横条的 left/width/top 用 ResizeObserver 盯页面根元素校准——左侧导航开合、
   * 窗口尺寸变化都会反映成 .ig-page 的矩形变化，横条跟着对齐内容列。
   */
  const segDocked = ref(false)
  const pageEl = ref<HTMLElement | null>(null)
  const segNav = ref<HTMLElement | null>(null)
  const segBar = ref<HTMLElement | null>(null)
  let segIO: IntersectionObserver | null = null
  let segRO: ResizeObserver | null = null

  /** 横条对齐内容列（.ig-page 的可视矩形），top 压在固定系统栏的下缘 */
  function syncSegDock () {
    const page = pageEl.value
    const bar = segBar.value
    if (!page || !bar)
      return
    const rect = page.getBoundingClientRect()
    bar.style.left = `${rect.left}px`
    bar.style.width = `${rect.width}px`
    const titlebar = document.querySelector('.app-titlebar') as HTMLElement | null
    bar.style.top = `${Math.max(0, Math.round(titlebar?.getBoundingClientRect().bottom ?? 0))}px`
  }

  function bindSegDock () {
    // 顶部收 44px（系统栏 36px + 余量）：胶囊底边越过这条线就算「滚到表格顶部」
    segIO = new IntersectionObserver(
      entries => {
        segDocked.value = !(entries[0]?.isIntersecting ?? true)
      },
      { rootMargin: '-44px 0px 0px 0px' },
    )
    if (segNav.value)
      segIO.observe(segNav.value)

    segRO = new ResizeObserver(syncSegDock)
    if (pageEl.value)
      segRO.observe(pageEl.value)
    syncSegDock()
  }

  function unbindSegDock () {
    segIO?.disconnect()
    segIO = null
    segRO?.disconnect()
    segRO = null
  }
  const open = shallowRef(false)
  const router = useRouter()
  const appStore = useAppStore()
  /*
   * 抽屉的显隐。
   *
   * 原来这里还 `&& tab.value === 'home'` —— 于是**历史审批单里点行也不会打开抽屉**，
   * 看不到它走过哪几环、为什么停。两个 tab 共用同一个抽屉，且抽屉内容对已办结的单
   * 天然是只读的（见模板里 `can-handle` 的说明），所以不再按 tab 区分。
   * ⚠️ 折叠式侧边栏（drawerSet）由 handleRowClick / setClose 管，不在这里做。
   */
  const setOpen = computed(() => open.value)
  /** 两个 tab 各自的分页：切换 / 应用筛选时回第 1 页，互不串页 */
  const pendingPage = ref(1)
  const historyPage = ref(1)
  const itemsPerPage = ref(15)

  /**
   * 表格列：与 mine.vue 共用一份定义（加一列只改 utils/approvalRows）。
   *
   * 「审批结论」只对**走完流程**的单有内容（见 toApprovalRow），所以在**当前审批单**那张表里
   * 不摆它 —— 摆着会是一整列 '—'；历史那张表用完整列。
   */
  const headers = APPROVAL_TABLE_HEADERS
  /**
   * 当前审批单那张表的列：在完整列定义上**去掉两列** ——
   *   · 「审批结论」：单没办结，整列都是 '—'；
   *   · 「当前审批人」：当前单走的就是"压在我手上的那一环"，列出来每行都是同一个名字，没有信息量。
   * 历史表用完整列（其中「当前审批人」在那边改叫「最后办理人」，见 historyHeaders）。
   */
  const pendingHeaders = APPROVAL_TABLE_HEADERS.filter(h => h.key !== 'conclusion' && h.key !== 'approver')

  /**
   * 历史审批单那张表的列：用完整列定义，只把「当前审批人」改叫**最后办理人** ——
   * 已办结的单没有"当前审批人"，那一列显示的是最后办理的人（见 toApprovalRow）。
   * 筛选条上的同一个字段也按这个叫法显示（见模板里的 select-labels）。
   */
  const historyHeaders = computed(() =>
    APPROVAL_TABLE_HEADERS.map(h => (h.key === 'approver' ? { ...h, title: '最后办理人' } : h)),
  )

  /*
   * 取数 / 组装行：与 mine.vue 共用同一份实现（见 composables/useApprovalTable）。
   * 两个 tab 是同一批数据的两个切面（当前 = 未结束，历史 = 已结束）。
   * 筛选状态放在本页、每个 tab 各一份 —— 原来共用一份 filters，
   * 在当前 tab 输的搜索词会跑到历史 tab 上继续生效。
   */
  const {
    orders,
    loading,
    error,
    pendingRows,
    historyRows,
    filterOptionsMap,
    load,
    applyUpdated,
  } = useApprovalTable()

  interface FilterChip {
    key: string
    label: string
    text: string
    patch: FilterPatch
  }

  /** 生效条件摊成 chips（表头下方展示；点 × 单独撤掉一项，不用清空全部） */
  function filterChipsOf (f: ApprovalFilters): FilterChip[] {
    const chips: FilterChip[] = []
    const kw = f.search.trim()
    if (kw) {
      chips.push({ key: 'search', label: '搜索', text: kw, patch: { search: '' } })
    }
    for (const def of SELECT_FILTERS) {
      const value = f.selects[def.key]
      if (value) {
        chips.push({
          key: def.key,
          label: def.label,
          text: value,
          patch: { selects: { [def.key]: null } as FilterPatch['selects'] },
        })
      }
    }
    if (f.dateRange.length > 0) {
      const first = f.dateRange[0]
      const last = f.dateRange.at(-1) ?? first
      chips.push({
        key: 'dateRange',
        label: '日期',
        text: `${isoDay(first)} ~ ${isoDay(last)}`,
        patch: { dateRange: [] },
      })
    }
    return chips
  }

  const pendingDraft = reactive(createApprovalFilters())
  const pendingApplied = reactive(createApprovalFilters())
  const historyDraft = reactive(createApprovalFilters())
  const historyApplied = reactive(createApprovalFilters())

  const pendingDirty = computed(() => !filtersEqual(pendingDraft, pendingApplied))
  const historyDirty = computed(() => !filtersEqual(historyDraft, historyApplied))
  const pendingList = computed(() => applyApprovalFilters(pendingRows.value, pendingApplied))
  const historyList = computed(() => applyApprovalFilters(historyRows.value, historyApplied))
  const pendingChips = computed(() => filterChipsOf(pendingApplied))
  const historyChips = computed(() => filterChipsOf(historyApplied))

  function applyPendingFilters () {
    applyFilterPatch(pendingApplied, pendingDraft)
    pendingPage.value = 1
  }
  function applyHistoryFilters () {
    applyFilterPatch(historyApplied, historyDraft)
    historyPage.value = 1
  }
  function resetPendingFilters () {
    resetApprovalFilters(pendingDraft)
    resetApprovalFilters(pendingApplied)
    pendingPage.value = 1
  }
  function resetHistoryFilters () {
    resetApprovalFilters(historyDraft)
    resetApprovalFilters(historyApplied)
    historyPage.value = 1
  }
  /** 下拉 / 日期即点即生效；搜索仍等「搜索」按钮（与 composable 原口径一致） */
  function patchPendingFilters (patch: FilterPatch) {
    applyFilterPatch(pendingDraft, patch)
    if (!('search' in patch)) {
      applyFilterPatch(pendingApplied, patch)
      pendingPage.value = 1
    }
  }
  function patchHistoryFilters (patch: FilterPatch) {
    applyFilterPatch(historyDraft, patch)
    if (!('search' in patch)) {
      applyFilterPatch(historyApplied, patch)
      historyPage.value = 1
    }
  }
  /** chip 上的 × ：草稿与生效一起撤，避免界面上还留着已取消的条件 */
  function removePendingFilter (patch: FilterPatch) {
    applyFilterPatch(pendingDraft, patch)
    applyFilterPatch(pendingApplied, patch)
    pendingPage.value = 1
  }
  function removeHistoryFilter (patch: FilterPatch) {
    applyFilterPatch(historyDraft, patch)
    applyFilterPatch(historyApplied, patch)
    historyPage.value = 1
  }

  /*
   * 责任划分摊责句子：「责任划分」列的文案（「运营承担40%，开发承担60%」）。
   * 规则走全局缓存（respStore.ensure 进场拉一次，详情抽屉 / 审批页同源）；
   * 查句子用**原始单据**（ordersById 语义），行对象只带展示字段。
   * 放 computed：respStore.rows 拉到后自动重算，表格列立即出文案。
   */
  const respStore = useResponsibilityStore()
  const ordersById = computed(() => new Map(orders.value.map(o => [o.id, o])))
  function withRespText (rows: ApprovalRow[]): ApprovalRow[] {
    return rows.map(r => ({ ...r, respText: respStore.sentenceOf(ordersById.value.get(r.id)) }))
  }
  const pendingListWithResp = computed(() => withRespText(pendingList.value))
  const historyListWithResp = computed(() => withRespText(historyList.value))

  /**
   * 当前 tab 实际渲染的行 = **筛过之后**的行（再叠摊责句子）。
   * 分页器按它算页数；抽屉的上/下一条也按它在筛选结果里翻 —— 与表格所见一致。
   */
  const visibleRows = computed(() =>
    tab.value === 'history' ? historyListWithResp.value : pendingListWithResp.value)
  const pendingPageCount = computed(() =>
    Math.max(1, Math.ceil(pendingListWithResp.value.length / itemsPerPage.value)))
  const historyPageCount = computed(() =>
    Math.max(1, Math.ceil(historyListWithResp.value.length / itemsPerPage.value)))

  /** 右侧抽屉里展开的那一单 */
  const selectedNode = ref<ApprovalRow | null>(null)
  const selectedOrder = computed(() => orders.value.find(o => o.id === selectedNode.value?.id) ?? null)
  /**
   * 详情视图要用的三样东西 —— **只为「抄送 / 转办」的落库**准备：
   * useApprovalSelect 需要知道挂到哪一环、当前经办人是谁。
   * 展示用的链路 / 节点合并 / 弃置段标注 / 接收数量等全部收在 ApprovalDetailView 内部，
   * 本页不再重复算一份（以前两处各算一次，口径一改就漂）。
   */
  const selectedChain = computed<ApprovalChainItem[][]>(() => {
    const order = selectedOrder.value
    return order ? runtimeOf(order).chain : []
  })
  const selectedStepIds = computed(() => {
    const order = selectedOrder.value
    return order ? runtimeOf(order).stepIds : []
  })
  /** 当前待办环节的下标（-1 = 流程已走完） */
  const selectedCurrentStep = computed(() =>
    selectedOrder.value ? runtimeOf(selectedOrder.value).currentStep : -1,
  )

  const selectedIndex = computed(() =>
    selectedNode.value ? visibleRows.value.findIndex(r => r.id === selectedNode.value?.id) : -1,
  )
  const hasPrevStep = computed(() => selectedIndex.value > 0)
  const hasNextStep = computed(() =>
    selectedIndex.value >= 0 && selectedIndex.value < visibleRows.value.length - 1,
  )

  /** 选中第 index 条；顺带把表格翻到它所在的页，否则选中行可能落在别的页上看不到 */
  function selectStep (index: number) {
    const row = visibleRows.value[index]
    if (!row) return
    selectedNode.value = row
    open.value = true
    // 与 handleRowClick 一致：收起主侧边栏，给右侧抽屉让位
    drawerSet.value = false
    const p = Math.floor(index / itemsPerPage.value) + 1
    if (tab.value === 'history') {
      if (p !== historyPage.value) historyPage.value = p
    } else if (p !== pendingPage.value) {
      pendingPage.value = p
    }
  }

  function backStep () {
    if (hasPrevStep.value) selectStep(selectedIndex.value - 1)
  }

  function nextStep () {
    if (hasNextStep.value) selectStep(selectedIndex.value + 1)
  }
  function handleRowClick (_event: Event, { item }: { item: ApprovalRow }) {
    if (!selectedNode.value?.id) drawerSet.value = false
    selectedNode.value = item
    open.value = true
  }
  function setClose () {
    selectedNode.value = null
    open.value = false
    drawerSet.value = true
  }
  function goApproval (row?: ApprovalRow | null) {
    const no = row?.order_no ?? selectedNode.value?.order_no
    router.push({ path: '/approvalPage', query: no ? { order_no: no } : {} })
  }

  /**
   * 删掉一条单之后：重新**全量**取数 —— 列表、筛选下拉的选项、两个 tab 都由 orders 派生，
   * 少刷一处就会出现"单子没了、筛选里还留着它的部门"这种残留。
   *
   * 抽屉正开着这一条时一并关掉：留着一个指向"已删除记录"的抽屉最迷惑人
   * （时间线还在、点办理会写到不存在的单上）。
   */
  async function onOrderDeleted (summary: DeleteOrderSummary) {
    if (selectedNode.value?.id === summary.id) {
      selectedNode.value = null
      open.value = false
    }
    await load()
    // deleted = false 表示它之前就已经不在了（服务端按幂等处理）——提示如实说，别谎报"删除成功"
    appStore.notify(summary.deleted ? '审批单已删除' : '该审批单已经不在了，列表已刷新', summary.deleted ? 'success' : 'warning')
  }

  /** 删除失败（多为权限或网络）：把服务端给的原因原样弹出来 */
  function onDeleteFailed (message: string) {
    appStore.notify(message, 'error')
  }

  /* ==================== 批量清空（当前 / 历史） ==================== */

  /** 两个「清空」确认框的实例：点区块标题右侧的按钮时调它们的 open() */
  const pendingClearDialog = ref<{ open: () => void } | null>(null)
  const historyClearDialog = ref<{ open: () => void } | null>(null)

  const userStore = useUserStore()
  /** 清空按钮只给能删的角色看（界面礼貌；真正拦住人的是服务端的 assertSuperAdmin） */
  const canDelete = computed(() => canAct(userStore.appRole, 'approval:delete'))

  /**
   * 批量清空之后：**整批**重新取数，并关掉抽屉。
   *
   * 为什么连抽屉一起关：正在看的那一单很可能就在被清掉的那一类里 ——
   * 留下一个指向"已删除记录"的抽屉最迷惑人（时间线还在、点办理会写到不存在的单上）。
   * 与单条删除 onOrderDeleted 的口径一致，只是这里无法逐条判断，整批关更稳。
   */
  async function onOrdersCleared (summary: DeleteHistorySummary) {
    selectedNode.value = null
    open.value = false
    await load()
    const label = summary.scope === 'pending' ? '进行中的审批单' : '历史审批单'
    if (summary.deletedOrders < summary.targeted) {
      appStore.notify(
        `${label}清空了 ${summary.deletedOrders}/${summary.targeted} 张（部分已被删除或被拒绝），列表已刷新`,
        'warning',
      )
      return
    }
    const files = summary.filesDeleted > 0 ? `（附件 ${summary.filesDeleted} 个）` : ''
    appStore.notify(`已清空 ${summary.deletedOrders} 张${label}${files}`, 'success')
  }

  const { submitNode } = useNodeSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: updated => {
      // 抽屉的时间线由 selectedOrder 派生、而它来自 orders ——
      // 必须更新**列表里那条**（applyUpdated 就是干这件事）；只改 selectedNode 的话时间线不会动。
      applyUpdated(updated)
      // 表头的「审批状态 / 当前审批人 / 耗时」读的是行快照，一并刷新
      const row = orders.value.find(o => o.id === updated.id)
      if (row) selectedNode.value = toApprovalRow(row)
    },
  })

  /**
   * 抄送 / 转办：落库逻辑在 composables/useApprovalSelect.ts（与审批页同一份）。
   * 回填口径与提交一致 —— 必须更新**列表里那条**，抽屉的时间线才会跟着变。
   */
  const { handleSelect } = useApprovalSelect({
    order: selectedOrder,
    chain: selectedChain,
    stepIds: selectedStepIds,
    currentStep: selectedCurrentStep,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: updated => {
      applyUpdated(updated)
      const row = orders.value.find(o => o.id === updated.id)
      if (row) selectedNode.value = toApprovalRow(row)
    },
  })

  function onDrawerSubmit (payload: NodeSubmitPayload) {
    void submitNode(payload)
  }

  /*
   * 独立审批的提交：与主链 onDrawerSubmit 分开走 useIndependentSubmit ——
   * 它不推进流程、不改主单 status，只把结论按办理人回填到时间线那一环。
   * onUpdated 回写口径与主链一致：必须更新**列表里那条**，抽屉的时间线才会跟着变。
   */
  const { submitIndependent } = useIndependentSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: updated => applyUpdated(updated),
  })

  function onDrawerIndependentSubmit (payload: IndependentSubmitPayload) {
    void submitIndependent(payload)
  }

  onMounted(() => {
    // 一次全量拉取、本地分页与筛选（与 v-data-table 的客户端模式配套），见 useApprovalTable.load
    void load()
    // 责任划分规则（「责任划分」列的句子）：全局缓存拉一次，详情抽屉同源共用
    void respStore.ensure()
    // 吸顶横条：观察器与定位校准都在挂载后绑定（元素 ref 已就绪）
    bindSegDock()
  })

  onUnmounted(unbindSegDock)
</script>

<style lang="scss" scoped>
/*
 * 抽屉内容区：交给 ApprovalDetailView 自己排版（头部固定 / 内容滚 / 办理栏贴底），
 * 所以这里只让它吃满高度，并且**关掉抽屉自身的滚动** —— 否则会出现两条滚动条，
 * 且办理栏会跟着内容一起被滚走（不再是"钉在底部"）。
 */
:deep(.v-navigation-drawer__content) {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
</style>
