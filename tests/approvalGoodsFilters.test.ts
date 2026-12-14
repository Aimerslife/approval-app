import { describe, expect, it } from 'vitest'
import {
  applyApprovalFilters,
  createApprovalFilters,
  type FilterableRow,
  filterOptions,
  filterValueOf,
  GOODS_FILTER_PREFIX,
  goodsFieldOf,
  goodsFilterDefs,
} from '@/utils/approvalFilters'

/** 测试行：基础维度齐全，产品快照按用例给 */
function row (overrides: Partial<FilterableRow> = {}): FilterableRow {
  return {
    order_no: 'A-001',
    status: 1,
    statusText: '审批中',
    sku: 'SKU-1',
    主MODEL: 'M1',
    部门: '开发部',
    approver: '张三',
    created: '2026-12-01 10:00:00.000Z',
    平台: 'amazon',
    goods: {},
    ...overrides,
  }
}

describe('goods 筛选键', () => {
  it('goodsFieldOf 解析前缀键；非产品键返回 undefined', () => {
    expect(goodsFieldOf(`${GOODS_FILTER_PREFIX}销售状态`)).toBe('销售状态')
    expect(goodsFieldOf('statusText')).toBeUndefined()
    expect(goodsFieldOf('goods.')).toBe('')
  })

  it('goodsFilterDefs 从产品字段清单派生，排除图片列，key 带 goods. 前缀', () => {
    const defs = goodsFilterDefs()
    expect(defs.length).toBeGreaterThan(60)
    expect(defs.every(d => d.key.startsWith(GOODS_FILTER_PREFIX))).toBe(true)
    expect(defs.some(d => d.label === '产品图片')).toBe(false)
    expect(defs.find(d => d.label === 'SKU')).toBeTruthy()
  })

  it('filterValueOf 从行上的 goods 快照取值', () => {
    const r = row({ goods: { 销售状态: '在售', 数量: 12 } })
    expect(filterValueOf(r, `${GOODS_FILTER_PREFIX}销售状态`)).toBe('在售')
    // 数字也转文本（下拉选项是字符串集合）
    expect(filterValueOf(r, `${GOODS_FILTER_PREFIX}数量`)).toBe('12')
    // 没关联产品（goods 缺）/ 没值的字段 → ''（filterOptions 会排除）
    expect(filterValueOf(row({ goods: {} }), `${GOODS_FILTER_PREFIX}销售状态`)).toBe('')
    expect(filterValueOf(row({ goods: { 销售状态: null } }), `${GOODS_FILTER_PREFIX}销售状态`)).toBe('')
  })

  it('filterOptions 只收非空值，按拼音序', () => {
    const rows = [
      row({ goods: { 销售状态: '在售' } }),
      row({ goods: { 销售状态: '呆滞' } }),
      row({ goods: {} }), // 没值不进选项
      row({ goods: { 销售状态: '—' } }), // 缺失口径不进选项
    ]
    expect(filterOptions(rows, `${GOODS_FILTER_PREFIX}销售状态`)).toEqual(['在售', '呆滞'].toSorted((a, b) => a.localeCompare(b, 'zh-Hans-CN')))
  })

  it('applyApprovalFilters 按 goods.<字段> 精确匹配，未选时全通过', () => {
    const rows = [
      row({ order_no: 'A', goods: { 销售状态: '在售' } }),
      row({ order_no: 'B', goods: { 销售状态: '呆滞' } }),
      row({ order_no: 'C', goods: {} }),
    ]
    const f = createApprovalFilters()
    expect(applyApprovalFilters(rows, f)).toHaveLength(3)
    f.selects[`${GOODS_FILTER_PREFIX}销售状态`] = '呆滞'
    expect(applyApprovalFilters(rows, f).map(r => r.order_no)).toEqual(['B'])
  })
})
