import { describe, expect, it } from 'vitest'
import {
  deptNameOfPath,
  type FieldVisibilityRule,
  findFieldVisibilityProblem,
  hiddenFieldsFor,
  normalizeDeptPath,
  normalizeFieldVisibilityRule,
  normalizeHiddenFields,
  resolveFieldVisibility,
  visibleFieldCount,
} from '../src/utils/fieldVisibility'
import { PRODUCT_FIELDS } from '../src/utils/productFields'

function rule (deptPath: string, hidden: string[]): FieldVisibilityRule {
  return {
    dept: deptPath.split(' / ').at(-1) ?? deptPath,
    dept_path: deptPath,
    hidden_fields: hidden,
  }
}

describe('normalizeDeptPath / deptNameOfPath', () => {
  it('统一斜杠、空白与空段，口径与 users.department_path 一致', () => {
    expect(normalizeDeptPath(' 总经理 /财务部/ 财务BP组 ')).toBe('总经理 / 财务部 / 财务BP组')
    expect(normalizeDeptPath('财务部//财务BP组')).toBe('财务部 / 财务BP组')
    expect(normalizeDeptPath(undefined)).toBe('')
  })

  it('最后一段就是部门名', () => {
    expect(deptNameOfPath('总经理 / 财务部 / 财务BP组')).toBe('财务BP组')
    expect(deptNameOfPath('财务部')).toBe('财务部')
    expect(deptNameOfPath('')).toBe('')
  })
})

describe('normalizeHiddenFields', () => {
  it('只保留字段清单里的 key，按清单顺序输出', () => {
    const out = normalizeHiddenFields(['售价', '不存在的字段', 'SKU', '售价', '  '])
    expect(out).toEqual(['SKU', '售价'])
  })

  it('非数组 / null 按"没有隐藏"处理（配置坏掉宁可多显示）', () => {
    expect(normalizeHiddenFields(undefined)).toEqual([])
    expect(normalizeHiddenFields(null)).toEqual([])
    expect(normalizeHiddenFields('SKU')).toEqual([])
    expect(normalizeHiddenFields({ SKU: false })).toEqual([])
  })
})

describe('normalizeFieldVisibilityRule', () => {
  it('清洗记录并补出部门名', () => {
    const r = normalizeFieldVisibilityRule({
      dept_id: ' od-1 ',
      dept_path: '总经理/财务部',
      hidden_fields: ['SKU', '未知'],
    })
    expect(r).toEqual({
      dept_id: 'od-1',
      dept: '财务部',
      dept_path: '总经理 / 财务部',
      hidden_fields: ['SKU'],
    })
  })

  it('部门路径为空（脏数据）时返回 null，调用方直接丢弃', () => {
    expect(normalizeFieldVisibilityRule({ dept_path: ' '.repeat(3) })).toBeNull()
    expect(normalizeFieldVisibilityRule(null)).toBeNull()
  })

  it('已有 dept 字段时以它为准（不覆盖成路径末段）', () => {
    expect(normalizeFieldVisibilityRule({ dept: '财务', dept_path: '总经理 / 财务部' })?.dept).toBe('财务')
  })
})

describe('resolveFieldVisibility', () => {
  it('精确命中本部门，不算继承', () => {
    const res = resolveFieldVisibility([rule('总经理 / 财务部', ['SKU'])], {
      department: '财务部',
      department_path: '总经理 / 财务部',
    })
    expect(res?.inherited).toBe(false)
    expect(res?.rule.hidden_fields).toEqual(['SKU'])
  })

  it('本部门没配置时继承最近的上层部门', () => {
    const res = resolveFieldVisibility([
      rule('总经理', ['SKU']),
      rule('总经理 / 财务部', ['售价']),
    ], { department_path: '总经理 / 财务部 / 财务BP组' })
    expect(res?.rule.hidden_fields).toEqual(['售价'])
    expect(res?.inherited).toBe(true)
  })

  it('本部门配过则不再看上层（子部门可单独覆盖）', () => {
    const res = resolveFieldVisibility([
      rule('总经理 / 财务部', ['售价']),
      rule('总经理 / 财务部 / 财务BP组', ['SKU']),
    ], { department_path: '总经理 / 财务部 / 财务BP组' })
    expect(res?.rule.hidden_fields).toEqual(['SKU'])
    expect(res?.inherited).toBe(false)
  })

  it('路径对不上就什么都不限制（有路径时不按名字兜底）', () => {
    const res = resolveFieldVisibility([rule('总经理 / 销售部', ['SKU'])], {
      department: '销售部',
      department_path: '总经理 / 财务部',
    })
    expect(res).toBeNull()
  })

  it('没有 department_path 时按部门名兜底，但同名规则不唯一则不采用', () => {
    expect(resolveFieldVisibility([rule('A / 财务部', ['SKU'])], { department: '财务部' })?.rule.dept).toBe('财务部')
    expect(resolveFieldVisibility([
      rule('A / 财务部', ['SKU']),
      rule('B / 财务部', ['售价']),
    ], { department: '财务部' })).toBeNull()
  })

  it('没有部门身份 / 没有规则时返回 null', () => {
    expect(resolveFieldVisibility([rule('A', ['SKU'])], null)).toBeNull()
    expect(resolveFieldVisibility([], { department_path: 'A' })).toBeNull()
    expect(resolveFieldVisibility([rule('A', ['SKU'])], {})).toBeNull()
  })

  it('同路径重复记录只采用第一条（PB 唯一索引兜底，前端也不炸）', () => {
    const res = resolveFieldVisibility([rule('A', ['SKU']), rule('A', ['售价'])], { department_path: 'A' })
    expect(res?.rule.hidden_fields).toEqual(['SKU'])
  })
})

describe('hiddenFieldsFor / 计数 / 校验', () => {
  it('未配置部门 → 空集合 → 全部字段可见', () => {
    expect(hiddenFieldsFor([], { department_path: '总经理 / 财务部' }).size).toBe(0)
  })

  it('命中规则 → 就是该规则里清洗过的隐藏字段', () => {
    const hidden = hiddenFieldsFor([rule('A', ['SKU', '无效'])], { department_path: 'A' })
    expect([...hidden]).toEqual(['SKU'])
  })

  it('可见数 = 字段总数 - 隐藏数', () => {
    expect(visibleFieldCount([])).toBe(PRODUCT_FIELDS.length)
    expect(visibleFieldCount(['SKU', '售价'])).toBe(PRODUCT_FIELDS.length - 2)
  })

  it('一个都不留时拦下（空表属于误操作）', () => {
    expect(findFieldVisibilityProblem([])).toBeNull()
    expect(findFieldVisibilityProblem(['SKU'])).toBeNull()
    expect(findFieldVisibilityProblem(PRODUCT_FIELDS.map(f => f.key))).toBe('至少要保留一个可见字段')
  })
})
