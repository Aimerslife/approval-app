import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 部门规则 → 数据表列清单的接线（stores/fieldVisibility + composables/useDataTableLayout）。
 *
 * 守的是两件事：
 *   1. 被部门关掉的字段**不进列清单**（表格 / 列设置面板 / 导出列都不该出现）；
 *   2. 没有命中规则时行为与改动前完全一致（全部字段照旧，默认显隐仍按 PRODUCT_FIELDS.visualable）。
 */
const RULES = [
  { dept: '财务部', dept_path: '总经理 / 财务部', hidden_fields: ['SKU', '售价'] },
]

vi.mock('@/utils/collection', () => ({
  loadFieldVisibilityRules: vi.fn(async () => RULES),
  saveFieldVisibilityRule: vi.fn(async () => null),
  resetFieldVisibilityRule: vi.fn(async () => undefined),
}))

// stores/user 在模块顶层会 new PocketBase，而 pocketbase.ts 读 window.location —— node 环境没有 window
vi.mock('@/pocketbase.ts', () => ({
  default: {
    authStore: {
      isValid: false,
      record: null,
      token: '',
      onChange: () => () => {},
      onInvalid: () => {},
      clear: () => {},
      save: () => {},
    },
    collection: () => ({}),
  },
}))

const { useDataTableLayout } = await import('../src/composables/useDataTableLayout')
const { useUserStore } = await import('../src/stores/user')
const { useFieldVisibilityStore } = await import('../src/stores/fieldVisibility')
const { PRODUCT_FIELDS } = await import('../src/utils/productFields')

function loginAs (departmentPath: string) {
  const userStore = useUserStore()
  userStore.user = {
    id: 'u-test',
    name: '测试',
    department: departmentPath.split(' / ').at(-1),
    department_path: departmentPath,
  }
}

describe('useDataTableLayout × 部门字段显隐', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('命中部门规则：被隐藏的字段不出现在列清单与可见列里', async () => {
    loginAs('总经理 / 财务部')
    await useFieldVisibilityStore().reload()

    const layout = useDataTableLayout()
    const keys = layout.orderedFields.value.map(f => f.key)

    expect(keys).not.toContain('SKU')
    expect(keys).not.toContain('售价')
    expect(keys.length).toBe(PRODUCT_FIELDS.length - 2)
    expect(layout.visibleFields.value.map(f => f.key)).not.toContain('售价')
    expect(layout.deptHiddenKeys.value.has('SKU')).toBe(true)
  })

  it('继承上级部门规则：子部门同样看不到被隐藏的字段', async () => {
    loginAs('总经理 / 财务部 / 财务BP组')
    await useFieldVisibilityStore().reload()

    const layout = useDataTableLayout()
    expect(layout.orderedFields.value.map(f => f.key)).not.toContain('SKU')
  })

  it('部门没有规则：字段清单与默认显隐保持原样', async () => {
    loginAs('总经理 / 销售部')
    await useFieldVisibilityStore().reload()

    const layout = useDataTableLayout()
    expect(layout.orderedFields.value.map(f => f.key)).toEqual(PRODUCT_FIELDS.map(f => f.key))
    // 默认显隐仍然按字段清单（SPU 默认隐藏），部门配置不该影响它
    expect(layout.isVisible('SPU')).toBe(false)
    expect(layout.isVisible('SKU')).toBe(true)
  })

  it('有部门隐藏时拖动调整顺序：按字段 key 换算，不会把隐藏列算成错位', async () => {
    loginAs('总经理 / 财务部')
    await useFieldVisibilityStore().reload()

    const layout = useDataTableLayout()
    const before = layout.orderedFields.value.map(f => f.key)
    const moved = before[0]!
    const target = before[2]!

    layout.onDragStart(0)
    layout.onDrop(2)

    // 与原实现同一语义：拖到第 3 项的位置 → 移除后插到该位置（原第 3 项之前变到它之后）
    const expected = before.filter(key => key !== moved)
    expected.splice(2, 0, moved)
    expect(layout.orderedFields.value.map(f => f.key)).toEqual(expected)
    expect(layout.orderedFields.value.map(f => f.key)).toContain(target)
    expect(layout.orderedFields.value.map(f => f.key)).not.toContain('SKU')
  })
})
