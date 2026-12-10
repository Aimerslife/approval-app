<template>
  <section class="app-section" :class="[accent ? accentClass : '', { 'app-section--flush': flush }]">
    <header v-if="title || $slots.actions" class="app-section__head">
      <div class="block-title">
        <v-icon v-if="icon" :icon="icon" size="16" />
        <span class="app-section__title">{{ title }}</span>

        <span v-if="$slots.hint" class="app-section__hint">
          <slot name="hint" />
        </span>
      </div>

      <div v-if="$slots.actions" class="app-section__actions">
        <slot name="actions" />
      </div>
    </header>

    <div class="app-section__body">
      <slot />
    </div>
  </section>
</template>

<script lang="ts" setup>
/**
 * 区块容器：竖条标题（+可选图标/说明）+ 右侧操作区 + 内容体。
 *
 * 收敛目标：lossCalc 的 .card-head、ProductInfoCard 的 group-title 等
 * 7+ 处「图标 + 小标题 + 右侧操作」的重复模式 —— 同一个头部在各页面
 * 各写一份，字号/内边距/底色都不一致。
 *
 * - title 与 #actions 都不传时只渲染内容体（当纯容器用）；
 * - flush：内容体贴边不设内边距（表格等自带留白的内容用）；
 * - #hint：标题右侧的灰色小字说明（如单位、口径提示）。
 *
 * 样式全部走 tokens.scss 令牌与主题变量，深浅色自动跟随。
 */
  const props = withDefaults(defineProps<{
    /** 区块标题（复用全局 .block-title 的蓝竖条样式） */
    title?: string
    /** 标题左侧图标（可选） */
    icon?: string
    /** 内容体不设内边距（表格等自带留白的内容用） */
    flush?: boolean
    /** 左侧主题色强调条（方案/结果类卡片的视觉语义）：
     * true=primary，或指定语义色 */
    accent?: boolean | 'primary' | 'success' | 'warning' | 'error' | 'info'
  }>(), {
    title: '',
    icon: '',
    flush: false,
    accent: false,
  })

  /** accent → 类名映射（语义色各给一条覆盖规则） */
  const accentClass = computed(() => {
    if (!props.accent) return ''
    const color = props.accent === true ? 'primary' : props.accent
    return `app-section--accent app-section--accent--${color}`
  })
</script>

<style scoped>
.app-section {
  border: 1px solid var(--app-card-border);
  border-radius: var(--app-radius-md);
  background: rgb(var(--v-theme-surface));
  overflow: hidden;
}

.app-section__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 6px;
}

/* 区块标题比全局 .block-title 小一档（15px → 13px）：卡片内区块，不是页面级标题。
 * flex:1 + min-width:0 让标题可收缩，长 hint 挤压时优先保住右侧操作区 */
.app-section__head :deep(.block-title) {
  font-size: var(--app-fs-md);
  flex: 1 1 auto;
  min-width: 0;
}

/* 标题本身不收缩（hint 才是让位方） */
.app-section__title {
  white-space: nowrap;
}

.app-section__hint {
  font-size: var(--app-fs-xs);
  font-weight: 400;
  color: rgba(var(--v-theme-on-surface), 0.55);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-section__actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.app-section__body {
  padding: 8px 14px 14px;
}

.app-section--flush .app-section__body {
  padding: 0;
}

.app-section--flush .app-section__head {
  padding-bottom: 10px;
}

/* 左侧主题色强调条（accent prop）：方案/结果类卡片，3px 左条替代旧 calc-card--result/--asp */
.app-section--accent {
  border-left: 3px solid rgba(var(--v-theme-primary), 0.5);
}

.app-section--accent--success {
  border-left-color: rgba(var(--v-theme-success), 0.6);
}

.app-section--accent--warning {
  border-left-color: rgba(var(--v-theme-warning), 0.6);
}

.app-section--accent--error {
  border-left-color: rgba(var(--v-theme-error), 0.6);
}

.app-section--accent--info {
  border-left-color: rgba(var(--v-theme-info), 0.6);
}
</style>
