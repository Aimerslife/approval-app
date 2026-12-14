import type { ApprovalChainItem, ApprovalFlow, ApprovalFlowIndependentNode, NodeDecision } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { rebuildChain, subApprovalStateOf } from '@/types/approval'

/*
 * 「独立审批」容器引擎行为（2026-12-11 **恢复运行期门控**，回退 12-08 的全并行）：
 *   · 串行容器（parallel 缺省）：上一环**全员**提交才解锁/拍出下一环
 *     （用户口径「前面的环节还没收集完，后面的环节不该出现」）；
 *   · 并行容器（parallel: true）：内部环节**同时拍平、同时解锁**，各办各的互不等待；
 *   · 容器**不阻塞主链**（rebuildChain 到达即继续，waiting 标记不写 —— 12-08 口径保留）。
 * 环内成员仍各自提交各自的结论（by 对号回填），全员办完只是展示口径的完成。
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

describe('串行容器（会签游标）', () => {
  it('零流水：只有第一环拍平解锁，第二环不出现（前面的环节还没收集，后面的不出现）', () => {
    const reached = new Set(rebuildChain(flowWith(serialContainer)).stepIds)
    const states = subApprovalStateOf(flowWith(serialContainer), [], reached)
    const st = states.find(s => s.nodeId === 'ind-serial')
    expect(st?.reached).toBe(true)
    // 游标停在第一环：只有它可见可办
    expect(st?.steps).toHaveLength(1)
    expect(st?.steps?.[0]?.id).toBe(subId('ind-serial', 's1'))
    expect(st?.steps?.[0]?.unlocked).toBe(true)
  })

  it('第一环只交了一人：第二环仍不出现', () => {
    const decisions = [decisionOf(subId('ind-serial', 's1'), '甲')]
    const reached = new Set(rebuildChain(flowWith(serialContainer), decisions).stepIds)
    const states = subApprovalStateOf(flowWith(serialContainer), decisions, reached)
    const st = states.find(s => s.nodeId === 'ind-serial')
    expect(st?.steps).toHaveLength(1)
  })

  it('第一环全员提交：第二环拍平并解锁', () => {
    const decisions: NodeDecision[] = [
      decisionOf(subId('ind-serial', 's1'), '甲'),
      decisionOf(subId('ind-serial', 's1'), '乙'),
    ]
    const reached = new Set(rebuildChain(flowWith(serialContainer), decisions).stepIds)
    const states = subApprovalStateOf(flowWith(serialContainer), decisions, reached)
    const st = states.find(s => s.nodeId === 'ind-serial')
    expect(st?.steps).toHaveLength(2)
    expect(st?.steps?.[1]?.id).toBe(subId('ind-serial', 's2'))
    expect(st?.steps?.[1]?.unlocked).toBe(true)
  })

  it('容器不阻塞主链：第一环有人未交时 after 已到达（waiting 标记不写）', () => {
    const decisions = [decisionOf(subId('ind-serial', 's1'), '甲')]
    const r = rebuildChain(flowWith(serialContainer), decisions)
    expect(r.stepIds).toContain('after')
    const ringRow = r.chain.find(row => row.some(i => i.independent)) ?? []
    expect(ringRow.some(i => i.independent?.waiting === true)).toBe(false)
  })
})

describe('并行会签容器（independent.parallel）', () => {
  it('到达即全员待办：全部环节同时拍平、恒解锁', () => {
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

  it('有人未提交不影响其它环节可见性（并行各办各的）', () => {
    const decisions = [decisionOf(subId('ind-parallel', 'p1'), '甲')]
    const reached = new Set(rebuildChain(flowWith(parallelContainer), decisions).stepIds)
    const states = subApprovalStateOf(flowWith(parallelContainer), decisions, reached)
    const st = states.find(s => s.nodeId === 'ind-parallel')
    expect(st?.steps).toHaveLength(2)
    for (const s of st?.steps ?? []) {
      expect(s.unlocked).toBe(true)
    }
  })

  it('有人未提交：主链不停（after 已到达），环不带 waiting 标记，进度照常冗余', () => {
    // 只交了第一环的「甲」；乙 / 丙 / 丁 都没交
    const decisions = [decisionOf(subId('ind-parallel', 'p1'), '甲')]
    const r = rebuildChain(flowWith(parallelContainer), decisions)
    expect(r.stepIds).toContain('ind-parallel')
    // 容器不阻塞主链 —— after（戊的环节）已经到达
    expect(r.stepIds).toContain('after')
    const ringRow = r.chain.find(row => row.some(i => i.independent)) ?? []
    // waiting 标记已退役：新单不再写
    expect(ringRow.some(i => i.independent?.waiting === true)).toBe(false)
    // 进度快照随环冗余：第一环 1/2，第二环 0/2
    expect(ringRow[0]?.independent?.progress).toEqual([
      { name: '环节-p1', done: 1, total: 2 },
      { name: '环节-p2', done: 0, total: 2 },
    ])
  })

  it('内部全部环节各自全员提交后主链继续（结论 pass/reject 混合不影响走向）', () => {
    // 结论刻意混合：p1 甲通过、乙驳回；p2 丙驳回、丁通过 —— 主链走向与结论无关
    const decisions: NodeDecision[] = [
      decisionOf(subId('ind-parallel', 'p1'), '甲', 'pass'),
      decisionOf(subId('ind-parallel', 'p1'), '乙', 'reject'),
      decisionOf(subId('ind-parallel', 'p2'), '丙', 'reject'),
      decisionOf(subId('ind-parallel', 'p2'), '丁', 'pass'),
    ]
    const r = rebuildChain(flowWith(parallelContainer), decisions)
    expect(r.stepIds).toContain('after')
    // waiting 标记不再写
    const ringRow = r.chain.find(row => row.some(i => i.independent)) ?? []
    expect(ringRow.some(i => i.independent?.waiting === true)).toBe(false)
    // 主链推进到 after：currentStep 指向它（戊未办）
    expect(r.chain[r.currentStep]?.some(i => i.name === '戊')).toBe(true)
  })

  it('容器内部「飞书提醒」：容器到达时出现在时间线（notify 行），主链不受阻', () => {
    const withNotify: ApprovalFlowIndependentNode = {
      ...parallelContainer,
      steps: [
        { type: 'notify', id: 'n0', name: '开工提醒', members: [member('周报组')] },
        ...parallelContainer.steps,
      ],
    }
    const r = rebuildChain(flowWith(withNotify))
    // 提醒已摆进时间线（pushNotify）；容器不阻塞主链，after 同时已到达
    const notifyRow = r.chain.find(row => row.some(i => i.notify))
    expect(notifyRow).toBeDefined()
    expect(r.stepIds).toContain('after')
  })

  it('快照压缩保留 parallel 标记（compactFlowSnapshot 不丢字段）', async () => {
    const { compactFlowSnapshot } = await import('@/types/approval')
    const { flow } = compactFlowSnapshot(flowWith(parallelContainer))
    const node = flow.find(n => n.id === 'ind-parallel') as ApprovalFlowIndependentNode
    expect(node?.parallel).toBe(true)
  })

  /*
   * **单环并行容器**（2026-12-07 简单模式修复的产物形态）：模板里的「并行会签」卡片
   * 没画内部流程、成员直接配在卡片上 —— 编译期（utils/approvalFlow）把它包成
   * 「steps 只有一环 + parallel: true」的容器。这里断言这种形态在引擎 / 派生 /
   * 页面口径上与多环容器行为一致：恒解锁、不阻塞主链。
   */
  describe('单环并行容器（简单模式并行卡片编译产物）', () => {
    const singleRingContainer: ApprovalFlowIndependentNode = {
      id: 'ind-single',
      type: 'independent',
      name: '部门责任确认',
      members: [],
      parallel: true,
      steps: [ring('ind-single', ['甲', '乙', '丙'])],
    }

    it('到达即全员待办：唯一一环恒解锁，页面按环出卡（steps 非空）', () => {
      const reached = new Set(rebuildChain(flowWith(singleRingContainer)).stepIds)
      const states = subApprovalStateOf(flowWith(singleRingContainer), [], reached)
      const st = states.find(s => s.nodeId === 'ind-single')
      expect(st?.reached).toBe(true)
      // steps 非空 = 页面（singleJudge deriveOrderRows）走「按环出卡」的渲染分支
      expect(st?.steps).toHaveLength(1)
      expect(st?.steps?.[0]?.unlocked).toBe(true)
      expect(st?.steps?.[0]?.members.map(m => m.name)).toEqual(['甲', '乙', '丙'])
    })

    it('有人未提交时主链照常走（waiting 标记已退役），全部提交后不变', () => {
      // 只交了「甲」：主链不停（容器不阻塞主链）
      const partial = rebuildChain(flowWith(singleRingContainer), [decisionOf(subId('ind-single', 'ind-single'), '甲')])
      expect(partial.stepIds).toContain('after')
      const waitingRow = partial.chain.find(row => row.some(i => i.independent)) ?? []
      expect(waitingRow.some(i => i.independent?.waiting === true)).toBe(false)

      // 全员交齐：主链同样走到 after（行为与有人未交一致）
      const all: NodeDecision[] = [
        decisionOf(subId('ind-single', 'ind-single'), '甲'),
        decisionOf(subId('ind-single', 'ind-single'), '乙'),
        decisionOf(subId('ind-single', 'ind-single'), '丙'),
      ]
      const done = rebuildChain(flowWith(singleRingContainer), all)
      expect(done.stepIds).toContain('after')
      const settledRow = done.chain.find(row => row.some(i => i.independent)) ?? []
      expect(settledRow.some(i => i.independent?.waiting === true)).toBe(false)
    })

    it('组合 id 形如 `${id}:${id}`（子环节 id 沿用卡片 id），流水按它对号', () => {
      const reached = new Set(rebuildChain(flowWith(singleRingContainer)).stepIds)
      // 甲交了 → 容器进度 1/3；子环节 key = `ind-single:ind-single`
      const states1 = subApprovalStateOf(
        flowWith(singleRingContainer),
        [decisionOf('ind-single:ind-single', '甲')],
        reached,
      )
      const st1 = states1.find(s => s.nodeId === 'ind-single')
      expect(st1?.doneCount).toBe(1)
      expect(st1?.steps?.[0]?.id).toBe('ind-single:ind-single')
    })
  })
})
