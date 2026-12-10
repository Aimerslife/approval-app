import type { ApprovalBranch, ApprovalChainItem, ApprovalFlow, ApprovalFlowIndependentNode, ApprovalFlowStep } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { ensureRejectLoopBack, ensureRejectLoopBackInSteps, graphToFlowFrom, REJECT_BACK_NAME } from '@/utils/approvalFlow'

const approval = (id: string) => ({ id, type: 'approval' as const, nodes: [] })
const branch = (id: string, branches: ApprovalBranch[]) => ({ id, type: 'branch' as const, branches })
function rejectBranchOf (target: string): ApprovalBranch {
  return {
    id: 'b-reject', name: REJECT_BACK_NAME, condition: { field: 'result', op: 'eq', value: 'reject' },
    conditions: [{ field: 'result', op: 'eq', value: 'reject' }], logic: 'and', steps: [],
    loopBackTo: { stepId: target }, isEnd: false,
  }
}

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

  /*
   * **简单模式 + 并行会签**的编译（2026-12-07 修复）：模板里的「并行会签」卡片
   * （「内部审批-侵权」「内部审批 - 其他原因」实测形态）**没有画内部流程**，
   * 成员直接配在卡片上 —— 老编译只在 `hasInner && par` 时透传 parallel，
   * 这类卡片被静默降级成普通串行独立审批、责任审批页渲染不出并行会签卡片。
   * 修复口径：没画内部流程但开着 parallel → 包成**单环容器**（成员挪进唯一一环），
   * parallel 落在容器上，完整复用并行全链路。
   */
  describe('简单模式并行卡片 → 单环容器', () => {
    /** 画布卡片（与 createStream 的 addParallelNode / 卡片编辑同一形状） */
    const parallelCard = (id: string, members: Array<{ name: string }>) => ({
      id,
      type: 'independent',
      data: { title: '部门责任确认', parallel: true, members: members.map(m => ({ name: m.name, type: 'manager' })) },
    })
    const startNode = { id: 'start', type: 'start', data: {} }
    const endNode = { id: 'end', type: 'end', data: {} }
    // 普通审批环节（顶层校验要求流程里至少有一个审批环节，independent 卡片不能单独构成流程）
    const approvalNode = { id: 'ap0', type: 'approval', data: { title: '普通环节', members: [{ name: '王五', type: 'manager' }] } }
    const line = (source: string, target: string, label = '') => ({ id: `${source}-${target}`, source, target, label, data: {} })

    it('顶层简单并行卡片编译成单环容器：steps 一环 + members 清空 + parallel 保留', () => {
      const r = graphToFlowFrom(
        [startNode, approvalNode, parallelCard('ind1', [{ name: '张三' }, { name: '李四' }]), endNode],
        [line('start', 'ap0'), line('ap0', 'ind1'), line('ind1', 'end')],
      )
      expect(r.error).toBeUndefined()
      const node = r.flow.find(n => n.id === 'ind1') as ApprovalFlowIndependentNode
      expect(node?.type).toBe('independent')
      // 单环容器：唯一一环 id 沿用卡片 id（组合 id `${id}:${id}`）
      expect(node?.steps).toHaveLength(1)
      expect(node?.steps?.[0]?.id).toBe('ind1')
      expect(node?.steps?.[0]?.members.map((m: ApprovalChainItem) => m.name)).toEqual(['张三', '李四'])
      // 成员已挪进环上，容器级 members 清空（与子流程模式形状一致）
      expect(node?.members).toEqual([])
      expect(node?.parallel).toBe(true)
    })

    it('简单并行卡片在分支内同样编译成单环容器（walkBranch 内的 independent 分支）', () => {
      const r = graphToFlowFrom(
        [
          startNode,
          // 条件节点：两条出线各一个分支（label 必填、条件字段非空）
          { id: 'cond', type: 'condition', data: { title: '条件' } },
          parallelCard('ind1', ['张三']),
          { id: 'ap', type: 'approval', data: { title: '普通环节', members: [{ name: '王五', type: 'manager' }] } },
          endNode,
        ],
        [
          line('start', 'cond'),
          { id: 'cond-ind1', source: 'cond', target: 'ind1', label: '分支A', data: { condition: { field: '数量', op: 'eq', value: '1' } } },
          { id: 'cond-ap', source: 'cond', target: 'ap', label: '分支B', data: { condition: { field: '数量', op: 'eq', value: '2' } } },
          line('ind1', 'end'),
          line('ap', 'end'),
        ],
      )
      expect(r.error).toBeUndefined()
      // 分支内：parallel 卡片编进条件分支的 steps 里
      const cond = r.flow.find(n => n.type === 'branch') as { branches?: Array<{ steps?: ApprovalFlowStep[] }> }
      const branchSteps = cond?.branches?.flatMap(b => b.steps ?? []) ?? []
      const inner = branchSteps.find(s => s.id === 'ind1') as ApprovalFlowIndependentNode
      expect(inner?.type).toBe('independent')
      expect(inner?.steps).toHaveLength(1)
      expect(inner?.parallel).toBe(true)
      expect(inner?.members).toEqual([])
    })

    it('非并行简单卡片（普通独立审批）保持老形状：members 在容器上、无 steps', () => {
      const plain = graphToFlowFrom(
        [
          startNode,
          approvalNode,
          { id: 'ind2', type: 'independent', data: { title: '部门责任确认', members: [{ name: '张三', type: 'manager' }] } },
          endNode,
        ],
        [line('start', 'ap0'), line('ap0', 'ind2'), line('ind2', 'end')],
      )
      expect(plain.error).toBeUndefined()
      const plainNode = plain.flow.find(n => n.id === 'ind2') as ApprovalFlowIndependentNode
      expect(plainNode?.steps).toBeUndefined()
      expect(plainNode?.members.map((m: ApprovalChainItem) => m.name)).toEqual(['张三'])
      expect(plainNode?.parallel).toBeUndefined()
    })
  })
})
