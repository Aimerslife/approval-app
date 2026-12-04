import { describe, expect, it } from 'vitest'
import {
  ensureRejectLoopBack,
  flowContextOfOrder,
  optionContextOf,
  receiverTeamOf,
  REJECT_BACK_NAME,
  toFlowContext,
} from '@/utils/approvalFlow'

describe('toFlowContext', () => {
  it('null / undefined gives an empty context', () => {
    expect(toFlowContext(null)).toEqual({})
    expect(toFlowContext(undefined)).toEqual({})
  })

  it('strips meta keys (record metadata / relation expansion)', () => {
    const out = toFlowContext({
      id: 'rec1',
      sync_key: 'k',
      component_id: 'c',
      fetched_at: 'f',
      created: 'c',
      updated: 'u',
      collectionId: 'col',
      collectionName: 'name',
      key: 'k',
      expand: { anything: 1 },
      amount: 100,
    })
    expect(out.amount).toBe(100)
    // every meta key is gone
    for (const k of ['id', 'sync_key', 'component_id', 'fetched_at', 'created', 'updated', 'collectionId', 'collectionName', 'key', 'expand']) {
      expect(k in out).toBe(false)
    }
    // derived keys are always merged (null when inputs are missing)
    expect(out['毛利率(SKU3月前)']).toBeNull()
    expect(out['海外仓库存金额']).toBeNull()
  })

  it('flattens the data object and restores thousands-separated numbers', () => {
    const out = toFlowContext({ data: { amount: '1,234', name: 'x' }, keep: 'y' })
    expect(out.amount).toBe(1234)
    expect(out.name).toBe('x')
    expect(out.keep).toBe('y')
  })

  it('merges derived fields (gross margin / overseas amount)', () => {
    const out = toFlowContext({ data: { 'SKU3月前毛利润': '20', 'SKU3月前回款': '100', '总库存金额': 500 } })
    expect(out['毛利率(SKU3月前)']).toBe(20)
    expect(out['海外仓库存金额']).toBe(500)
  })

  it('missing inputs make derived margin null (never 0)', () => {
    const out = toFlowContext({ data: { 'SKU3月前毛利润': '20' } })
    expect(out['毛利率(SKU3月前)']).toBeNull()
  })
})

describe('flowContextOfOrder', () => {
  it('prefers the snapshot taken at order creation', () => {
    const order = { chain: { context: { a: 1 } }, expand: { relation: { data: { b: 2 } } } }
    expect(flowContextOfOrder(order)).toEqual({ a: 1 })
  })

  it('old orders without a snapshot fall back to the live relation (derived keys always present)', () => {
    expect(flowContextOfOrder({ expand: { relation: { data: { b: '2' } } } })).toEqual({
      b: '2',
      '毛利率(SKU3月前)': null,
      '海外仓库存金额': null,
    })
    expect(flowContextOfOrder(null)).toEqual({})
  })
})

describe('optionContextOf', () => {
  const chain = [
    [{ type: 'manager', result: 'approve' }],
    [{ type: 'manager', result: 'reject' }],
  ]

  it('result = the last handled result BEFORE this step', () => {
    expect(optionContextOf(null, chain as never, 1).result).toBe('approve')
  })

  it('first step has no previous result: no result key at all', () => {
    const ctx = optionContextOf(null, chain as never, 0)
    expect('result' in ctx).toBe(false)
  })

  it('without a chain there is no result key either', () => {
    expect('result' in optionContextOf(null, null, 3)).toBe(false)
  })
})

describe('receiverTeamOf', () => {
  it('no team keys in the snapshot gives an empty string', () => {
    expect(receiverTeamOf(null)).toBe('')
    expect(receiverTeamOf({ chain: { context: { amount: 1 } } })).toBe('')
  })

  it('a team not registered in the people table degrades to empty (not a wrong dept)', () => {
    expect(receiverTeamOf({ chain: { context: { '团队': '不存在的团队' } } })).toBe('')
  })

  it('legacy orders use the old column name (组别); new ones use 团队', () => {
    // both keys resolve through the same dept lookup; unknown teams stay empty
    expect(receiverTeamOf({ chain: { context: { '组别': '不存在组' } } })).toBe('')
    expect(receiverTeamOf({ chain: { context: { '团队': 'TK' } } })).toBe('市场部')
  })
})

describe('ensureRejectLoopBack', () => {
  it('empty flow stays empty; the exported back-branch name is stable', () => {
    expect(ensureRejectLoopBack([])).toEqual([])
    expect(REJECT_BACK_NAME).toBe('回退上一级')
  })
})
