import type { ApprovalFlowIndependentNode } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { INDEPENDENT_DEFAULT_OPTIONS, normalizeApprovalOption, rebuildChain } from '@/types/approval'
import { graphToFlowFrom } from '@/utils/approvalFlow'

const startNode = { id: 'start', type: 'start', data: {} }
const endNode = { id: 'end', type: 'end', data: {} }
function line (source: string, target: string, label = '') {
  return { id: `${source}-${target}`, source, target, label, data: {} }
}

/** 顶层简单模式独立审批卡片（成员配在卡片上，不画内部流程） */
function independentCard (options?: string[]) {
  return {
    id: 'ind1',
    type: 'independent',
    data: {
      title: '供应商确认',
      members: [{ name: '张三', type: 'manager' }],
      ...(options === undefined ? {} : { options }),
    },
  }
}
/** 普通审批环节：流程里至少要有它，独立审批不能单独构成模板 */
const approvalNode = { id: 'ap0', type: 'approval', data: { title: '初审', members: [{ name: '王五', type: 'manager' }] } }

function compose (options?: string[]) {
  return graphToFlowFrom(
    [startNode, approvalNode, independentCard(options), endNode],
    [line('start', 'ap0'), line('ap0', 'ind1'), line('ind1', 'end')],
  )
}

function independentNodeOf (flow: ReturnType<typeof compose>['flow']) {
  return flow.find(n => n.id === 'ind1') as ApprovalFlowIndependentNode
}

describe('独立审批：结论选项的编译与运行期透传', () => {
  it('卡片上配的结论选项原样透传到 flow 节点', () => {
    const r = compose(['pass', 'reject', '需复核'])
    expect(r.error).toBeUndefined()
    expect(independentNodeOf(r.flow)?.options).toEqual(['pass', 'reject', '需复核'])
  })

  it('没配 / 配空 = 不写字段，运行期回落内置默认', () => {
    for (const options of [undefined, [], ['', '  ']]) {
      const r = compose(options)
      expect(r.error).toBeUndefined()
      expect(independentNodeOf(r.flow)?.options).toBeUndefined()
      const { chain } = rebuildChain(r.flow, [{ stepId: 'ap0', result: 'pass' }])
      const independent = chain.flat().find(m => m.independent)?.independent
      expect(independent?.options).toEqual([...INDEPENDENT_DEFAULT_OPTIONS])
    }
  })

  it('去空去重后编译（卡片误塞空串 / 重复项也能落库）', () => {
    const r = compose([' pass ', 'pass', '', '需复核', '需复核'])
    expect(independentNodeOf(r.flow)?.options).toEqual(['pass', '需复核'])
  })

  it('手输内置文案归一成结论码（「全部接收」→ receive），自定义文字原样保留', () => {
    const r = compose(['全部接收', '通过', '需复核'])
    expect(independentNodeOf(r.flow)?.options).toEqual(['receive', 'pass', '需复核'])
  })

  it('运行期 chain 快照带自定义结论（办理弹窗读的就是这一份）', () => {
    const r = compose(['需复核', 'reject'])
    const { chain } = rebuildChain(r.flow, [{ stepId: 'ap0', result: 'pass' }])
    const independent = chain.flat().find(m => m.independent)?.independent
    expect(independent?.options).toEqual(['需复核', 'reject'])
  })

  it('分支内的独立审批同样透传结论选项', () => {
    const r = graphToFlowFrom(
      [
        startNode,
        { id: 'cond', type: 'condition', data: { title: '条件' } },
        independentCard(['需复核']),
        approvalNode,
        endNode,
      ],
      [
        line('start', 'cond'),
        { id: 'cond-ind1', source: 'cond', target: 'ind1', label: '分支A', data: { condition: { field: '数量', op: 'eq', value: '1' } } },
        { id: 'cond-ap', source: 'cond', target: 'ap0', label: '分支B', data: { condition: { field: '数量', op: 'eq', value: '2' } } },
        line('ind1', 'end'),
        line('ap0', 'end'),
      ],
    )
    expect(r.error).toBeUndefined()
    const branch = r.flow.find(n => n.type === 'branch') as { branches?: Array<{ steps?: unknown[] }> }
    const inner = (branch?.branches?.flatMap(b => b.steps ?? []) ?? [])
      .find((s: any) => s.id === 'ind1') as ApprovalFlowIndependentNode | undefined
    expect(inner?.options).toEqual(['需复核'])
  })
})

describe('normalizeApprovalOption：卡片与编译期共用的归一', () => {
  it('内置码 / 内置文案都归成码', () => {
    expect(normalizeApprovalOption('pass')).toBe('pass')
    expect(normalizeApprovalOption('通过')).toBe('pass')
    expect(normalizeApprovalOption(' 全部接收 ')).toBe('receive')
    expect(normalizeApprovalOption('驳回')).toBe('reject')
  })

  it('认不出的文字原样保留（自定义结论文案），空值归空', () => {
    expect(normalizeApprovalOption('需复核')).toBe('需复核')
    expect(normalizeApprovalOption('  ')).toBe('')
    expect(normalizeApprovalOption(undefined)).toBe('')
    expect(normalizeApprovalOption(null)).toBe('')
  })
})
