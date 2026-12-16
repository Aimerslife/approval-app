import type { ApprovalChainItem, ApprovalFlow, ApprovalNodeOption } from '@/types/approval'
import { describe, expect, it } from 'vitest'
import { collectStepOptionItems, collectStepResultOptions, presentableOptionsOf } from '@/types/approval'
import { ensureRejectLoopBack } from '@/utils/approvalFlow'

/**
 * injectedOnly 环节（模板没配结果分支、保存期注入 [回退, 无条件兜底] 两条）的驳回信号：
 * 「驳回」入口在办理条标题行（HandleDock），按钮按 optionItems 里的 canReject 点亮 ——
 * injectedOnly 早退返回空数组时按钮跟着消失，注入的回退分支成了死路
 * （2026-12-16 用户报「驳回功能不存在了」的根因，见 optionsOfApproval）。
 */

/** 顶层审批环节：nodes 是办理人（collectRejectTargets 按 mainOf 比对是否同一人） */
function approvalNode (id: string, name: string) {
  return {
    id,
    type: 'approval' as const,
    nodes: [{ name, type: 'manager' }] as ApprovalChainItem[],
  }
}

describe('injectedOnly 环节的驳回信号（HandleDock 标题行「驳回」按钮）', () => {
  it('有得退：补一枚空树的环节级载体把 canReject 带出去', () => {
    const flow = ensureRejectLoopBack([
      approvalNode('a1', '张三'),
      approvalNode('a2', '李四'),
    ] as ApprovalFlow)
    const items = collectStepOptionItems(flow)['a2'] ?? []
    expect(items).toHaveLength(1)
    expect(items[0]?.nodeLevel).toBe(true)
    expect(items[0]?.canReject).toBe(true)
    // 结论码表不吃进载体的空串（否则办理端的目录回落会渲染出空白选项）
    expect(collectStepResultOptions(flow)['a2']).toEqual([])
  })

  it('没得退（上一环同一个人）：照旧不给载体（同人相邻环节本就合并成一条节点，无此键）', () => {
    const flow = ensureRejectLoopBack([
      approvalNode('a1', '张三'),
      approvalNode('a2', '张三'),
    ] as ApprovalFlow)
    expect(collectStepOptionItems(flow)['a2']).toBeUndefined()
  })

  it('表单口径：presentableOptionsOf 滤掉空树载体，正常树形与未配置原样放行', () => {
    const carrier: ApprovalNodeOption = { result: '', text: '', groups: [], nodeLevel: true, canReject: true }
    const tree: ApprovalNodeOption = {
      result: '',
      text: '',
      nodeLevel: true,
      groups: [{ title: '类别', items: [{ text: '一级', link: 'pass' }] }],
    }
    expect(presentableOptionsOf([carrier])).toEqual([])
    expect(presentableOptionsOf([tree, carrier])).toEqual([tree])
    expect(presentableOptionsOf(undefined)).toEqual([])
  })
})
