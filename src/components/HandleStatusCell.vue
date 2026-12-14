<script lang="ts" setup>
  import { computed, ref } from 'vue'
  import { updateBiRowHandleStatus } from '@/api/api'
  import { useAppStore } from '@/stores/app'
  import { errorMessage } from '@/utils/errorMessage'
  import {
    HANDLE_STATUS_KEY, HANDLE_STATUS_OPTIONS, type HandleStatus, normalizeHandleStatus,
  } from '@/utils/handleStatus'

  /**
   * 表格里的「处理情况」单元格：一格一个人工标记（淘汰 / 留存），点开就改。
   *
   * 为什么做成组件：数据管理页（pages/setDatas）与任务页（pages/workStream）的表格各有一份列，
   * 保存动作、乐观更新、失败回滚、提示文案必须是同一套 —— 抄两份迟早分叉。
   *
   * 三种状态：
   *   · 未标记：一个淡的「—」，仍可点（不点就永远标不上）；
   *   · 淘汰：error 色 chip（与「是否属于待评估库存」的红色口径一致 —— 都是"不要了"）；
   *   · 留存：success 色 chip。
   *
   * ⚠️ 只改 `bi_rows.handle_status` 这一个真列（走 app server，见 server/biHandleStatus.ts）：
   *    不碰 `data` 快照、不碰 70 个业务列 —— 这是它不会被 BI 同步覆盖的前提。
   */
  const props = defineProps<{
    /** bi_rows 的记录 id（不是 SKU —— 唯一键重复时同一 SKU 可以有多行） */
    id: string
    /** 当前值（服务端回填到行对象上的 `处理情况`） */
    value?: unknown
  }>()

  const emit = defineEmits<{
    /** 保存成功：父页面据此就地改写行对象（不必整页重查） */
    updated: [value: HandleStatus]
  }>()

  const appStore = useAppStore()

  /** 归一后的当前值：脏数据（旧口径 0/1、带空格）一律当"未标记"展示 */
  const current = computed<HandleStatus>(() => normalizeHandleStatus(props.value))
  /** 保存中：挡住重复点击，chip 上给出可见的进度反馈 */
  const saving = ref(false)
  /** 弹层显隐（保存中锁住，避免"点了但菜单没了、结果没看到"） */
  const menuOpen = ref(false)

  const chipColor = computed(() => {
    if (current.value === '淘汰') return 'error'
    if (current.value === '留存') return 'success'
    return undefined
  })

  /**
   * 写库。
   *
   * 点击即生效（不再二次确认）：这一格可随时改回、也可清除标记，
   * 加确认框只会让"逐行标记"这件重复动作变慢。
   */
  async function save (next: HandleStatus) {
    if (saving.value) return
    // 点的是当前值 = 只是关掉菜单，不发请求
    if (next === current.value) {
      menuOpen.value = false
      return
    }
    saving.value = true
    try {
      await updateBiRowHandleStatus(props.id, next)
      emit('updated', next)
      appStore.notify(next ? `已标记为「${next}」` : '已清除处理情况标记', 'success')
      menuOpen.value = false
    } catch (error) {
      // 不改本地值：保存失败时表格必须继续显示库里的旧状态（否则会误导人以为标上了）
      appStore.notify(`保存「${HANDLE_STATUS_KEY}」失败：${errorMessage(error)}`, 'error')
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <v-menu v-model="menuOpen" :close-on-content-click="false" location="bottom">
    <template #activator="{ props: activatorProps }">
      <v-chip
        v-bind="activatorProps"
        class="hs-cell"
        :class="{ 'hs-cell--empty': !current }"
        :color="chipColor"
        :disabled="saving"
        size="x-small"
        :title="current ? '点击修改处理情况' : '点击标记处理情况（淘汰 / 留存）'"
        :variant="current ? 'tonal' : 'text'"
        @click.stop
      >
        <span class="hs-cell__value">{{ current || '—' }}</span>
      </v-chip>
    </template>

    <v-list density="compact" nav>
      <v-list-item
        v-for="opt in HANDLE_STATUS_OPTIONS"
        :key="opt"
        :active="current === opt"
        :disabled="saving"
        @click="save(opt as HandleStatus)"
      >
        <template #prepend>
          <v-icon
            :color="opt === '淘汰' ? 'error' : 'success'"
            :icon="opt === '淘汰' ? 'mdi-close-circle-outline' : 'mdi-check-circle-outline'"
            size="16"
          />
        </template>

        <v-list-item-title>{{ opt }}</v-list-item-title>
      </v-list-item>

      <!-- 只在已有标记时出现：没标记就没有"清除"可做 -->
      <v-list-item v-if="current" :disabled="saving" @click="save('')">
        <template #prepend>
          <v-icon icon="mdi-eraser-variant" size="16" />
        </template>

        <v-list-item-title>清除标记</v-list-item-title>
      </v-list-item>
    </v-list>
  </v-menu>
</template>

<style scoped lang="scss">
  /* 单元格里只占内容宽，别撑满整列 —— 空态时尤其明显 */
  .hs-cell {
    cursor: pointer;
    user-select: none;
  }

  /* 未标记的「—」压暗：8000 行大多没标记，满屏黑块太吵 */
  .hs-cell.hs-cell--empty .hs-cell__value {
    opacity: 0.45;
  }
</style>
