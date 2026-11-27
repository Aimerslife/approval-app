/**
 * discardAnalytics.ts —— 损耗数据分析「口径层」（纯函数，零副作用）。
 *
 * 对应《docs/损耗数据分析文档.md》§7 口径层实现约定：
 *   stockSummary / sellThroughBuckets / riskMetrics / rankBy / disposalFunnel。
 *
 * 设计要点：
 *  - 输入只有两类：`DiscardRow[]`（库存明细，字段对齐 PB bi_rows 集合，
 *    见 biRowFields.ts 的列名映射）与 `DisposalEvaluation[]`（处置决策，
 *    真实数据将来来自 approval_chain，演示阶段由 mockDiscardRows 生成）。
 *  - 所有「估」类指标返回值带 `estimated: true` 标记（文档 §4），
 *    UI 据此渲染「估」徽章，提示数字为经验折算而非实测。
 *  - 一致性校验（文档 §4 口径守卫）：库龄 5 档数量/金额之和 vs 总量，
 *    偏差率超过阈值时 UI 显示告警 —— 数据同步（biSync）的护栏。
 *  - 全部函数无状态、不碰网络与存储：方便单测，也方便后续把数据源
 *    从 mock 无缝换成 PB 查询结果（函数签名不变）。
 */

/** 库存明细行 —— 只声明分析用得到的字段子集（列名见 biRowFields.ts）。 */
export interface DiscardRow {
  sku: string
  spu: string
  product_name: string
  /** 一级品类 */
  category1: string
  /** 团队（PB 列 group_name） */
  group_name: string
  /** 店铺 */
  shop: string
  /** 仓位 */
  warehouse: string
  /** '待评估' | '无需评估'（PB 列 is_dead） */
  is_dead: string
  /** SKU 近一年月平均销量（去化月数分母；0 = 无销量） */
  sku_sales_avg_12m: number
  /** 总库存数量 */
  qty_total: number
  /** 总库存金额 */
  amount_total: number
  qty_age_0_90: number
  qty_age_91_180: number
  qty_age_181_270: number
  qty_age_271_365: number
  qty_age_365_plus: number
  amount_age_0_90: number
  amount_age_91_180: number
  amount_age_181_270: number
  amount_age_271_365: number
  amount_age_365_plus: number
  /** SKU 1/2/3 月前回款（风险明细的趋势展示用） */
  sku_refund_m1: number
  sku_refund_m2: number
  sku_refund_m3: number
}

/** 处置决策记录（真实来源 approval_chain；演示阶段 mock 生成）。 */
export interface DisposalEvaluation {
  /** 审批单号 */
  orderNo: string
  sku: string
  /** 本单处置数量 */
  qty: number
  /** 处置结论：保留 / 弃置 / 回收 / 待定 */
  resultLabel: string
  /** 决策时间（演示阶段不参与计算，保留字段供后续排序） */
  decidedAt: string
}

/* ------------------------------------------------------------------ */
/* 库龄档位                                                            */
/* ------------------------------------------------------------------ */

/** 库龄 5 档的展示标签与字段名（顺序即图表 x 轴顺序）。 */
export const AGE_BUCKETS = [
  { label: '3个月内', qtyKey: 'qty_age_0_90', amountKey: 'amount_age_0_90' },
  { label: '3-6个月', qtyKey: 'qty_age_91_180', amountKey: 'amount_age_91_180' },
  { label: '6-9个月', qtyKey: 'qty_age_181_270', amountKey: 'amount_age_181_270' },
  { label: '9-12个月', qtyKey: 'qty_age_271_365', amountKey: 'amount_age_271_365' },
  { label: '1年以上', qtyKey: 'qty_age_365_plus', amountKey: 'amount_age_365_plus' },
] as const

/** 一致性偏差率告警阈值（文档 §4：建议 2%）。 */
export const CONSISTENCY_WARN = 0.02

/* ------------------------------------------------------------------ */
/* 汇总（stockSummary）                                                */
/* ------------------------------------------------------------------ */

export interface StockSummary {
  /** 待评估 SKU 数 */
  skuCount: number
  /** 待评估库存数量 */
  qtyTotal: number
  /** 待评估库存金额 */
  amountTotal: number
  /** 待评估金额占全部库存金额比例（0-1） */
  amountShare: number
  /** 全部行数（待评估 + 无需评估，算占比的分母） */
  rowCount: number
  /** 全部库存金额（占比分母） */
  amountAll: number
  /** 库龄 5 档数量/金额（只统计待评估行） */
  ageQty: number[]
  ageAmount: number[]
  /** 一致性校验：|Σ档 − 总| / 总（待评估行内部自洽） */
  qtyDeviation: number
  amountDeviation: number
}

/** 库存汇总卡口径：只统计「待评估」行。 */
export function stockSummary (rows: DiscardRow[]): StockSummary {
  const evalRows = rows.filter(r => r.is_dead === '待评估')
  const amountAll = rows.reduce((s, r) => s + r.amount_total, 0)

  let qtyTotal = 0
  let amountTotal = 0
  const ageQty = AGE_BUCKETS.map(() => 0)
  const ageAmount = AGE_BUCKETS.map(() => 0)

  for (const r of evalRows) {
    qtyTotal += r.qty_total
    amountTotal += r.amount_total
    for (const [i, b] of AGE_BUCKETS.entries()) {
      ageQty[i] += r[b.qtyKey]
      ageAmount[i] += r[b.amountKey]
    }
  }

  const sum = (arr: number[]) => arr.reduce((s, v) => s + v, 0)

  return {
    skuCount: evalRows.length,
    qtyTotal,
    amountTotal,
    amountShare: amountAll > 0 ? amountTotal / amountAll : 0,
    rowCount: rows.length,
    amountAll,
    ageQty,
    ageAmount,
    // 一致性：档位之和 vs 行总量。分母取行总量（0 时无偏差可言）。
    qtyDeviation: qtyTotal > 0 ? Math.abs(sum(ageQty) - qtyTotal) / qtyTotal : 0,
    amountDeviation: amountTotal > 0 ? Math.abs(sum(ageAmount) - amountTotal) / amountTotal : 0,
  }
}

/* ------------------------------------------------------------------ */
/* 去化月数（sellThroughBuckets）                                       */
/* ------------------------------------------------------------------ */

export interface SellThroughBucket {
  label: string
  count: number
  /** 该档库存金额合计（悬浮提示用） */
  amount: number
}

/**
 * 去化月数分档计数（文档 §4）：
 *   去化月数 = 库存量 ÷ SKU 近一年月均销量；销量 0 或缺失 → 「无销量」档。
 *   档位：<3 / 3-6 / 6-12 / 12-24 / ≥24 / 无销量。
 */
export function sellThroughBuckets (rows: DiscardRow[]): SellThroughBucket[] {
  const LABELS = ['<3 个月', '3-6 个月', '6-12 个月', '12-24 个月', '≥24 个月', '无销量']
  const buckets: SellThroughBucket[] = LABELS.map(label => ({ label, count: 0, amount: 0 }))

  for (const r of rows) {
    if (r.is_dead !== '待评估') {
      continue
    }
    const idx = monthsBucketOf(r)
    buckets[idx].count += 1
    buckets[idx].amount += r.amount_total
  }
  return buckets
}

/** 单行的去化月数档位下标（0-5）。导出给风险表复用。 */
export function monthsBucketOf (r: DiscardRow): number {
  if (!(r.sku_sales_avg_12m > 0)) {
    return 5
  }
  const months = r.qty_total / r.sku_sales_avg_12m
  if (months < 3) {
    return 0
  }
  if (months < 6) {
    return 1
  }
  if (months < 12) {
    return 2
  }
  if (months < 24) {
    return 3
  }
  return 4
}

/** 去化月数（数值形态，风险明细表展示用；无销量返回 null）。 */
export function sellThroughMonths (r: DiscardRow): number | null {
  if (!(r.sku_sales_avg_12m > 0)) {
    return null
  }
  return r.qty_total / r.sku_sales_avg_12m
}

/* ------------------------------------------------------------------ */
/* 风险指标（riskMetrics）                                              */
/* ------------------------------------------------------------------ */

export type RiskLevel = 'high' | 'medium' | 'low'

export interface RiskItem {
  row: DiscardRow
  /** 去化月数（无销量 null） */
  months: number | null
  /** 去化档位标签 */
  monthsLabel: string
  /** 一年以上档金额占本行总金额比例（0-1） */
  yearPlusShare: number
  /**
   * 预估损耗金额（估）：一年以上全额 + 9-12 个月半额 + 6-9 个月两成。
   * 经验折算系数，仅用于排序与视觉预警；真实损耗以处置结论为准。
   */
  lossEstimate: number
  /** 预警等级 */
  level: RiskLevel
}

export interface RiskMetrics {
  /** 深库龄（9 个月以上）数量占比 / 金额占比（0-1，待评估整体） */
  deepQtyShare: number
  deepAmountShare: number
  /** 一年以上档金额占比（待评估整体） */
  yearPlusAmountShare: number
  /** 按「估」降序的风险明细（全部待评估行，UI 自行截断 TopN） */
  items: RiskItem[]
  /** 明细里高危行数 */
  highCount: number
}

/** 预警等级：≥12 月或一年以上金额过半=高；≥6 月=中；其余=低。 */
function riskLevelOf (r: DiscardRow, months: number | null, yearPlusShare: number): RiskLevel {
  const deep = (r.qty_age_271_365 + r.qty_age_365_plus) / Math.max(1, r.qty_total)
  if ((months !== null && months >= 12) || yearPlusShare > 0.5 || deep > 0.7) {
    return 'high'
  }
  if ((months !== null && months >= 6) || r.qty_age_181_270 / Math.max(1, r.qty_total) > 0.5) {
    return 'medium'
  }
  return 'low'
}

export const MONTHS_LABELS = ['<3 个月', '3-6 个月', '6-12 个月', '12-24 个月', '≥24 个月', '无销量']

export function riskMetrics (rows: DiscardRow[]): RiskMetrics {
  const evalRows = rows.filter(r => r.is_dead === '待评估')

  let qtyTotal = 0
  let amountTotal = 0
  let deepQty = 0
  let deepAmount = 0
  let yearPlusAmount = 0

  const items: RiskItem[] = evalRows.map(row => {
    qtyTotal += row.qty_total
    amountTotal += row.amount_total
    deepQty += row.qty_age_271_365 + row.qty_age_365_plus
    deepAmount += row.amount_age_271_365 + row.amount_age_365_plus
    yearPlusAmount += row.amount_age_365_plus

    const months = sellThroughMonths(row)
    const yearPlusShare = row.amount_total > 0 ? row.amount_age_365_plus / row.amount_total : 0
    const lossEstimate
      = row.amount_age_365_plus + row.amount_age_271_365 * 0.5 + row.amount_age_181_270 * 0.2

    return {
      row,
      months,
      monthsLabel: MONTHS_LABELS[monthsBucketOf(row)],
      yearPlusShare,
      lossEstimate,
      level: riskLevelOf(row, months, yearPlusShare),
    }
  })

  items.sort((a, b) => b.lossEstimate - a.lossEstimate)

  return {
    deepQtyShare: qtyTotal > 0 ? deepQty / qtyTotal : 0,
    deepAmountShare: amountTotal > 0 ? deepAmount / amountTotal : 0,
    yearPlusAmountShare: amountTotal > 0 ? yearPlusAmount / amountTotal : 0,
    items,
    highCount: items.filter(i => i.level === 'high').length,
  }
}

/* ------------------------------------------------------------------ */
/* 维度排行（rankBy）                                                   */
/* ------------------------------------------------------------------ */

export type RankDim = 'category1' | 'group_name' | 'shop'

export const RANK_DIM_LABELS: Record<RankDim, string> = {
  category1: '品类',
  group_name: '团队',
  shop: '店铺',
}

export interface RankItem {
  key: string
  skuCount: number
  qty: number
  amount: number
}

/** 按维度聚合待评估金额，降序返回（UI 截 TopN）。 */
export function rankBy (rows: DiscardRow[], dim: RankDim): RankItem[] {
  const map = new Map<string, RankItem>()
  for (const r of rows) {
    if (r.is_dead !== '待评估') {
      continue
    }
    const key = r[dim] || '未分类'
    let it = map.get(key)
    if (!it) {
      it = { key, skuCount: 0, qty: 0, amount: 0 }
      map.set(key, it)
    }
    it.skuCount += 1
    it.qty += r.qty_total
    it.amount += r.amount_total
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount)
}

/* ------------------------------------------------------------------ */
/* 处置漏斗（disposalFunnel）                                           */
/* ------------------------------------------------------------------ */

export interface FunnelStage {
  label: string
  /** SKU 数 */
  count: number
  /** 数量 */
  qty: number
  /** 金额（展示用） */
  amount: number
}

/**
 * 处置漏斗（文档 §5.6）：待评估 → 已评估 → 保留 / 待定 / 弃置 / 回收。
 * 后四档互斥，按 evaluations 的 resultLabel 归档；同一 SKU 多单取首单
 * （口径：SKU 级漏斗，重复处置合并）。
 */
export function disposalFunnel (rows: DiscardRow[], evals: DisposalEvaluation[]): FunnelStage[] {
  const evalRows = rows.filter(r => r.is_dead === '待评估')
  const rowOf = new Map(evalRows.map(r => [r.sku, r]))

  const LABELS = ['保留', '待定', '弃置', '回收'] as const
  const byLabel = new Map<string, Set<string>>(LABELS.map(l => [l, new Set()]))
  const seen = new Set<string>()

  for (const e of evals) {
    if (seen.has(e.sku)) {
      continue
    }
    seen.add(e.sku)
    byLabel.get(e.resultLabel)?.add(e.sku)
  }

  const evaluated = seen
  const stages: FunnelStage[] = [
    stageOf('待评估', evalRows),
    {
      label: '已评估',
      count: evaluated.size,
      qty: [...evaluated].reduce((s, sku) => s + (rowOf.get(sku)?.qty_total ?? 0), 0),
      amount: [...evaluated].reduce((s, sku) => s + (rowOf.get(sku)?.amount_total ?? 0), 0),
    },
    ...LABELS.map(label => {
      const skus = byLabel.get(label)!
      return {
        label,
        count: skus.size,
        qty: [...skus].reduce((s, sku) => s + (rowOf.get(sku)?.qty_total ?? 0), 0),
        amount: [...skus].reduce((s, sku) => s + (rowOf.get(sku)?.amount_total ?? 0), 0),
      }
    }),
  ]
  return stages
}

function stageOf (label: string, rows: DiscardRow[]): FunnelStage {
  return {
    label,
    count: rows.length,
    qty: rows.reduce((s, r) => s + r.qty_total, 0),
    amount: rows.reduce((s, r) => s + r.amount_total, 0),
  }
}
