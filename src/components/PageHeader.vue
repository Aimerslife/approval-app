<template>
  <header class="page-header">
    <div class="page-header__row">
      <v-icon v-if="icon" class="page-header__icon" :icon="icon" size="20" />

      <div class="page-header__text">
        <h1 class="page-header__title">{{ title }}</h1>
        <p v-if="description" class="page-header__desc">{{ description }}</p>
      </div>

      <div v-if="$slots.actions" class="page-header__actions">
        <slot name="actions" />
      </div>
    </div>

    <div v-if="$slots.filters" class="page-header__filters">
      <slot name="filters" />
    </div>
  </header>
</template>

<script lang="ts" setup>
/**
 * 页面骨架头部：标题（+图标/描述）+ 右侧操作按钮排 + 可选筛选行。
 *
 * 收敛目标：各页面「标题 + 按钮排 + 筛选条」的三段式头部 ——
 * 目前每个页面自己拼一份，标题字号/间距/描述样式各不相同。
 *
 * - #actions：页面级操作按钮（新建、导出、刷新……），自动靠右；
 * - #filters：筛选行（放 v-sheet.filter-bar 或 ApprovalFilterBar），
 *   与标题行之间保持统一的 12px 间距。
 *
 * 页面里配合 .page-bg（tokens.scss 的页面底色）+ 卡片容器使用，
 * 形成「灰底 → 白卡 → 区块」的三层骨架。
 */
  withDefaults(defineProps<{
    /** 页面标题 */
    title: string
    /** 标题左侧图标（主题色） */
    icon?: string
    /** 标题下的灰字描述（页面用途说明，可省） */
    description?: string
  }>(), {
    icon: '',
    description: '',
  })
</script>

<style scoped>
.page-header__row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.page-header__icon {
  color: rgb(var(--v-theme-primary));
  flex: none;
}

.page-header__text {
  min-width: 0;
}

.page-header__title {
  font-size: var(--app-fs-lg);
  font-weight: 700;
  line-height: var(--app-lh-tight);
  color: rgb(var(--v-theme-on-surface));
}

.page-header__desc {
  margin-top: 2px;
  font-size: var(--app-fs-sm);
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.page-header__actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.page-header__filters {
  margin-top: 12px;
}
</style>
