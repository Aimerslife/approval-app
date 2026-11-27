/**
 * 亚马逊**美国站** FBA 配送费率表 + 查表函数（2026 非旺季基准价，USD）。
 *
 * 单一事实源：feeSettings.vue（费率展示页）与 lossCalc.vue（方案 A/B 配送费查表）共用，
 * 改费率只改这一个文件 —— 展示与测算不会出现两套数字。
 *
 * 口径：
 * · 重量档已按 1 oz = 28.35 g、1 lb = 453.6 g 换算为克；
 * · 旺季（约 10–12 月）约 +$0.32/件、另有 3.5% 燃油附加费 —— **本表不含**这两项，
 *   由调用方按需叠加；
 * · 标准件表的「售价档」列（<$10 / $10–50 / >$50）按**成交价**判列：
 *   方案 A 用 售价×折扣，方案 B 用 ASP（见 lossCalc 的 bandOfPrice 调用）；
 * · 大件类按重量分段计续重（首 453.6 g 后每 453.6 g 加收，超大件超重段另有起步价）。
 */

/** 重量档换算基准（表内数字由此而来，仅供展示口径说明） */
export const OZ_TO_G = 28.35
export const LB_TO_G = 453.6

/** FBA 尺寸分段：标准件两档 + 大件三档（大件细分无法从重量可靠推断，做成可选项） */
export type FbaTier = 'smallStd' | 'largeStd' | 'oversizeSmall' | 'oversizeLarge' | 'oversizeXL'
/** 标准件表的价格列：按成交价 <$10 / $10–50 / >$50 */
export type FbaBand = 'low' | 'mid' | 'high'

/** 分段短文案（表格列/Excel 导出展示用；带重量说明的下拉长文案见 FBA_TIER_OPTIONS） */
export const FBA_TIER_LABEL: Record<FbaTier, string> = {
  smallStd: '小标准件',
  largeStd: '大标准件',
  oversizeSmall: '小号大件',
  oversizeLarge: '大号大件',
  oversizeXL: '超大件',
}

/** 分段下拉选项（lossCalc 查表入参用） */
export const FBA_TIER_OPTIONS: { value: FbaTier, title: string }[] = [
  { value: 'smallStd', title: '小标准件（≤ 453.6 g）' },
  { value: 'largeStd', title: '大标准件（≤ 9071.8 g）' },
  { value: 'oversizeSmall', title: '小号大件' },
  { value: 'oversizeLarge', title: '大号大件' },
  { value: 'oversizeXL', title: '超大件' },
]

/** 按重量 + 尺寸上限推断默认分段：超出大标准件上限的归「小号大件」（大件细分请手选） */
export function inferTier (weightG: number): FbaTier {
  if (weightG <= 0) {
    return 'smallStd'
  }
  if (weightG <= 453.6) {
    return 'smallStd'
  }
  if (weightG <= 9071.8) {
    return 'largeStd'
  }
  return 'oversizeSmall'
}

/** 按成交价判标准件价格列：<$10 → low；$10–50 → mid；>$50 → high */
export function bandOfPrice (priceUsd: number): FbaBand {
  if (priceUsd < 10) {
    return 'low'
  }
  if (priceUsd <= 50) {
    return 'mid'
  }
  return 'high'
}

/* ------------------------------------------------------------------ */
/* 展示用费率表（feeSettings.vue 直接渲染；数值与查表逻辑共用同一份） */
/* ------------------------------------------------------------------ */

export interface StdFeeRow {
  /** 展示用重量档文案（克） */
  label: string
  /** 该档上限（克），用于查表匹配 */
  max: number
  low: number
  mid: number
  high: number
}

/** 小标准件（≤ 38.1 × 30.5 × 1.9 cm，≤ 453.6 g，非服装） */
export const SMALL_STD_ROWS: StdFeeRow[] = [
  { label: '≤ 56.7', max: 56.7, low: 2.43, mid: 3.32, high: 3.58 },
  { label: '56.7 – 113.4', max: 113.4, low: 2.49, mid: 3.42, high: 3.68 },
  { label: '113.4 – 170.1', max: 170.1, low: 2.56, mid: 3.45, high: 3.71 },
  { label: '170.1 – 226.8', max: 226.8, low: 2.66, mid: 3.54, high: 3.8 },
  { label: '226.8 – 283.5', max: 283.5, low: 2.77, mid: 3.68, high: 3.94 },
  { label: '283.5 – 340.2', max: 340.2, low: 2.82, mid: 3.78, high: 4.04 },
  { label: '340.2 – 396.9', max: 396.9, low: 2.92, mid: 3.91, high: 4.17 },
  { label: '396.9 – 453.6', max: 453.6, low: 2.95, mid: 3.96, high: 4.22 },
]

/** 大标准件（计费重量上限 9071.8 g = 20 lb） */
export const LARGE_STD_ROWS: StdFeeRow[] = [
  { label: '≤ 113.4', max: 113.4, low: 2.91, mid: 3.73, high: 3.99 },
  { label: '113.4 – 226.8', max: 226.8, low: 3.13, mid: 3.95, high: 4.21 },
  { label: '226.8 – 340.2', max: 340.2, low: 3.38, mid: 4.2, high: 4.46 },
  { label: '340.2 – 453.6', max: 453.6, low: 3.78, mid: 4.6, high: 4.86 },
  { label: '453.6 – 567.0', max: 567, low: 4.22, mid: 5.04, high: 5.3 },
  { label: '567.0 – 680.4', max: 680.4, low: 4.6, mid: 5.42, high: 5.68 },
  { label: '680.4 – 793.8', max: 793.8, low: 4.75, mid: 5.57, high: 5.83 },
  { label: '793.8 – 907.2', max: 907.2, low: 5, mid: 5.82, high: 6.08 },
  { label: '907.2 – 1020.6', max: 1020.6, low: 5.1, mid: 5.92, high: 6.18 },
  { label: '1020.6 – 1134.0', max: 1134, low: 5.28, mid: 6.1, high: 6.36 },
  { label: '1134.0 – 1247.4', max: 1247.4, low: 5.44, mid: 6.26, high: 6.52 },
  { label: '1247.4 – 1360.8', max: 1360.8, low: 5.85, mid: 6.67, high: 6.93 },
  { label: '1360.8 – 9071.8（3 – 20 lb）', max: 9071.8, low: 6.15, mid: 6.97, high: 7.23 },
]

/** 大标准件超上限的续重价：每 113.4 g（4 oz）加 $0.08（表尾注，暂不参与查表） */
export const LARGE_STD_PER_UNIT_EXTRA = { stepG: 113.4, stepFee: 0.08 }

export interface OversizeRow {
  /** 展示用档位名（小号大件 / 大号大件 / 超大件） */
  tier: string
  range: string
  low: string
  mid: string
  high: string
  extra: string
}

/** 大件 / 超大件展示行（与 feeSettings.vue 表三一致） */
export const OVERSIZE_ROWS: OversizeRow[] = [
  { tier: '小号大件', range: '0 – 22,679.6', low: '6.78', mid: '7.55', high: '7.55', extra: '首 453.6 g 后每 453.6 g +$0.38' },
  { tier: '大号大件', range: '0 – 22,679.6', low: '8.58', mid: '9.35', high: '9.35', extra: '同上' },
  { tier: '超大件', range: '0 – 22,679.6', low: '25.56', mid: '26.33', high: '26.33', extra: '同上' },
  { tier: '超大件', range: '22,679.6 – 31,751.5', low: '≈ 39.35', mid: '—', high: '—', extra: '每 453.6 g +$0.75' },
  { tier: '超大件', range: '31,751.5 – 68,038.9', low: '≈ 54.04', mid: '—', high: '—', extra: '每 453.6 g +$0.75' },
  { tier: '超大件', range: '> 68,038.9', low: '≈ 194 – 195', mid: '—', high: '—', extra: '每 453.6 g +$0.19' },
]

/* ------------------------------------------------------------------ */
/* 查表逻辑                                                            */
/* ------------------------------------------------------------------ */

/** 大件首档基价（0 – 22,679.6 g，续重每 453.6 g +$0.38） */
const OVERSIZE_FIRST_BAND: Record<'oversizeSmall' | 'oversizeLarge' | 'oversizeXL', { low: number, mid: number, high: number }> = {
  oversizeSmall: { low: 6.78, mid: 7.55, high: 7.55 },
  oversizeLarge: { low: 8.58, mid: 9.35, high: 9.35 },
  oversizeXL: { low: 25.56, mid: 26.33, high: 26.33 },
}

/** 超大件超重分段（> 22,679.6 g）：按重量选起步价，续重见 step 字段 */
const XL_HEAVY_BANDS = [
  { max: 31_751.5, base: 39.35, from: 22_679.6, step: 0.75 },
  { max: 68_038.9, base: 54.04, from: 31_751.5, step: 0.75 },
  { max: Number.POSITIVE_INFINITY, base: 194, from: 68_038.9, step: 0.19 },
]

export interface FbaFeeResult {
  /** 查表得到的单件配送费（USD，2 位小数） */
  fee: number
  /** 人类可读的查表路径（结果区 / 参数区展示来源用） */
  source: string
}

function round2 (n: number): number {
  return Math.round(n * 100) / 100
}

/** 向上取整续重步数：不满一步按一步计（亚马逊口径） */
function steps (weightG: number, fromG: number, stepG: number): number {
  return Math.max(0, Math.ceil((weightG - fromG) / stepG))
}

/**
 * 按分段 + 计费重量（克）+ 价格列查单件 FBA 配送费。
 *
 * 返回 null 的情形（调用方应提示用户补参，而不是默默给 0）：
 * · weightG ≤ 0：没有计费重量无从查表；
 * · 标准件分段但重量超上限（小标准件 > 453.6 g / 大标准件 > 9071.8 g）。
 * 大件分段重量 > 22,679.6 g 时自动落入超大件超重分段规则（source 中注明）。
 */
export function lookupFbaFee (opts: { tier: FbaTier, weightG: number, band: FbaBand }): FbaFeeResult | null {
  const { tier, weightG, band } = opts
  if (!(weightG > 0)) {
    return null
  }
  const w = Math.max(0, weightG)

  // —— 标准件：行匹配 → 价格列
  if (tier === 'smallStd' || tier === 'largeStd') {
    const rows = tier === 'smallStd' ? SMALL_STD_ROWS : LARGE_STD_ROWS
    const row = rows.find(r => w <= r.max)
    if (!row) {
      return null
    }
    const fee = row[band]
    const tierName = tier === 'smallStd' ? '小标准件' : '大标准件'
    const bandName = band === 'low' ? '<$10' : (band === 'mid' ? '$10–50' : '>$50')
    return { fee: round2(fee), source: `${tierName} · ${row.label} g · 售价档 ${bandName}` }
  }

  // —— 大件类
  const base = OVERSIZE_FIRST_BAND[tier][band]
  const tierName = tier === 'oversizeSmall' ? '小号大件' : (tier === 'oversizeLarge' ? '大号大件' : '超大件')

  if (w <= 22_679.6) {
    const fee = base + steps(w, 453.6, 453.6) * 0.38
    return { fee: round2(fee), source: `${tierName} · ≤ 22,679.6 g（含续重 +$0.38/453.6 g）` }
  }

  // 超出大件首档：一律按超大件超重分段（Amazon 超重即入超大件口径）
  const seg = XL_HEAVY_BANDS.find(s => w <= s.max)!
  const fee = seg.base + steps(w, seg.from, 453.6) * seg.step
  return {
    fee: round2(fee),
    source: `超大件 · ${seg.from.toLocaleString('en-US')} g 以上分段（≈$${seg.base} 起 + $${seg.step}/453.6 g）`,
  }
}

/* ------------------------------------------------------------------ */
/* 批量清货（Liquidation）处理费表（官方口径，USD）                      */
/* ------------------------------------------------------------------ */

/** 清算处理费两大类：标准尺寸 / 大号大件及超大件（含特殊处理） */
export type LiquidationClass = 'standard' | 'bulky'

/** 按尺寸分段映射清算费类别：标准件两档 → 标准尺寸；大件三档 → 大号大件/超大件 */
export function liquidationClassOf (tier: FbaTier): LiquidationClass {
  return tier === 'smallStd' || tier === 'largeStd' ? 'standard' : 'bulky'
}

export interface TieredFeeRow {
  /** 展示用重量档文案（磅） */
  label: string
  /** 该档上限（克），查表匹配用；末档为 Infinity */
  max: number
  /** 该档固定基价（USD） */
  base: number
  /** 超出首重后每磅续重（USD），0 表示该档无续重 */
  perLb: number
  /** 续重首重（克）：仅当重量超过它才按磅计续重 */
  from: number
}

/** 标准尺寸商品批量清货处理费：0.5/1/2 lb 内固定价；>2 lb 为 $0.40 + $0.20/磅（超出部分） */
export const LIQ_STD_ROWS: TieredFeeRow[] = [
  { label: '0 – 0.5 磅', max: 226.8, base: 0.25, perLb: 0, from: 0 },
  { label: '0.5 – 1.0 磅（不含 0.5）', max: 453.6, base: 0.3, perLb: 0, from: 0 },
  { label: '1.0 – 2.0 磅（不含 1.0）', max: 907.2, base: 0.35, perLb: 0, from: 0 },
  { label: '超过 2 磅', max: Number.POSITIVE_INFINITY, base: 0.4, perLb: 0.2, from: 907.2 },
]

/** 大号大件 / 超大件 / 特殊处理商品批量清货处理费：>10 lb 为 $1.90 + $0.20/磅（超出部分） */
export const LIQ_BULKY_ROWS: TieredFeeRow[] = [
  { label: '0 – 1.0 磅', max: 453.6, base: 0.6, perLb: 0, from: 0 },
  { label: '1 – 2.0 磅（不含 1）', max: 907.2, base: 0.7, perLb: 0, from: 0 },
  { label: '2.0 – 4.0 磅（不含 2.0）', max: 1814.4, base: 0.9, perLb: 0, from: 0 },
  { label: '4.0 – 10.0 磅（不含 4.0）', max: 4536, base: 1.45, perLb: 0, from: 0 },
  { label: '超过 10.0 磅', max: Number.POSITIVE_INFINITY, base: 1.9, perLb: 0.2, from: 4536 },
]

/**
 * 按档查费通用逻辑：标准件/大件选表 → 档位匹配 → 超重档按磅向上取整续重。
 * weightG ≤ 0 返回 null（调用方提示补参，不默默给 0）。
 */
function lookupTieredFee (opts: {
  tier: FbaTier
  weightG: number
  stdRows: TieredFeeRow[]
  bulkyRows: TieredFeeRow[]
  /** 查表路径前缀（来源展示用） */
  label: string
}): FbaFeeResult | null {
  const { tier, weightG, stdRows, bulkyRows, label } = opts
  if (!(weightG > 0)) {
    return null
  }
  const w = Math.max(0, weightG)
  const isStd = liquidationClassOf(tier) === 'standard'
  const rows = isStd ? stdRows : bulkyRows
  const row = rows.find(r => w <= r.max)
  if (!row) {
    return null
  }
  const extraLbs = row.perLb > 0 ? steps(w, row.from, LB_TO_G) : 0
  const fee = row.base + extraLbs * row.perLb
  return {
    fee: round2(fee),
    source: `${label} · ${isStd ? '标准尺寸' : '大号大件/超大件'} · ${row.label}`,
  }
}

/** 按分段 + 计费重量（克）查单件批量清货处理费（清算佣金之外的固定处理费） */
export function lookupLiquidationFee (opts: { tier: FbaTier, weightG: number }): FbaFeeResult | null {
  return lookupTieredFee({ ...opts, stdRows: LIQ_STD_ROWS, bulkyRows: LIQ_BULKY_ROWS, label: '批量清货' })
}

/* ------------------------------------------------------------------ */
/* 移除 / 弃置（Removal & Disposal）处理费表（官方口径，USD）             */
/* ------------------------------------------------------------------ */

/** 标准尺寸商品移除/弃置费：>2 lb 为 $2.89 + $1.06/磅（超出首重 2 磅部分） */
export const REMOVAL_STD_ROWS: TieredFeeRow[] = [
  { label: '0 – 0.5 磅', max: 226.8, base: 0.84, perLb: 0, from: 0 },
  { label: '0.5 – 1.0 磅（不含 0.5）', max: 453.6, base: 1.53, perLb: 0, from: 0 },
  { label: '1.0 – 2.0 磅（不含 1.0）', max: 907.2, base: 2.27, perLb: 0, from: 0 },
  { label: '超过 2 磅', max: Number.POSITIVE_INFINITY, base: 2.89, perLb: 1.06, from: 907.2 },
]

/** 大号大件 / 超大件 / 特殊处理商品移除/弃置费：>10 lb 为 $14.32 + $1.06/磅（超出首重 10 磅部分） */
export const REMOVAL_BULKY_ROWS: TieredFeeRow[] = [
  { label: '0 – 1.0 磅', max: 453.6, base: 3.12, perLb: 0, from: 0 },
  { label: '1 – 2.0 磅（不含 1）', max: 907.2, base: 4.3, perLb: 0, from: 0 },
  { label: '2.0 – 4.0 磅（不含 2.0）', max: 1814.4, base: 6.36, perLb: 0, from: 0 },
  { label: '4.0 – 10.0 磅（不含 4.0）', max: 4536, base: 10.04, perLb: 0, from: 0 },
  { label: '超过 10.0 磅', max: Number.POSITIVE_INFINITY, base: 14.32, perLb: 1.06, from: 4536 },
]

/** 按分段 + 计费重量（克）查单件移除/弃置处理费（损耗测算页方案 C 的参考口径） */
export function lookupRemovalFee (opts: { tier: FbaTier, weightG: number }): FbaFeeResult | null {
  return lookupTieredFee({ ...opts, stdRows: REMOVAL_STD_ROWS, bulkyRows: REMOVAL_BULKY_ROWS, label: '移除/弃置' })
}
