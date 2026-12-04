import type { ApprovalOrder } from '@/types/approval'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadResponsibilities } from '@/utils/collection'
import { type ResponsibilityRow, responsibilityRowOf, responsibilitySentence, responsibilitySentenceByReason } from '@/utils/responsibility'

/**
 * 「责任划分」规则的全局缓存（呆滞库存摊责比率，维护入口在角色设置页）。
 *
 * 为什么抽成 store：摊责信息要在多处显示 —— 表格列（home / mine）、审批详情流程区
 * （ApprovalDetailView）、审批页时间线上方（approvalPage）。各自进场各拉一次会打出
 * 几份相同请求，而规则很少变；全局缓存一份，谁先进场谁拉，其余直接读。
 *
 * 数据口径不变：`loadResponsibilities` 维护表为准、空表回落制度默认 24 条、读失败回落默认清单。
 */
export const useResponsibilityStore = defineStore('responsibility', () => {
  /** 全部规则（维护表优先，空表/读失败回落默认清单） */
  const rows = ref<ResponsibilityRow[]>([])
  /** 首次拉取在飞：并发调用共享同一次请求，不打重复 */
  const loading = ref(false)
  /** 是否拉过至少一次（未拉过时 ensure 会发起请求） */
  const ready = ref(false)

  async function ensure (): Promise<void> {
    if (ready.value || loading.value) {
      return
    }
    loading.value = true
    try {
      rows.value = (await loadResponsibilities()).rows
      ready.value = true
    } catch (error) {
      // loadResponsibilities 内部已回落默认清单，这里兜的是意外抛出：失败就允许下次重试
      console.error('[responsibilityStore] 责任划分清单读取失败:', error)
    } finally {
      loading.value = false
    }
  }

  /**
   * 单据 → 摊责句子：「运营承担40%，开发承担60%」。
   * 口径见 utils/responsibility 的 responsibilityRowOf（决策倒序取最近一次原因，
   * 老表单 extra.reason / 选项树 extra.option_text 双形态）；
   * 没选过原因 / 规则表里没配 → ''（调用方不显示这一列 / 这一块）。
   */
  function sentenceOf (order: ApprovalOrder | null | undefined): string {
    return responsibilitySentence(responsibilityRowOf(order, rows.value))
  }

  /**
   * 原因文本 → 摊责句子：流程节点卡片（ApprovalNode）用 ——
   * 节点手里只有本环办理的原因文本（decisionReasonOf 提取），没有整单；没配规则 → ''（不显示）。
   */
  function sentenceByReason (reason: string | null | undefined): string {
    return responsibilitySentenceByReason(reason, rows.value)
  }

  return { rows, ready, ensure, sentenceOf, sentenceByReason }
})
