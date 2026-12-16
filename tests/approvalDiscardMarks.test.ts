import type { ApprovalBranch, ApprovalFlow } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { discardMarksOf, markDiscardSegments } from '@/utils/approvalRuntime'
import { badgeMetaOf, badgeTextOfValue, badgeValueOfText, isDiscardBadge, isNormalBadge } from '@/utils/templateBadge'

/*
 * 「弃置审批段」标注的回归测试。
 *
 * 形态数据来自真实单据 1796778783503 的排查（2026-12-09）：
 * 「部分接收且有剩余」分支（result=part_receive + qty<库存上限）下的剩余处置段
 * （审批 → 平台仓通知）不算弃置入口，整段没有背景与「进入弃置流程」标志。
 */

/** 一个最小审批步骤 */
function step (id: string, name?: string) {
  return { id, ...(name ? { name } : {}) }
}

/** 绑结论码的分支 */
function branchOf (code: string, steps: ApprovalBranch['steps']): ApprovalBranch {
  return ({ id: `b-${code}`, name: code, conditions: [{ field: 'result', op: 'eq', value: code }], steps }) as ApprovalBranch
}

describe('discardMarksOf', () => {
  it('discard 入口子树照旧识别（既有口径不回归）', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [branchOf('discard', [step('s10', '弃置审批'), step('s11', '清仓通知'), { id: 's12', type: 'notify', name: '平台仓' }])],
      },
    ] as unknown as ApprovalFlow
    const stepIds = ['n0', 's10', 's11']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })

  it('part_receive 剩余处置段（子树含处置结论分支）算弃置段 —— 实测单 1796778783503', () => {
    // 与真实单据同构：接收环节下的 part_receive 分支 → 审批 → 内层 dispose 分支 → 通知
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [
          branchOf('receive', []),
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
    ] as unknown as ApprovalFlow
    // s492（审批）与 s519（平台仓通知）真实出现在链路上
    const stepIds = ['s423', 's492', 's519']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })

  it('part_receive 分支子树无处置结论（如剩余转交其它团队）不算弃置段', () => {
    const flow = [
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
              step('s492', '审批'),
              { id: 'n2', type: 'branch', branches: [branchOf('pick_team', [step('s519', '其它团队')])] },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow
    const stepIds = ['s423', 's492', 's519']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    expect(marks).toEqual([undefined, undefined, undefined])
  })

  it('空子树的 part_receive 分支（配了内容也没写）不算弃置段', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [branchOf('part_receive', [])],
      },
    ] as unknown as ApprovalFlow
    const stepIds = ['s423']
    const marks = discardMarksOf({ chain: [[]], stepIds, flow })
    expect(marks).toEqual([undefined])
  })

  it('既没有弃置入口也没有引用段的单据没有弃置段（不退到下标兜底）', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [branchOf('pass', [step('s2', '财务审批')])],
      },
    ] as unknown as ApprovalFlow
    const stepIds = ['n0', 's2', 's3', 's4']
    const marks = discardMarksOf({ chain: [[], [], [], []], stepIds, flow })
    expect(marks).toEqual([undefined, undefined, undefined, undefined])
  })

  /*
   * 实测单 1796806976609（2026-12-09，美2组模板）：part_receive 剩余段的**前半截**
   * 是「团队轮询 → 规划接收团队 → 部门轮询」（出线绑 receive/not_receive/part_receive），
   * 还在找人来接收，不是弃置；只有 dispose 出口之后（处置审批/平台仓）才是真弃置尾巴。
   * 旧口径整段标弃置，用户报「团队轮询现在标志为弃置环节」。
   */
  it('part_receive 剩余段里的接收协商环节（团队/部门轮询）不算弃置 —— 实测单 1796806976609', () => {
    // 与真实单据同构：轮询环 → 出线组（全部/不接收/部分接收）→ 规划接收团队 → dispose 尾巴
    const negotiationBranches = (id: string): unknown => ({
      id,
      type: 'branch',
      branches: [
        branchOf('receive', []),
        branchOf('not_receive', []),
        branchOf('part_receive', []),
        branchOf('reject', []),
      ],
    })
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b-part',
            name: '部分保留',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@总库存数量' },
            ],
            steps: [
              step('s427', '团队轮询 第 1 环'),
              negotiationBranches('s428'),
              step('s429', '规划接收团队'),
              {
                id: 's430',
                type: 'branch',
                branches: [
                  branchOf('pick_members', []),
                  branchOf('reject', []),
                ],
              },
              {
                // dispose 尾巴：处置审批 → 平台仓
                id: 'exits',
                type: 'branch',
                branches: [branchOf('dispose', [step('s439', '处置审批'), step('s445', '平台仓')])],
              },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow
    // 真实链路：轮询环已到达（当前待办），dispose 尾巴还没走到
    const stepIds = ['s423', 's427', 's439', 's445']
    const marks = discardMarksOf({ chain: [[], [], [], []], stepIds, flow })
    // 轮询环不标；处置尾巴照标（走到的单子上仍是弃置段）
    expect(marks[1]).toBeUndefined()
    expect(marks[2]).toEqual({ seq: 0, size: 2 })
    expect(marks[3]).toEqual({ seq: 1, size: 2 })
  })

  it('旧烙印的存量快照：轮询环节带着 discard:true 也不标（读取时排除）', () => {
    // 建单期快照已烙旧标记（整段烙印时期保存的模板）—— 读取侧兜底
    const flow = markDiscardSegments([
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b-part',
            name: '部分保留',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@总库存数量' },
            ],
            steps: [
              step('s427', '团队轮询 第 1 环'),
              // 编译后的真实形态：结论绑在**紧随其后的出线组节点**上（不是裸分支平铺）
              { id: 's428', type: 'branch', branches: [branchOf('receive', [step('s430', '下一轮')])] },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow)
    // 手动给轮询环补上旧烙印（模拟存量快照）
    ;(flow[0] as any).branches[0].steps[0].discard = true
    const stepIds = ['s423', 's427']
    const marks = discardMarksOf({ chain: [[], []], stepIds, flow })
    expect(marks).toEqual([undefined, undefined])
  })

  /*
   * 标志（badge）**不参与**弃置段渲染（2026-12-10 与需求对齐，见 utils/templateBadge）：
   * 它只是模板管理页的分类标签。弃置段看的是单据内部的流程结构 —— 审批真正走到
   * 弃置环节的那几环标出来，badge 打什么都不影响（曾被误做成整单开关，本组用例防回归）。
   */
  it('badge 不影响弃置段渲染：normal 也不关、discard 也不开（只看结构）', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [branchOf('discard', [step('s10', '弃置审批'), step('s11', '清仓通知')])],
      },
    ] as unknown as ApprovalFlow
    const stepIds = ['n0', 's10', 's11']
    // 结构命中弃置子树 → 无论打什么标志都照标（normal 不能关掉它）
    expect(discardMarksOf({ chain: [[], [], []], stepIds, flow })[1]).toEqual({ seq: 0, size: 2 })
    expect(discardMarksOf({ chain: [[], [], []], stepIds, flow, badge: 'normal' })[1]).toEqual({ seq: 0, size: 2 })
    expect(discardMarksOf({ chain: [[], [], []], stepIds, flow, badge: 'discard' })[1]).toEqual({ seq: 0, size: 2 })
    // 结构未命中 → 无论打什么标志都不标（discard 不能凭空造段）
    const plain = [
      { id: 'n1', type: 'branch', branches: [branchOf('pass', [step('s2', '财务审批')])] },
    ] as unknown as ApprovalFlow
    expect(discardMarksOf({ chain: [[], []], stepIds: ['n0', 's2'], flow: plain })).toEqual([undefined, undefined])
    expect(discardMarksOf({ chain: [[], []], stepIds: ['n0', 's2'], flow: plain, badge: 'discard' })).toEqual([undefined, undefined])
  })

  /*
   * 实测单 1796868280382（2026-12-10，美1组模板，badge='normal'）：用户报「走到弃置环节
   * 没有标志与背景」。根因是 badge 门控把结构命中的段整体关掉了（功能已撤销）——
   * 这张单的 s481（部分接收有剩余 → 剩余处置审批）按结构口径**就在弃置子树里**，
   * 撤销门控后必须照标。此处按真实单据的形态收窄复刻：s481 的父分支是业务条件路由
   * （仓位+金额，名字叫「弃置」但不是结论出口），它整体落在 part_receive 剩余段之下。
   */
  it('part_receive 剩余段里的业务条件路由审批（s481 形态）算弃置段 —— 实测单 1796868280382', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b-part',
            name: '部分保留',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@总库存数量' },
            ],
            steps: [
              // s425：带烙印的分支组节点（轮询/协商出口都在它下面，按协商口径排除）
              { id: 's425', type: 'branch', discard: true, branches: [branchOf('receive', []), branchOf('pass', [])] },
              step('s427', '团队轮询'),
              // 协商出线组（receive/not_receive/part_receive）：轮询形态，结论绑在紧随其后的组节点上
              {
                id: 's428',
                type: 'branch',
                branches: [branchOf('receive', []), branchOf('not_receive', []), branchOf('part_receive', [])],
              },
              // 业务条件路由的「弃置」分支（仓位+金额）→ 剩余处置审批 → 平台仓
              {
                id: 'biz-route',
                type: 'branch',
                branches: [
                  {
                    id: 'b-discard-biz',
                    name: '弃置',
                    conditions: [{ field: '仓位', op: 'contains', value: ['本地仓'] }],
                    steps: [step('s481', '处置审批'), step('s482', '平台仓')],
                  },
                ],
              },
              // dispose 结论出口的处置段（真实单里协商后的另一条尾巴）
              { id: 'exits', type: 'branch', branches: [branchOf('dispose', [step('s439', '处置审批'), step('s445', '平台仓')])] },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow
    // 真实链路：协商环节已走，业务路由审批 s481 已办，平台仓 s482 是当前待办
    const stepIds = ['s427', 's481', 's482']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    // 协商环节不标；s481/s482（业务路由的处置段）照标 —— badge='normal' 也不能拦
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
    const marksNormal = discardMarksOf({ chain: [[], [], []], stepIds, flow, badge: 'normal' })
    expect(marksNormal[1]).toEqual({ seq: 0, size: 2 })
  })

  /*
   * 实测单 1797323012143（2026-12-15，美2组模板）：part_receive 剩余段（b555「保留（部分保留）」）
   * 的**前半截是善后**——「数据修改1（写淘汰团队）→ 责任审批-其他原因（独立容器大矩阵）」
   * 在弃置/轮询分流组（s428）之前，处置结论藏在分流组的**深层**（轮询支里的 dispose 出线）。
   * 旧口径整棵子树收下，把「进入弃置流程」标志提前挂到数据修改1 上（用户报「还没进入
   * 弃置环节就有背景色」）。收窄后：善后前缀不标，从分流组起才算弃置段。
   */
  it('part_receive 剩余段的善后前缀（数据修改1/责任审批）不算弃置 —— 实测单 1797323012143', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b555',
            name: '保留（部分保留）',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@剩余接收数量' },
            ],
            steps: [
              { id: 's425', name: '数据修改1', type: 'dataUpdate' },
              { id: 's426', type: 'branch', branches: [branchOf('reject', [])] },
              {
                id: 's427',
                name: '责任审批-其他原因',
                type: 'independent',
                steps: [{ id: 's203', type: 'branch', branches: [branchOf('reject', [])] }],
              },
              {
                id: 's428',
                type: 'branch',
                branches: [
                  // 业务命名分流（无结论码）：弃置支 → 弃置审批
                  { id: 'b638', name: '弃置', isEnd: true, steps: [step('s430', '弃置审批')] },
                  // 轮询支：处置结论藏在深层（s477 的 dispose 出线）
                  {
                    id: 'b704',
                    name: '轮询',
                    isEnd: true,
                    steps: [{ id: 's477', type: 'branch', branches: [branchOf('dispose', [step('s483', '处置审批')])] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow
    // 真实链路：善后前缀已到达，弃置审批/处置还在后面
    const stepIds = ['s425', 's427', 's430', 's483']
    const marks = discardMarksOf({ chain: [[], [], [], []], stepIds, flow })
    // 善后前缀不标；分流组起（弃置审批/处置）才是弃置段
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toBeUndefined()
    expect(marks[2]).toEqual({ seq: 0, size: 2 })
    expect(marks[3]).toEqual({ seq: 1, size: 2 })
  })

  it('存量快照的旧整段烙印：善后前缀带着 discard:true 读取时也裁掉（含组合 id 的容器前缀）', () => {
    const flow = [
      {
        id: 'n1',
        type: 'branch',
        branches: [
          {
            id: 'b555',
            name: '保留（部分保留）',
            conditions: [
              { field: 'result', op: 'eq', value: 'part_receive' },
              { field: 'qty', op: 'lt', value: '@剩余接收数量' },
            ],
            steps: [
              { id: 's425', name: '数据修改1', type: 'dataUpdate' },
              {
                id: 's427',
                name: '责任审批-其他原因',
                type: 'independent',
                steps: [{ id: 's203', type: 'branch', branches: [branchOf('reject', [])] }],
              },
              {
                id: 's428',
                type: 'branch',
                branches: [
                  { id: 'b638', name: '弃置', isEnd: true, steps: [step('s430', '弃置审批')] },
                  {
                    id: 'b704',
                    name: '轮询',
                    isEnd: true,
                    steps: [{ id: 's477', type: 'branch', branches: [branchOf('dispose', [step('s483', '处置审批')])] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as ApprovalFlow
    // 模拟旧口径整段烙印时期保存的存量快照：善后前缀也被烙了
    ;(flow[0] as any).branches[0].steps[0].discard = true
    ;(flow[0] as any).branches[0].steps[1].discard = true
    // 真实链路：数据修改1、责任审批的子环节（组合 id）与弃置审批
    const stepIds = ['s425', 's427:s203', 's430']
    const marks = discardMarksOf({ chain: [[], [], []], stepIds, flow })
    // 旧烙印被收窄后的弃置子树裁掉（直取 id 与容器前缀两条路都不认）；真段照标
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toBeUndefined()
    expect(marks[2]).toEqual({ seq: 0, size: 1 })
  })

  it('badge 字典：预设按 label 反查存码、自定义存原文、normal/discard 判定只认预设码', () => {
    // 文案 → 存储码（预设）
    expect(badgeValueOfText('正常审批流')).toBe('normal')
    expect(badgeValueOfText('弃置环节')).toBe('discard')
    expect(badgeValueOfText('模板流程')).toBe('ref')
    // 自定义原文原样存；空 = 清除
    expect(badgeValueOfText('重点跟进')).toBe('重点跟进')
    expect(badgeValueOfText('  ')).toBe('')
    // 存储码 → 展示信息：预设查表、自定义按原文（secondary）
    expect(badgeMetaOf('normal')).toEqual({ label: '正常审批流', color: 'success', preset: true })
    expect(badgeMetaOf('重点跟进')).toEqual({ label: '重点跟进', color: 'secondary', preset: false })
    expect(badgeMetaOf('')).toBeUndefined()
    expect(badgeMetaOf(null)).toBeUndefined()
    // 码 → 编辑回显：预设取 label，自定义取原文
    expect(badgeTextOfValue('normal')).toBe('正常审批流')
    expect(badgeTextOfValue('重点跟进')).toBe('重点跟进')
    // 分类比对只认预设码（自定义写成同名原文不命中）
    expect(isNormalBadge('normal')).toBe(true)
    expect(isNormalBadge(' 正常审批流 ')).toBe(false)
    expect(isNormalBadge(undefined)).toBe(false)
    expect(isDiscardBadge('discard')).toBe(true)
    expect(isDiscardBadge(' 弃置环节 ')).toBe(false)
    expect(isDiscardBadge(undefined)).toBe(false)
  })

  /*
   * 到达门控（2026-12-15，实测单 1797321003448）：单据进行中只给已到达的环节打标，
   * 走到哪亮到哪 —— 链路投影含 currentStep 之后的环，不打门控未到达的弃置环会提前带标。
   */
  const gatingFlow = [
    {
      id: 'n1',
      type: 'branch',
      branches: [branchOf('discard', [step('s10', '弃置审批'), step('s11', '清仓通知')])],
    },
  ] as unknown as ApprovalFlow
  const gatingStepIds = ['n0', 's10', 's11']

  it('进行中（currentStep=0）：弃置环未到达不标', () => {
    const marks = discardMarksOf({ chain: [[], [], []], stepIds: gatingStepIds, flow: gatingFlow, currentStep: 0 })
    expect(marks).toEqual([undefined, undefined, undefined])
  })

  it('进行中（currentStep=1）：已到达的弃置环标段首，段长按已到达部分重算', () => {
    const marks = discardMarksOf({ chain: [[], [], []], stepIds: gatingStepIds, flow: gatingFlow, currentStep: 1 })
    expect(marks[0]).toBeUndefined()
    expect(marks[1]).toEqual({ seq: 0, size: 1 })
    expect(marks[2]).toBeUndefined()
  })

  it('进行中（currentStep=2）：全段到达照旧标整段', () => {
    const marks = discardMarksOf({ chain: [[], [], []], stepIds: gatingStepIds, flow: gatingFlow, currentStep: 2 })
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })

  it('已办结（currentStep=-1）：链上各环都已到达，不设限', () => {
    const marks = discardMarksOf({ chain: [[], [], []], stepIds: gatingStepIds, flow: gatingFlow, currentStep: -1 })
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })

  it('不传 currentStep（旧调用方）：行为不变（不回归）', () => {
    const marks = discardMarksOf({ chain: [[], [], []], stepIds: gatingStepIds, flow: gatingFlow })
    expect(marks[1]).toEqual({ seq: 0, size: 2 })
    expect(marks[2]).toEqual({ seq: 1, size: 2 })
  })
})
