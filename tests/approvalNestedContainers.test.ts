import type { ApprovalBranch, ApprovalChainItem, ApprovalFlow, ApprovalFlowIndependentNode, NodeDecision } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { rebuildChain, subApprovalStateOf } from '@/types/approval'

/*
 * **嵌套容器**（「容器套容器」）：引用模板展开后的真实数据形态 ——
 * 外层模板的独立卡片内部画布放「引用模板」卡片，建单期展开后内层模板的
 * 并行会签容器（单环包装，见 tests/approvalFlowCompose 的简单模式用例）
 * 嵌进了外层容器的子链里（实测美1组模板 2026-12-07 的单据快照）。
 *
 * 老引擎 flattenIndependentChain 对子链里的 independent 步骤直接跳过 →
 * 外层容器拍平 0 环被整个略过 → 责任审批页什么都不渲染（用户报障「还是没渲染」）。
 * 修复：flatten 递归拍平嵌套容器（环 key = 内层容器自己的组合 id，
 * 与内层直接挂主链完全一致）+ 容器清单下钻收内层条目（parentIds 记宿主）+
 * subApprovalStateOf 环按组合 id 前缀归属（同一环只出一张卡）。
 */

function member (name: string): ApprovalChainItem {
  return { name, type: 'manager' }
}

/** 内层并行容器：单环包装（简单模式并行卡片的编译产物） */
const innerParallel: ApprovalFlowIndependentNode = {
  id: 'inner',
  type: 'independent',
  name: '部门责任确认',
  members: [],
  parallel: true,
  steps: [{ id: 'inner', name: '部门责任确认', members: [member('甲'), member('乙')] }],
}

/** 外层容器：子链里嵌着内层并行容器（引用展开后的形态） */
const outer: ApprovalFlowIndependentNode = {
  id: 'outer',
  type: 'independent',
  name: '责任审批-产品侵权',
  members: [],
  steps: [innerParallel],
}

function flowWith (container: ApprovalFlowIndependentNode): ApprovalFlow {
  return [
    container,
    { id: 'after', type: 'approval', nodes: [member('戊')] },
  ] as unknown as ApprovalFlow
}

function subId (containerId: string, sub: string) {
  return `${containerId}:${sub}`
}

function decisionOf (stepId: string, by: string, result = 'pass'): NodeDecision {
  return { stepId, result, result_label: '通过', by }
}

describe('嵌套容器（容器套容器）', () => {
  it('外层容器递归拍平内层并行环：subApprovalStateOf 出「部门责任确认」卡片（恒解锁）', () => {
    const reached = new Set(rebuildChain(flowWith(outer)).stepIds)
    const states = subApprovalStateOf(flowWith(outer), [], reached)
    const dept = states.filter(s => s.name?.includes('部门责任确认'))
    expect(dept).toHaveLength(1)
    const d = dept[0]!
    // 并行语义：steps 非空、恒解锁、成员齐
    expect(d.steps).toHaveLength(1)
    expect(d.steps?.[0]?.unlocked).toBe(true)
    expect(d.steps?.[0]?.members.map(m => m.name)).toEqual(['甲', '乙'])
    // 外层是串行容器（老语义：到达即发起、主线立即继续）→ after 直接到达；
    // 内层并行只影响容器内的环拍平与卡片派生，不阻塞主链
    expect(reached.has('after')).toBe(true)
    // 内层环 key 用内层容器自己的组合 id
    expect(d.steps?.[0]?.id).toBe('inner:inner')
  })

  it('外层条目不重复出环（内层环归内层容器，同一 key 只出现一次）', () => {
    const reached = new Set(rebuildChain(flowWith(outer)).stepIds)
    const states = subApprovalStateOf(flowWith(outer), [], reached)
    const seen = new Set<string>()
    for (const s of states) {
      for (const st of s.steps ?? []) {
        expect(seen.has(st.id)).toBe(false)
        seen.add(st.id)
      }
    }
    // 外层容器（责任审批-产品侵权）不出独立条目：它的唯一环是嵌套容器（已归内层）
    const outerState = states.find(s => s.nodeId === 'outer')
    expect(outerState).toBeUndefined()
  })

  it('内层全员办完：外层（串行）主链继续，容器 done', () => {
    // 内层并行容器全员办完：外层串行容器游标继续 → after 到达
    const all: NodeDecision[] = [
      decisionOf(subId('inner', 'inner'), '甲'),
      decisionOf(subId('inner', 'inner'), '乙'),
    ]
    const r = rebuildChain(flowWith(outer), all)
    expect(r.stepIds).toContain('after')
    const reached = new Set(r.stepIds)
    const states = subApprovalStateOf(flowWith(outer), all, reached)
    const dept = states.find(s => s.name?.includes('部门责任确认'))
    expect(dept?.done).toBe(true)
  })

  it('内层有人未提交：内层（并行）环照常出现且可办，外层串行不阻塞主链', () => {
    // 甲交了乙没交：内层并行环照常解锁可办；外层串行容器不阻塞（老语义）
    const decisions = [decisionOf(subId('inner', 'inner'), '甲')]
    const reached = new Set(rebuildChain(flowWith(outer), decisions).stepIds)
    expect(reached.has('after')).toBe(true)
    const states = subApprovalStateOf(flowWith(outer), decisions, reached)
    const dept = states.find(s => s.name?.includes('部门责任确认'))
    expect(dept?.reached).toBe(true)
    expect(dept?.steps?.[0]?.unlocked).toBe(true)
    // 乙还没交：进度 1/2
    expect(dept?.doneCount).toBe(1)
  })

  /*
   * **分支轮次门控**（2026-12-11 恢复游标口径：分支**选择**门控 + **轮次**门控）。
   * 实测故障背景（真实订单 558dvlsorhumdpa）：外层串行容器 s202 的子链按二级原因 s3
   * 分 16+ 条支线，每条支线各挂一张「部门责任确认」——reached 编码分支选择，
   * 只有命中分支的内层容器点亮；轮次之间恢复等待（第一轮全员收齐才点亮第二轮）。
   */
  describe('分支轮次门控', () => {
    /** 支线里的内层并行容器（引用模板展开形态：一张「部门责任确认」单环卡） */
    const deptCard = (id: string, name: string): ApprovalFlowIndependentNode => ({
      id,
      type: 'independent',
      name,
      members: [],
      parallel: true,
      steps: [{ id, name, members: [member('甲'), member('乙')] }],
    })

    /**
     * 真实形态缩样：主链 pre（产出 second_reason）→ 外层串行容器
     * （子链 = 按 second_reason 分支、两条支线各嵌一张内层容器 → 串行「财务判责」）→ after。
     */
    const buildOuterFlow = (): ApprovalFlow => {
      const outer: ApprovalFlowIndependentNode = {
        id: 'outer2',
        type: 'independent',
        name: '责任审批-外层',
        members: [],
        steps: [
          {
            id: 'gate',
            type: 'branch',
            branches: [
              {
                id: 'b-patent',
                name: '发明专利侵权',
                condition: { field: 'second_reason', op: 'eq', value: 'patent' },
                steps: [deptCard('dept-p', '部门责任确认-专利')],
              },
              {
                id: 'b-other',
                name: '其他原因',
                condition: { field: 'second_reason', op: 'eq', value: 'other' },
                steps: [deptCard('dept-o', '部门责任确认-其他')],
              },
            ] as ApprovalBranch[],
          },
          {
            id: 'finance',
            type: 'independent',
            name: '财务判责',
            members: [],
            steps: [{ id: 'finance', name: '财务判责', members: [member('丙')] }],
          },
        ],
      }
      return [
        { id: 'pre', type: 'approval', nodes: [member('主链')] },
        outer,
        { id: 'after', type: 'approval', nodes: [member('戊')] },
      ] as unknown as ApprovalFlow
    }

    /** 主链已过 pre、二级原因命中「发明专利侵权」的流水起点 */
    const patentHit: NodeDecision[] = [
      { stepId: 'pre', result: 'pass', by: '主链', extra: { second_reason: 'patent' } },
    ]

    it('只有命中分支的内层容器点亮（reached 编码分支选择）', () => {
      const flow = buildOuterFlow()
      const reached = new Set(rebuildChain(flow, patentHit).stepIds)
      const states = subApprovalStateOf(flow, patentHit, reached)
      // 命中「发明专利侵权」：这张部门责任确认点亮
      expect(states.find(s => s.nodeId === 'dept-p')?.reached).toBe(true)
      // 未命中「其他原因」：宿主到达也不点亮 —— 旧口径（只兜宿主到达）这里会误报 true
      expect(states.find(s => s.nodeId === 'dept-o')?.reached).toBe(false)
    })

    /*
     * 【2026-12-11 恢复游标门控】分支**选择**门控保留（只有命中分支的容器点亮），
     * **轮次**门控也恢复：第一轮（部门责任确认，内层并行环）**全员收齐**前，
     * 第二轮（财务判责）不出现 ——「前面的环节还没收集完，后面的环节不该出现」
     * 跨容器成立（内层并行环全部收齐 = 第一轮完成，与并行容器老口径一致）。
     */
    it('第一轮全员收齐前，后续轮次环节不出现（游标跨容器门控）', () => {
      const flow = buildOuterFlow()
      // 第一轮还没交：只有第一轮的部门责任确认点亮，财务判责未到达（页面会过滤 reached=false）
      const states0 = subApprovalStateOf(flow, patentHit, new Set(rebuildChain(flow, patentHit).stepIds))
      expect(states0.find(s => s.nodeId === 'dept-p')?.reached).toBe(true)
      expect(states0.find(s => s.nodeId === 'finance')?.reached).toBe(false)
      // 第一轮只交了「甲」（乙未交）：财务判责仍未到达
      const partial = [
        ...patentHit,
        decisionOf(subId('dept-p', 'dept-p'), '甲'),
      ]
      const statesPartial = subApprovalStateOf(flow, partial, new Set(rebuildChain(flow, partial).stepIds))
      expect(statesPartial.find(s => s.nodeId === 'finance')?.reached).toBe(false)
      // 第一轮全员交完：财务判责拍平并解锁
      const round1 = [
        ...patentHit,
        decisionOf(subId('dept-p', 'dept-p'), '甲'),
        decisionOf(subId('dept-p', 'dept-p'), '乙'),
      ]
      const states1 = subApprovalStateOf(flow, round1, new Set(rebuildChain(flow, round1).stepIds))
      expect(states1.find(s => s.nodeId === 'finance')?.reached).toBe(true)
      expect(states1.find(s => s.nodeId === 'finance')?.steps?.[0]?.unlocked).toBe(true)
    })
  })
})
