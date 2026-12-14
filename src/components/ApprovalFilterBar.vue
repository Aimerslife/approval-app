<template>
  <div class="p-2 d-flex flex-wrap items-center gap-3">
    <v-text-field
      class="filter-input w-[220px]"
      density="compact"
      flat
      hide-details
      label="搜索"
      :model-value="filters.search"
      prepend-inner-icon="mdi-magnify"
      single-line
      variant="solo-filled"
      @update:model-value="emit('patch', { search: String($event ?? '') })"
    />

    <v-select
      v-for="ctl in shownFilters"
      :key="ctl.key"
      class="filter-select w-[150px]"
      clearable
      flat
      hide-details
      :items="options[ctl.key]"
      :label="selectLabels[ctl.key] ?? ctl.label"
      :menu-props="{ contentClass: 'filter-menu' }"
      :model-value="filters.selects[ctl.key]"
      single-line
      variant="outlined"
      @update:model-value="emit('patch', { selects: { [ctl.key]: $event } })"
    />

    <v-date-input
      class="filter-select"
      density="compact"
      hide-details
      label="建单日期"
      max-width="300"
      :model-value="filters.dateRange"
      multiple="range"
      prepend-icon=""
      prepend-inner-icon="$calendar"
      single-line
      variant="outlined"
      @update:model-value="emit('patch', { dateRange: $event })"
    />

    <!--
      动态筛选字段（configurable 开启才出现）：勾选哪些字段，筛选条就渲染哪些下拉。
      菜单分两组：基础维度（SELECT_FILTERS）+ 产品字段（goodsFilterDefs，`goods.` 动态键，
      带搜索框 —— 70 列不搜索根本找不到）。勾选状态由父组件的 visibleKeys 决定，
      改动经 update:visibleKeys 回传（父组件落偏好），组件自己不存状态。
    -->
    <v-menu v-if="configurable" :close-on-content-click="false">
      <template #activator="{ props: activatorProps }">
        <v-icon-btn
          v-bind="activatorProps"
          size="small"
          title="筛选字段：勾选要显示的筛选条件"
          variant="text"
        >
          <v-icon size="18">mdi-tune</v-icon>
        </v-icon-btn>
      </template>

      <div class="filter-field-menu">
        <v-text-field
          v-model="fieldSearch"
          class="ma-2 filter-input"
          density="compact"
          hide-details
          label="搜索字段"
          prepend-inner-icon="mdi-magnify"
          single-line
          variant="outlined"
        />

        <v-list class="py-0 rounded-[10px]" density="compact" max-height="360" slim>
          <v-list-subheader><span class="text-[12px]">基础维度</span></v-list-subheader>

          <template v-for="def in baseFieldDefs" :key="def.key">
            <v-list-item
              v-if="fieldMatches(def)"
              :active="false"
              @click="toggleField(def.key)"
            >
              <template #prepend>
                <v-icon
                  :color="isFieldOn(def.key) ? 'primary' : undefined"
                  :icon="isFieldOn(def.key) ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline'"
                  size="16"
                />
              </template>

              <v-list-item-title><span class="text-[13px]">{{ selectLabels[def.key] ?? def.label }}</span></v-list-item-title>
            </v-list-item>
          </template>

          <v-list-subheader><span class="text-[12px]">产品字段</span></v-list-subheader>

          <template v-for="def in goodsFieldDefs" :key="def.key">
            <v-list-item
              v-if="fieldMatches(def)"
              :active="false"
              @click="toggleField(def.key)"
            >
              <template #prepend>
                <v-icon
                  :color="isFieldOn(def.key) ? 'primary' : undefined"
                  :icon="isFieldOn(def.key) ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline'"
                  size="16"
                />
              </template>

              <v-list-item-title><span class="text-[13px]">{{ def.label }}</span></v-list-item-title>
            </v-list-item>
          </template>
        </v-list>
      </div>
    </v-menu>

    <v-btn
      color="#0052D9"
      size="small"
      :title="dirty ? '搜索词有改动，点这里生效' : '按当前条件筛选'"
      variant="flat"
      @click="emit('apply')"
    >
      <span>确认</span>
    </v-btn>

    <v-btn color="surface-variant" size="small" variant="flat" @click="emit('reset')">
      <span>重置</span>
    </v-btn>
  </div>
</template>

<script lang="ts" setup>
  import type { ApprovalFilters, FilterPatch, SelectFilterDef, SelectFilterKey } from '@/utils/approvalFilters'
  import { computed, ref } from 'vue'
  import { goodsFilterDefs, SELECT_FILTERS } from '@/utils/approvalFilters'

  const props = withDefaults(defineProps<{
    filters: ApprovalFilters
    /** 各下拉的选项（父组件用**全部**行推导，见 useApprovalTable.filterOptionsMap） */
    options: Record<SelectFilterKey, string[]>
    selectKeys?: SelectFilterKey[]
    selectLabels?: Partial<Record<SelectFilterKey, string>>
    /** 条件有改动还没提交（父组件的 filtersDirty）—— 用来提示「确认」按钮"点了才生效" */
    dirty?: boolean
    /**
     * 动态筛选字段：开启后筛选条出现「筛选字段」菜单（勾选哪些字段渲染哪些下拉）。
     * 显示集合走 visibleKeys（父组件持有 + 持久化），不传则回退 selectKeys 语义：
     * 限定了只渲染那几个、没限定渲染全集 —— 旧调用方不传新 props 时行为与从前一致。
     */
    configurable?: boolean
    visibleKeys?: SelectFilterKey[]
  }>(), {
    selectKeys: () => [],
    selectLabels: () => ({}),
  })

  /** 实际渲染的下拉：动态模式下按 visibleKeys（先基础清单序、后产品清单序）；否则沿用旧语义 */
  const shownFilters = computed(() => {
    const visible = props.visibleKeys
    if (props.configurable && visible) {
      const base = SELECT_FILTERS.filter(def => visible.includes(def.key))
      const goods = goodsFieldDefs.value.filter(def => visible.includes(def.key))
      return [...base, ...goods]
    }
    return props.selectKeys.length > 0
      ? SELECT_FILTERS.filter(def => props.selectKeys.includes(def.key))
      : SELECT_FILTERS
  })

  /** 菜单的两组字段定义：基础维度（固定清单）+ 产品字段（goods. 动态键，一次派生） */
  const baseFieldDefs: readonly SelectFilterDef[] = SELECT_FILTERS
  const goodsFieldDefs = computed(() => goodsFilterDefs())

  /** 菜单里的字段搜索词（70 个产品字段不搜索找不到） */
  const fieldSearch = ref('')

  /** 该字段定义是否命中搜索词（空词全显；大小写不敏感的子串匹配） */
  function fieldMatches (def: SelectFilterDef): boolean {
    const kw = fieldSearch.value.trim().toLowerCase()
    if (!kw) return true
    return def.label.toLowerCase().includes(kw)
  }

  /** 勾选状态判定（父组件没给 visibleKeys 时菜单不出现，这里仅兜底） */
  function isFieldOn (key: SelectFilterKey): boolean {
    const keys = props.visibleKeys
    return keys ? keys.includes(key) : true
  }

  /** 点菜单项：切换该字段的勾选，改动整体回传（父组件落 localStorage） */
  function toggleField (key: SelectFilterKey) {
    const current = props.visibleKeys ?? []
    const next = current.includes(key)
      ? current.filter(k => k !== key)
      : [...current, key]
    emit('update:visibleKeys', next)
  }

  const emit = defineEmits<{
    'patch': [patch: FilterPatch]
    /** 点「搜索」：把草稿提交为生效条件 */
    'apply': []
    'reset': []
    /** 筛选字段勾选变化（仅 configurable 模式） */
    'update:visibleKeys': [keys: SelectFilterKey[]]
  }>()
</script>

<style scoped>
/* 筛选字段菜单：产品字段标题较长（如「最早开售日期-SKU」），给足最小宽度 */
.filter-field-menu {
  min-width: 240px;
  background: rgb(var(--v-theme-surface));
  border-radius: 10px;
  box-shadow: 0 2px 12px 0 rgb(0 0 0 / 10%);
}
</style>
