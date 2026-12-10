<template>
  <!--
    生效筛选 chips（A3）：把已生效的下拉/任务状态条件摊开成一排，点 × 单独撤销并立即重查。
    放在状态提示行的位置（有事才出现）；搜索词与日期范围不在其中（控件自带可见状态）。
  -->
  <div v-if="chips.length > 0" class="filter-chips d-flex flex-wrap align-center ga-2">
    <v-chip
      v-for="chip in chips"
      :key="chip.key"
      closable
      color="primary"
      label
      size="small"
      variant="tonal"
      @click:close="chip.clear()"
    >{{ chip.label }}</v-chip>
  </div>
</template>

<script lang="ts" setup>
  import type { AppliedChip } from '@/composables/useBiTableFilters'

  defineProps<{ chips: AppliedChip[] }>()
</script>

<style scoped>
/* 与状态提示行同款留缝：贴着筛选卡下面一排，不额外吃表格高度 */
.filter-chips {
  padding: 0 2px;
}
</style>
