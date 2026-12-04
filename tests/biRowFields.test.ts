import { describe, expect, it } from 'vitest'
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
    for (const f of SYNC_KEY_FIELDS) row[f] = ` ${f} `
    expect(makeSyncKey(row)).toBe(SYNC_KEY_FIELDS.join('|'))
  })

  it('empty first segment (SKU) gives empty key: caller must skip the row', () => {
    expect(makeSyncKey({})).toBe('')
    expect(makeSyncKey({ SKU: '  ' })).toBe('')
  })
})

describe('deriveFlowFields', () => {
  it('gross margin = profit / refund * 100, rounded to 2 decimals', () => {
    expect(deriveFlowFields({ 'SKU3月前毛利润': 20, 'SKU3月前回款': 100 })[DERIVED_KEYS.grossMargin]).toBe(20)
    expect(deriveFlowFields({ 'SKU3月前毛利润': 1, 'SKU3月前回款': 3 })[DERIVED_KEYS.grossMargin]).toBe(33.33)
  })

  it('refund 0: zero profit gives margin 0; non-zero profit is incalculable (null)', () => {
    expect(deriveFlowFields({ 'SKU3月前毛利润': 0, 'SKU3月前回款': 0 })[DERIVED_KEYS.grossMargin]).toBe(0)
    expect(deriveFlowFields({ 'SKU3月前毛利润': 5, 'SKU3月前回款': 0 })[DERIVED_KEYS.grossMargin]).toBeNull()
  })

  it('missing / unparseable inputs give null (unknown is never treated as > 0)', () => {
    expect(deriveFlowFields({})[DERIVED_KEYS.grossMargin]).toBeNull()
    expect(deriveFlowFields({ 'SKU3月前毛利润': 'abc', 'SKU3月前回款': 10 })[DERIVED_KEYS.grossMargin]).toBeNull()
  })

  it('overseas amount IS the total stock amount (口径 2026-09, no unit-price math)', () => {
    expect(deriveFlowFields({ '总库存金额': '5,000' })[DERIVED_KEYS.overseasAmount]).toBe(5000)
    expect(deriveFlowFields({})[DERIVED_KEYS.overseasAmount]).toBeNull()
  })
})
