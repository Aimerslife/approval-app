<template>
  <!--
    ig 网格背景容器（indigo-grid.scss 的 .ig-page）：整页 flex 纵排锁高、页面本身不滚，
    表格在 .ws-body 里吃剩余高度内滚；全屏时 .screen-full（fixed inset 0）定位接管。
    dblclick / pointerdown 是表头列宽拖拽监听，必须挂在覆盖表头的根上，保留不动。
  -->
  <div
    class="ig-page d-flex flex-column"
    :class="fullSceen ? 'screen-full' : 'h-[calc(100vh-32px)]'"
    @dblclick="onDblClick"
    @pointerdown="onPointerDown"
  >
    <!-- 设计系统页头（紧凑档）：渐变短线 + 眉标胶囊 + 主标题；右侧 = 数据元信息 + 页面级操作 -->
    <header class="ig-header ig-header--dense">
      <div class="ig-header-main">
        <div class="ig-hero-line" />

        <div class="d-flex gap-3">
          <h1 class="ig-title ig-title--sm"><span class="ig-hl">任务</span></h1>
          <span class="ig-eyebrow"><span class="ig-pulse" />任务中心</span>
        </div>
      </div>

      <div class="ig-meta-row d-flex align-center">
        <span class="ig-tag">读取 {{ fetchedAt || '—' }}</span>
        <span class="ig-pill">共 {{ totalItems }} 行</span>

        <!-- 导出 = 页面级操作，与 icon 工具组一起收进页头（原统计行搬来）；
             勾了行时（A4）旁边出现「导出勾选」，只导出勾中的那几行 -->
        <v-btn
          color="primary"
          :disabled="loading"
          size="x-small"
          variant="flat"
          @click="exportToExcel"
        >导出</v-btn>

        <v-btn
          v-if="selectedIds.length > 0"
          color="primary"
          :disabled="exporting"
          :loading="exporting"
          size="x-small"
          variant="tonal"
          @click="exportSelectedToExcel"
        >导出勾选 {{ selectedIds.length }} 行</v-btn>

        <v-icon-btn
          color="var(--ig-text-dim)"
          icon="mdi-refresh"
          :loading="loading"
          size="small"
          title="从数据库重新读取"
          variant="text"
          @click="reload(true)"
        />

        <v-icon-btn
          color="var(--ig-text-dim)"
          icon="mdi-cog-outline"
          size="small"
          title="列设置"
          variant="text"
          @click="settingsOpen = true"
        />

        <v-icon-btn
          color="var(--ig-text-dim)"
          :icon="fullSceen ? 'mdi-arrow-collapse-all' : 'mdi-arrow-expand-all'"
          size="small"
          :title="fullSceen ? '退出全屏' : '全屏'"
          variant="text"
          @click="setFullScreen"
        />
      </div>
    </header>

    <!-- 内容列：吃掉页头剩下的高度；筛选卡 / chips / 提示行 / 进度条 / 表格从上往下排，表格吃剩余全部 -->
    <div class="ws-body d-flex flex-column ga-2 px-4 pb-3">
      <v-sheet class="filter-bar ws-filters p-3 d-flex flex-wrap align-center ga-3" elevation="0">
        <v-text-field
          v-model="draft.search"
          class="filter-input"
          density="compact"
          flat
          hide-details
          label="搜索"
          prepend-inner-icon="mdi-magnify"
          single-line
          variant="solo-filled"
          @keyup.enter="applyFilters"
        />

        <v-select
          v-for="ctl in selectControls"
          :key="ctl.key"
          v-model="draft[ctl.key]"
          class="filter-select"
          clearable
          density="compact"
          flat
          hide-details
          :items="ctl.items"
          :label="ctl.label"
          :menu-props="{ contentClass: 'filter-menu' }"
          single-line
          variant="outlined"
        />
        <!--
        「任务状态」不能像上面那样由 SELECT_CONFIGS 驱动：选项是固定的四个（TASK_STATUS_FILTER_ITEMS），
        而且它不是 bi_rows 的列 —— 条件是反查关联单拼出来的（见 taskStatusQueryOf）。
      -->
        <v-select
          v-model="draft.taskStatus"
          class="filter-select"
          clearable
          density="compact"
          flat
          hide-details
          :items="TASK_STATUS_FILTER_ITEMS"
          label="任务状态"
          :menu-props="{ contentClass: 'filter-menu' }"
          single-line
          variant="outlined"
        />

        <div class="d-flex align-center ga-2">
          <v-btn color="surface-variant" size="small" variant="flat" @click="resetFilters">
            <span>重置</span>
          </v-btn>

          <v-btn color="primary" size="small" variant="flat" @click="applyFilters">确认</v-btn>
        </div>

        <!-- 已选 N 条 / 开启任务 / 执行记录：与数据管理页共用同一个组件（逻辑见 composables/useTaskStarter） -->
        <TaskStartBar class="ms-auto" :starter="taskStarter" />
      </v-sheet>

      <!--
      生效筛选 chips（A3）：已生效的下拉 / 任务状态条件摊开成一排，点 × 单独撤销并立即重查
      （与「确认」走同一条路，见 useBiTableFilters 的 onApplied）。
      搜索词与日期范围不在其中 —— 控件自带可见状态，重复出现反而占地方。
    -->
      <FilterChips :chips="appliedChips" />

      <!--
      状态提示行：仅在「有筛选 / 读取失败」时出现（读取时间与行数已升级进页头元信息，
      导出与工具按钮组同上——这行只留真正需要用户注意到的事）。
    -->
      <div v-if="activeFilterCount || fetchError" class="ws-statline">
        <span v-if="activeFilterCount" class="text-primary">已启用 {{ activeFilterCount }} 项筛选</span>

        <span v-if="fetchError" class="text-error">{{ fetchError }}</span>
      </div>

      <!--
      取数中：表格上方一条细进度条。
      表格自己也有 loading（表体遮罩），但它画在**表头下面**，行多 / 表高时很不显眼；
      首屏"暂无数据"那几秒尤其需要这条，否则看不出是在读还是真没数据。
    -->
      <v-progress-linear v-if="loading" color="primary" height="2" indeterminate />

      <v-data-table-server
        v-model="selectedIds"
        v-model:items-per-page="itemsPerPage"
        v-model:page="page"
        class="ws-table text-[12px]"
        density="compact"
        fixed-footer
        fixed-header
        :headers="tableHeaders"
        height="100%"
        hover
        :item-selectable="isRowSelectable"
        item-value="id"
        :items="rows"
        :items-length="totalItems"
        :items-per-page-options="[20, 50, 100, 200]"
        items-per-page-text="每页条数"
        :loading="loading"
        :no-data-text="noDataText"
        show-select
        striped="odd"
        @update:options="onTableOptions"
      >
        <!-- 取数中：骨架占位（Vuetify 4 的 loading 行与空态行互斥，loading 态走 #loading 插槽） -->
        <!-- <template #loading>
          <TableEmptyState skeleton />
        </template> -->
        <!-- 空态：读取失败可重试 / 筛选无结果可一键清空 / 纯空给提示，替代默认一行灰字 -->
        <template #no-data>
          <TableEmptyState
            :error="fetchError"
            :filter-count="activeFilterCount"
            hint="BI 数据为空，可重新读取或等下一次同步"
            @clear-filters="resetFilters"
            @retry="loadPage(true)"
          />
        </template>

        <template #item.图片链接="{ value }">
          <!-- hover 在原图右侧浮出大图（右侧放不下自动翻到左边），空值仍显示 — -->
          <div class="d-flex justify-center">
            <HoverImage :src="value ? String(value) : null" />
          </div>
        </template>
        <!-- 产品名称最多两行，超出省略号；悬浮 v-tooltip 看全名，空值显示 — -->
        <template #item.产品名称="{ value }">
          <v-tooltip v-if="value" location="top" max-width="360" open-delay="200">
            <template #activator="{ props: tipProps }">
              <span v-bind="tipProps" class="prod-name-2">{{ value }}</span>
            </template>

            <span>{{ value }}</span>
          </v-tooltip>

          <span v-else>—</span>
        </template>

        <template #item.是否属于灯具="{ value }">
          <v-chip :color="value == '是' ? 'primary' : 'success'" size="x-small">
            <span>{{ value == '是' ? '灯具' : '非灯具' }}</span></v-chip>
        </template>

        <!--
        处理情况：人工标记（淘汰 / 留存），表格内直接切换。
        与数据管理页同一套列与组件；值只存在 bi_rows.handle_status 真列里，
        BI 同步 / Excel 上传不会把它刷掉（见 utils/handleStatus 与 components/HandleStatusCell）。
      -->
        <template #item.处理情况="{ item }">
          <HandleStatusCell
            :id="String(item.id ?? '')"
            :value="item[HANDLE_STATUS_KEY]"
            @updated="value => onHandleStatusUpdated(item.id, value)"
          />
        </template>

        <!--
        淘汰团队：只读展示。值只存在 bi_rows.eliminate_teams 真列里，
        不在 data 快照、不在 BI 映射表，BI 同步 / Excel 上传不会把它刷掉；
        写入由审批流程按需配置（原「不接收」自动追加逻辑已移除）。
      -->
        <template #item.淘汰团队="{ item }">
          <span
            class="text-[12px] text-truncate d-inline-block"
            style="max-width: 108px"
            :title="String(item[ELIMINATE_TEAMS_KEY] ?? '')"
          >{{ String(item[ELIMINATE_TEAMS_KEY] ?? '') || '—' }}</span>
        </template>

        <template #item.__task_status__="{ item }">
          <!--
          「进行中」但实际办不下去（流程卡住 / 当前环节没有审批人）时补一个警示图标：
          文案不改（筛选按 status 算，见 useTaskStarter 里 statusView 的说明），悬浮提示给出原因。
          A1：chip 可点 —— 直达该行的审批单（approvalPage 支持 ?order_no= 深链）；
          「未开启任务」没有单可看，保持不可点。
        -->
          <v-chip
            v-bind="taskChip(item.id)"
            class="text-[11px]"
            :class="{ 'task-chip--link': taskOf(item.id).orderNo }"
            size="x-small"
            @click="openOrder(item.id)"
          >
            {{ taskOf(item.id).text }}
            <v-icon v-if="taskOf(item.id).alert" class="ml-1" size="12">mdi-alert-circle-outline</v-icon>
          </v-chip>
        </template>

        <!-- 测算：进入该产品的损失测算页（决策前模拟），按 PB 记录 id 传参 -->
        <template #item.__loss_calc__="{ item }">
          <v-btn
            class="text-[11px]"
            color="primary"
            prepend-icon="mdi-calculator-variant-outline"
            size="x-small"
            variant="tonal"
            @click="openLossCalc(item.id)"
          >测算</v-btn>
        </template>
      </v-data-table-server>
    </div>

    <!-- 列设置弹窗（公共组件）/ 全局提示：挂在 ig-page 根下，不参与内容列的 flex 高度分配 -->
    <ColumnSettingsDialog
      v-model:open="settingsOpen"
      :drag-index="dragIndex"
      :hidden-note="'本页固定只看呆滞'"
      :is-forced-hidden="isForcedHidden"
      :is-visible="isVisible"
      :on-drag-end="onDragEnd"
      :on-drag-over="onDragOver"
      :on-drag-start="onDragStart"
      :on-drop="onDrop"
      :ordered-fields="orderedFields"
      :over-index="overIndex"
      :reset="resetColumnSettings"
      :toggle-visible="toggleVisible"
      :total-count="orderedFields.length"
      :visible-count="visibleFields.length"
    />

  </div>
</template>

<script lang="ts" setup>
  import { useRouter } from 'vue-router'
  // Excel 解析放在独立模块里（纯函数，能被 tsx 直接跑单测），页面只负责接线
  import {
    biColumnOf, type BiRowQuery, fetchAllBiRows, fetchBiRows,
  } from '@/api/api'
  import ColumnSettingsDialog from '@/components/ColumnSettingsDialog.vue'
  import FilterChips from '@/components/FilterChips.vue'
  import HandleStatusCell from '@/components/HandleStatusCell.vue'
  import HoverImage from '@/components/HoverImage.vue'
  import TableEmptyState from '@/components/TableEmptyState.vue'
  import TaskStartBar from '@/components/task/TaskStartBar.vue'
  // 筛选公共层：草稿两段式 / facets 下拉选项 / 任务状态筛选 / 生效筛选 chips
  import { TASK_STATUS_FILTER_ITEMS, taskStatusQueryOf, useBiTableFilters } from '@/composables/useBiTableFilters'
  // 列布局公共层：显隐 / 顺序 / 列宽 / 表头构造 / 列宽拖拽
  import { type HeaderSpec, useDataTableLayout } from '@/composables/useDataTableLayout'
  import { isEditorFullscreen } from '@/composables/useEditorFullscreen'
  // 「勾选数据行 → 开启任务」的全部逻辑（任务状态 / 闸门 / 模板解析 / 建单 / 执行记录）都在这里，
  // 与「数据管理」页（pages/setDatas）共用同一份实现
  import { useTaskStarter } from '@/composables/useTaskStarter'
  import { useAppStore } from '@/stores/app'
  // BI 组件 id（审批任务 / 流程模拟共用同一批 bi_rows，别各写一份字面量）
  import { APPROVAL_BI_COMPONENT_ID } from '@/utils/biComponent'
  import { ELIMINATE_TEAMS_KEY } from '@/utils/eliminateTeams'
  import { errorMessage } from '@/utils/errorMessage'
  import { HANDLE_STATUS_KEY, HANDLE_STATUS_OPTIONS, type HandleStatus } from '@/utils/handleStatus'
  import { type ExportColumn, exportExcel, formatDatas } from '@/utils/utils'

  /*
   * BI 组件 id：与「流程模拟」页读同一批数据，口径收在 utils/biComponent 里
   * （字面量各写一份的话，改一次漏一处，现象是"新页面一行数据都查不到"）。
   */
  const COMPONENT_ID = APPROVAL_BI_COMPONENT_ID

  const page = ref(1)
  const itemsPerPage = ref(20)
  const fullSceen = ref(false)
  const rows = ref<Record<string, unknown>[]>([])

  const rawRows = ref<Record<string, Record<string, unknown>>>({})
  /** 满足当前筛选条件的总行数（PB 返回，分页器用它） */
  const totalItems = ref(0)
  /** 本次读取完成的时间 */
  const fetchedAt = ref('')
  /** 排序：PB 的 sort 串（'qty_total' 升序 / '-qty_total' 降序） */
  const sortBy = ref('')

  /** 读取 / 解析过程中的提示 */
  const fetchError = ref('')
  const loading = ref(false)

  const appStore = useAppStore()

  /*
   * 列布局公共层（显隐 / 顺序 / 列宽 / 列设置面板 / 表头 / 列宽拖拽）。
   * 本页固定隐藏「是否属于待评估库存」—— 它被当筛选用死了（见 FIXED_EQUALS），
   * 面板里只留一句说明、没有开关。
   */
  const layout = useDataTableLayout({ hiddenColumnKeys: new Set(['是否属于待评估库存']) })
  const {
    orderedFields, visibleFields, widthOf, isVisible, isForcedHidden,
    settingsOpen, dragIndex, overIndex,
    onDragStart, onDragOver, onDragEnd, onDrop,
    toggleVisible, resetColumnSettings,
    fieldHeaders, SELECT_HEADER,
    onPointerDown, onDblClick,
    dispose: disposeLayout,
  } = layout

  /* 表格高度不再按视口计算：ig 页改 flex 纵排锁高后，表格 height="100%" 随 .ws-body 弹性分配，
   * 全屏（.screen-full 定位接管）也自动适应，不再需要 162/198px 这类手工预留量。 */
  /*
   * 「任务状态」列 + 勾选闸门 + 建单的整套逻辑抽在 composables/useTaskStarter 里
   * （数据管理页 pages/setDatas 用的是同一份），这里只留表格要用的列 key。
   * 实例在下面创建 —— 它要用页面的 rows / rawRows，通知直接走全局 appStore.notify。
   */
  const TASK_STATUS_KEY = '__task_status__'

  // 「测算」入口列的 key（同任务状态列一样是表格自造列，不是 bi_rows 的字段）
  const LOSS_CALC_KEY = '__loss_calc__'

  const router = useRouter()

  /** 进入该行的损失测算页（决策前模拟），按 PB 记录 id 传参 */
  function openLossCalc (id: unknown) {
    void router.push({ path: '/lossCalc', query: { id: String(id) } })
  }

  /**
   * 处理情况保存成功后**就地**改写这一行（不整页重查：点一格就跳位置很难用）。
   * rows 里是格式化过的副本、rawRows 里是原始行 —— 建单快照读后者，两处都要改。
   */
  function onHandleStatusUpdated (rowId: unknown, value: HandleStatus) {
    const id = String(rowId ?? '')
    if (!id) return
    const row = rows.value.find(r => String(r.id) === id)
    if (row) row[HANDLE_STATUS_KEY] = value
    const raw = rawRows.value[id]
    if (raw) raw[HANDLE_STATUS_KEY] = value
  }

  function setFullScreen () {
    fullSceen.value = !fullSceen.value
    isEditorFullscreen.value = fullSceen.value
  }

  /** 表格右侧的固定列：处理情况 + 任务状态 + 测算入口（字段列在 layout.fieldHeaders 里）。
   * Vuetify 4 的 fixed: 'end' 自带 position: sticky / right: 0 / 背景色 / 左分隔线，不用另写样式。
   * 数组顺序 = 从左到右（更靠后的 end 列贴右边缘，偏移自动累加）。 */
  const headers = computed<HeaderSpec[]>(() => [
    // 处理情况：人工标记列，常点常改 —— 钉在右侧，翻到第几列都不用横向找
    {
      title: HANDLE_STATUS_KEY,
      key: HANDLE_STATUS_KEY,
      sortable: true,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 96,
      minWidth: 96,
    },
    // 淘汰团队：审批「不接收」自动追加的流程维护列，与处理情况并排钉在右侧
    {
      title: ELIMINATE_TEAMS_KEY,
      key: ELIMINATE_TEAMS_KEY,
      sortable: true,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 120,
      minWidth: 120,
    },
    // 任务状态：永远排在最后、固定在右侧。
    {
      title: '任务状态',
      key: TASK_STATUS_KEY,
      sortable: false,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 100,
      minWidth: 100,
    },
    // 测算入口：固定在「任务状态」右侧（数组里更靠后的 end 列贴右边缘，偏移自动累加）
    {
      title: '测算',
      key: LOSS_CALC_KEY,
      sortable: false,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 76,
      minWidth: 76,
    },
  ])

  /**
   * 表格实际用的表头 = 复选框列 + 字段列 + 右侧固定列。
   *
   * ⚠️ 字段列必须紧跟复选框列：列宽拖拽靠 `LEADING_COLUMNS` 把 th 下标减 1 映射回
   * **字段列**（见 useDataTableLayout 的 resizeTargetOf），中间多插一列映射会整体错位一格。
   */
  const tableHeaders = computed(() => [SELECT_HEADER, ...fieldHeaders.value, ...headers.value])

  const SEARCH_FIELDS = ['SKU', 'SPU', '主MODEL', '产品名称']

  /** 日期范围按哪一列过滤。BI 返回 'YYYY-MM-DD' 字符串，可直接按字典序比大小 */
  const DATE_FILTER_FIELD = '最早开售日期-SKU'

  type FilterKey
    = | 'type' | 'sale' | 'model' | 'manager' | 'department'
      | 'category1' | 'category2' | 'lamp'
      | 'group' | 'platform' | 'warehouse' | 'handle'
      // 「任务状态」不在 SELECT_CONFIGS 里 —— 它不是 bi_rows 的列，是关联单据算出来的（见 taskStatusQueryOf）
      | 'taskStatus'

  /**
   * 本页固定只看「待评估」的行（页头就是这么写的）。
   *
   * ⚠️ 值必须是**归一化后的中文词**：待评估列入库时已由 BI_VALUE_MAP 统一成
   *    「待评估 / 无需评估」（待评估 = 原来的呆滞 0）。这里若还写 '0'，
   *    就是拿一个库里已不存在的值做等值过滤 —— PB 不报错，只返回 0 行，
   *    页面表现为「一条数据都看不到」，而接口日志看起来完全正常。
   */
  const DEAD_COLUMN = biColumnOf('是否属于待评估库存') ?? 'is_dead'
  const DEAD_VALUE = '待评估'
  const FIXED_EQUALS: Record<string, string> = { [DEAD_COLUMN]: DEAD_VALUE }

  /**
   * 本页固定排除「总库存数量 或 总库存金额 为 0」的行。
   *
   * 为什么是**查询条件**而不是前端过滤：
   *   · 分页的总行数、翻页、Excel 导出、勾选建单都来自同一次 PB 查询 ——
   *     前端过滤会让"共 N 行"与看得见的行数对不上，导出的还会把 0 库存带出去；
   *   · PB 的 number 字段未填时是 null，`> 0` 一并排除（没有库存数字的行同样没有处理意义）。
   *
   * 列名走 biColumnOf 翻译（中文 key → ASCII 列名），不要手写列名：
   * 字段改过名时会走别名表，手写字面量会在改名后静默变成"字段不存在"。
   */
  const POSITIVE_COLUMNS = ['总库存数量', '总库存金额']
    .map(biColumnOf)
    .filter((c): c is string => !!c)

  const SELECT_CONFIGS: { key: FilterKey, field: string, mode: 'eq' | 'includes', options?: readonly string[] }[] = [
    { key: 'sale', field: '供应商', mode: 'eq' },
    // { key: 'model', field: '主MODEL', mode: 'eq' },
    { key: 'manager', field: '组长', mode: 'eq' },
    { key: 'department', field: '部门', mode: 'eq' },
    // { key: 'lamp', field: '是否属于灯具', mode: 'eq' },
    { key: 'group', field: '团队', mode: 'eq' },
    { key: 'platform', field: '平台', mode: 'eq' },
    { key: 'warehouse', field: '仓位', mode: 'eq' },
    // 处理情况：人工标记列，选项固定两个（不去 DISTINCT —— 没人标过时下拉就该是空的）
    { key: 'handle', field: HANDLE_STATUS_KEY, mode: 'eq', options: HANDLE_STATUS_OPTIONS },
  ]

  /*
   * 筛选公共层：下拉 / 任务状态的草稿两段式、facets 选项、生效 chips 都在里面。
   * 「确认」或点掉 chips 后由 onApplied 通知页面 —— 翻回第 1 页并重新查
   * （否则筛选后会停在越界的空白页）。
   */
  const filters = useBiTableFilters({
    componentId: COMPONENT_ID,
    selectConfigs: SELECT_CONFIGS,
    onApplied: () => {
      page.value = 1
      void loadPage()
    },
  })
  const {
    applied, appliedChips,
    applyFilters: applyFilterDrafts, resetFilters: resetFilterDrafts,
    activeFilterCount: appliedDraftCount,
    loadFacets, selectControls,
  } = filters

  /*
   * 控件绑定的**草稿**：下拉 / 任务状态在筛选公共层里；搜索词与日期范围由页面自管，
   * 并进同一个对象给模板绑（模板上仍是一个 draft，绑定不用分家）。
   * 公共层的 draft 是 reactive 对象，直接合并引用即可 —— 绑定与快照都落在同一份上。
   */
  const draft = Object.assign(filters.draft, { search: '', dateRange: [] as Date[] })

  /** 搜索词 / 日期范围的生效快照（与下拉类条件的「确认」同一时刻刷新） */
  function snapshotSearch () {
    return { search: draft.search, dateRange: [...draft.dateRange] }
  }
  const appliedLocal = ref(snapshotSearch())

  /** 生效条件个数（下拉 / 任务状态在公共层里数，搜索词 / 日期范围在这里数） */
  const activeFilterCount = computed(() => {
    let n = appliedDraftCount.value
    if (appliedLocal.value.search.trim()) n++
    if (appliedLocal.value.dateRange.length > 0) n++
    return n
  })

  /** 「确认」：草稿（下拉 / 任务状态 + 搜索 / 日期）转生效，回到第 1 页并重新查 */
  function applyFilters () {
    appliedLocal.value = snapshotSearch()
    applyFilterDrafts()
  }

  /** 「重置」：清空全部条件（下拉 / 任务状态在公共层清，搜索 / 日期在这里清） */
  function resetFilters () {
    draft.search = ''
    draft.dateRange = []
    appliedLocal.value = snapshotSearch()
    resetFilterDrafts()
  }

  function currentQuery (extra: Partial<BiRowQuery> = {}): BiRowQuery {
    const f = applied.value
    const local = appliedLocal.value
    const equals: Record<string, string> = { ...FIXED_EQUALS }
    const contains: Record<string, string> = {}
    for (const cfg of SELECT_CONFIGS) {
      const v = f[cfg.key]
      if (!v) continue
      const col = biColumnOf(cfg.field)
      if (!col) continue
      if (cfg.mode === 'includes') contains[col] = v
      else equals[col] = v
    }
    const searchColumns = SEARCH_FIELDS.map(biColumnOf).filter((c): c is string => !!c)
    const from = local.dateRange[0]
    const to = local.dateRange.at(-1)
    return {
      componentId: COMPONENT_ID,
      page: page.value,
      perPage: itemsPerPage.value,
      ...(sortBy.value ? { sort: sortBy.value } : {}),
      equals,
      contains,
      // 零库存（或库存为空）的行不进任务列表，见 POSITIVE_COLUMNS
      positive: POSITIVE_COLUMNS,
      search: { columns: searchColumns, value: local.search },
      range: {
        column: biColumnOf(DATE_FILTER_FIELD) ?? 'first_sale_date',
        from: from ? toISO(from) : undefined,
        to: to ? toISO(to) : undefined,
      },
      ...extra,
    }
  }

  let lastQueryKey = ''

  /** 读当前页。库里存的是数字（供排序 / 比较），千分位只在显示时加 */
  async function loadPage (force = false) {
    loading.value = true
    fetchError.value = ''
    try {
      /*
       * query 挪进 try 里构造：任务状态筛选要先反查关联单（异步），
       * 反查失败 / 条件值超限时走下面同一个 catch —— 把原因显示在页头，而不是静默不筛
       * （静默不筛最坑：用户以为筛过了，看到的其实是全部数据）。
       */
      const query = currentQuery(await taskStatusQueryOf(applied.value.taskStatus))
      const key = JSON.stringify(query)
      if (!force && key === lastQueryKey) {
        return
      }
      lastQueryKey = key

      const res = await fetchBiRows(query)
      rows.value = res.rows.map(formatDatas)
      // 原始行留一份（见 rawRows 的说明）：建单时快照进单据，供分支条件按业务数据选路
      rawRows.value = Object.fromEntries(
        (res.rows as unknown as Record<string, unknown>[]).map(r => [String(r.id ?? ''), r]),
      )
      totalItems.value = res.totalItems
      fetchedAt.value = new Date().toLocaleString('zh-CN')
      // 任务状态是另外关联查出来的（approval_chain），不阻塞表格渲染
      void loadTaskStatus(res.rows as unknown as Record<string, unknown>[])
    } catch (error) {
      console.error('[workStream] 从 PB 读取失败:', error)
      rows.value = []
      totalItems.value = 0
      const raw = errorMessage(error)

      fetchError.value = /aborted|Failed to fetch|NetworkError|network/i.test(raw)
        ? `连接被中断（${raw}）—— 多为页面刷新/热更新打断，点右上角刷新重试`
        : raw
      // 失败时清掉签名，下次（比如点刷新）能原样重试
      lastQueryKey = ''
    } finally {
      loading.value = false
    }
  }

  async function reload (force = false) {
    await Promise.all([loadFacets(force), loadPage(force)])
  }

  /** 空表文案：有筛选条件时必须说清是「筛没的」，否则会被当成数据没入库 */
  const noDataText = computed(() =>
    activeFilterCount.value > 0 ? '没有符合筛选条件的数据，试试放宽条件' : '暂无数据',
  )

  function toISO (value: Date | string): string {
    if (typeof value === 'string') return value.slice(0, 10)
    const m = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${value.getFullYear()}-${m}-${day}`
  }

  function onTableOptions (opts: {
    page: number
    itemsPerPage: number
    sortBy: { key: string, order: 'asc' | 'desc' }[]
  }) {
    page.value = opts.page
    itemsPerPage.value = opts.itemsPerPage
    const first = opts.sortBy[0]
    const col = first ? biColumnOf(String(first.key)) : undefined
    sortBy.value = first && col ? `${first.order === 'desc' ? '-' : ''}${col}` : ''
    void loadPage()
  }

  /*
   * 「勾选数据行 → 开启任务」的实例。
   *
   * 逻辑全在 composables/useTaskStarter：任务状态（表格列 + 勾选闸门）、模板按行解析、
   * 建单前的空跑拦截、批量进度、本机执行记录 —— 与「数据管理」页（pages/setDatas）共用同一份，
   * 建单口径要改只改那一处。这里只把页面的数据源和提示接进去。
   */
  const taskStarter = useTaskStarter({
    rows,
    rawRows,
    showMsg: (text, color) => appStore.notify(text, color ?? 'info'),
    // 两个页面各存各的执行记录，互不覆盖
    runsKey: 'approval.workStream.taskRuns',
    logTag: '[workStream]',
  })
  const { taskOf, taskChip, isRowSelectable, loadTaskStatus } = taskStarter

  /**
   * A1：点任务状态 chip 直达该行的审批单（approvalPage 支持 `?order_no=` 深链）。
   * 「未开启任务」没有单可看（orderNo 为空），模板里根本不会给它挂可点样式，这里再兜一道。
   */
  function openOrder (rowId: unknown) {
    const orderNo = taskOf(rowId).orderNo
    if (!orderNo) return
    void router.push({ path: '/approvalPage', query: { order_no: orderNo } })
  }

  /**
   * 勾选的行 id。
   *
   * 为什么用 computed 中转、而不是直接从 taskStarter 解构那个 ref：
   * 表格的 `v-model` 会**写回来**（勾选 / 取消 / 全选），这里给一个明确的 setter，
   * 写入一定落到 composable 里那一份 ref 上；建完单后它清空勾选，表格也会跟着刷新。
   */
  const selectedIds = computed<string[]>({
    get: () => taskStarter.selectedIds.value,
    set: value => {
      taskStarter.selectedIds.value = value
    },
  })

  /** 已勾选的完整行（勾选 id 由 useTaskStarter 管理，行对象从当前页数据里取） */
  const selectedRows = computed(() =>
    taskStarter.selectedIds.value
      .map(id => rows.value.find(r => String(r.id) === id))
      .filter((r): r is Record<string, unknown> => !!r),
  )

  /* ==================== 导出 ==================== */

  /** 字段列的导出列：标题取字段清单、宽度取当前列宽（与表格所见一致） */
  function fieldExportColumns (): ExportColumn[] {
    return visibleFields.value.map(f => ({ key: f.key, title: f.title, width: widthOf(f.key) }))
  }

  /** 导出进行中标记：两次导出共用，入口处挡掉重复点击 */
  const exporting = ref(false)

  /** 任务状态列的导出列（取值是按行关联单算出来的，不是 bi_rows 的字段） */
  function taskStatusExportColumn (): ExportColumn {
    return { title: '任务状态', value: row => taskOf(row.id).text, width: 100 }
  }

  /** 处理情况列的导出列（人工标记真列，显示在右侧固定列上，导出必须跟着出去） */
  function handleStatusExportColumn (): ExportColumn {
    return { title: HANDLE_STATUS_KEY, key: HANDLE_STATUS_KEY, width: 96 }
  }

  /** 淘汰团队列的导出列（审批「不接收」自动追加的真列，与处理情况同一条导出链路） */
  function eliminateTeamsExportColumn (): ExportColumn {
    return { title: ELIMINATE_TEAMS_KEY, key: ELIMINATE_TEAMS_KEY, width: 120 }
  }

  /** 导出当前筛选下的全部行 */
  async function exportToExcel () {
    if (exporting.value) return
    exporting.value = true
    loading.value = true
    try {
      // 导出同样遵守「任务状态」筛选 —— 否则"界面筛过的"和"导出出去的"两处口径不一致，
      // 而且没人会去核对导出的行数和表格上的总数
      const all = await fetchAllBiRows(currentQuery({
        page: undefined,
        perPage: undefined,
        ...(await taskStatusQueryOf(applied.value.taskStatus)),
      }))
      /*
       * 任务状态是按行关联单据算出来的，页面上只算过**当前页**这一批；
       * 导出是全量，先把全量状态补齐 —— 否则导出里除当前页外都会显示成「未开启任务」（假数据）。
       */
      await loadTaskStatus(all)
      await exportExcel(all.map(item => formatDatas(item)), '导出数据', [
        ...fieldExportColumns(),
        handleStatusExportColumn(),
        eliminateTeamsExportColumn(),
        taskStatusExportColumn(),
      ])
    } catch (error) {
      console.error('[workStream] 导出失败:', error)
      appStore.notify(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      exporting.value = false
      loading.value = false
    }
  }

  /**
   * A4：只导出勾选的行。
   *
   * 按 PB 记录 id 精确反查（matchAny 拼 `id = xxx` 的 OR 组），不靠当前页内存里的行快照 ——
   * 勾选可以横跨多页，页面 rows 里只有当前页那批；反查同时天然遵守页面筛选口径。
   */
  async function exportSelectedToExcel () {
    const picked = selectedRows.value
    if (picked.length === 0 || exporting.value) return
    exporting.value = true
    loading.value = true
    try {
      const all = await fetchAllBiRows(currentQuery({
        page: undefined,
        perPage: undefined,
        matchAny: [{ column: 'id', values: picked.map(r => String(r.id)) }],
      }))
      // 勾选横跨多页时任务状态只算过当前页那批，按导出范围补齐
      await loadTaskStatus(all)
      await exportExcel(all.map(item => formatDatas(item)), '导出数据', [
        ...fieldExportColumns(),
        handleStatusExportColumn(),
        eliminateTeamsExportColumn(),
        taskStatusExportColumn(),
      ])
    } catch (error) {
      console.error('[workStream] 导出勾选失败:', error)
      appStore.notify(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      exporting.value = false
      loading.value = false
    }
  }

  onMounted(() => {
    reload()
    document.body.classList.add('data-table-page')
  })
  onBeforeUnmount(() => {
    // 列宽拖拽的 window 级监听与防抖定时器在公共层里，统一 dispose
    disposeLayout()
    isEditorFullscreen.value = false
    document.body.classList.remove('data-table-page')
  })
</script>
<style scoped lang="scss">
/* —— 产品名称列：最多两行省略，悬浮 v-tooltip 看全名 —— */
.prod-name-2 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  white-space: normal;
  word-break: break-all;
  min-width: 0;
}

/* —— A1：有关联单的任务状态 chip 可点直达审批单 —— */
.task-chip--link {
  cursor: pointer;
}

/*
 * ig 内容列：吃掉页头剩下的高度（ig-page 锁整页高度、页面本身不滚），表格在里面滚。
 */
.ws-body {
  flex: 1 1 auto;
  min-height: 0;
}

/*
 * ig 卡片表面（indigo-grid 设计系统）：筛选卡的表面色 / 描边 / 圆角 / 投影全走 --ig-* 令牌，
 * 暗色主题自动适配。scoped 属性选择器抬一级特异性，稳压 v-sheet 自带的主题底色。
 */
.ws-filters {
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
}

/*
 * 表格：ig 表面。与数据管理页 .sd-table 同款骨架 —— flex:1 在 .ws-body（flex 列）里
 * 吃剩余高度、min-height:0 允许被压缩，表格形成确定高度后 wrapper 才会内滚，
 * 表头（fixed-header）与左右固定列才能钉住；只靠 height="100%" 时会被上面的
 * 筛选卡/提示行挤出容器，行一多表头就跟着滚走。border 走 CSS（对齐 sd-table，
 * 去掉 border prop），overflow:hidden 裁出圆角。
 */
.ws-table {
  flex: 1 1 auto;
  min-height: 0;
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
  overflow: hidden;
}

/* 状态提示行：12px 小字、段落间留缝，只在实际有话要说时出现 */
.ws-statline {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 0 2px;
  font-size: 12px;
}

.screen-full {
  position: fixed;
  inset: 0;
  z-index: 1000;
  /* 与原 pa-3 一致，全屏时也不贴边 */
  padding: 12px;
  /* 背景交给 .ig-page 的网格底（原 surface 实底删除，避免盖掉网格与光晕） */
  /* 内部自己滚动，别把 body 撑出滚动条 */
  overflow: hidden;
}

:deep(.v-data-table .v-table__wrapper > table > thead > tr > th.v-data-table-column--fixed) {
  z-index: 3;
}

:deep(.v-data-table .v-table__wrapper > table > thead > tr > th)::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  /* 必须与公共层里的 RESIZE_ZONE 保持一致 */
  width: 8px;
  height: 100%;
  /* 自绘暗灰光标（--ig-cursor-resize）：原生 col-resize 由系统主题绘制，明亮主题下白箭头在白表头上看不清 */
  cursor: var(--ig-cursor-resize);
  z-index: 4;
}

/* 悬停时给一条竖线做提示 —— 否则用户不知道这里可以拖 */
:deep(.v-data-table .v-table__wrapper > table > thead > tr > th:hover)::after {
  box-shadow: inset -1px 0 0 rgba(var(--v-border-color), var(--v-border-opacity));
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list) {
  padding-block: 2px;
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list-item) {
  /* Vuetify 默认行高 40px 上下，4 个选项撑得很空 */
  min-height: 26px;
  padding-block: 2px;
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list-item-title) {
  font-size: 12px;
}

:deep(.v-data-table-footer__items-per-page > .v-select) {
  /* 宽度随内容自适应（选项 20/50/100/200，最多 3 个字 + 下拉箭头），写死 px 会截断 */
  width: fit-content;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field) {
  /* 用 CSS 变量压高度，和 .filter-input/.filter-select 是同一套做法 */
  --v-input-control-height: 30px;
  --v-field-padding-top: 1px;
  --v-field-padding-bottom: 0px;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field__input) {
  min-height: 26px;
  padding-top: 0;
  padding-bottom: 0;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field__append-inner) {
  align-self: center;
  padding-top: 0;
}
</style>
