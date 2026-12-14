import { computed, reactive, ref } from 'vue'
import { biColumnOf, fetchBiFacets } from '@/api/api'
import { PRODUCT_FIELDS } from '@/utils/productFields'

/**
 * BI 数据表（任务页 / 数据管理页）的**筛选公共层**：草稿两段式筛选、facets 下拉选项、
 * 任务状态筛选（A2 对齐）、生效筛选 chips（A3）。
 *
 * 为什么抽：筛选草稿快照 / distinctValues / loadFacets 这套在两页各抄了一份，
 * 而「任务状态」筛选原来只在 workStream 有（数据管理页状态列能用却筛不了）。
 */

/** 任务状态筛选的下拉选项（util 里统一维护，两页同一份） */

/** 生效筛选 chips 的单项（A3 展示模型） */
export interface AppliedChip {
  key: string
  /** 展示文本，如「团队：美1组」「任务状态：进行中」 */
  label: string
  /** 点掉这一项时的清理动作 */
  clear: () => void
}

/**
 * 筛选公共层。
 *
 * @param options.componentId BI 组件 id（facets 用，两页不同）
 * @param options.selectConfigs 下拉筛选配置（field 为中文 key；mode 决定 eq / includes）
 * @param options.extraKeys 额外的下拉 key（如 setDatas 的 `remain`）；任务状态 key（taskStatus）两页都注入
 * @param options.onApplied 草稿转生效后的回调（页面在这里翻回第 1 页并重查）；
 *        chips 的「点掉一项」也会走它，保证 chips 与「确认」按钮行为一致
 */
export function useBiTableFilters (options: {
  componentId: string
  selectConfigs: Array<{ key: string, field: string, mode: 'eq' | 'includes', options?: readonly string[] }>
  extraKeys?: string[]
  onApplied: () => void
}) {
  const { componentId, selectConfigs } = options

  /* ==================== 草稿两段式筛选 ==================== */

  /**
   * 控件绑定的**草稿**值。
   * 改控件不动表格，点「确认」才生效 —— 否则每敲一个字都要重算几千行 × 65 列。
   * 任务状态 key 两页都注入（A2 对齐后 setDatas 也能筛）；漏 key 会在 f[key] 处报索引类型错误。
   */
  const draft = reactive<Record<string, string | null>>({
    taskStatus: null,
    ...Object.fromEntries((options.extraKeys ?? []).map(k => [k, null])),
    ...Object.fromEntries(selectConfigs.map(c => [c.key, null])),
  })

  /** 快照草稿。只含本层管的下拉类条件（搜索词 / 日期范围由页面自己管） */
  function snapshotFilters () {
    return { ...draft }
  }

  /** 已生效的筛选条件，点「确认」时快照 */
  const applied = ref(snapshotFilters())

  /** 草稿转生效 + 通知页面重查（chips 点掉一项也走这里，与「确认」同一条路） */
  function applyFilters () {
    applied.value = snapshotFilters()
    options.onApplied()
  }

  /** 当前生效的条件个数 */
  const activeFilterCount = computed(() => {
    const f = applied.value
    let n = 0
    if (f.taskStatus) {
      n++
    }
    for (const cfg of selectConfigs) {
      if (f[cfg.key]) {
        n++
      }
    }
    return n
  })

  /**
   * 生效筛选 chips（A3）：把已生效的下拉/任务状态条件摊开成一排可单独删除的 chips。
   *
   * 为什么不含搜索词与日期范围：这两个控件自带可见状态（输入框里有字 / 日期控件显形），
   * chips 里重复出现反而占地方；要清它们的直接清输入框。
   */
  const appliedChips = computed<AppliedChip[]>(() => {
    const f = applied.value
    const chips: AppliedChip[] = []
    for (const cfg of selectConfigs) {
      const v = f[cfg.key]
      if (!v) {
        continue
      }
      chips.push({
        key: cfg.key,
        label: `${TITLE_BY_KEY[cfg.field] ?? cfg.field}：${v}`,
        clear: () => {
          draft[cfg.key] = null
          applyFilters()
        },
      })
    }
    if (f.taskStatus) {
      chips.push({
        key: 'taskStatus',
        label: `任务状态：${f.taskStatus}`,
        clear: () => {
          draft.taskStatus = null
          applyFilters()
        },
      })
    }
    return chips
  })

  /** 「重置」：清空本层的全部条件（含任务状态；搜索/日期由页面自己清） */
  function resetFilters () {
    for (const k of Object.keys(draft)) {
      draft[k] = null
    }
    applyFilters()
  }

  /* ==================== facets 下拉选项 ==================== */

  /** 筛选下拉的选项：PB 列名 → 去重后的取值数组（服务端一条 DISTINCT 算好） */
  const facets = ref<Record<string, string[]>>({})

  /**
   * 参与筛选的列在 PB 里的 ASCII 列名（去重；映射不出来的列自动跳过）。
   *
   * 自带固定选项的配置（如「处理情况」淘汰/留存）不进 DISTINCT —— 它的取值是页面自己标的，
   * 两个值写死就够，省一条查询也不必等有人标过才有下拉项。
   */
  const FACET_COLUMNS = [...new Set(
    selectConfigs
      .filter(c => !c.options)
      .map(c => biColumnOf(c.field))
      .filter((c): c is string => !!c),
  )]

  /**
   * 筛选下拉的选项是否已经取过。
   * 服务端做得很快（几十毫秒），但仍没必要每次翻页都取：
   * 只在「进页面」和「上传成功后（数据变了，可能出现新取值）」才刷新。
   */
  let facetsLoaded = false

  /** 读筛选下拉的选项（服务端一条 DISTINCT，一个请求） */
  async function loadFacets (force = false) {
    if (facetsLoaded && !force) {
      return
    }
    try {
      facets.value = await fetchBiFacets(componentId, FACET_COLUMNS)
      facetsLoaded = true
    } catch (error) {
      // 失败不置标志，下次进来会重试
      console.error('[biTableFilters] 读取筛选选项失败:', error)
    }
  }

  /** 下拉选项取自**全量**（不随当前筛选收窄）——否则选了 A 之后 B 就从列表里消失，没法改选 */
  function distinctValues (field: string): string[] {
    const col = biColumnOf(field)
    return col ? (facets.value[col] ?? []) : []
  }

  /** 列 key → 界面标题。取自字段清单，标题不抄第二份 */
  const TITLE_BY_KEY: Record<string, string> = Object.fromEntries(
    PRODUCT_FIELDS.map(f => [f.key, f.title]),
  )

  const selectControls = computed(() =>
    selectConfigs.map(cfg => ({
      key: cfg.key,
      label: TITLE_BY_KEY[cfg.field] ?? cfg.field,
      // 固定选项优先（处理情况这类人工列没有 BI 取值可去重）
      items: cfg.options ? [...cfg.options] : distinctValues(cfg.field),
    })),
  )

  return {
    draft, applied, snapshotFilters,
    applyFilters, resetFilters,
    activeFilterCount, appliedChips,
    facets, loadFacets,
    selectControls,
  }
}

export { TASK_STATUS_FILTER_ITEMS, taskStatusQueryOf } from '@/utils/taskStatusFilter'
