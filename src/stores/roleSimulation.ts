import type { AppRole } from '@/utils/permissions'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { normalizeRole } from '@/utils/permissions'

/**
 * **测试视角**（身份模拟）：超管临时"以某个通讯录人员的角色进入系统"。
 *
 * ## 它改什么、不改什么
 *
 * 只覆盖**权限档位与部门**的展示口径 —— 侧边栏菜单（App.vue 的 links）、
 * 路由守卫（router 的 canAccess）、以及一切读 `userStore.appRole` / `canAct` 的门控
 * 都会按被模拟者的角色计算；部门则经 `effectiveDepartment*`（stores/user）带出展示。
 *
 * **登录态不动**：`pb.authStore` 仍是超管本人 —— 数据归属（我的审批单、待办角标、
 * 偏好设置）与一切服务端鉴权都按真实身份走。这是刻意的：模拟只是"看"的视角，
 * 绝不能让界面替别人提交审批、删单 —— 那些写操作服务端核验的是真实 token，
 * 界面上伪装身份提交等于拿真账号干别人的事。
 *
 * ## 临时角色（角色切换）
 *
 * 模拟中可以把被模拟者的权限档位**临时切到另一档**（超管/管理员/一般员工任选，
 * 见 `roleOverride` / `setRole`）—— 方便"拿同一个真人试三档视角"。切换只改本次
 * 会话的菜单与路由判定，不改该成员的真实角色；换人模拟、退出模拟即回到
 * "按该成员真实角色"的口径。
 *
 * ## 存活范围：sessionStorage（当前标签页会话）
 *
 * 刷新页面后模拟继续（测试中途刷新不用重选人，临时角色也保留），
 * 关标签页自动结束，换个标签页不受影响 —— 与"临时测试"的语义对齐；
 * **不落库、不进 localStorage**。
 */

/** 被模拟的人员（与 src/api/api.ts 的 DirectoryRoleEntry 取演示需要的子集） */
export interface SimulatedPerson {
  /** PB users 记录 id（当前仅作标识留存，登录态不用它） */
  id: string
  name: string
  email: string
  /** 飞书 open_id：查头像用（与 avatarDirectory 同一匹配口径） */
  open_id: string
  /** 原始角色值，读取时经 normalizeRole 收敛（未知值按最低档，fail-closed） */
  role: string
  department: string
  department_path: string
}

const STORAGE_KEY = 'app-role-simulation'

/**
 * 落库形态：person 字段平铺 + 临时角色覆盖。
 * 旧版本只存 person 本体（没有 roleOverride 键），restore 逐键都认。
 */
interface StoredSimulation extends SimulatedPerson {
  /** 测试视角的临时角色档位；缺省 = 按被模拟成员的真实角色 */
  roleOverride?: AppRole
}

/** 会话恢复结果：person 必有；roleOverride 为 null = 没配置过 */
interface RestoredSimulation {
  person: SimulatedPerson
  roleOverride: AppRole | null
}

/** 临时角色只认五档字面值，其它（脏数据/旧版残留字段）一律当没配置 */
function isAppRole (value: unknown): value is AppRole {
  return (
    value === 'superAdmin' || value === 'approval'
    || value === 'approver' || value === 'deptApprover'
    || value === 'normal'
  )
}

/** 会话恢复：读不出来/结构不对都当"没有在模拟"，绝不因为脏数据把人锁进模拟态 */
function restore (): RestoredSimulation | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<StoredSimulation> | null
    if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || !parsed.id) {
      return null
    }
    const person: SimulatedPerson = {
      id: parsed.id,
      name: typeof parsed.name === 'string' ? parsed.name : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      open_id: typeof parsed.open_id === 'string' ? parsed.open_id : '',
      role: typeof parsed.role === 'string' ? parsed.role : '',
      department: typeof parsed.department === 'string' ? parsed.department : '',
      department_path: typeof parsed.department_path === 'string' ? parsed.department_path : '',
    }
    // 临时角色与 person 一起恢复（刷新后测试继续、档位口径不变）
    const roleOverride = isAppRole(parsed.roleOverride) ? parsed.roleOverride : null
    return { person, roleOverride }
  } catch {
    return null
  }
}

export const useRoleSimulationStore = defineStore('roleSimulation', () => {
  const restored = restore()
  const person = ref<SimulatedPerson | null>(restored?.person ?? null)

  /**
   * 测试视角的**临时角色**（角色切换）：null = 按被模拟成员的真实角色；
   * 配置后菜单/路由/门控按这一档算（不改成员真实角色，退出模拟即清空）。
   */
  const roleOverride = ref<AppRole | null>(restored?.roleOverride ?? null)

  /** 是否正在模拟（守卫 / 菜单 / 用户信息条共用这一判定） */
  const active = computed(() => !!person.value)

  /**
   * 模拟目标**收敛后**的权限档位（三档之一）：临时角色优先，没切过则取
   * 被模拟者的真实角色。未模拟时返回 null —— 消费方（stores/user 的 appRole、
   * 路由守卫）只在 active 时用它，否则走真实角色。
   */
  const role = computed<AppRole | null>(() => {
    if (!person.value) {
      return null
    }
    return roleOverride.value ?? normalizeRole(person.value.role)
  })

  /** 同步落 sessionStorage（person 平铺 + 临时角色）；存不进去只影响刷新保留 */
  function persist () {
    try {
      if (!person.value) {
        sessionStorage.removeItem(STORAGE_KEY)
        return
      }
      const payload: StoredSimulation = { ...person.value }
      if (roleOverride.value) {
        payload.roleOverride = roleOverride.value
      }
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 隐私模式等存不进去：本页内存里照样生效，只是刷新后不保留
    }
  }

  /** 进入模拟（弹窗里点某个人）：临时角色清零，从"按该成员真实角色"重新开始 */
  function enter (target: SimulatedPerson) {
    person.value = target
    roleOverride.value = null
    persist()
  }

  /** 退出模拟（回到自己的角色）：临时角色一并失效 */
  function exit () {
    person.value = null
    roleOverride.value = null
    persist()
  }

  /**
   * 切换临时角色（测试视角状态条的三档 chip）：
   * 只影响本次会话的菜单与路由判定，不落库、不改该成员的真实角色；
   * 当前页若新档位进不去，由 App.vue 既有的 appRole watch 负责跳工作台并提示。
   */
  function setRole (role: AppRole) {
    roleOverride.value = role
    persist()
  }

  /** 登出时调用：模拟是"登录会话内的测试"，人走了视角也该结束 */
  function clear () {
    exit()
  }

  return { person, roleOverride, active, role, enter, exit, setRole, clear }
})
