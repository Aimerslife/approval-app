import type { ApprovalBranch, BranchCondition, ConditionExpr } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import {
  branchConditions,
  evalConditionExpr,
  firstResultValueOf,
  isConditionGroup,
  isDefaultBranch,
  isResultCondition,
  matchBranch,
  normalizeOptionGroups,
  normalizeOptionTexts,
  optionTextsToText,
  stepMembersOf,
  uid,
} from '@/types/approval'

function cond (field: string, op: BranchCondition['op'], value: unknown): BranchCondition {
  return { field, op, value }
}
function branchOf (parts: Partial<ApprovalBranch>): ApprovalBranch {
  return ({ id: 'b1', name: 'branch', steps: [], ...parts }) as ApprovalBranch
}

describe('uid', () => {
  it('batch generation has no duplicates', () => {
    const set = new Set(Array.from({ length: 1000 }, () => uid()))
    expect(set.size).toBe(1000)
  })
})

describe('isConditionGroup / isResultCondition', () => {
  it('group (has items) vs single condition (has field)', () => {
    expect(isConditionGroup({ logic: 'and', items: [] } as ConditionExpr)).toBe(true)
    expect(isConditionGroup(cond('a', 'eq', 1))).toBe(false)
  })

  it('only a single field=result condition counts as a result condition', () => {
    expect(isResultCondition(cond('result', 'eq', 'reject'))).toBe(true)
    expect(isResultCondition(cond('amount', 'gt', 100))).toBe(false)
    expect(isResultCondition({ logic: 'and', items: [cond('result', 'eq', 'reject')] })).toBe(false)
  })
})

describe('branchConditions / isDefaultBranch / firstResultValueOf', () => {
  it('prefers multi conditions, falls back to legacy single condition', () => {
    const multi = branchOf({ conditions: [cond('a', 'eq', 1), cond('b', 'eq', 2)] })
    expect(branchConditions(multi)).toHaveLength(2)

    const single = branchOf({ condition: cond('a', 'eq', 1) })
    expect(branchConditions(single)).toEqual([cond('a', 'eq', 1)])

    expect(branchConditions(branchOf({}))).toEqual([])
  })

  it('branch without any hit condition is the default (fallback) branch', () => {
    expect(isDefaultBranch(branchOf({}))).toBe(true)
    expect(isDefaultBranch(branchOf({ condition: cond('a', 'eq', 1) }))).toBe(false)
  })

  it('top-level result condition value; non-result / grouped / array values are rejected', () => {
    expect(firstResultValueOf(branchOf({ condition: cond('result', 'eq', 'reject') }))).toBe('reject')
    expect(firstResultValueOf(branchOf({ condition: cond('amount', 'gt', 100) }))).toBeUndefined()
    expect(firstResultValueOf(branchOf({
      conditions: [{ logic: 'and', items: [cond('result', 'eq', 'reject')] }],
    }))).toBeUndefined()
    // array values only exist for contains, and an array is not a result code
    expect(firstResultValueOf(branchOf({ condition: cond('result', 'contains', ['a', 'b']) }))).toBeUndefined()
  })
})

describe('evalConditionExpr', () => {
  it('basic operators with automatic numeric comparison', () => {
    expect(evalConditionExpr(cond('a', 'eq', 1), { a: 1 })).toBe(true)
    expect(evalConditionExpr(cond('a', 'eq', 1), { a: 2 })).toBe(false)
    // numeric string on the form side compares numerically
    expect(evalConditionExpr(cond('a', 'gt', 200), { a: '1000' })).toBe(true)
    // contains with an array value: any hit satisfies
    expect(evalConditionExpr(cond('a', 'contains', ['x', 'y']), { a: 'y' })).toBe(true)
    expect(evalConditionExpr(cond('a', 'contains', ['x', 'y']), { a: 'z' })).toBe(false)
  })

  it('missing field counts as not-hit (false), never throws', () => {
    expect(evalConditionExpr(cond('nope', 'eq', 1), {})).toBe(false)
  })

  it('groups: and requires all / or needs any / empty group is always true', () => {
    const a = cond('a', 'gt', 1)
    const b = cond('b', 'gt', 1)

    expect(evalConditionExpr({ logic: 'and', items: [a, b] }, { a: 2, b: 2 })).toBe(true)
    expect(evalConditionExpr({ logic: 'and', items: [a, b] }, { a: 2, b: 0 })).toBe(false)
    expect(evalConditionExpr({ logic: 'or', items: [a, b] }, { a: 0, b: 2 })).toBe(true)
    expect(evalConditionExpr({ logic: 'or', items: [a, b] }, { a: 0, b: 0 })).toBe(false)
    expect(evalConditionExpr({ logic: 'and', items: [] }, {})).toBe(true)
  })

  it('nested groups evaluate recursively', () => {
    const expr: ConditionExpr = {
      logic: 'or',
      items: [
        {
          logic: 'and',
          items: [
            cond('isLamp', 'eq', 'yes'),
            cond('amount', 'gt', 5000),
          ],
        },
        cond('amount', 'gt', 20_000),
      ],
    }
    expect(evalConditionExpr(expr, { isLamp: 'yes', amount: 6000 })).toBe(true)
    expect(evalConditionExpr(expr, { isLamp: 'no', amount: 6000 })).toBe(false)
    expect(evalConditionExpr(expr, { isLamp: 'no', amount: 30_000 })).toBe(true)
  })
})

describe('matchBranch', () => {
  it('hit branch wins; otherwise the default branch; otherwise null', () => {
    const hit = branchOf({ name: 'high', condition: cond('amount', 'gt', 5000) })
    const fallback = branchOf({ name: 'fallback' })

    expect(matchBranch([hit, fallback], { amount: 6000 })?.name).toBe('high')
    expect(matchBranch([hit, fallback], { amount: 100 })?.name).toBe('fallback')
    expect(matchBranch([hit], { amount: 100 })).toBeNull()
  })
})

describe('normalizeOptionTexts / optionTextsToText', () => {
  it('comma / Chinese comma / dunhao / newline all split; trim, drop empties, dedupe (keep order)', () => {
    expect(normalizeOptionTexts('a,b，c、d\ne')).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(normalizeOptionTexts([' a ', 'a', '', 'b'])).toEqual(['a', 'b'])
  })

  it('non-array / non-string input yields empty list', () => {
    expect(normalizeOptionTexts(123)).toEqual([])
    expect(normalizeOptionTexts(undefined)).toEqual([])
  })

  it('optionTextsToText joins with Chinese comma', () => {
    expect(optionTextsToText(['a', 'b'])).toBe('a，b')
    expect(optionTextsToText(undefined)).toBe('')
  })
})

describe('normalizeOptionGroups', () => {
  it('non-array input yields empty array', () => {
    expect(normalizeOptionGroups(null)).toEqual([])
    expect(normalizeOptionGroups('nope')).toEqual([])
  })

  it('title is trimmed; items without text or link are dropped', () => {
    const out = normalizeOptionGroups([
      {
        title: '  recycle  ',
        items: [
          { text: 'a', link: 'https://e.com' },
          { text: 'no-link', link: '' },
          { text: '', link: 'https://x.com' },
        ],
      },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]!.title).toBe('recycle')
    expect(out[0]!.items).toEqual([{ text: 'a', link: 'https://e.com' }])
  })
})

describe('stepMembersOf', () => {
  it('nodes win (template-ref steps carry nodes with empty members); empty object gives []', () => {
    const nodes = [{ name: 'A' }]
    expect(stepMembersOf({ nodes, members: [] })).toBe(nodes)
    expect(stepMembersOf({ members: [{ name: 'B' }] })).toEqual([{ name: 'B' }])
    expect(stepMembersOf({})).toEqual([])
  })
})
