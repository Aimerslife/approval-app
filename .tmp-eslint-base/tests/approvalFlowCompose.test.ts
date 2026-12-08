import { describe, expect, it } from 'vitest'
import { ensureRejectLoopBack, ensureRejectLoopBackInSteps, graphToFlowFrom, REJECT_BACK_NAME } from '@/utils/approvalFlow'
import type { ApprovalBranch, ApprovalFlow, ApprovalFlowStep } from '@/types/approval'

const approval = (id: string) => ({ id, type: 'approval' as const, nodes: [] })
const branch = (id: string, branches: ApprovalBranch[]) => ({ id, type: 'branch' as const, branches })
const rejectBranchOf = (target: string): ApprovalBranch => ({
  id: 'b-reject', name: REJECT_BACK_NAME, condition: { field: 'result', op: 'eq', value: 'reject' },
  conditions: [{ field: 'result', op: 'eq', value: 'reject' }], logic: 'and', steps: [],
  loopBackTo: { stepId: target }, isEnd: false,
})

describe('ensureRejectLoopBack', () => {
  it('每个审批环节后面插入一组「驳回→回退上一级」+ 主线兜底', () => {
    const out = ensureRejectLoopBack([approval('a1'), approval('a2')] as ApprovalFlow)
    // 回退组插在「目标环节的下一环」之后：a2 后可退到 a1（第一环没有上一级）
    expect(out.map(n => n.id)).toEqual(['a1', 'a2', 'a2:reject-back'])
    const group = out[2] as ReturnType<typeof branch>
    expect(group.branches).toHaveLength(2)
    expect(group.branches[0]!.loopBackTo?.stepId).toBe('a1')
    expect(group.branches[1]!.condition).toBeNull()
  })

  it('第一环没有上一级：不插回退组', () => {
    const out = ensureRejectLoopBack([approval('first')] as ApprovalFlow)
    expect(out).toHaveLength(1)
  })

  it('后面紧跟分支组时并进去，不新建分支组', () => {
    const existing = branch('b1', [rejectBranchOf('a1'), { id: 'main', name: '主线', condition: null, steps: [] }])
    const out = ensureRejectLoopBack([approval('a1'), existing] as ApprovalFlow)
    expect(out.map(n => n.id)).toEqual(['a1', 'b1'])
    expect((out[1] as ReturnType<typeof branch>).branches.some(b => b.name === REJECT_BACK_NAME)).toBe(true)
  })

  it('幂等：重复跑不会叠加同名回退分支', () => {
    const once = ensureRejectLoopBack([approval('a1'), approval('a2')] as ApprovalFlow)
    const twice = ensureRejectLoopBack(once)
    const count = (flow: ApprovalFlow) => flow.reduce((s, n) =>
      s + (n.type === 'branch' ? n.branches.filter(b => b.name === REJECT_BACK_NAME).length : 0), 0)
    expect(count(twice)).toBe(count(once))
  })

  it('独立审批不占 prevId：后面环节的回退目标跳过它', () => {
    const independent = { id: 'ind', type: 'independent' as const, steps: [] }
    const out = ensureRejectLoopBack([approval('a1'), independent, approval('a2')] as ApprovalFlow)
    const group = out.find(n => n.id === 'a2:reject-back') as ReturnType<typeof branch>
    const afterInd = out.find(n => n.id === 'ind:reject-back') as ReturnType<typeof branch> | undefined
    expect(group).toBeDefined()
    // a2 的回退目标仍是 a1（中途的 independent 不可被驳回）
    expect(group.branches[0]!.loopBackTo?.stepId).toBe('a1')
    expect(afterInd).toBeUndefined()
  })
})

describe('ensureRejectLoopBackInSteps', () => {
  it('首个步骤的上一级用 incomingPrev 传入；已有回退不叠加', () => {
    const steps = [approval('s1'), approval('s2')] as ApprovalFlowStep[]
    const out = ensureRejectLoopBackInSteps(steps, 'outer')
    expect(out[0]!.id).toBe('s1')
    const group = out[1] as unknown as ReturnType<typeof branch>
    expect(group.branches[0]!.loopBackTo?.stepId).toBe('outer')
    expect(ensureRejectLoopBackInSteps(out, 'outer')).toHaveLength(out.length)
  })
})

describe('graphToFlowFrom', () => {
  it('缺开始节点时返回 error', () => {
    const r = graphToFlowFrom([{ id: 'x', type: 'approval', data: {} }], [])
    expect(r.error).toBeTruthy()
    expect(r.flow.length).toBeGreaterThanOrEqual(0)
  })

  it('空图明确报错', () => {
    expect(graphToFlowFrom([], []).error).toBeTruthy()
  })
})
