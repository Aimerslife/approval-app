import type { ApprovalFlow } from '@/types/approval'
import { describe, expect, it, vi } from 'vitest'
import { planArrivedDataUpdates, resolveDataUpdateValue } from '@/utils/dataUpdateSteps'
// 差分执行器：planArrivedDataUpdates / resolveDataUpdateValue 都是纯函数（见文件头）
// I/O 依赖（pocketbase 客户端 / api / collection）在本文件里用不到，mock 掉保证 node 环境可跑
vi.mock('@/pocketbase', () => ({ default: {} }))
vi.mock('@/api/api', () => ({ updateBiRowFields: vi.fn() }))
vi.mock('@/utils/collection', () => ({ updateApprovalOrder: vi.fn() }))

/** 一个 dataUpdate 节点（id 唯一；spec 可覆盖） */
function duNode (id: string, spec: { enabled?: boolean, fields?: { field: string, value: string }[] } = {}) {
  return {
    id,
    type: 'dataUpdate',
    name: `改${id}`,
    spec: {
      enabled: spec.enabled ?? true,
      fields: spec.fields ?? [{ field: '评估结论', value: 'OK' }],
    },
  } as never
}

function flowOf (...nodes: never[]): ApprovalFlow {
  return nodes as unknown as ApprovalFlow
}

describe('planArrivedDataUpdates（到达差分：新到达 / 同轮去重 / 驳回重写）', () => {
  it('新到达 → 进 pending（建单即到达的场景）', () => {
    const flow = flowOf(duNode('du1'))
    const plan = planArrivedDataUpdates({ flow, before: [], after: ['du1'] })
    expect(plan.pending.map(p => p.stepId)).toEqual(['du1'])
    expect(plan.skipped).toEqual([])
  })

  it('同轮重复到达只执行一次（一次推进同一环只执行一次）', () => {
    const flow = flowOf(duNode('du1'))
    const plan = planArrivedDataUpdates({ flow, before: [], after: ['du1', 'du1'] })
    expect(plan.pending).toHaveLength(1)
  })

  it('⚠️ 没有已到达闸：驳回重走到同一环**再执行**（before 里已有它的 id 也照样进 pending）', () => {
    const flow = flowOf(duNode('du1'), duNode('ap1'))
    // before = 驳回前的链路（du1 已到过）；after = 驳回后重走的链路，du1 又出现在新那一段
    const plan = planArrivedDataUpdates({ flow, before: ['du1', 'ap1'], after: ['du1', 'ap1', 'du1'] })
    expect(plan.pending.map(p => p.stepId)).toEqual(['du1'])
  })

  it('公共前缀内的不重复执行（未新到达）', () => {
    const flow = flowOf(duNode('du1'))
    const plan = planArrivedDataUpdates({ flow, before: ['du1'], after: ['du1'] })
    expect(plan.pending).toHaveLength(0)
  })

  it('未启用的环不执行，给 skip 理由', () => {
    const flow = flowOf(duNode('du1', { enabled: false }))
    const plan = planArrivedDataUpdates({ flow, before: [], after: ['du1'] })
    expect(plan.pending).toHaveLength(0)
    expect(plan.skipped).toHaveLength(1)
    expect(plan.skipped[0].why).toContain('未启用')
  })

  it('没配字段的不执行，给 skip 理由', () => {
    const flow = flowOf(duNode('du1', { fields: [] }))
    const plan = planArrivedDataUpdates({ flow, before: [], after: ['du1'] })
    expect(plan.pending).toHaveLength(0)
    expect(plan.skipped[0].why).toContain('没有配置')
  })

  it('链路里非 dataUpdate 的环不进 pending', () => {
    const flow = flowOf(duNode('du1'))
    const plan = planArrivedDataUpdates({ flow, before: [], after: ['someApproval', 'du1'] })
    expect(plan.pending.map(p => p.stepId)).toEqual(['du1'])
  })
})

describe('resolveDataUpdateValue（{:列名} 占位符解析）', () => {
  it('命中：{:列名} 换成上下文里的值', () => {
    const out = resolveDataUpdateValue('{:评估结论}-{:SKU}', { 评估结论: '通过', SKU: 'A001' })
    expect(out.text).toBe('通过-A001')
    expect(out.unknown).toEqual([])
  })

  it('取不到的列替换为空串并上报 unknown（不静默）', () => {
    const out = resolveDataUpdateValue('x{:不存在}y', {})
    expect(out.text).toBe('xy')
    expect(out.unknown).toEqual(['不存在'])
  })

  it('没有占位符的原样返回；null/undefined 上下文值按空串', () => {
    expect(resolveDataUpdateValue('固定值', {}).text).toBe('固定值')
    expect(resolveDataUpdateValue('{:空值}', { 空值: null }).text).toBe('')
  })
})
