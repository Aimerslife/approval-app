import { computed, ref, watch } from 'vue'
import { useFieldVisibilityStore } from '@/stores/fieldVisibility'
import { useUserStore } from '@/stores/user'
import { PRODUCT_FIELDS, type ProductField } from '@/utils/productFields'

/**
 * BI 数据表（任务页 / 数据管理页）的**列布局公共层**：显隐 / 顺序 / 列宽的读写、
 * 表头构造、表头列宽拖拽。
 *
 * 为什么要抽：这三块在 workStream.vue 与 setDatas.vue 各抄了一份同构代码
 * （mergeWidths / persistLayout / 列设置面板状态 / onPointerDown 全套），
 * 只差少量页面参数；不抽的话，后续增强都得改两处，口径迟早漂移。
 *
 * 部门级字段显隐（「规则设置 → 数据字段显示」）也挂在这里：
 * 登录人所在部门被管理员关掉的字段**不进列清单** —— 表格、列设置面板、导出列一并生效，
 * 个人偏好（columnVisibility / columnLayout）仍按全量字段保存，规则撤掉后原样恢复。
 */

/** 列宽拖拽的判定参数（两页同一套数字，与样式里 th::after 热区宽度必须一致） */
export const RESIZE_ZONE = 8
/** 列宽下限，防止拖到抓不回来 */
export const MIN_COL_WIDTH = 48
/** 默认列宽 = 字段内容宽 + 单元格内边距（双击恢复默认的依据） */
export const CELL_PADDING = 44

/** 表头列的公共形态（表格用；列宽拖拽靠下标映射回 fieldHeaders，多一列会错位一格） */
export interface HeaderSpec {
  title: string
  key: string
  sortable: boolean
  align: 'center' | 'start' | 'end'
  fixed?: boolean | 'start' | 'end'
  width?: number
  minWidth?: number
}

/** 表头行里「字段列」前面还有几列（只有复选框列） */
export const LEADING_COLUMNS = 1

/**
 * 左侧「复选框 + 产品图片」两列要**一起**钉住（自两页原样搬来）：
 * 自声明同一 key 的表头并 fixed:'start'，Vuetify 见到该 key 就不再注入它那份
 * （createHeaders 里 `keys.has('data-table-select')` 就不 unshift），偏移按 48 + 图片宽累加。
 * 同时「多列固定」要求每列都有静态宽度，必须给死 width。
 */
export const SELECT_HEADER: HeaderSpec = {
  title: '',
  key: 'data-table-select',
  sortable: false,
  align: 'center',
  width: 48,
  minWidth: 48,
  fixed: 'start',
}

/** useDataTableLayout 的页面参数 */
export interface DataTableLayoutOptions {
  /** 强制隐藏的列（本页当筛选用，面板里没有开关只留说明）；缺省 = 没有 */
  hiddenColumnKeys?: Set<string>
}

/**
 * 列布局公共层。
 *
 * @returns `orderedFields`（列设置面板用）/ `visibleFields`（表格用）/ `widthOf` / 显隐与顺序操作、
 *          表头构造（`fieldHeaders` 与字段列一一对应 + `SELECT_HEADER`）、
 *          列宽拖拽处理器（`onPointerDown` / `onDblClick` 挂到覆盖表头的根元素上）、
 *          `dispose`（页面卸载时清 window 级监听与防抖定时器）
 */
export function useDataTableLayout (options: DataTableLayoutOptions = {}) {
  const hiddenColumnKeys = options.hiddenColumnKeys ?? new Set<string>()

  const userStore = useUserStore()
  const fieldVisibility = useFieldVisibilityStore()

  /**
   * 部门规则关掉的字段（登录人所在部门，含继承）。
   *
   * 挂成 computed 而不是一次性快照：规则设置页保存后会 `reload()`，
   * 已经打开的表格要立刻跟着重算，不能等用户刷新。
   */
  const deptHiddenKeys = computed<Set<string>>(() => fieldVisibility.hiddenForUser)

  /** 被部门规则藏起来的字段完全不进列清单（连列设置面板里也没有 —— 用户不该能自行打开） */
  const availableFields = computed<ProductField[]>(() => {
    const hidden = deptHiddenKeys.value
    return hidden.size === 0
      ? PRODUCT_FIELDS
      : PRODUCT_FIELDS.filter(f => !hidden.has(f.key))
  })

  // 首屏进表就读一次规则（幂等；读失败按"全部可见"处理，见 stores/fieldVisibility）
  void fieldVisibility.ensure()

  /** 各列的默认宽度（内容宽 + 内边距），也是「双击恢复默认」的依据 */
  const DEFAULT_WIDTHS: Record<string, number> = Object.fromEntries(
    PRODUCT_FIELDS.map(f => [f.key, f.width + CELL_PADDING]),
  )

  const colLayout = ref<Array<{ field: string, width?: number }>>([])
  const colVisible = ref<Record<string, boolean>>({})

  /** 字段清单里该列的默认显隐（强制隐藏列恒 false） */
  function defaultVisible (key: string): boolean {
    if (hiddenColumnKeys.has(key)) {
      return false
    }
    return PRODUCT_FIELDS.find(f => f.key === key)?.visualable ?? true
  }

  /** 该列当前是否显示 */
  function isVisible (key: string): boolean {
    // 强制隐藏的列无视用户偏好（见 hiddenColumnKeys）
    if (hiddenColumnKeys.has(key)) {
      return false
    }
    // 部门规则关掉的列同理（且它压根不在 orderedFields 里，这里只是兜一层）
    if (deptHiddenKeys.value.has(key)) {
      return false
    }
    return colVisible.value[key] ?? defaultVisible(key)
  }

  /** 面板用的「强制隐藏列」判定（这些列没有开关，只留一句说明） */
  function isForcedHidden (key: string): boolean {
    return hiddenColumnKeys.has(key)
  }

  /** 该列当前宽度：用户调过用调过的，否则用字段清单的默认值（内容宽 + 内边距） */
  function widthOf (key: string): number {
    const saved = colLayout.value.find(item => item.field === key)?.width
    return typeof saved === 'number' && saved >= MIN_COL_WIDTH ? saved : DEFAULT_WIDTHS[key]
  }

  /** 按当前顺序排好、含隐藏列的全部字段。面板用它，下标与 colLayout 一一对应 */
  const orderedFields = computed(() => {
    // 先用「本部门可用的字段」建索引：被部门规则关掉的列不进清单（见 availableFields）
    const byKey = new Map(availableFields.value.map(f => [f.key, f]))
    const out: ProductField[] = []
    for (const item of colLayout.value) {
      const f = byKey.get(item.field)
      // 过滤掉已经不在字段清单里的（BI 删了字段）/ 被部门规则关掉的
      if (f) {
        out.push(f)
        byKey.delete(item.field)
      }
    }
    // 剩下的 = BI 新增、偏好里还没有的，按默认顺序追加到末尾，保证老用户看得到新字段
    out.push(...byKey.values())
    return out
  })

  /** 表格实际渲染的字段 */
  const visibleFields = computed(() => orderedFields.value.filter(f => isVisible(f.key)))

  /** 字段清单的默认顺序，用于判定「顺序有没有被改过」以及补齐缺失字段 */
  const DEFAULT_ORDER = PRODUCT_FIELDS.map(f => f.key)

  /** 补齐缺失字段 + 应用保存的列宽（原 mergeWidths 原样搬来） */
  function mergeWidths (
    order: Array<{ field: string, width?: number }>,
    widths: Record<string, number> | undefined,
  ): Array<{ field: string, width?: number }> {
    const byField = new Map(order.map(i => [i.field, i]))
    for (const f of PRODUCT_FIELDS) {
      if (byField.has(f.key)) {
        continue
      }
      const item: { field: string, width?: number } = { field: f.key }
      order.push(item)
      byField.set(f.key, item)
    }
    if (widths && typeof widths === 'object') {
      for (const [field, width] of Object.entries(widths)) {
        if (typeof width !== 'number' || width < MIN_COL_WIDTH) {
          continue
        }
        byField.get(field)!.width = width
      }
    }
    return order
  }

  /** 补齐 colLayout 里缺失的字段（原 ensureFullOrder 原样搬来） */
  function ensureFullOrder (): Array<{ field: string, width?: number }> {
    const byKey = new Map(PRODUCT_FIELDS.map(f => [f.key, f]))
    const order: string[] = []
    for (const item of colLayout.value) {
      if (byKey.delete(item.field)) {
        order.push(item.field)
      }
    }
    order.push(...byKey.keys())
    const widthByKey = new Map(colLayout.value.map(i => [i.field, i.width]))
    return order.map(field => {
      const w = widthByKey.get(field)
      return typeof w === 'number' ? { field, width: w } : { field }
    })
  }

  /** 用 PB 偏好覆盖默认值；数据异常（非布尔 / 非数字 / 太小）时忽略，回落字段清单的默认值 */
  function applyLayoutPrefs () {
    const prefs = userStore.preferences

    const layout = Array.isArray(prefs?.columnLayout) ? prefs.columnLayout : []
    colLayout.value = mergeWidths(
      layout
        .filter(item => item && typeof item.field === 'string')
        .map(item =>
          typeof item.width === 'number' && item.width >= MIN_COL_WIDTH
            ? { field: item.field, width: item.width }
            : { field: item.field },
        ),
      prefs?.columnWidths,
    )

    const vis = prefs?.columnVisibility
    if (vis && typeof vis === 'object') {
      const next: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(vis)) {
        if (typeof value === 'boolean') {
          next[key] = value
        }
      }
      colVisible.value = next
    }
  }
  applyLayoutPrefs()
  // 登录态是异步恢复的（authStore 初始化 / 重新登录），偏好到位后再覆盖一次
  watch(() => userStore.preferences, applyLayoutPrefs, { deep: true })

  let layoutSaveTimer: ReturnType<typeof setTimeout> | undefined

  /** 把当前顺序 + 调过的列宽 + 显隐差异写回 PB */
  function persistLayout () {
    const full = ensureFullOrder()
    const order = full.map(i => i.field)

    // 列宽：稀疏存，只存与默认不同的
    const widths: Record<string, number> = {}
    for (const item of full) {
      if (typeof item.width === 'number' && item.width !== DEFAULT_WIDTHS[item.field]) {
        widths[item.field] = item.width
      }
    }

    const reordered
      = order.length !== DEFAULT_ORDER.length || order.some((k, i) => k !== DEFAULT_ORDER[i])

    const visibilityDiff: Record<string, boolean> = {}
    for (const f of PRODUCT_FIELDS) {
      const v = colVisible.value[f.key]
      if (typeof v === 'boolean' && v !== defaultVisible(f.key)) {
        visibilityDiff[f.key] = v
      }
    }

    userStore
      .savePreferences({
        columnWidths: widths,
        // ⚠️ 顺序**只有真的重排过才写**：全量 65 项约 1.9KB，会把 PB 的登录 cookie
        // 撑过 4096 字节上限而被浏览器静默丢弃（详见 stores/user.ts）。没重排就写空数组。
        columnLayout: reordered
          ? full.map(({ field, width }) => (typeof width === 'number' ? { field, width } : { field }))
          : [],
        columnVisibility: visibilityDiff,
      })
      .catch(error => {
        console.error('[dataTableLayout] 保存列设置失败:', error)
      })
  }

  /** 拖拽调宽 / 连点开关都会高频触发，防抖后落库一次 */
  function scheduleLayoutSave () {
    clearTimeout(layoutSaveTimer)
    layoutSaveTimer = setTimeout(persistLayout, 400)
  }

  /** 改某一列的宽度（不动它的位置） */
  function setColumnWidth (key: string, width: number) {
    colLayout.value = ensureFullOrder().map(item =>
      item.field === key ? { field: key, width } : item,
    )
  }

  /** 去掉某列的宽度，回落默认 */
  function resetColumnWidth (key: string) {
    colLayout.value = ensureFullOrder().map(item =>
      item.field === key ? { field: key } : item,
    )
  }

  /* ==================== 列设置面板状态 ==================== */

  const settingsOpen = ref(false)
  /** 面板里正在拖的项 / 拖到哪一项上面（只用于显示落点提示） */
  const dragIndex = ref(-1)
  const overIndex = ref(-1)

  function onDragStart (index: number) {
    dragIndex.value = index
  }

  function onDragOver (index: number) {
    overIndex.value = index
  }

  function onDragEnd () {
    dragIndex.value = -1
    overIndex.value = -1
  }

  function onDrop (index: number) {
    const from = dragIndex.value
    onDragEnd()
    if (from < 0 || from === index) {
      return
    }
    /*
     * 面板里的下标只对应「可用字段」清单（部门规则可能藏掉中间若干列），
     * 而落库存的是**全量顺序** —— 先按字段 key 换算出全量里的位置再 splice，
     * 直接拿面板下标去动全量数组会错位。
     */
    const panel = orderedFields.value
    const fromKey = panel[from]?.key
    const toKey = panel[index]?.key
    if (!fromKey || !toKey || fromKey === toKey) {
      return
    }
    const layout = ensureFullOrder()
    const fromFull = layout.findIndex(item => item.field === fromKey)
    const toFull = layout.findIndex(item => item.field === toKey)
    if (fromFull === -1 || toFull === -1) {
      return
    }
    const [moved] = layout.splice(fromFull, 1)
    layout.splice(toFull, 0, moved)
    colLayout.value = layout
    scheduleLayoutSave()
  }

  /** 切换某一列的显隐 */
  function toggleVisible (key: string) {
    // 强制隐藏的列没有开关（模板里也不渲染），这里再兜一道
    if (hiddenColumnKeys.has(key)) {
      return
    }
    colVisible.value = { ...colVisible.value, [key]: !isVisible(key) }
    scheduleLayoutSave()
  }

  /** 恢复全部默认（顺序 + 宽度 + 显隐） */
  function resetColumnSettings () {
    colLayout.value = []
    colVisible.value = {}
    scheduleLayoutSave()
  }

  /* ==================== 表头构造 ==================== */

  /**
   * 字段列的表头：只有「用户调过宽度」的列才给 width，没调过的只给 minWidth。
   *
   * 固定列例外：Vuetify 按 `width` 累加 fixedOffset（多列固定没静态宽度会报
   * “Multiple fixed columns should have a static width”，偏移也会错位），
   * 所以 fixed 列必须给死宽度（resized || fixed 分支）。
   */
  const fieldHeaders = computed<HeaderSpec[]>(() =>
    visibleFields.value.map(({ title, key, sortable, fixed }) => {
      const w = widthOf(key)
      const resized = colLayout.value.some(i => i.field === key && typeof i.width === 'number')
      return {
        title,
        key,
        sortable: sortable ?? false,
        align: 'center' as const,
        fixed,
        ...(resized || fixed ? { width: w, minWidth: w } : { minWidth: w }),
      }
    }),
  )

  /* ==================== 表头列宽拖拽 ==================== */

  /** 正在拖的列（null = 没在拖） */
  let resizing: { key: string, startX: number, startWidth: number } | null = null

  /** 表头命中判定：th 右缘 RESIZE_ZONE 内才算拖列宽（否则是点表头排序） */
  function resizeTargetOf (e: { target: EventTarget | null, offsetX: number }) {
    const th = (e.target as HTMLElement | null)?.closest?.('th')
    if (!th) {
      return null
    }
    if (th.clientWidth - e.offsetX > RESIZE_ZONE) {
      return null
    }
    // th 序号减掉前面的复选框列，才是字段列的序号（fieldHeaders 与字段列一一对应）
    const row = th.parentElement
    const index = (row ? Array.from(row.children).indexOf(th) : -1) - LEADING_COLUMNS
    const header = index >= 0 ? fieldHeaders.value[index] : undefined
    if (!header) {
      return null
    }
    return { key: String(header.key), width: th.clientWidth }
  }

  function endResize () {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (!resizing) {
      return
    }
    resizing = null
    // 拖拽中每帧都写 PB 显然不行，松手后防抖落库一次
    scheduleLayoutSave()
  }

  function onPointerUp () {
    endResize()
  }

  function onPointerMove (e: PointerEvent) {
    if (!resizing) {
      return
    }
    const next = Math.max(MIN_COL_WIDTH, Math.round(resizing.startWidth + (e.clientX - resizing.startX)))
    setColumnWidth(resizing.key, next)
  }

  function onPointerDown (e: PointerEvent) {
    const hit = resizeTargetOf(e)
    if (!hit) {
      return
    }
    // 阻止默认行为，否则拖动时会把表头文字选中；触屏上还会把页面滚走
    e.preventDefault()
    resizing = { key: hit.key, startX: e.clientX, startWidth: hit.width }
    // 自绘暗灰光标（--ig-cursor-resize，定义在 indigo-grid.scss）：原生 col-resize 由系统
    // 主题绘制，Windows 明亮主题下是白箭头，白表头上几乎看不见。内联样式支持 var() 引用。
    document.body.style.cursor = 'var(--ig-cursor-resize)'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp, { once: true })
  }

  /** 双击热区 = 该列恢复默认宽度 */
  function onDblClick (e: MouseEvent) {
    const hit = resizeTargetOf(e)
    if (!hit) {
      return
    }
    resetColumnWidth(hit.key)
    scheduleLayoutSave()
  }

  /** 页面卸载时把 window 级监听与防抖定时器清掉（不还原会连累其它页面） */
  function dispose () {
    endResize()
    clearTimeout(layoutSaveTimer)
  }

  return {
    // 字段与显隐
    orderedFields, visibleFields, widthOf, isVisible, isForcedHidden,
    // 部门规则关掉的字段（页面可据此提示「N 个字段由部门设置隐藏」）
    deptHiddenKeys,
    // 面板状态与操作
    settingsOpen, dragIndex, overIndex,
    onDragStart, onDragOver, onDragEnd, onDrop,
    toggleVisible, resetColumnSettings,
    // 表头
    fieldHeaders, SELECT_HEADER,
    // 列宽拖拽（挂页面根元素的 pointerdown / dblclick）
    onPointerDown, onDblClick,
    // 清理
    dispose,
  }
}
