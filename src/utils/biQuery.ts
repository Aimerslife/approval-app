/**
 * biQuery.ts
 *
 * 「页面筛选条件 → PocketBase 查询」的**纯逻辑**：列名翻译、字面量转义、filter 拼装。
 *
 * 为什么单独一个文件：api.ts 会 `new PocketBase(...)` 并读 `document.cookie`，
 * 在 node 里加载不起来 —— 逻辑放在那儿就没法单测。这里只依赖字段映射表（纯数据），
 * 所以能被 tsx 直接加载验证转义 / 拼装是否正确。
 *
 * I/O（getList / getFullList）留在 api.ts。
 */
import { BI_ROW_FIELD_BY_KEY } from './biRowFields'
import { HANDLE_STATUS_COLUMN, HANDLE_STATUS_KEY } from './handleStatus'
import { resolveFieldKey } from './productFields'

/**
 * 中文列 key → PB 的 ASCII 列名。
 * bi_rows 的列名是 ASCII（PB 不接受中文列名），而页面用的是中文 key，
 * 筛选 / 排序都要翻译一次，否则 PB 会报「字段不存在」。
 *
 * ⚠️ 列名改过名（组别→团队、是否属于呆滞库存→是否属于待评估库存）之后，
 *    已经配好的**老模板 / 老筛选条件**里写的还是旧 key —— 所以先过一遍 resolveFieldKey
 *    的别名表再查，否则那些条件会突然变成"字段不存在"（写条件的人看不出哪里错了）。
 *
 * ⚠️ `处理情况`（handle_status）是**页面人工维护**的真列，刻意不在字段映射表里
 *    （否则 BI 同步会把它刷空，见 utils/handleStatus 的说明），所以单独映射一笔。
 *    它仍要能被筛选 / 排序翻译成列名，否则下拉选项恒为空、条件被静默丢弃。
 */
export function biColumnOf (chineseKey: string): string | undefined {
  const key = String(chineseKey ?? '').trim()
  if (key === HANDLE_STATUS_KEY) {
    return HANDLE_STATUS_COLUMN
  }
  return BI_ROW_FIELD_BY_KEY[key]?.field ?? BI_ROW_FIELD_BY_KEY[resolveFieldKey(key)]?.field
}

/**
 * PB filter 表达式里的字符串字面量转义。
 *
 * ⚠️ 不转义的话，筛选值里只要有一个双引号就能破坏整个过滤器语法
 * （PB 的 filter 用反斜杠转义）。数据是用户从 Excel 传上来的，什么字符都可能出现。
 */
export function pbQuote (value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, String.raw`\"`) + '"'
}

/**
 * 筛选下拉（facet）的占位值黑名单。
 *
 * 「待补充」这类占位词是 Excel 上传时没填的单元格 —— 它们能进 bi_rows 真实列，
 * 筛选 / 排序都用它，但把它放进下拉只会诱导用户选一个无业务含义的值
 * （选了「部门=待补充」也确实能筛出那 21 行，但那不是筛选的目的）。
 *
 * 为什么在服务端 facets 端点过滤而不是改库：这 21 行是真实数据行，
 * 改库会影响筛选 / 排序 / 建单关联；改上传侧（Excel 解析）又管不住历史数据。
 * 下拉是唯一「占位词没有业务价值」的消费方，所以在出口处拦一道。
 */
export const FACET_PLACEHOLDER_VALUES = ['待补充'] as const

/** 判断一个 facet 取值是否为占位值（不应出现在筛选下拉里）。 */
export function isFacetPlaceholder (value: string): boolean {
  return (FACET_PLACEHOLDER_VALUES as readonly string[]).includes(value.trim())
}

/** 从 facet 取值数组里剔除占位值。 */
export function filterFacetValues (values: string[]): string[] {
  return values.filter(v => !isFacetPlaceholder(v))
}

/** 页面筛选条件 → PB 查询参数。列名一律传 ASCII 列名（见 biColumnOf）。 */
export interface BiRowQuery {
  componentId: string
  page?: number
  perPage?: number
  /** PB 的 sort 串：'qty_total' 升序 / '-qty_total' 降序 */
  sort?: string
  /** 精确相等 */
  equals?: Record<string, string>
  /** 包含（多值列用，如销售状态「停售,在售」） */
  contains?: Record<string, string>
  /** 多列任一包含（搜索框） */
  search?: { columns: string[], value: string }
  /** 闭区间。日期列存的是 'YYYY-MM-DD' 文本，字典序即时间序 */
  range?: { column: string, from?: string, to?: string }
  /**
   * 数值列**必须大于 0**：`(col1 > 0 && col2 > 0)`。
   *
   * 用在"没有库存就没有处理意义"的行上（任务列表排除总库存 / 总库存金额为 0 的数据）。
   * 为什么不用 `!= 0`：PB 的 number 字段未填时是 null，`!= 0` 对 null 的语义依赖实现，
   * 而 `> 0` 语义明确 —— 0 和空值都不进结果集。
   */
  positive?: string[]
  /**
   * **命中任一**即算匹配（跨列 OR）：`(col1 = v1 || col1 = v2 || col2 = v3)`。
   *
   * 用在「按关联单据的状态筛数据行」上：状态存在 `approval_chain`，`bi_rows` 里没有这一列，
   * 所以只能先把该状态下所有单关联的键查出来，再拼成一个"等于其中任意一个"的条件。
   *
   * ⚠️ 条件串长度 = 值个数 × 每条约 40 字符，而 PB 的 filter 走 URL，
   *    值太多会被 PB 或反向代理拒掉 —— 调用方负责限制规模（见 collection.getOrderRowKeys）。
   */
  matchAny?: Array<{ column: string, values: string[] }>
  /**
   * **全部排除**（跨列 AND，用 `!=`）：`(col1 != v1 && col1 != v2 && col2 != v3)`。
   *
   * 用在「未开启任务」= 该行与任何一张单都不关联。注意是"不等于每一个值"，
   * 不是"不等于其中某一个"—— 写成 OR 会把所有行都放过。
   */
  matchNone?: Array<{ column: string, values: string[] }>
}

/**
 * 把 query 拼成 PB 的 filter 表达式。
 *
 * 各段之间是 **AND**（&&）；搜索框内部的多列是 **OR**（||）。
 * 组件条件是最后一道兜底：绝不能漏 —— 否则会把别的 component 的数据一起查出来。
 */
export function buildBiFilter (q: BiRowQuery): string {
  const parts: string[] = [`component_id = ${pbQuote(q.componentId)}`]

  for (const [col, v] of Object.entries(q.equals ?? {})) {
    if (v !== '') {
      parts.push(`${col} = ${pbQuote(v)}`)
    }
  }

  /*
   * 必须为正的数值列（见 BiRowQuery 的 positive）：
   * 用 `&&` 连起来逐个比较，不能写成 `col1 > 0 || col2 > 0` ——
   * 那是"任一为正即可"，与"两个都要有"是两回事（会漏进一半零库存的行）。
   */
  for (const col of q.positive ?? []) {
    parts.push(`${col} > 0`)
  }
  for (const [col, v] of Object.entries(q.contains ?? {})) {
    if (v !== '') {
      parts.push(`${col} ~ ${pbQuote(v)}`)
    }
  }

  const keyword = q.search?.value.trim() ?? ''
  if (keyword && q.search?.columns.length) {
    const v = pbQuote(keyword)
    parts.push('(' + q.search.columns.map(c => `${c} ~ ${v}`).join(' || ') + ')')
  }

  if (q.range) {
    if (q.range.from) {
      parts.push(`${q.range.column} >= ${pbQuote(q.range.from)}`)
    }
    if (q.range.to) {
      parts.push(`${q.range.column} <= ${pbQuote(q.range.to)}`)
    }
  }

  /*
   * 关联键条件（见 BiRowQuery 的 matchAny / matchNone）。
   * 两处都把空组过滤掉：值数组为空时如果还拼，会产出 `( || )` 这种坏 filter，
   * PB 直接报语法错 —— 那时界面上表现为"一筛选就查不出任何数据"，很难往这里想。
   */
  const anyExprs = (q.matchAny ?? [])
    .flatMap(g => (g.values.length > 0 ? g.values.map(v => `${g.column} = ${pbQuote(v)}`) : []))
  if (anyExprs.length > 0) {
    parts.push('(' + anyExprs.join(' || ') + ')')
  }

  const noneExprs = (q.matchNone ?? [])
    .flatMap(g => (g.values.length > 0 ? g.values.map(v => `${g.column} != ${pbQuote(v)}`) : []))
  if (noneExprs.length > 0) {
    parts.push('(' + noneExprs.join(' && ') + ')')
  }

  return parts.join(' && ')
}
