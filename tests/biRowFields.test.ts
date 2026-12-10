import { describe, expect, it } from 'vitest'
import { FACET_PLACEHOLDER_VALUES, filterFacetValues, isFacetPlaceholder } from '@/utils/biQuery'
import {
  BI_ROW_FIELDS,
  DERIVED_KEYS,
  deriveFlowFields,
  makeSyncKey,
  SYNC_KEY_FIELDS,
} from '@/utils/biRowFields'

describe('BI_ROW_FIELDS invariants (self-checks also run at import time)', () => {
  it('70 columns with the BI-measured type distribution (text 22 / number 48)', () => {
    expect(BI_ROW_FIELDS).toHaveLength(70)
    expect(BI_ROW_FIELDS.filter(f => f.type === 'text')).toHaveLength(22)
    expect(BI_ROW_FIELDS.filter(f => f.type === 'number')).toHaveLength(48)
  })

  it('Chinese keys and PB field names are both unique', () => {
    expect(new Set(BI_ROW_FIELDS.map(f => f.key)).size).toBe(70)
    expect(new Set(BI_ROW_FIELDS.map(f => f.field)).size).toBe(70)
  })
})

describe('makeSyncKey', () => {
  it('joins the five key columns with |, trimmed', () => {
    const row: Record<string, unknown> = {}
    for (const f of SYNC_KEY_FIELDS) {
      row[f] = ` ${f} `
    }
    expect(makeSyncKey(row)).toBe(SYNC_KEY_FIELDS.join('|'))
  })

  it('empty first segment (SKU) gives empty key: caller must skip the row', () => {
    expect(makeSyncKey({})).toBe('')
    expect(makeSyncKey({ SKU: '  ' })).toBe('')
  })
})

describe('deriveFlowFields', () => {
  it('gross margin = profit / refund * 100, rounded to 2 decimals', () => {
    expect(deriveFlowFields({ SKU3月前毛利润: 20, SKU3月前回款: 100 })[DERIVED_KEYS.grossMargin]).toBe(20)
    expect(deriveFlowFields({ SKU3月前毛利润: 1, SKU3月前回款: 3 })[DERIVED_KEYS.grossMargin]).toBe(33.33)
  })

  it('refund 0: zero profit gives margin 0; non-zero profit is incalculable (null)', () => {
    expect(deriveFlowFields({ SKU3月前毛利润: 0, SKU3月前回款: 0 })[DERIVED_KEYS.grossMargin]).toBe(0)
    expect(deriveFlowFields({ SKU3月前毛利润: 5, SKU3月前回款: 0 })[DERIVED_KEYS.grossMargin]).toBeNull()
  })

  it('missing / unparseable inputs give null (unknown is never treated as > 0)', () => {
    expect(deriveFlowFields({})[DERIVED_KEYS.grossMargin]).toBeNull()
    expect(deriveFlowFields({ SKU3月前毛利润: 'abc', SKU3月前回款: 10 })[DERIVED_KEYS.grossMargin]).toBeNull()
  })

  it('overseas amount IS the total stock amount (口径 2026-09, no unit-price math)', () => {
    expect(deriveFlowFields({ 总库存金额: '5,000' })[DERIVED_KEYS.overseasAmount]).toBe(5000)
    expect(deriveFlowFields({})[DERIVED_KEYS.overseasAmount]).toBeNull()
  })
})

describe('facet placeholder filtering (「待补充」不进筛选下拉)', () => {
  it('marks the exact placeholder values from real data (bi_rows 部门/团队/平台 各 21 行)', () => {
    expect(FACET_PLACEHOLDER_VALUES).toContain('待补充')
    expect(isFacetPlaceholder('待补充')).toBe(true)
    expect(isFacetPlaceholder('美2组')).toBe(false)
    expect(isFacetPlaceholder('亚马逊')).toBe(false)
    expect(isFacetPlaceholder('')).toBe(false)
  })

  it('filterFacetValues drops placeholders but keeps sorted real values', () => {
    expect(filterFacetValues(['亚马逊', '待补充', 'TK'])).toEqual(['亚马逊', 'TK'])
    expect(filterFacetValues([])).toEqual([])
    expect(filterFacetValues(['待补充'])).toEqual([])
  })

  it('placeholder match trims surrounding whitespace (Excel 脏值兜底)', () => {
    expect(isFacetPlaceholder(' 待补充 ')).toBe(true)
    expect(filterFacetValues(['待补充 ', '正常值'])).toEqual(['正常值'])
  })
})
