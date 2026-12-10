import type { FlowGraph } from '@/types/approval'
import { ref, type Ref } from 'vue'
import { flowToChain } from '@/types/approval'
import { ensureRejectLoopBack, graphToFlowFrom } from '@/utils/approvalFlow'
import { markDiscardSegments } from '@/utils/approvalRuntime'
import { addApproval, updateApprovalModel } from '@/utils/collection'

/**
 * 审批流模板「保存」的**唯一实现**（createStream.vue 画布页专用）。
 *
 * 为什么抽出来：保存链路 = 画布校验 → 自动补回退分支 → 弃置段烙印 → 拍平 chain → 写库，
 * 一旦哪天要支持「另存为副本 / 批量导入」，这段必须能脱离页面组件复用；
 * 且校验失败时的定位（saveError + 提示文案）与写库状态（saving）也都是保存语义的一部分。
 *
 * 链路顺序约定（改顺序前想清楚）：
 * 1. graphToFlowFrom：画布 → flow，同时做全部结构校验（出错即中止，调用方拿 errorNodeId 定位）；
 * 2. ensureRejectLoopBack：每个审批环节自动补「驳回 → 回退上一级」分支（要求 flow 已成形）；
 * 3. markDiscardSegments：编译期判定的弃置子树直接写进 flow（步骤 discard:true），
 *    运行期按标记认段，不再依赖形态推测（见 utils/approvalRuntime）；
 * 4. flowToChain：拍平的线性链路，保证旧列表/编辑页仍能渲染。
 */
export function useStreamSave (options: {
  /** 画布节点 / 连线（本 composable 只读它们，转换在这里完成） */
  nodes: Ref<any[]>
  edges: Ref<any[]>
  /** 模板名（保存前已由调用方校验非空） */
  streamName: Ref<string>
  /** 启停状态 */
  status: Ref<boolean>
  /** 编辑模式下的模板 id；空串 = 新建 */
  editId: Ref<string>
  /** 校验失败时写回（页面拿它标红节点 / 高亮连线 / 定位视图） */
  saveError: Ref<{ message: string, nodeId?: string, edgeId?: string } | null>
  /** 提示回调（页面的 snackbar） */
  onMessage: (text: string, color: 'success' | 'error' | 'warning') => void
  /** 画布序列化（vue-flow 运行时字段剥离在页面侧，这里只要结果） */
  serializeGraph: () => FlowGraph
  /** 保存成功后回调（页面据此 markClean / 关抽屉 / 新建后 resetAll） */
  onSaved?: () => void
}) {
  /** 保存中：防止连点造成重复写入 */
  const saving = ref(false)

  /**
   * 保存当前画布为审批流模板。
   *
   * @returns 是否保存成功（校验失败 / 写库失败都是 false，此时 saveError 或提示已就位）
   */
  async function saveStream (): Promise<boolean> {
    if (!options.streamName.value.trim()) {
      options.onMessage('请输入审批流名称', 'warning')
      return false
    }
    // 办理选项已改「审批类型自动匹配」（不再读逐环节配的选项树），树残留数据的
    // dangling 不再影响办理，这里不再拦截（normalizeOptionGroups 编译期的静默剔除无害）。
    const { flow: rawFlow, error, errorNodeId, errorEdgeId } = graphToFlowFrom(options.nodes.value, options.edges.value, { allowEmptyMembers: true })
    if (error) {
      options.saveError.value = { message: error, ...(errorNodeId ? { nodeId: errorNodeId } : {}), ...(errorEdgeId ? { edgeId: errorEdgeId } : {}) }
      // 文案里带上环节名：画布上有几十个框，只说「请检查连线」等于没说
      const node = errorNodeId ? options.nodes.value.find(n => n.id === errorNodeId) : undefined
      const title = node ? String(node.data?.title ?? '') : ''
      options.onMessage(title ? `环节「${title}」：${error}` : error, 'warning')
      return false
    }
    options.saveError.value = null
    saving.value = true
    try {
      // 每个审批环节自动补「驳回 → 回退到上一级」分支：
      // 这是「每个环节都该有」的通用能力，不要求配置者在画布上逐个手画回退连线
      const flow = ensureRejectLoopBack(rawFlow)
      // 弃置段烙印：编译期判定的弃置子树直接写进 flow（步骤 discard:true），
      // 运行期按标记认段，不再依赖形态推测（见 utils/approvalRuntime 的 markDiscardSegments）
      markDiscardSegments(flow)
      // chain 是拍平后的线性链路，保证旧的列表/编辑页仍能渲染；
      // flow 是带分支与条件的完整结构；graph 是画布快照，供下次编辑还原。
      const chain = flowToChain(flow)
      const payload = { chain, flow, graph: options.serializeGraph() }
      await (options.editId.value
        ? updateApprovalModel(options.editId.value, {
            name: options.streamName.value,
            status: Number(options.status.value),
            chain: payload,
          })
        : addApproval(options.streamName.value, Number(options.status.value), payload))
      options.onMessage(options.editId.value ? '审批流保存成功' : '审批流创建成功', 'success')
      options.onSaved?.()
      return true
    } catch {
      options.onMessage('保存失败，请稍后重试', 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  return { saving, saveStream }
}
