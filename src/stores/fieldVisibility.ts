import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useUserStore } from '@/stores/user'
import { loadFieldVisibilityRules, resetFieldVisibilityRule, saveFieldVisibilityRule } from '@/utils/collection'
import { type FieldVisibilityRule, hiddenFieldsFor } from '@/utils/fieldVisibility'

/**
 * **部门 → 数据字段显隐**的会话缓存（「规则设置 → 数据字段显示」写入）。
 *
 * 为什么要 store：数据表（任务页 / 数据管理页）与规则设置页都要读同一张表，
 * 而 `useDataTableLayout` 是每个表格各实例化一次的 —— 不缓存的话打开两个页面就是两次全量读，
 * 且规则设置页保存后无法通知已打开的表格刷新（`reload()` 后 computed 自然重算）。
 *
 * 数据源与清洗口径见 utils/fieldVisibility 的文件头：
 *   · 只存隐藏项，没有规则 = 全部可见；
 *   · 本部门没配 → 继承最近的上级部门；一路没有 → 不限制。
 *
 * 读失败按"全部可见"处理并允许下次重试（与头像目录同一个容错口径）：
 * 一个辅助配置读不到，绝不能让数据表整屏空白。
 */
export const useFieldVisibilityStore = defineStore('fieldVisibility', () => {
  const userStore = useUserStore()

  const rules = ref<FieldVisibilityRule[]>([])
  const loading = ref(false)
  /** 是否已经成功取过一次（失败不算，下次 ensure 会重试） */
  const loaded = ref(false)

  let inflight: Promise<void> | null = null

  /** 当前登录人（按 department_path，退化按 department）应隐藏的字段集合 */
  const hiddenForUser = computed<Set<string>>(() =>
    hiddenFieldsFor(rules.value, userStore.user),
  )

  /** 当前登录人是否被部门规则隐藏了某个字段 */
  function isHiddenForUser (key: string): boolean {
    return hiddenForUser.value.has(key)
  }

  async function fetchRules (): Promise<void> {
    loading.value = true
    try {
      rules.value = await loadFieldVisibilityRules()
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  /** 按需加载（幂等）：同一会话只发一次，失败后置空以便下次重试 */
  function ensure (): Promise<void> {
    if (loaded.value) {
      return Promise.resolve()
    }
    inflight ??= fetchRules().finally(() => {
      inflight = null
    })
    return inflight
  }

  /** 强制重新拉取（规则设置页保存 / 恢复默认后调用，让已打开的数据表跟着变） */
  async function reload (): Promise<void> {
    loaded.value = false
    inflight = null
    await ensure()
  }

  /** 保存某部门的隐藏字段；返回 null 表示"该部门已恢复成不限制" */
  async function save (rule: FieldVisibilityRule): Promise<FieldVisibilityRule | null> {
    const saved = await saveFieldVisibilityRule(rule)
    await reload()
    return saved
  }

  /** 恢复默认（删掉该部门的规则行 = 全部可见） */
  async function reset (deptPath: string): Promise<void> {
    await resetFieldVisibilityRule(deptPath)
    await reload()
  }

  return {
    rules,
    loading,
    loaded,
    hiddenForUser,
    isHiddenForUser,
    ensure,
    reload,
    save,
    reset,
  }
})
