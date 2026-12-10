<template>
  <!--
    BI 数据表空态/骨架（workStream + setDatas 共用）。

    背景：v-data-table 默认空态只有一行灰色 no-data-text 小字，大片表格区域空白没辨识度。
    Vuetify 4 的 loading 行与 no-data 行互斥（VDataTableRows：loading && 无 items 走 #loading
    插槽，非 loading && 无 items 才走 #no-data），所以两个插槽各挂一种形态：

      <template #loading><TableEmptyState skeleton /></template>
      <template #no-data><TableEmptyState :error="fetchError" :filter-count="activeFilterCount"
        @clear-filters="resetFilters" @retry="loadPage(true)" /></template>

    空态按优先级三态区分，图标 / 配色 / 操作按钮各不相同：
      1. 读取失败（error 非空）→ 红色警示 + 错误详情 +「重试」
      2. 筛选无结果（filterCount > 0）→ 漏斗 +「清空筛选」
      3. 暂无数据 → 数据库图标 + 补充说明
  -->
  <div class="tes">
    <!-- 取数中：脉冲骨架占位行，替代默认的「数据加载中…」一行字 -->
    <template v-if="skeleton">
      <div
        v-for="i in SKELETON_ROWS"
        :key="i"
        class="tes-skel"
        :style="{ animationDelay: `${i * 90}ms` }"
      />
    </template>

    <div v-else class="tes-empty">
      <div class="tes-icon" :class="`tes-icon--${view.tone}`">
        <v-icon :icon="view.icon" size="28" />
      </div>

      <div class="tes-title">{{ view.title }}</div>
      <div class="tes-desc">{{ view.desc }}</div>

      <v-btn
        v-if="view.action"
        class="mt-3"
        color="primary"
        :prepend-icon="view.action.icon"
        size="small"
        variant="tonal"
        @click="runAction"
      >
        {{ view.action.label }}
      </v-btn>
      <!-- 纯空态没有内置动作，宿主可用本插槽放自定义按钮（如「新建模板」） -->
      <slot v-else name="action" />
    </div>
  </div>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'

  const props = defineProps<{
    /** 骨架模式：挂 #loading 插槽时传 true，渲染占位行 */
    skeleton?: boolean
    /** 读取失败信息（非空 = 失败态，优先级最高） */
    error?: string
    /** 当前启用的筛选数量（>0 = 筛选无结果态） */
    filterCount?: number
    /** 暂无数据态的补充说明 */
    hint?: string
  }>()

  const emit = defineEmits<{
    'retry': []
    'clear-filters': []
  }>()

  const SKELETON_ROWS = 7

  const view = computed(() => {
    if (props.error) {
      return {
        tone: 'error' as const,
        icon: 'mdi-alert-circle-outline',
        title: '数据读取失败',
        desc: props.error,
        action: { label: '重试', icon: 'mdi-refresh', event: 'retry' as const },
      }
    }
    if ((props.filterCount ?? 0) > 0) {
      return {
        tone: 'filter' as const,
        icon: 'mdi-filter-off-outline',
        title: '没有符合筛选条件的数据',
        desc: '数据被当前筛选条件筛掉了 —— 试试放宽条件，或清空全部筛选',
        action: { label: '清空筛选', icon: 'mdi-filter-remove-outline', event: 'clear-filters' as const },
      }
    }
    return {
      tone: 'empty' as const,
      icon: 'mdi-database-outline',
      title: '暂无数据',
      desc: props.hint || '当前没有任何数据行',
      action: null,
    }
  })

  // 模板里 emit(view.action.event) 对联合事件类型做不了 narrowing（TS2769），
  // 在方法里按字面量分发
  function runAction () {
    const action = view.value.action
    if (!action) return
    if (action.event === 'retry') emit('retry')
    else emit('clear-filters')
  }
</script>

<style scoped>
/* 根容器铺满空态 td（插槽外层 td colspan 全宽），内容居中、视觉重心略偏上 */
.tes {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 24px 56px;
}

/* 空态竖排：图标圆底 → 标题 → 说明 → 操作按钮 */
.tes-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.tes-icon {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  margin-bottom: 10px;
  /* 不透明混色底（沿用行悬停同款口径，不引入半透明） */
  background: color-mix(in srgb, var(--ig-line) 35%, var(--ig-surface));
  color: rgba(var(--v-theme-on-surface), 0.45);
}

.tes-icon--error {
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}

.tes-icon--filter {
  background: color-mix(in srgb, var(--ig-primary) 12%, var(--ig-surface));
  color: var(--ig-primary);
}

.tes-title {
  font-size: 15px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), var(--v-high-emphasis-opacity));
}

.tes-desc {
  margin-top: 4px;
  max-width: 460px;
  text-align: center;
  line-height: 1.6;
  font-size: 12px;
  /* 失败态的错误详情可能很长，限制宽度并允许换行 */
  overflow-wrap: anywhere;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

/* 骨架行：淡线色圆角条 + 错峰脉冲 */
.tes-skel {
  width: min(720px, 100%);
  height: 30px;
  margin-bottom: 8px;
  border-radius: 6px;
  background: rgba(var(--ig-line-rgb), 0.5);
  animation: tes-pulse 1.2s ease-in-out infinite;
}

@keyframes tes-pulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 1; }
}
</style>
