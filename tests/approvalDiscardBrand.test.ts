import type { ApprovalBranch, ApprovalFlow, ApprovalFlowStep } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { compactFlowSnapshot } from '@/types/approval'
import { discardMarksOf, markDiscardSegments } from '@/utils/approvalRuntime'

/*
 * 「弃置段烙印」的回归测试：保存模板时把弃置子树一次性写进 flow（步骤 discard:true），
 * 运行期优先按烙印认段；老模板（无烙印）退回推测口径，两者按步骤级取并集。
 */

/** 一个最小审批步骤 */
function step (id: string, name?: string): ApprovalFlowStep {
  return { id, ...(name ? { name } : {}) }
}

/** 绑结论码的分支 */
function branchOf (code: string, steps: ApprovalBranch['steps']): ApprovalBranch {
  return ({ id: `b-${code}`, name: code, conditions: [{ field: 'result', op: 'eq', value: code }], steps }) as ApprovalBranch
}

/** 与真实模板同构的「建议弃置 → 处置审批 → 通知」小流程 */
function discardFlow (): ApprovalFlow {
  return [
    {
      id: 'n1',
      type: 'branch',
      branches: [
        branchOf('pass', [step('s2', '接收审批')]),
        branchOf('discard', [step('s10', '弃置审批'), { id: 's11', type: 'notify', name: '平台仓' }]),
      ],
    },
  ] as unknown as ApprovalFlow
}

describe('markDiscardSegments', () => {
  it('弃置入口子树写入 discard:true，其它步骤不标', () => {
    const flow = markDiscardSegments(discardFlow())
    const n1 = flow[0] as any
    // 分支组节点本身不在任何子树里（入口分支是它的**子**分支）
    expect(n1.discard).toBeUndefined()
    const bPass = n1.branches.find((b: ApprovalBranch) => b.name === 'pass')
    expect(bPass.steps[0].discard).toBeUndefined()
    const bDiscard = n1.branches.find((b: ApprovalBranch) => b.name === 'discard')
    expect(bDiscard.steps[0].discard).toBe(true)
    expect(bDiscard.steps[1].discard).toBe(true)
  })

  it('幂等：重复烙印结果不变', () => {
    const once = markDiscardSegments(discardFlow())
    const jsonOnce = JSON.stringify(once)
    const twice = markDiscardSegments(JSON.parse(jsonOnce))
    expect(JSON.stringify(twice)).toBe(jsonOnce)
  })

  it('烙印随快照压缩存活（compactStep 白名单透传）', () => {
    const flow = markDiscardSegments(discardFlow())
    const { flow: compact } = compactFlowSnapshot(flow)
    const n1 = compact[0] as any
    const bDiscard = n1.branches.find((b: ApprovalBranch) => b.name === 'discard')
    expect(bDiscard.steps[0].discard).toBe(true)
    expect(bDiscard.steps[1].discard).toBe(true)
    const bPass = n1.branches.find((b: ApprovalBranch) => b.name === 'pass')
    expect(bPass.steps[0].discard).toBeUndefined()
  })

  it('改模板移出弃置段后重存：旧标记被清除（不留残迹）', () => {
    const flow = discardFlow()
    markDiscardSegments(flow)
    // 把弃置分支的步骤清空（模拟配置者删掉了弃置段）
    const n1 = flow[0] as any
    n1.branches.find((b: ApprovalBranch) => b.name === 'discard').steps = []
    markDiscardSegments(flow)
    const bDiscard = n1.branches.find((b: ApprovalBranch) => b.name === 'discard')
    expect(bDiscard.steps).toHaveLength(0)
    // s10 已不在 flow 里；pass 分支的步骤从头到尾不该有标记
    const bPass = n1.branches.find((b: ApprovalBranch) => b.name === 'pass')
    expect(bPass.steps[0].discard).toBeUndefined()
  })
})

describe('discardMarksOf 按烙印认段', () => {
  it('烙印 flow 直接按标记出标注（推测不参与也能认出）', () => {
    const flow = markDiscardSegments(discardFlow())
    const stepIds = ['n1', 's2', 's10', 's11']
    const marks = discardMarksOf({ chain: [[], [], [], []], stepIds, flow })
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toBeUndefined()
    expect(marks[2]).toEqual({ seq: 0, size: 2 })
    expect(marks[3]).toEqual({ seq: 1, size: 2 })
  })

  it('无烙印的老模板退回推测口径（行为不回归）', () => {
    // 同构的 flow，不跑 markDiscardSegments
    const flow = discardFlow()
    const stepIds = ['n1', 's2', 's10', 's11']
    const marks = discardMarksOf({ chain: [[], [], [], []], stepIds, flow })
    expect(marks[2]).toEqual({ seq: 0, size: 2 })
    expect(marks[3]).toEqual({ seq: 1, size: 2 })
  })

  it('烙印与推测并集：烙印 flow 的推测兜底不改变结果', () => {
    // 带烙印但推测也认得出的同构 flow —— 两条路径一致即并集无感
    const flow = markDiscardSegments(discardFlow())
    const stepIds = ['s10', 's11']
    const marks = discardMarksOf({ chain: [[], []], stepIds, flow })
    expect(marks[0]).toEqual({ seq: 0, size: 2 })
    expect(marks[1]).toEqual({ seq: 1, size: 2 })
  })

  it('part_receive 剩余处置段（实测单 1796778783503）烙印后照常出标注', () => {
    const flow = markDiscardSegments([
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b-part',
            name: '部分接收',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@总库存数量' },
            ],
            steps: [
              step('s492', '剩余处置审批'),
              { id: 'n2', type: 'branch', branches: [branchOf('dispose', []), branchOf('pass', [step('s519', '平台仓')])] },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow)
    const stepIds = ['s423', 's492', 's519']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })
})
