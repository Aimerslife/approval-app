/**
 * mockDiscardRows.ts —— 损耗分析页的虚拟数据（演示阶段，文档 §8 演进路径第一步）。
 *
 * 结构对齐 PB bi_rows 集合的字段子集（列名见 biRowFields.ts），
 * 将来接真实数据时只需把 `mockDiscardRows()` 换成 PB 查询 + 归一化，
 * 口径层（discardAnalytics.ts）与图表页零改动。
 *
 * 用**种子伪随机**（LCG）生成：每次刷新图表形态一致，便于对照与回归。
 * 生成器保证：库龄 5 档数量/金额之和 ≈ 总量（偏差 <2%），让一致性校验
 * 展示「PASS 但非零偏差」的真实形态。
 */

import type { DiscardRow, DisposalEvaluation } from './discardAnalytics'

/** 线性同余伪随机（确定性：同一种子同序列）。 */
function lcg (seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1_664_525 + 1_013_904_223) >>> 0
    return s / 4_294_967_296
  }
}

const CATEGORIES = ['照明灯具', '智能家居', '户外用品', '家居收纳', '小家电', '装饰摆设']
const GROUPS = ['美一组', '美二组', '美三组', '拓业一组']
const SHOPS = ['US-主力店', 'US-清仓店', 'UK店', 'DE店', 'CA店']
const WAREHOUSES = ['美西仓', '美东仓']
const PRODUCT_WORDS = [
  '太阳能庭院灯', 'LED吸顶灯', '智能台灯', '感应夜灯', '户外串灯',
  '折叠收纳箱', '真空压缩袋', '香薰机', '加湿器', '电风扇',
  '氛围投光灯', '橱柜感应灯', '营地灯', '驱虫灯', '装饰藤条灯',
]

/** 四类库存「角色」：库龄档位权重 + 销量区间，制造真实的风险分层。 */
const ROLES = [
  // 正常动销：库龄集中前两档，销量高
  { name: '正常', weights: [0.62, 0.25, 0.09, 0.03, 0.01], sales: [18, 60], evalP: 0.15 },
  // 缓慢老化：中档集中
  { name: '老化', weights: [0.2, 0.3, 0.28, 0.15, 0.07], sales: [4, 14], evalP: 0.7 },
  // 呆滞：深档集中、销量极低
  { name: '呆滞', weights: [0.05, 0.12, 0.2, 0.26, 0.37], sales: [0, 4], evalP: 0.95 },
  // 完全死库存：几乎全在 1 年以上、零销量
  { name: '死库存', weights: [0.01, 0.03, 0.08, 0.2, 0.68], sales: [0, 0.8], evalP: 1 },
] as const

/** 生成 mock 库存明细（约 130 行）。 */
export function mockDiscardRows (seed = 20_261_126): DiscardRow[] {
  const rand = lcg(seed)
  const pick = <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)]!
  const between = (a: number, b: number) => a + rand() * (b - a)
  const rows: DiscardRow[] = []

  for (let i = 0; i < 130; i++) {
    const role = ROLES[Math.min(3, Math.floor(rand() * 4 * rand() + rand() * 2.2))] ?? ROLES[0]
    const unitPrice = Math.round(between(9, 90) * 10) / 10

    // 档位数量：先按角色权重分摊总量，再各自 ±15% 抖动（制造档位偏差）
    const baseQty = Math.round(between(120, 2600))
    const qtyBuckets = role.weights.map(w => {
      const jitter = 1 + (rand() - 0.5) * 0.3
      return Math.max(0, Math.round(baseQty * w * jitter))
    })
    const qtySum = qtyBuckets.reduce((s, v) => s + v, 0) || 1

    // 档位金额 = 档位数量 × 单价 × 档位溢价系数（老货清货价略低）
    const premium = [1.02, 1, 0.96, 0.9, 0.82]
    const amountBuckets = qtyBuckets.map((q, idx) => Math.round(q * unitPrice * premium[idx]!))
    const amountSum = amountBuckets.reduce((s, v) => s + v, 0)

    const isEval = rand() < role.evalP
    // 总量 = 档位之和 + 小幅账实偏差（<1.5%），金额同理 —— 一致性校验展示用
    const qtyTotal = Math.round(qtySum * (1 + (rand() - 0.5) * 0.03))
    const amountTotal = Math.round(amountSum * (1 + (rand() - 0.5) * 0.03))

    // 月均销量：按角色区间取值；呆滞角色 30% 概率直接 0（无销量档）
    const sales = Math.max(0, Math.round(between(role.sales[0], role.sales[1] + 1)))
    const avgSales = role.name === '呆滞' && rand() < 0.3 ? 0 : sales

    // 回款 m1≥m2≥m3 递减（恶化趋势），20% 概率回升样本
    const trend = avgSales > 0 ? between(0.4, 1.2) : 0
    const m1 = Math.round(unitPrice * sales * trend)
    const m2 = Math.round(m1 * between(0.7, 1.05))
    const declining = rand() < 0.8
    const m3 = declining ? Math.round(m2 * between(0.45, 0.9)) : Math.round(m2 * between(0.9, 1.25))

    rows.push({
      sku: `SKU-${String(i + 1).padStart(4, '0')}`,
      spu: `SPU-${1000 + Math.floor(i / 3)}`,
      product_name: `${pick(PRODUCT_WORDS)} ${pick(['Pro', 'Lite', 'Plus', 'Mini', 'Max'])}`,
      category1: pick(CATEGORIES),
      group_name: pick(GROUPS),
      shop: pick(SHOPS),
      warehouse: pick(WAREHOUSES),
      is_dead: isEval ? '待评估' : '无需评估',
      sku_sales_avg_12m: avgSales,
      qty_total: qtyTotal,
      amount_total: amountTotal,
      qty_age_0_90: qtyBuckets[0]!,
      qty_age_91_180: qtyBuckets[1]!,
      qty_age_181_270: qtyBuckets[2]!,
      qty_age_271_365: qtyBuckets[3]!,
      qty_age_365_plus: qtyBuckets[4]!,
      amount_age_0_90: amountBuckets[0]!,
      amount_age_91_180: amountBuckets[1]!,
      amount_age_181_270: amountBuckets[2]!,
      amount_age_271_365: amountBuckets[3]!,
      amount_age_365_plus: amountBuckets[4]!,
      sku_refund_m1: m1,
      sku_refund_m2: m2,
      sku_refund_m3: m3,
    })
  }
  return rows
}

/** 处置结论池（与真实 approval_chain 的结论标签一致）。 */
const RESULT_LABELS = ['保留', '弃置', '回收', '待定'] as const

/** 从待评估行中抽 ~45 条生成 mock 处置决策（漏斗演示）。 */
export function mockDisposalEvaluations (rows: DiscardRow[], seed = 777): DisposalEvaluation[] {
  const rand = lcg(seed)
  const evalRows = rows.filter(r => r.is_dead === '待评估')
  const evals: DisposalEvaluation[] = []
  const used = new Set<string>()

  for (let n = 0; n < 45 && used.size < evalRows.length; n++) {
    const r = evalRows[Math.floor(rand() * evalRows.length)]!
    if (used.has(r.sku)) {
      continue
    }
    used.add(r.sku)
    // 结论权重：保留 40% / 弃置 25% / 回收 20% / 待定 15%
    const roll = rand()
    const label = roll < 0.4 ? RESULT_LABELS[0] : roll < 0.65 ? RESULT_LABELS[1] : roll < 0.85 ? RESULT_LABELS[2] : RESULT_LABELS[3]
    const day = Math.max(1, Math.floor(rand() * 26))
    evals.push({
      orderNo: `MOCK-${String(1_790_000_000_000 + n * 86_400_000)}`,
      sku: r.sku,
      qty: Math.round(r.qty_total * between2(rand, 0.3, 1)),
      resultLabel: label,
      decidedAt: `2026-11-${String(day).padStart(2, '0')}`,
    })
  }
  return evals
}

function between2 (rand: () => number, a: number, b: number) {
  return a + rand() * (b - a)
}
