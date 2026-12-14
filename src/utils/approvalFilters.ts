import { APPROVAL_STATUS, type FlowEndInfo, LEGACY_CLOSE_FLOW_RESULTS, PENDING_RESULT } from '@/types/approval'
import { APPROVAL_PROGRESS_ORDER } from '@/utils/approvalProgress'
import { PRODUCT_FIELDS } from '@/utils/productFields'

/** 行里**可被筛选**的字段（页面的 ApprovalRow 是它的超集） */
export interface FilterableRow {
  order_no: string
  status: number
  statusText: string
  sku: string
  主MODEL: string
  部门: string
  approver: string
  created: string
  /** 本环节时效档文案（正常 / 超时 / 滞留；已办结为 '—'）—— 筛选「时效档」用。
   *  可选：`mine.vue` 的行对象由本页自己组装，历史上的行不带这一列时只是筛不出选项，不影响其余筛选。 */
  progressText?: string
  /** 来自**建单时的数据快照**（`chain.context`），没有快照的旧单是 '—' */
  平台: string
  /** 流转范围（内部 / 外部流转，见 utils/approvalRuntime 的 flowScopeOf）—— 筛选「流转范围」用。
   *  可选：没带这个字段的行只是筛不出选项。null = 识别不出团队信息（不显示标识，也不进选项）。 */
  flowScope?: string | null
  /** 责任划分摊责文案（页面层回填，见 approvalRows 的 respText 说明）—— 筛选「责任划分」用。
   *  可选：没回填的行（首页筛选在装饰前进行）只是筛不出选项，不影响其余筛选。 */
  respText?: string
  /** 最后的审批结论（只对**走完流程**的单有意义，还在流转的是 '—'）—— 筛选「审批结论」用。
   *  可选：没带这个字段的行只是筛不出选项。 */
  conclusion?: string
  /**
   * 产品数据快照（键 = PRODUCT_FIELDS 的字段名，只收非空值）—— `goods.<字段名>` 筛选用。
   * 可选：没带的行只是产品字段筛不出选项。mine.vue 的行已挂 goods（列设置同源）；
   * home.vue 的行（approvalRows.toApprovalRow）没有 —— 首页勾了产品字段也只是空下拉，
   * 页面侧需在 selectKeys 排除（见 home.vue）。
   */
  goods?: Record<string, unknown>
}

/** 缺失值的展示口径（与表格里一致）：筛选选项会把它们排除掉 */
export const MISSING = '—'

/** 任意值 → 单元格文本；空值统一成 '—' */
export function toCellText (v: unknown): string {
  if (v === undefined || v === null || v === '') {
    return MISSING
  }
  return typeof v === 'object' ? MISSING : String(v)
}

export const APPROVAL_STAGE = {
  /** 建单后还没人办过 */
  UNREVIEWED: 0,
  /** 办过，还在流转 */
  REVIEWING: 1,
  /** 走完流程，最后一条结论是「待定」 */
  HELD: 2,
  /** 走完流程，非驳回、非终结类结论 */
  APPROVED: 3,
  /** 走完流程且落入驳回走向 */
  REJECTED: 4,
  /** 结束在「选择接收团队 / 部门」上（历史口径 LEGACY_CLOSE_FLOW_RESULTS，货有人接了） */
  RECEIVED: 5,
  /** 流程卡住（模板缺兜底分支 / 疑似成环），要人去查模板 */
  STUCK: 6,
} as const

export type ApprovalStage = typeof APPROVAL_STAGE[keyof typeof APPROVAL_STAGE]

export const APPROVAL_STAGE_META: Record<ApprovalStage, { text: string, color: string }> = {
  [APPROVAL_STAGE.UNREVIEWED]: { text: '未审批', color: 'secondary' },
  [APPROVAL_STAGE.REVIEWING]: { text: '审批中', color: 'primary' },
  [APPROVAL_STAGE.HELD]: { text: '待定', color: 'warning' },
  [APPROVAL_STAGE.APPROVED]: { text: '通过', color: 'success' },
  [APPROVAL_STAGE.REJECTED]: { text: '驳回', color: 'error' },
  [APPROVAL_STAGE.RECEIVED]: { text: '已接收', color: 'teal' },
  [APPROVAL_STAGE.STUCK]: { text: '异常', color: 'deep-orange' },
}

/** 全部取值，按展示顺序（未审批 → 审批中 → 待定 → 通过 → 驳回 → 已接收 → 异常） */
export const APPROVAL_STAGE_LIST: readonly ApprovalStage[] = [
  APPROVAL_STAGE.UNREVIEWED,
  APPROVAL_STAGE.REVIEWING,
  APPROVAL_STAGE.HELD,
  APPROVAL_STAGE.APPROVED,
  APPROVAL_STAGE.REJECTED,
  APPROVAL_STAGE.RECEIVED,
  APPROVAL_STAGE.STUCK,
]

/** 「状态」筛选选项的固定顺序（文案；筛选比的是文案，见 filterValueOf） */
export const APPROVAL_STAGE_ORDER: readonly string[] = APPROVAL_STAGE_LIST.map(s => APPROVAL_STAGE_META[s].text)

/**
 * 由 `status` + 办理流水（+ 流程为什么停下）派生展示状态。
 *
 * @param status    approval_chain.status（0 未结束 / 1 通过 / 2 驳回）
 * @param decisions 办理流水（按办理顺序；同一个 stepId 驳回重审会出现多条）
 * @param endKind   流程停下的类型（rebuildChain 的 `end.kind`）—— 只有 `'stuck'` 有用：
 *                  卡住的单仍然是"进行中"，但**谁也办不了**，得单独报出来让人去查模板
 */
export function approvalStageOf (
  status: unknown,
  decisions?: ReadonlyArray<{ result?: string }>,
  endKind?: FlowEndInfo['kind'],
): ApprovalStage {
  // 卡住优先判：它虽然还是"进行中"，但卡住这件事比"审批中"重要得多
  if (endKind === 'stuck') {
    return APPROVAL_STAGE.STUCK
  }
  const s = Number(status ?? APPROVAL_STATUS.PENDING)
  const list = decisions ?? []
  // eslint-disable-next-line unicorn/prefer-array-last-methods -- TS lib 为 ES2022（无 findLast），且 list 来自入参、不能原地 reverse
  const last = [...list].reverse().find(d => d?.result)
  if (s === APPROVAL_STATUS.PENDING) {
    // 还没结束：一次都没人办过 → 未审批；办过但还在流转 → 审批中
    return list.some(d => d?.result) ? APPROVAL_STAGE.REVIEWING : APPROVAL_STAGE.UNREVIEWED
  }
  if (s === APPROVAL_STATUS.REJECTED) {
    return APPROVAL_STAGE.REJECTED
  }
  // 已结束且不是驳回：先看最后一条结论是不是"选接收方"（历史口径 LEGACY_CLOSE_FLOW_RESULTS ——
  // 该类结论 2026-11-10 起不再终结流程，但结束在它上面的单仍归「已接收」档），再看「待定」
  if (last?.result && LEGACY_CLOSE_FLOW_RESULTS.includes(last.result)) {
    return APPROVAL_STAGE.RECEIVED
  }
  return last?.result === PENDING_RESULT ? APPROVAL_STAGE.HELD : APPROVAL_STAGE.APPROVED
}

/** 下拉型筛选的键：基础维度是固定联合类型（类型安全）；产品字段用 `goods.<字段名>` 动态键 */
export type SelectFilterKey
  = | 'statusText'
    | 'progressText'
    | 'sku'
    | '主MODEL'
    | '部门'
    | 'approver'
    | '平台'
    | 'flowScope'
    | 'respText'
    | 'conclusion'
    | (string & {})

/** 产品字段筛选键的前缀（与表格列同前缀，见 mine.vue 的 GOODS_KEY_PREFIX）：`goods.<字段名>` */
export const GOODS_FILTER_PREFIX = 'goods.'

/** 从产品字段筛选键里取字段名；非产品键返回 undefined */
export function goodsFieldOf (key: string): string | undefined {
  return key.startsWith(GOODS_FILTER_PREFIX) ? key.slice(GOODS_FILTER_PREFIX.length) : undefined
}

export interface SelectFilterDef {
  key: SelectFilterKey
  label: string
}

/**
 * 下拉筛选定义表：**基础维度**写死在这里，页面只负责 `v-for` 渲染。
 * 现为：状态 / 时效档 / SKU / 主MODEL / 部门 / 审批人 / 平台 / 流转范围 / 责任划分 / 审批结论。
 * 「主MODEL」是核对呆滞单最常用的那一维（同一个型号的单一眼聚在一起）。
 *
 * **产品字段**（销售状态、一级品类等 70 列）不在这里 —— 它们以 `goods.<字段名>` 动态键
 * 参与筛选（见 goodsFilterDefs / filterValueOf / filterOptions 的 goods. 分支），
 * 齿轮菜单按「基础维度 + 产品字段」两组渲染（见 ApprovalFilterBar）。
 */
export const SELECT_FILTERS: readonly SelectFilterDef[] = [
  { key: 'statusText', label: '状态' },
  // 时效档（正常 / 超时 / 滞留）：管理员按"压了多久"挑单，最常用的那一维
  { key: 'progressText', label: '时效档' },
  { key: 'sku', label: 'SKU' },
  { key: '主MODEL', label: '主MODEL' },
  { key: '部门', label: '部门' },
  { key: 'approver', label: '审批人' },
  { key: '平台', label: '平台' },
  // 流转范围（内部 / 外部流转）：来源标识 chip 的筛选形态
  { key: 'flowScope', label: '流转范围' },
  // 责任划分（"运营承担40%，开发承担60%"这类摊责句子，页面层回填）
  { key: 'respText', label: '责任划分' },
  // 审批结论（通过 / 驳回 / 待定…，只对走完流程的单有意义）
  { key: 'conclusion', label: '审批结论' },
]

/**
 * 产品字段的筛选定义：从唯一清单（utils/productFields）派生，排除图片列（缩略图没法当
 * 下拉值）。key 是 `goods.<字段名>`（与行数据 goods 的键同形，筛选直接按它取值）。
 * 齿轮菜单的产品分组按它渲染；不筛选的产品字段不用先勾列显隐 —— 两个偏好互相独立。
 */
export function goodsFilterDefs (): SelectFilterDef[] {
  return PRODUCT_FIELDS.filter(f => f.key !== '图片链接').map(f => ({
    key: GOODS_FILTER_PREFIX + f.key,
    label: f.title,
  }))
}

export interface ApprovalFilters {
  search: string
  /** 每个下拉筛选选中的值；null = 不限 */
  selects: Record<SelectFilterKey, string | null>
  /** 建单日期范围（v-date-input 的 range 模型：Date 或 'YYYY-MM-DD...' 都可能给） */
  dateRange: (Date | string)[]
}

export function createApprovalFilters (): ApprovalFilters {
  return {
    search: '',
    selects: {
      statusText: null,
      progressText: null,
      sku: null,
      主MODEL: null,
      部门: null,
      approver: null,
      平台: null,
      flowScope: null,
      respText: null,
      conclusion: null,
    },
    dateRange: [],
  }
}
/**
 * 清空筛选（**就地**重置）。
 * 就地而不是换一个新对象：页面里 v-model 绑的是同一个 reactive 对象，换对象会断开绑定。
 */
export function resetApprovalFilters (f: ApprovalFilters): void {
  f.search = ''
  for (const key of Object.keys(f.selects) as SelectFilterKey[]) {
    f.selects[key] = null
  }
  f.dateRange = []
}

/**
 * 筛选条上的**局部**改动：子组件只回传"变了的那几个字段"，而不是整个对象。
 *
 * 为什么不让子组件直接改传进来的 filters：那是"子组件改父组件的数据"，
 * eslint 的 `vue/no-mutating-props` 会拦（而且它会让"谁在改筛选条件"变得难追）。
 * 统一走 patch，改动路径只有一条。
 */
export interface FilterPatch {
  search?: string
  dateRange?: (Date | string)[]
  selects?: Partial<Record<SelectFilterKey, string | null>>
}

/** 应用局部改动（就地改 filters；没带上来的字段保持原样） */
export function applyFilterPatch (f: ApprovalFilters, patch: FilterPatch): void {
  if (patch.search !== undefined) {
    f.search = patch.search
  }
  if (patch.dateRange !== undefined) {
    // 复制一份，避免与子组件的数组共享引用（后续任何一边 push 都会互相影响）
    f.dateRange = [...patch.dateRange]
  }
  if (patch.selects) {
    Object.assign(f.selects, patch.selects)
  }
}

/** Date 或 'YYYY-MM-DD...' 都取出日期部分 */
export function isoDay (v: Date | string): string {
  return typeof v === 'string'
    ? v.slice(0, 10)
    : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
}

/**
 * 两份条件是否**等价**（逐字段比，不看对象引用）。
 *
 * 用途：「确认」按钮的"有改动没生效"提示 —— 草稿与生效两份条件不再相等就说明有人动过控件。
 * 日期按 `isoDay` 归一后比：v-date-input 给的可能是 Date、也可能是 'YYYY-MM-DD…' 字符串，
 * 同一份条件走一轮控件回来往往两种形态都出现过，直接比对象会把"没改"误报成"改过"。
 */
export function filtersEqual (a: ApprovalFilters, b: ApprovalFilters): boolean {
  if (a.search !== b.search) {
    return false
  }
  for (const key of Object.keys(a.selects) as SelectFilterKey[]) {
    if ((a.selects[key] ?? null) !== (b.selects[key] ?? null)) {
      return false
    }
  }
  return a.dateRange.map(d => isoDay(d)).join('~') === b.dateRange.map(d => isoDay(d)).join('~')
}

/** 流转范围的展示文案（与 FlowScopeChip 同一口径）：筛选选项与比较都比文案 */
export const FLOW_SCOPE_TEXT: Record<string, string> = {
  internal: '内部流转',
  external: '外部流转',
}

/** 该行在某个下拉筛选下的可比较文本（状态比文案不算数字；流转范围也映射成展示文案） */
export function filterValueOf (row: FilterableRow, key: SelectFilterKey): string {
  if (key === 'statusText') {
    return String(row.statusText ?? '')
  }
  if (key === 'flowScope') {
    return (row.flowScope && FLOW_SCOPE_TEXT[row.flowScope]) || ''
  }
  // 产品字段：行上的 goods 快照（键 = `goods.<字段名>` 去前缀），没关联产品/没值是 ''（不进选项）
  const field = goodsFieldOf(key)
  if (field !== undefined) {
    const v = row.goods?.[field]
    return v === undefined || v === null ? '' : String(v)
  }
  // 剩余都是基础维度（row 的固有键）：比记录时不知道具体键名，运行时从行对象上取
  return String((row as unknown as Record<string, unknown>)[key] ?? '')
}

/**
 * 选项列表：**从数据本身推导**，不写死。
 *
 * 三条口径：
 *  1. 排除缺失值（'—'）与空串 —— 选中它们没有意义（那不代表"不限"，而是"这条数据没这列"）；
 *  2. 状态按固定顺序（待审批 → 通过 → 驳回），其余按中文拼音序：
 *     否则选项顺序会随数据顺序变，同一个下拉每次点开位置都不一样；
 *  3. 用**全部**行推导，而不是用过滤后的行 —— 否则选了「部门=A」之后别的部门选项就消失了，
 *     用户没法改选。这是筛选器最常见的实现错误。
 */
/**
 * 按给定文案顺序排序；不在顺序表里的值排到后面、彼此按拼音排。
 * （状态与时效档都是"固定档位"，选项顺序不能随数据顺序漂。）
 */
function byFixedOrder (order: readonly string[]) {
  return (a: string, b: string): number => {
    const ia = order.indexOf(a)
    const ib = order.indexOf(b)
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) {
        return 1
      }
      if (ib === -1) {
        return -1
      }
      return ia - ib
    }
    return a.localeCompare(b, 'zh-Hans-CN')
  }
}

export function filterOptions (rows: FilterableRow[], key: SelectFilterKey): string[] {
  const seen = new Set<string>()
  for (const row of rows) {
    const v = filterValueOf(row, key)
    if (v && v !== MISSING) {
      seen.add(v)
    }
  }
  const list = [...seen]
  if (key === 'statusText') {
    return list.sort(byFixedOrder(APPROVAL_STAGE_ORDER))
  }
  if (key === 'progressText') {
    return list.sort(byFixedOrder(APPROVAL_PROGRESS_ORDER))
  }
  return list.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

/**
 * 关键字搜索覆盖的字段：单号 / SKU / 主MODEL / 部门 / 审批人 / 平台。
 * 「销售状态」「一级品类」已按需求移出（既有下拉、也不在搜索范围内）。
 */
const SEARCH_FIELDS: (keyof FilterableRow)[] = [
  'order_no', 'sku', '主MODEL', '部门', 'approver', '平台',
]

/**
 * 应用筛选。各条件之间是 **and**（与界面上并排的多个下拉一致）。
 *
 * 日期按 `created` 的**前 10 位**做字典序比较 —— created 是
 * '2026-09-17 02:05:41.542Z'，前 10 位就是日期，比解析成 Date 再比更直接
 * （也避免时区把"当天"算到前一天）。只选了一个端点时视为"那一天"。
 */
export function applyApprovalFilters<T extends FilterableRow> (
  rows: T[],
  f: ApprovalFilters,
): T[] {
  const kw = f.search.trim().toLowerCase()
  const first = f.dateRange[0]
  const last = f.dateRange.at(-1)
  const from = first ? isoDay(first) : ''
  const to = last ? isoDay(last) : from

  return rows.filter(row => {
    if (from) {
      const day = row.created.slice(0, 10)
      if (!day || day < from || day > to) {
        return false
      }
    }
    for (const key of Object.keys(f.selects) as SelectFilterKey[]) {
      const want = f.selects[key]
      if (want && filterValueOf(row, key) !== want) {
        return false
      }
    }
    if (kw && !SEARCH_FIELDS.map(k => String(row[k] ?? '')).join(' ').toLowerCase().includes(kw)) {
      return false
    }
    return true
  })
}
