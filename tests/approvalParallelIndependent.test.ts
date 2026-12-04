import type { ApprovalChainItem, ApprovalFlow, ApprovalFlowIndependentNode, NodeDecision } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { rebuildChain, subApprovalStateOf } from '@/types/approval'

/*
 * 「独立审批」**并行会签容器**（ApprovalFlowIndependentNode.parallel）引擎行为：
 *   · 内部环节全部**同时解锁**（subApprovalStateOf 的 unlocked 恒 true）；
 *   · 全员办完前主链**停在容器这一环**（rebuildChain 的 currentStep 指向它、
 *     后面的环节不展开）；
 *   · 全员办完主链从容器的**唯一出线**继续（成员结论不参与选路）。
 * 串行容器（缺省）行为保持不变：逐环游标、不阻塞主线 —— 对照组一并断言。
 */

function member (name: string): ApprovalChainItem {
  return { name, type: 'manager' }
}

function ring (id: string, names: string[]) {
  return {
    id,
    name: `环节-${id}`,
    members: names.map(m => member(m)),
  }
}

/** 并行容器：两个审批环节（各 2 人）+ 一个飞书提醒 */
const parallelContainer: ApprovalFlowIndependentNode = {
  id: 'ind-parallel',
  type: 'independent',
  name: '并行会签',
  members: [],
  parallel: true,
  steps: [
    ring('p1', ['甲', '乙']),
    ring('p2', ['丙', '丁']),
  ],
}

/** 串行容器（对照）：同样的环节，不带 parallel */
const serialContainer: ApprovalFlowIndependentNode = {
  id: 'ind-serial',
  type: 'independent',
  name: '串行会签',
  members: [],
  steps: [
    ring('s1', ['甲', '乙']),
    ring('s2', ['丙', '丁']),
  ],
}

/** 顶层：容器 → 普通审批环节 → 结束（普通环是否展开 = 主链有没有越过容器的探针） */
function flowWith (container: ApprovalFlowIndependentNode): ApprovalFlow {
  return [
    container,
    { id: 'after', type: 'approval', nodes: [member('戊')] },
  ] as unknown as ApprovalFlow
}

/** 组合 id（子环节流水 stepId = `${容器id}:${子环节id}`，见 collectIndependentSteps） */
function subId (containerId: string, sub: string) {
  return `${containerId}:${sub}`
}

function decisionOf (stepId: string, by: string, result = 'pass'): NodeDecision {
  return {
    stepId,
    result,
    result_label: '通过',
    by,
  }
}

describe('并行会签容器（independent.parallel）', () => {
  it('到达即全员待办：subApprovalStateOf 全部环节恒解锁（unlocked）', () => {
    const reached = new Set(rebuildChain(flowWith(parallelContainer)).stepIds)
    const states = subApprovalStateOf(flowWith(parallelContainer), [], reached)
    const st = states.find(s => s.nodeId === 'ind-parallel')
    expect(st?.reached).toBe(true)
    expect(st?.steps).toHaveLength(2)
    // 并行没有先后：第一环之外的环节也直接解锁
    for (const s of st?.steps ?? []) {
      expect(s.unlocked).toBe(true)
    }
  })

  it('串行容器（对照）：第一环没办完时第二环不可见（游标门控），并行则两环全可见', () => {
    const serialReached = new Set(rebuildChain(flowWith(serialContainer)).stepIds)
    const serialStates = subApprovalStateOf(flowWith(serialContainer), [], serialReached)
    const serial = serialStates.find(s => s.nodeId === 'ind-serial')
    // 串行：游标停在第一环（没全员提交），第二环还没拍平出来
    expect(serial?.steps).toHaveLength(1)
    expect(serial?.steps?.[0]?.unlocked).toBe(true)

    // 并行：同一时刻（零流水）两环全部可见、全部解锁 —— 同时收到待办
    const parReached = new Set(rebuildChain(flowWith(parallelContainer)).stepIds)
    const parStates = subApprovalStateOf(flowWith(parallelContainer), [], parReached)
    const par = parStates.find(s => s.nodeId === 'ind-parallel')
    expect(par?.steps).toHaveLength(2)
    for (const s of par?.steps ?? []) {
      expect(s.unlocked).toBe(true)
    }
  })

  it('有人未提交：主链停在容器（currentStep 指向它，after 不展开），环带 waiting 标记', () => {
    // 只交了第一环的「甲」；乙 / 丙 / 丁 都没交
    const decisions = [decisionOf(subId('ind-parallel', 'p1'), '甲')]
    const r = rebuildChain(flowWith(parallelContainer), decisions)
    expect(r.stepIds).toContain('ind-parallel')
    // 主链停在容器环上：after 还没到达
    expect(r.stepIds).not.toContain('after')
    const ringRow = r.chain[r.currentStep] ?? []
    expect(ringRow.some(i => i.independent?.waiting === true)).toBe(true)
    // 进度快照随环冗余：第一环 1/2，第二环 0/2
    expect(ringRow[0]?.independent?.progress).toEqual([
      { name: '环节-p1', done: 1, total: 2 },
      { name: '环节-p2', done: 0, total: 2 },
    ])
  })

  it('内部全部环节各自全员提交后主链继续（结论 pass/reject 混合不影响走向）', () => {
    // 结论刻意混合：p1 甲通过、乙驳回；p2 丙驳回、丁通过 —— 唯一出线语义下主链照样走
    const decisions: NodeDecision[] = [
      decisionOf(subId('ind-parallel', 'p1'), '甲', 'pass'),
      decisionOf(subId('ind-parallel', 'p1'), '乙', 'reject'),
      decisionOf(subId('ind-parallel', 'p2'), '丙', 'reject'),
      decisionOf(subId('ind-parallel', 'p2'), '丁', 'pass'),
    ]
    const r = rebuildChain(flowWith(parallelContainer), decisions)
    expect(r.stepIds).toContain('after')
    // 全员办完后 waiting 标记不再写
    const ringRow = r.chain.find(row => row.some(i => i.independent)) ?? []
    expect(ringRow.some(i => i.independent?.waiting === true)).toBe(false)
    // 主链推进到 after：currentStep 指向它（戊未办）
    expect(r.chain[r.currentStep]?.some(i => i.name === '戊')).toBe(true)
  })

  it('串行容器（对照）：全员办完也不阻塞主线（老行为不变）', () => {
    const decisions: NodeDecision[] = [
      decisionOf(subId('ind-serial', 's1'), '甲'),
      decisionOf(subId('ind-serial', 's1'), '乙'),
      decisionOf(subId('ind-serial', 's2'), '丙'),
      decisionOf(subId('ind-serial', 's2'), '丁'),
    ]
    const r = rebuildChain(flowWith(serialContainer), decisions)
    // 串行容器本就不阻塞主线：环节办没办完 after 都已展开
    expect(r.stepIds).toContain('after')
  })

  it('并行容器内部「飞书提醒」：到达时随容器一起出现在时间线（notify 行）', () => {
    const withNotify: ApprovalFlowIndependentNode = {
      ...parallelContainer,
      steps: [
        { type: 'notify', id: 'n0', name: '开工提醒', members: [member('周报组')] },
        ...parallelContainer.steps,
      ],
    }
    const r = rebuildChain(flowWith(withNotify))
    // 提醒已摆进时间线（pushNotify），主链停在容器
    const notifyRow = r.chain.find(row => row.some(i => i.notify))
    expect(notifyRow).toBeDefined()
    expect(r.stepIds).not.toContain('after')
  })

  it('快照压缩保留 parallel 标记（compactFlowSnapshot 不丢字段）', async () => {
    const { compactFlowSnapshot } = await import('@/types/approval')
    const { flow } = compactFlowSnapshot(flowWith(parallelContainer))
    const node = flow.find(n => n.id === 'ind-parallel') as ApprovalFlowIndependentNode
    expect(node?.parallel).toBe(true)
  })
})
