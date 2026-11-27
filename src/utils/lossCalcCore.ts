import type { FbaTier } from './fbaFees'
import type { LossCalcPlanRow, LossCalcSnapshot } from '@/types/approval'
/**
 * 损耗测算核心（纯函数，零 Vue/组件依赖）——/lossCalc 测算页与审批详情
 * （ApprovalDetailView 打开即测）共用同一套公式与最优解口径，改口径只改这里。
 *
 * 费率表单源在 utils/fbaFees（美国站 2026 非旺季基准价）；bi_rows 行是中文键
 * 对象（总库存数量/总库存金额/售价/单品毛重(g)/SKU/产品名称…），千分位逗号要剥离。
 * 金额口径：成本/头程为 USD（人民币金额 ÷ fxRate 推算），全部损益为 USD。
 */
import {
  bandOfPrice,
  inferTier,
  lookupFbaFee,
  lookupLiquidationFee,
  lookupRemovalFee,
} from './fbaFees'

export type PlanKey = 'sell' | 'liquid' | 'dispose'

export const LOSS_CALC_PLAN_LABELS: Record<PlanKey, string> = {
  sell: '方案 A · 折扣售卖',
  liquid: '方案 B · 清算回收',
  dispose: '方案 C · FBA 弃置',
}

/**
 * 损耗测算金额展示：统一 USD（快照存的就是美元，fxRate 只留参数里、展示不折算）。
 * 正数带「+」前缀、两位小数；详情弹窗（LossCalcResult）与产品卡（ProductInfoCard）共用这一份格式口径。
 */
export function lcUsd (n: number | null | undefined) {
  if (n == null) {
    return '—'
  }
  const sign = n > 0 ? '+' : ''
  return `${sign}$${Math.round(n * 100) / 100}`
}

/** 默认参数（与测算页 resetParams 同口径） */
export const LOSS_CALC_DEFAULTS = {
  discount: 0.5,
  commission: 15,
  recoverRate: 8,
  headFreight: 2,
  fxRate: 7.2,
} as const

// ---------- 行数据读取（与测算页同口径） ----------
export function numOf (v: unknown): number {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0
  }
  const n = Number(String(v ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

export function strOf (v: unknown): string {
  return v == null ? '' : String(v).trim()
}

export function round2 (n: number): number {
  return Math.round(n * 100) / 100
}

function rowQtyOf (r: Record<string, unknown> | null): number {
  return Math.max(0, Math.round(numOf(r?.['总库存数量'])))
}

// ---------- 单件损益 ----------
export interface LossCalcParams {
  price: number
  /** 折扣档（0.5 / 0.8） */
  discount: number
  /** 平台佣金率（%） */
  commission: number
  /** 单件成本 USD */
  costUnit: number
  /** 单件头程 USD */
  headFreight: number
  /** 计费重量 g */
  billWeightG: number
  /** FBA 尺寸分段 */
  fbaTier: FbaTier
  /** 清算回收率（%） */
  recoverRate: number
  fxRate: number
  /** 方案 B 售价口径（后台 ASP）；未填按 0 回款计（与测算页口径一致，非回落售价） */
  aspPrice?: number | null
}

export interface LossCalcUnitRow {
  key: PlanKey
  label: string
  /** 单件净损益 USD（负=亏） */
  unit: number
  /** 查表费是否就绪（计费重量未填时费表查不出，该方案不参与求解） */
  ready: boolean
}

export interface LossCalcBest {
  winner: LossCalcUnitRow
  /** 并列方案（±0.5 分容差，任意组合等价） */
  tied: LossCalcUnitRow[]
  unit: number
  total: number
}

/** 费用明细的一个分项（如「成交价 / FBA 配送费 / 平台佣金 / 回款/单」） */
export interface PlanFeeItem {
  label: string
  /** 分项金额 USD（支出为负）；null = 费表未就绪（查表查不出） */
  value: number | null
}

/** 单个方案的费用分项明细（费用明细表/导出用） */
export interface PlanFeeDetail {
  key: PlanKey
  label: string
  /** 费表就绪（该方案可参与求解） */
  ready: boolean
  /** 单件净损益 USD（负=亏），与 planUnitPnls 的 unit 同源 */
  unit: number
  /** 费用分项（不含采购/头程——那两项是公共参数，明细表里放基础列） */
  items: PlanFeeItem[]
}

/**
 * 三方案费用分项（**公式单源**：planUnitPnls 由这里派生，
 * 审批详情的费用明细表与 Excel 导出也用它 —— 改口径只动这一个函数）。
 */
export function planFeeDetails (p: LossCalcParams): PlanFeeDetail[] {
  const base = p.costUnit + p.headFreight

  // A：折扣售卖 —— 成交价×折扣×(1−佣金率) − FBA 配送费（按成交价判价格列）− (成本+头程)
  const sellFee = lookupFbaFee({ tier: p.fbaTier, weightG: p.billWeightG, band: bandOfPrice(p.price * p.discount) })
  const sellDeal = p.price * p.discount
  const sellGross = sellDeal * (1 - p.commission / 100)
  const sellUnit = sellGross - (sellFee?.fee ?? 0) - base

  // B：清算回收 —— ASP×回收率×(1−佣金率) − 批量清货处理费 − (成本+头程)
  const asp = Math.max(0, p.aspPrice ?? 0)
  const liquidGross = asp * (p.recoverRate / 100)
  const liquidFee = lookupLiquidationFee({ tier: p.fbaTier, weightG: p.billWeightG })
  const liquidUnit = liquidGross - liquidGross * (p.commission / 100) - (liquidFee?.fee ?? 0) - base

  // C：FBA 弃置 —— −(成本 + 头程 + 移除/弃置费)
  const removalFee = lookupRemovalFee({ tier: p.fbaTier, weightG: p.billWeightG })
  const disposeUnit = -(base + (removalFee?.fee ?? 0))

  return [
    {
      key: 'sell',
      label: LOSS_CALC_PLAN_LABELS.sell,
      ready: !!sellFee,
      unit: sellUnit,
      items: [
        { label: '成交价', value: round2(sellDeal) },
        { label: 'FBA配送费', value: sellFee ? round2(-sellFee.fee) : null },
        { label: '平台佣金', value: round2(-sellDeal * (p.commission / 100)) },
        { label: '回款/单', value: round2(sellGross) },
      ],
    },
    {
      key: 'liquid',
      label: LOSS_CALC_PLAN_LABELS.liquid,
      ready: !!liquidFee,
      unit: liquidUnit,
      items: [
        { label: '处理费', value: liquidFee ? round2(-liquidFee.fee) : null },
        { label: '平台佣金', value: round2(-liquidGross * (p.commission / 100)) },
        { label: '回款/单', value: round2(liquidGross) },
      ],
    },
    {
      key: 'dispose',
      label: LOSS_CALC_PLAN_LABELS.dispose,
      ready: !!removalFee,
      unit: disposeUnit,
      items: [
        { label: '弃置费/单', value: removalFee ? round2(-removalFee.fee) : null },
      ],
    },
  ]
}

/** 三方案单件净损益（由 planFeeDetails 派生，公式与测算页逐字同源） */
export function planUnitPnls (p: LossCalcParams): LossCalcUnitRow[] {
  return planFeeDetails(p).map(d => ({ key: d.key, label: d.label, unit: d.unit, ready: d.ready }))
}

// ---------- 方案 A 折扣档（5 折 / 8 折） ----------
// 方案 A 是线性单位损益，两档都放进最优解比较：代表档 = 单件损益更高的一档
// （混合分布的损益一定介于两档角点之间，不可能超过更高档×总量，角点解论证仍成立）。

/** 方案 A 参与求解的折扣档清单（8 折成交价更高，FBA 配送费可能落更高的价格列，两档费用不同） */
export const SELL_DISCOUNT_TIERS = [0.5, 0.8] as const

/** 折扣档展示文案（0.5 → '5折'、0.8 → '8折'） */
export function discountTextOf (d: number): string {
  return `${Math.round(d * 10)}折`
}

/** 方案 A 带折扣档的展示名（最优徽标 / 方案条 / 明细表组头共用） */
export function sellPlanLabel (d: number): string {
  return `方案 A · ${discountTextOf(d)}售卖`
}

/** 方案 A 的一个折扣档变体（成交价随档变化，佣金与 FBA 配送费按成交价档重算） */
export interface SellVariant {
  discount: number
  detail: PlanFeeDetail
}

/** 方案 A 两档变体（公式单源：对每档调 planFeeDetails） */
export function sellVariants (p: LossCalcParams): SellVariant[] {
  return SELL_DISCOUNT_TIERS.map(d => ({ discount: d, detail: planFeeDetails({ ...p, discount: d })[0] }))
}

/**
 * 方案 A 代表档 = 两档中单件损益更高者；并列（±0.5 分）取 8 折（回款更多、资金回笼快）。
 * 两档都费表缺失时返回第一档（ready=false，pickBestPlan 会把未就绪方案排除）。
 */
export function pickSellVariant (p: LossCalcParams): SellVariant {
  const vs = sellVariants(p)
  let best = vs[0]
  for (const v of vs) {
    if (!v.detail.ready) {
      continue
    }
    if (!best.detail.ready) {
      best = v
      continue
    }
    if (v.detail.unit > best.detail.unit + 0.005) {
      best = v
    } else if (Math.abs(v.detail.unit - best.detail.unit) <= 0.005 && v.discount > best.discount) {
      best = v
    }
  }
  return best
}

/**
 * 最优解 = 全部库存给单件损益最高的方案（角点解——单位损益线性、总量固定，
 * 混合分布的损益一定介于两个角点之间，不可能更优）。
 * price ≤ 0 或没有库存 → 无法求解；查表费缺失的方案不参与。
 */
export function pickBestPlan (units: LossCalcUnitRow[], totalQty: number, price: number): LossCalcBest | null {
  if (totalQty <= 0 || price <= 0) {
    return null
  }
  const ready = units.filter(u => u.ready)
  if (ready.length === 0) {
    return null
  }
  const sorted = [...ready].sort((a, b) => b.unit - a.unit)
  const tied = sorted.filter(u => Math.abs(u.unit - sorted[0].unit) < 0.005)
  return { winner: sorted[0], tied, unit: sorted[0].unit, total: sorted[0].unit * totalQty }
}

// ---------- 实时快照（审批单打开即测） ----------

export interface LiveLossCalcOpts {
  /** 快照时间（ISO），缺省当前时间 */
  at?: string
  /** 方案 B 的 ASP（USD），缺省按 0 回款计 */
  aspPrice?: number | null
  /** 汇率，缺省 LOSS_CALC_DEFAULTS.fxRate */
  fxRate?: number
  /** 基础折扣档（快照参数记录；方案 A 参与求解会自动在 5 折/8 折两档中取更优），缺省 0.5 */
  discount?: number
}

/**
 * 由产品行 + 同 SKU 库存行实时构建测算快照：
 * 参数取默认口径（15% 佣金 / 8% 回收 / 头程 $2 / 推算成本 / 汇率 7.2），
 * 方案 A 自动在 5 折 / 8 折两档中取单件损益更高者参与最优解（并列取 8 折），
 * 分布默认=最优方案全部承接（没有可行最优解时回落「全部售卖」，
 * 与测算页初始分布同口径）。
 */
export function buildLiveLossCalcSnapshot (
  row: Record<string, unknown>,
  stockRows: Record<string, unknown>[],
  opts: LiveLossCalcOpts = {},
): LossCalcSnapshot {
  const fxRate = opts.fxRate ?? LOSS_CALC_DEFAULTS.fxRate
  const discount = opts.discount ?? LOSS_CALC_DEFAULTS.discount

  const totalQty = stockRows.length > 0
    ? stockRows.reduce((s, r) => s + rowQtyOf(r), 0)
    : rowQtyOf(row)
  const amountTotal = stockRows.length > 0
    ? stockRows.reduce((s, r) => s + numOf(r['总库存金额']), 0)
    : numOf(row['总库存金额'])

  const price = numOf(row['售价'])
  const billWeightG = Math.max(0, Math.round(numOf(row['单品毛重(g)'])))
  const fbaTier = inferTier(billWeightG)
  // 推算成本 = 总库存金额 ÷ 数量 ÷ 汇率（元 → 美元）；fxRate/库存不健全时按 0，避免 Infinity
  const costUnit = fxRate > 0 && totalQty > 0 && amountTotal > 0
    ? round2(amountTotal / totalQty / fxRate)
    : 0

  const params: LossCalcParams = {
    price,
    discount,
    commission: LOSS_CALC_DEFAULTS.commission,
    costUnit,
    headFreight: LOSS_CALC_DEFAULTS.headFreight,
    billWeightG,
    fbaTier,
    recoverRate: LOSS_CALC_DEFAULTS.recoverRate,
    fxRate,
    aspPrice: opts.aspPrice ?? null,
  }
  const units = planUnitPnls(params)
  // 方案 A 用 5 折 / 8 折两档中单件损益更高者参与最优解（并列取 8 折）；
  // sellDiscount 记录实际采用档（快照参数），详情页费用明细按它分配件数
  const sellVar = pickSellVariant(params)
  const withSell: LossCalcUnitRow[] = [
    { key: 'sell', label: sellPlanLabel(sellVar.discount), unit: sellVar.detail.unit, ready: sellVar.detail.ready },
    ...units.filter(u => u.key !== 'sell'),
  ]
  const best = pickBestPlan(withSell, totalQty, price)

  const qtyOf: Record<PlanKey, number> = best
    ? { sell: 0, liquid: 0, dispose: 0, [best.winner.key]: totalQty }
    : { sell: totalQty, liquid: 0, dispose: 0 }

  const plans: LossCalcPlanRow[] = withSell.map(u => {
    const qty = qtyOf[u.key]
    return {
      key: u.key,
      label: u.label,
      qty,
      unit: u.ready ? round2(u.unit) : null,
      total: u.ready ? round2(u.unit * qty) : null,
    }
  })
  const totalPnl = plans.reduce((s, p) => s + (p.total ?? 0), 0)

  return {
    version: 1,
    at: opts.at ?? new Date().toISOString(),
    sku: strOf(row['SKU']),
    name: strOf(row['产品名称']),
    totalQty,
    totalPnl: round2(totalPnl),
    best: best ? { label: best.winner.label, total: round2(best.total) } : null,
    plans,
    params: {
      price: round2(price),
      discount,
      // 方案 A 参与求解实际采用的折扣档（discount 只是基础参数档，A 可能自动选了
      // 另一档）；历史快照缺该键按 discount 单档口径展示
      sellDiscount: sellVar.discount,
      commission: LOSS_CALC_DEFAULTS.commission,
      costUnit: round2(costUnit),
      headFreight: LOSS_CALC_DEFAULTS.headFreight,
      billWeightG,
      fbaTier,
      recoverRate: LOSS_CALC_DEFAULTS.recoverRate,
      fxRate,
      // 方案 B 回款基数跟着快照走（费用明细表要用；历史快照缺该键按 0 回款计）
      aspPrice: opts.aspPrice ?? null,
    },
  }
}
