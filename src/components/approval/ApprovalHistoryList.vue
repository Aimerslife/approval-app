<template>
  <div v-for="(g, gi) in sortedHistory" :key="g.step" class="mb-2 last:mb-0">
    <div class="text-[12px] font-weight-medium mb-1">
      {{ g.step }}

      <span
        v-if="showLatest && history.length > 1 && gi === history.length - 1"
        class="text-[11px] text-medium-emphasis"
      >（最新）</span>
    </div>

    <div class="sj-group-rows d-flex flex-column ga-1">
      <div
        v-for="(e, i) in g.entries"
        :key="`${e.name}-${i}`"
        class="d-flex align-center ga-2"
      >
        <span class="result-dot" :style="{ background: `rgb(var(--v-theme-${approvalResultColor(e.result)}))` }" />

        <span>
          {{ e.name }}：<span class="font-weight-medium">{{ e.label }}</span>
          <template v-if="e.opinion"><span class="text-medium-emphasis">（{{ e.opinion }}）</span></template>
        </span>

        <span v-if="formatHandledAt(e)" class="text-[11px] text-medium-emphasis">
          {{ formatHandledAt(e) }}
        </span>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import dayjs from 'dayjs'
  import { approvalResultColor } from '@/utils/approvalResultColor'

  /**
   * 「已提交审批结论」列表（环名分组 + 结论语义色点 + 意见 + 办理时间）—— 全站唯一实现。
   *
   * 之前这份版式在 /singleJudge 的办理弹窗与结论详情弹窗里各复制一份（~20 行 × 2），
   * 收编成组件后改版式只动这一处；结论语义色走 utils/approvalResultColor 共享口径。
   */
  /** 一条已提交结论（结构化：姓名 / 结论码 / 文案 / 意见 / 办理时间，渲染侧自己组版式与着色） */
  export interface HistoryEntry {
    name: string
    result: string
    label: string
    opinion: string
    /** 办理时间（ISO 字符串）；父级没传时退回 at（独立审批派生数据用这个键），都没有就不显示 */
    handled_at?: string
    at?: string
  }

  const props = withDefaults(defineProps<{
    /** 已提交结论（按环节分组，派生侧保证组序 = 环节序） */
    history: Array<{ step: string, entries: HistoryEntry[] }>
    /** 多环时给最后一组带「（最新）」标记（只读详情用；办理弹窗不需要） */
    showLatest?: boolean
  }>(), { showLatest: false })

  /** 条目上的时间值（兼容 handled_at / at 两种键，都是 ISO 字符串） */
  function timeOf (e: HistoryEntry): string {
    return String(e.handled_at || e.at || '')
  }

  /** 办理时间 → 展示文案；没传 / 脏数据返回空串（模板整块不渲染） */
  function formatHandledAt (e: HistoryEntry): string {
    const raw = timeOf(e)
    if (!raw) return ''
    const d = dayjs(raw)
    return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : ''
  }

  /**
   * 按办理时间倒序（新的在前）：环节分组顺序不动（那是流程序），只排每组内部的条目；
   * 老数据没有时间时按 0 处理，保持原顺序沉在末尾，不破坏既有类型与父级传参。
   */
  const sortedHistory = computed(() => props.history.map(g => ({
    ...g,
    // eslint-disable-next-line unicorn/no-array-sort -- 排的是 entries 的副本，不动 props 传进来的数组
    entries: [...g.entries].sort((a, b) => {
      const ta = dayjs(timeOf(a))
      const tb = dayjs(timeOf(b))
      return (tb.isValid() ? tb.valueOf() : 0) - (ta.isValid() ? ta.valueOf() : 0)
    }),
  })))
</script>

<style scoped lang="scss">
/* 结论语义色点：通过=success / 驳回=error / 其它=primary（颜色值走 approvalResultColor 内联 style） */
.result-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* 环节分组行：挂一条主色细竖线，「环名 → 成员结论行」的归属与时间线 ind-members 同款 */
.sj-group-rows {
  margin-left: 5px;
  padding-left: 9px;
  border-left: 2px solid rgba(var(--v-theme-primary), 0.25);
}
</style>
