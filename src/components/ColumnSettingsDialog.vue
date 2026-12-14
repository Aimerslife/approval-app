<template>
  <!--
    列设置弹窗（任务页 / 数据管理页 / 我的审批页共用）：显示哪些字段 +（可选）拖动调顺序。
    排序用原生 HTML5 拖拽（项目没装 sortablejs，不引新依赖）。
    65+ 字段所以列表要能滚。
  -->
  <v-dialog max-width="520" :model-value="open" scrollable @update:model-value="emit('update:open', $event)">
    <v-card>
      <v-card-title class="d-flex align-center ga-3 text-[15px]">
        <span>列设置</span>

        <v-chip color="success" label size="x-small" variant="tonal">
          显示 {{ visibleCount }} / {{ totalCount }}
        </v-chip>

        <v-spacer />
        <v-btn size="small" variant="text" @click="reset">恢复默认</v-btn>
      </v-card-title>

      <v-divider />

      <v-card-text class="pa-2">
        <div
          v-for="(item, index) in orderedFields"
          :key="item.key"
          class="col-item"
          :class="{ 'col-item--drag': dragIndex === index, 'col-item--over': overIndex === index }"
          :draggable="!!onDragStart"
          @dragend="onDragEnd?.()"
          @dragover.prevent="onDragOver?.(index)"
          @dragstart="onDragStart?.(index)"
          @drop.prevent="onDrop?.(index)"
        >
          <v-icon v-if="onDragStart" class="col-item__handle" icon="mdi-drag-vertical" size="16" />
          <span class="col-item__title" :title="item.title">{{ item.title }}</span>
          <span v-if="isLocked(item.key)" class="col-item__note">固定显示</span>
          <span v-else-if="isForcedHidden(item.key)" class="col-item__note">{{ hiddenNote }}</span>

          <v-switch
            v-else
            class="col-item__switch"
            color="primary"
            density="compact"
            false-icon="mdi-close"
            hide-details
            :model-value="isVisible(item.key)"
            true-icon="mdi-check"
            @update:model-value="toggleVisible(item.key)"
          />
        </div>
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-4">
        <span class="text-caption text-medium-emphasis text-[13px]">{{ hintText }}</span>
        <v-spacer />
        <v-btn color="primary" size="small" variant="flat" @click="emit('update:open', false)">完成</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'

  /*
   * 列设置弹窗的页面参数：布局状态本体在各页面（useDataTableLayout 或页面自己的实现），
   * 组件只负责渲染与转发操作。
   *
   * orderedFields 只要求 { key, title } 形态 —— BI 页传 ProductField[]，审批页传自己的列定义，
   * 两边都满足。拖拽相关 props 可选：不传时隐藏手柄、禁用拖拽（只要显隐开关的页面用）。
   */
  const props = withDefaults(defineProps<{
    open: boolean
    orderedFields: Array<{ key: string, title: string }>
    isVisible: (key: string) => boolean
    isForcedHidden: (key: string) => boolean
    toggleVisible: (key: string) => void
    onDragStart?: (index: number) => void
    onDragOver?: (index: number) => void
    onDragEnd?: () => void
    onDrop?: (index: number) => void
    /** 恢复全部默认（顺序 + 宽度 + 显隐） */
    reset: () => void
    /** 正在拖的项 / 落点提示（只用于高亮） */
    dragIndex?: number
    overIndex?: number
    /** 强制隐藏列的说明文案（如「本页固定只看呆滞」） */
    hiddenNote?: string
    /** 固定显示的列（行标识 / 操作入口这类不能让用户关掉的列），面板里不出现开关 */
    lockedKeys?: ReadonlySet<string>
    visibleCount: number
    totalCount: number
  }>(), {
    dragIndex: -1,
    overIndex: -1,
  })

  const emit = defineEmits<{ 'update:open': [value: boolean] }>()

  const isLocked = (key: string) => props.lockedKeys?.has(key) ?? false

  /** 底部提示随能力变化：有拖拽讲拖拽，只有显隐就只讲开关 */
  const hintText = computed(() =>
    props.onDragStart ? '拖动左侧手柄调整顺序，改动自动保存' : '开关控制列的显示，改动自动保存',
  )
</script>

<style scoped lang="scss">
.col-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px;
  border-radius: 4px;
  cursor: grab;
}

.col-item:hover {
  background: rgba(var(--v-border-color), calc(var(--v-hover-opacity) * 0.5));
}

/* 拖动中：原位置变淡、落点画一条上边线 —— 不然完全看不出会插到哪 */
.col-item--drag {
  opacity: 0.4;
}

.col-item--over {
  box-shadow: inset 0 2px 0 rgb(var(--v-theme-primary));
}

.col-item__handle {
  flex: 0 0 auto;
  color: rgba(var(--v-theme-on-surface), 0.35);
}

/* 标题占满剩余宽度把开关顶到右边；超长省略，否则 65 行宽度参差 */
.col-item__title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 强制隐藏的列（本页当筛选用）不给开关，用一句说明代替 */
.col-item__note {
  flex: 0 0 auto;
  font-size: 12px;
}

.col-item__switch {
  flex: 0 0 auto;

  /* v-switch 默认上下留白很大，65 行会很拖沓，压扁一点 */
  :deep(.v-switch__track) {
    height: 14px;
    min-width: 28px;
  }
}
</style>
