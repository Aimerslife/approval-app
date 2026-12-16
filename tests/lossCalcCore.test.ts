import type { LossCalcParams, LossCalcSnapshot } from '@/utils/lossCalcCore'
import { describe, expect, it } from 'vitest'
import {
  buildLiveLossCalcSnapshot,
  discountTextOf,
  lcUsd,
  LOSS_CALC_DEFAULTS,
  lossCalcHasResult,
  numOf,
  pickBestPlan,
  planFeeDetails,
  round2,
  sellPlanLabel,
  strOf,
} from '@/utils/lossCalcCore'

/** 一组费表可查的基础参数：售价 20 / 5 折成交 $10（mid 档）/ 小标准件 100 g */
function baseParams (over: Partial<LossCalcParams> = {}): LossCalcParams {
  return {
    price: 20,
    discount: 0.5,
    commission: 15,
    costUnit: 2,
    headFreight: 2,
    billWeightG: 100,
    fbaTier: 'smallStd',
    recoverRate: 8,
    fxRate: 7.2,
    aspPrice: 8,
    ...over,
  }
}

describe('lossCalcCore 数值工具', () => {
  it('numOf 剥千分位逗号，非法输入一律 0', () => {
    expect(numOf('1,234.5')).toBe(1234.5)
    expect(numOf(42)).toBe(42)
    expect(numOf('abc')).toBe(0)
    expect(numOf(null)).toBe(0)
    expect(numOf(Number.NaN)).toBe(0)
    expect(numOf(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('strOf 去首尾空格；null/undefined 给空串', () => {
    expect(strOf('  SKU-1  ')).toBe('SKU-1')
    expect(strOf(123)).toBe('123')
    expect(strOf(null)).toBe('')
  })

  it('round2 两位小数；lcUsd 正数带 +、null 给 —', () => {
    expect(round2(1.005)).toBe(1) // 浮点下 1.005*100 ≈ 100.49999 → 1
    expect(round2(6.18 * 100)).toBe(618)
    expect(lcUsd(null)).toBe('—')
    expect(lcUsd(0)).toBe('$0')
    expect(lcUsd(6.179)).toBe('+$6.18')
    expect(lcUsd(-4.84)).toBe('$-4.84')
  })

  it('折扣文案（小数折率都可表达，整数不带 .0）', () => {
    expect(discountTextOf(0.5)).toBe('5折')
    expect(discountTextOf(0.8)).toBe('8折')
    expect(discountTextOf(0.55)).toBe('5.5折')
    expect(discountTextOf(0.65)).toBe('6.5折')
    expect(sellPlanLabel(0.8)).toBe('方案 A · 8折售卖')
    expect(sellPlanLabel(0.5)).toBe('方案 A · 5折售卖')
  })
})

describe('planFeeDetails 三方案公式单源', () => {
  it('方案 A：成交价×折扣×(1−佣金) − FBA费 − (成本+头程)', () => {
    const [sell, liquid, dispose] = planFeeDetails(baseParams())
    // 5 折成交 $10 → mid 档（$10–50）→ 小标准件 ≤113.4g = 3.42
    expect(sell.ready).toBe(true)
    expect(sell.unit).toBeCloseTo(10 * 0.85 - 3.42 - 4, 6)
    expect(sell.items.find(i => i.label === '成交价')?.value).toBe(10)
    expect(sell.items.find(i => i.label === 'FBA配送费')?.value).toBe(-3.42)
    // 方案 B：ASP 8 × 8% = 0.64 回款，佣金 15%，清货费 ≤226.8g = 0.25
    expect(liquid.unit).toBeCloseTo(0.64 * 0.85 - 0.25 - 4, 6)
    // 方案 C：−(成本+头程+弃置费 0.84)
    expect(dispose.unit).toBeCloseTo(-(4 + 0.84), 6)
    expect(dispose.ready).toBe(true)
  })

  it('计费重量缺失（≤0）时费表查不出，三方案全部 ready=false', () => {
    const details = planFeeDetails(baseParams({ billWeightG: 0 }))
    expect(details.map(d => d.ready)).toEqual([false, false, false])
    expect(details[0]!.items.find(i => i.label === 'FBA配送费')?.value).toBeNull()
  })

  it('ASP 未填按 0 回款计（不回落售价）', () => {
    const liquid = planFeeDetails(baseParams({ aspPrice: null }))[1]!
    expect(liquid.unit).toBeCloseTo(0 - 0 - 0.25 - 4, 6)
  })

  it('planUnitPnls 与 planFeeDetails 同源（key/unit/ready 一致）', () => {
    const details = planFeeDetails(baseParams())
    const units = planFeeDetails(baseParams())
    expect(units.map(u => ({ key: u.key, unit: u.unit, ready: u.ready })))
      .toEqual(details.map(d => ({ key: d.key, unit: d.unit, ready: d.ready })))
  })
})

describe('方案 A 单档折扣（默认 5 折，可手改）', () => {
  it('折扣率直接决定成交价与单件损益（5.5 折）', () => {
    const [sell] = planFeeDetails(baseParams({ discount: 0.55 }))
    // 5.5 折成交 $11 → mid 档
    expect(sell!.items.find(i => i.label === '成交价')?.value).toBe(11)
    expect(sell!.unit).toBeCloseTo(11 * 0.85 - 3.42 - 4, 6)
  })

  it('传到 8 折也只按这一档算（不再自动两档取优）', () => {
    const [sell] = planFeeDetails(baseParams({ discount: 0.8 }))
    expect(sell!.items.find(i => i.label === '成交价')?.value).toBe(16)
    expect(sell!.unit).toBeCloseTo(16 * 0.85 - 3.42 - 4, 6)
  })

  it('成交价跨价格列时 FBA 配送费按该档重新查表', () => {
    // 售价 70：5 折成交 $35 → mid(-3.42)；8 折成交 $56 → high(-3.68)
    const mid = planFeeDetails(baseParams({ price: 70, discount: 0.5 }))[0]!
    const high = planFeeDetails(baseParams({ price: 70, discount: 0.8 }))[0]!
    expect(mid.items.find(i => i.label === 'FBA配送费')?.value).toBe(-3.42)
    expect(high.items.find(i => i.label === 'FBA配送费')?.value).toBe(-3.68)
  })
})

describe('pickBestPlan 角点解', () => {
  const rows = [
    { key: 'sell' as const, label: 'A', unit: 2, ready: true },
    { key: 'liquid' as const, label: 'B', unit: 1, ready: true },
    { key: 'dispose' as const, label: 'C', unit: -3, ready: true },
  ]

  it('无库存 / 无售价 / 全未就绪 → 无法求解', () => {
    expect(pickBestPlan(rows, 0, 20)).toBeNull()
    expect(pickBestPlan(rows, 100, 0)).toBeNull()
    expect(pickBestPlan(rows.map(r => ({ ...r, ready: false })), 100, 20)).toBeNull()
  })

  it('最优 = 单件损益最高的方案 × 总量；未就绪不参与', () => {
    const best = pickBestPlan(rows, 50, 20)!
    expect(best.winner.key).toBe('sell')
    expect(best.unit).toBe(2)
    expect(best.total).toBe(100)
  })

  it('±0.5 分容差内并列（tied 含全部等价方案）', () => {
    const withTie = [
      { key: 'sell' as const, label: 'A', unit: 2.001, ready: true },
      { key: 'liquid' as const, label: 'B', unit: 2, ready: true },
      { key: 'dispose' as const, label: 'C', unit: 1, ready: true },
    ]
    const best = pickBestPlan(withTie, 10, 20)!
    expect(best.tied).toHaveLength(2)
    expect(best.winner.key).toBe('sell') // 2.001 更高，排序后居首
  })
})

describe('buildLiveLossCalcSnapshot 实时快照', () => {
  const row = {
    'SKU': 'SKU-1',
    '产品名称': '测试品',
    '售价': 20,
    '单品毛重(g)': 100,
    '总库存金额': '7,200',
    '总库存数量': '100',
  }

  it('推算成本 = 总金额 ÷ 数量 ÷ 汇率；方案 A 默认 5 折并承接全部库存', () => {
    const snap = buildLiveLossCalcSnapshot(row, [])
    expect(snap.sku).toBe('SKU-1')
    expect(snap.totalQty).toBe(100)
    expect(snap.params.costUnit).toBe(10) // 7200 / 100 / 7.2
    // 默认 5 折：成交 $10，unit = 10×0.85 − 3.42 − (10+2) = −6.92
    expect(snap.params.sellDiscount).toBe(0.5)
    expect(snap.best?.label).toBe(sellPlanLabel(0.5))
    const sellPlan = snap.plans.find(p => p.key === 'sell')!
    expect(sellPlan.qty).toBe(100)
    expect(sellPlan.unit).toBeCloseTo(-6.92, 6)
    expect(snap.totalPnl).toBeCloseTo(-692, 2)
  })

  it('多行库存求和（stockRows 优先于行本身）', () => {
    const stock = [
      { 总库存数量: '40', 总库存金额: '2,880' },
      { 总库存数量: '60', 总库存金额: '4,320' },
    ]
    const snap = buildLiveLossCalcSnapshot(row, stock)
    expect(snap.totalQty).toBe(100)
    expect(snap.params.costUnit).toBe(10)
  })

  it('售价 ≤ 0 无法求解：回落「全部售卖」分布，best=null', () => {
    const snap = buildLiveLossCalcSnapshot({ ...row, 售价: 0 }, [])
    expect(snap.best).toBeNull()
    const sellPlan = snap.plans.find(p => p.key === 'sell')!
    expect(sellPlan.qty).toBe(100)
    expect(sellPlan.unit).not.toBeNull()
    const liquidPlan = snap.plans.find(p => p.key === 'liquid')!
    expect(liquidPlan.qty).toBe(0)
  })

  it('汇率 / 库存不健全时成本按 0（避免 Infinity）', () => {
    const snap = buildLiveLossCalcSnapshot(row, [], { fxRate: 0 })
    expect(snap.params.costUnit).toBe(0)
  })

  it('opts 覆盖默认参数（ASP / 汇率 / 基础折扣档进快照 params）', () => {
    const snap = buildLiveLossCalcSnapshot(row, [], { aspPrice: 9, fxRate: 7, discount: 0.5, at: '2026-12-09T00:00:00Z' })
    expect(snap.at).toBe('2026-12-09T00:00:00Z')
    expect(snap.params.aspPrice).toBe(9)
    expect(snap.params.fxRate).toBe(7)
    expect(snap.params.discount).toBe(0.5)
  })

  it('opts.discount 直接决定方案 A 折扣档（不再自动两档取优）', () => {
    const snap = buildLiveLossCalcSnapshot(row, [], { discount: 0.8 })
    expect(snap.params.discount).toBe(0.8)
    expect(snap.params.sellDiscount).toBe(0.8)
    expect(snap.best?.label).toBe(sellPlanLabel(0.8))
    const sellPlan = snap.plans.find(p => p.key === 'sell')!
    // 8 折成交 $16：unit = 16×0.85 − 3.42 − (10+2) = −1.82
    expect(sellPlan.unit).toBeCloseTo(-1.82, 6)
  })

  it('默认参数与 LOSS_CALC_DEFAULTS 同口径', () => {
    const snap = buildLiveLossCalcSnapshot(row, [])
    expect(snap.params.commission).toBe(LOSS_CALC_DEFAULTS.commission)
    expect(snap.params.recoverRate).toBe(LOSS_CALC_DEFAULTS.recoverRate)
    expect(snap.params.headFreight).toBe(LOSS_CALC_DEFAULTS.headFreight)
    expect(snap.version).toBe(1)
  })
})

describe('lossCalcHasResult 审批界面展示判据（费表缺失不展示）', () => {
  const row = {
    'SKU': 'SKU-1',
    '产品名称': '测试品',
    '售价': 20,
    '单品毛重(g)': 100,
    '总库存金额': '7,200',
    '总库存数量': '100',
  }

  it('费表就绪（best 非空）→ 展示', () => {
    expect(lossCalcHasResult(buildLiveLossCalcSnapshot(row, []))).toBe(true)
  })

  it('费表缺失（best=null）→ 不展示', () => {
    // 计费重量缺失：三档费表全查不出，快照里只有「— / 费表缺失」占位
    expect(lossCalcHasResult(buildLiveLossCalcSnapshot({ ...row, '单品毛重(g)': 0 }, []))).toBe(false)
    // 售价缺失：无法求解，同样不展示
    expect(lossCalcHasResult(buildLiveLossCalcSnapshot({ ...row, 售价: 0 }, []))).toBe(false)
  })

  it('没有快照 / 残缺快照（从未回写的历史单）→ 不展示', () => {
    expect(lossCalcHasResult(null)).toBe(false)
    expect(lossCalcHasResult(undefined)).toBe(false)
    const broken = {
      version: 1,
      at: '',
      sku: '',
      name: '',
      totalQty: 0,
      totalPnl: 0,
      plans: [],
    } as unknown as LossCalcSnapshot
    expect(lossCalcHasResult(broken)).toBe(false)
  })
})
