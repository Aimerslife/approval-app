import type { ApprovalBranch, ApprovalChainItem, ApprovalFlow, ApprovalFlowIndependentNode } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { matchBranch, rebuildChain, subApprovalStateOf } from '@/types/approval'

/*
 * `reason_belong` 条件的匹配口径（2026-12-11 修复「责任审批没有开启」）。
 *
 * 背景：选项树办理落库的 extra 同时带
 *   · option_text  = 叶子原因文案（如「销量预测偏差」）
 *   · reason_belong / option_group = 原因分类名（如「库存管理」）
 * 而线上模板的分支条件是按**叶子原因**配的（`reason_belong eq 销量预测偏差`）。
 * 旧实现只在 reason_belong 取不到值时才回落去比 option_text/option_group —— 选项树单据
 * 现在也会把分类名写进 reason_belong，回落永远不触发，条件永远不命中：
 * 独立审批容器内部首层分支拍平 0 环被整个跳过，用户看到的就是「责任审批没有开启」。
 * 修法：候选值 = raw + reason + option_text + option_group，任一命中即算命中。
 */

function member (name: string): ApprovalChainItem {
  return { name, type: 'manager' }
}

/** 一条单条件分支（result 之外的条件都走 evalConditionExpr，这里只放 reason_belong） */
function branchOf (id: string, value: string, steps: ApprovalBranch['steps'] = []): ApprovalBranch {
  return { id, name: value, conditions: [{ field: 'reason_belong', op: 'eq', value }], steps }
}

describe('reason_belong 条件匹配', () => {
  it('老表单：reason_belong 存分类名时按分类名命中', () => {
    const form = { reason_belong: '库存管理' }
    expect(matchBranch([branchOf('b1', '库存管理')], form)?.id).toBe('b1')
  })

  it('选项树：reason_belong 是分类名、条件按叶子原因配时也要命中（本次修复点）', () => {
    const form = {
      reason_belong: '库存管理',
      option_group: '库存管理',
      option_text: '销量预测偏差',
    }
    expect(matchBranch([branchOf('b1', '销量预测偏差')], form)?.id).toBe('b1')
  })

  it('选项树：按分类名配的条件同样命中', () => {
    const form = { reason_belong: '库存管理', option_text: '销量预测偏差' }
    expect(matchBranch([branchOf('b1', '库存管理')], form)?.id).toBe('b1')
  })

  it('ne：任一候选等于条件值时不算「不等于」', () => {
    const form = { reason_belong: '库存管理', option_text: '销量预测偏差' }
    const ne: ApprovalBranch = {
      id: 'b1',
      name: '不是销量预测偏差',
      conditions: [{ field: 'reason_belong', op: 'ne', value: '销量预测偏差' }],
      steps: [],
    }
    expect(matchBranch([ne], form)?.id).toBeUndefined()
    expect(matchBranch([ne], { reason_belong: '运营', option_text: '运营-其他因素' })?.id).toBe('b1')
  })
})

describe('独立审批容器内按叶子原因分流', () => {
  const container: ApprovalFlowIndependentNode = {
    id: 'ind1',
    type: 'independent',
    name: '责任审批-其他原因',
    members: [],
    steps: [
      {
        id: 'inner-branch',
        type: 'branch',
        branches: [
          branchOf('b-sales', '销量预测偏差', [
            { id: 'ring1', name: '部门责任确认', members: [member('甲')] },
          ]),
        ],
      },
    ],
  }

  const flow = [
    { id: 's3', type: 'approval', name: '原因选择', nodes: [member('乙')] },
    container,
  ] as unknown as ApprovalFlow

  const decisions = [
    {
      stepId: 's3',
      result: 'other_reason',
      result_label: '销量预测偏差',
      extra: { reason_belong: '库存管理', option_group: '库存管理', option_text: '销量预测偏差' },
    },
  ]

  it('到达即发起：容器拍平出环、状态为 reached', () => {
    const reached = rebuildChain(flow, decisions, undefined, {})
    const states = subApprovalStateOf(flow, decisions, new Set(reached.stepIds), {})
    const card = states.find(s => s.nodeId === 'ind1')
    expect(card).toBeTruthy()
    expect(card?.reached).toBe(true)
    expect(card?.steps?.map(s => s.name)).toEqual(['部门责任确认'])
    expect(card?.steps?.[0]?.members.map(m => m.name)).toEqual(['甲'])
  })
})
