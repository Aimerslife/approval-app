import type { AppRole } from '@/utils/permissions'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadRoleRouteRules, resetRoleRouteRule, saveRoleRouteRule } from '@/utils/collection'
import { registerRouteAccessOverrides, type RouteAccessRule } from '@/utils/routeAccess'

/**
 * **角色 → 可访问页面**的会话缓存（「规则设置 → 权限设置」写入）。
 *
 * 为什么要 store：路由守卫 / 侧边栏菜单（canAccess 的运行时覆盖表）与规则设置页
 * 要读同一张表；不缓存的话每次导航都全量读，且规则设置页保存后无法通知已打开的
 * 页面按新口径重算（reload 后 App.vue 的菜单 computed 与重查逻辑自然跟上）。
 *
 * 数据源与口径见 utils/routeAccess 的文件头：
 *   · 只存**允许**的页面，没有这一行 = 走静态权限表（原口径）；
 *   · 读失败回落空表 = 静态权限表——一个辅助配置读不到，绝不能把人锁在门外。
 */
export const useRouteAccessStore = defineStore('routeAccess', () => {
  const rules = ref<RouteAccessRule[]>([])
  const loading = ref(false)
  /** 是否已经成功取过一次（失败不算，下次 ensure 会重试） */
  const loaded = ref(false)

  let inflight: Promise<void> | null = null

  async function fetchRules (): Promise<void> {
    loading.value = true
    try {
      rules.value = await loadRoleRouteRules()
      // 注册进 canAccess 的覆盖表：成败都以库里的最新内容为准（空表 = 回静态表）
      registerRouteAccessOverrides(rules.value)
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

  /** 强制重新拉取（规则设置页保存 / 恢复默认、登录后调用，让守卫与菜单跟着变） */
  async function reload (): Promise<void> {
    loaded.value = false
    inflight = null
    await ensure()
  }

  /** 保存某角色的可访问页面（同角色 upsert），并让覆盖表立即生效 */
  async function save (rule: RouteAccessRule): Promise<void> {
    await saveRoleRouteRule(rule)
    await reload()
  }

  /** 恢复默认（删掉该角色的覆盖行 = 回静态权限表） */
  async function reset (role: AppRole): Promise<void> {
    await resetRoleRouteRule(role)
    await reload()
  }

  return {
    rules,
    loading,
    loaded,
    ensure,
    reload,
    save,
    reset,
  }
})
