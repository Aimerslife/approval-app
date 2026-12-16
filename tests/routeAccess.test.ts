import { beforeEach, describe, expect, it } from 'vitest'
import { canAccess, entryPath } from '../src/utils/permissions'
// 被测对象：运行时覆盖注册表 + 判定翻转（先清注册表，避免用例间串扰）
import {
  hasRouteAccessOverrides,
  normalizeRouteAccessRule,
  PROTECTED_PATHS,
  registerRouteAccessOverrides,
  resetRouteAccessOverrides,
  sanitizeRouteAccessPaths,
} from '../src/utils/routeAccess'

describe('normalizeRouteAccessRule', () => {
  it('合法记录原样通过（去重、保序）', () => {
    expect(normalizeRouteAccessRule({ role: 'approval', paths: ['/home', '/mine', '/home'] }))
      .toEqual({ role: 'approval', paths: ['/home', '/mine'] })
  })

  it('role 非法 / paths 不是数组 → null（脏行丢弃）', () => {
    expect(normalizeRouteAccessRule({ role: 'boss', paths: ['/home'] })).toBeNull()
    expect(normalizeRouteAccessRule({ role: 'approval', paths: 'home' })).toBeNull()
    expect(normalizeRouteAccessRule(null)).toBeNull()
  })

  it('剔除协议相对与外部地址、非字符串项', () => {
    expect(normalizeRouteAccessRule({ role: 'normal', paths: ['//evil.com', 'https://x.com', '', '/mine', 42] }))
      .toEqual({ role: 'normal', paths: ['/mine'] })
  })
})

describe('sanitizeRouteAccessPaths', () => {
  const KNOWN = ['/', '/home', '/mine', '/roleSetting', '/analyze']

  it('只留已知路径，强制塞回保底页，按已知清单顺序输出', () => {
    expect(sanitizeRouteAccessPaths('normal', ['/analyze', '/nope', '/home'], KNOWN))
      .toEqual(['/home', '/mine', '/analyze'])
  })

  it('superAdmin 的 /roleSetting 是保底页，勾掉也会被塞回', () => {
    const out = sanitizeRouteAccessPaths('superAdmin', [], KNOWN)
    expect(out).toContain('/roleSetting')
    expect(out).toContain('/home')
  })

  it('空勾选 = 除保底页外全部禁访（仍是有意义的覆盖）', () => {
    expect(sanitizeRouteAccessPaths('normal', [], KNOWN))
      .toEqual(['/mine'])
  })
})

describe('registerRouteAccessOverrides + canAccess 翻转', () => {
  beforeEach(() => resetRouteAccessOverrides())

  it('无覆盖时走静态表（未登记放行）', () => {
    expect(hasRouteAccessOverrides()).toBe(false)
    // 静态口径：/analyze 三档都可去；/home 员工不可去
    expect(canAccess('normal', '/analyze')).toBe(true)
    expect(canAccess('normal', '/home')).toBe(false)
    expect(canAccess('approval', '/home')).toBe(true)
  })

  it('注册覆盖后翻转为「勾了才放行」', () => {
    registerRouteAccessOverrides([{ role: 'normal', paths: ['/mine', '/analyze'] }])
    expect(canAccess('normal', '/analyze')).toBe(true)
    expect(canAccess('normal', '/mine')).toBe(true)
    // 没勾的：静态表里本来能去的也进不去了
    expect(canAccess('normal', '/setDatas')).toBe(false)
    expect(canAccess('normal', '/home')).toBe(false)
    // 其他角色没有覆盖行，仍走静态表
    expect(canAccess('approval', '/home')).toBe(true)
  })

  it('保底页无条件放行（入口页 + 超管的角色设置）', () => {
    registerRouteAccessOverrides([{ role: 'normal', paths: [] }])
    expect(canAccess('normal', entryPath('normal'))).toBe(true)
    registerRouteAccessOverrides([{ role: 'superAdmin', paths: [] }])
    expect(canAccess('superAdmin', '/roleSetting')).toBe(true)
    expect(canAccess('superAdmin', '/home')).toBe(true)
  })

  it('空表 = 清掉全部覆盖，回落静态表', () => {
    registerRouteAccessOverrides([{ role: 'normal', paths: ['/mine'] }])
    expect(hasRouteAccessOverrides()).toBe(true)
    registerRouteAccessOverrides([])
    expect(hasRouteAccessOverrides()).toBe(false)
    expect(canAccess('normal', '/analyze')).toBe(true)
  })

  it('PROTECTED_PATHS 覆盖 entryPath 的全部角色', () => {
    for (const role of ['superAdmin', 'approval', 'approver', 'deptApprover', 'normal'] as const) {
      expect(PROTECTED_PATHS[role]).toContain(entryPath(role))
    }
  })

  it('审批人员/部门审批人：静态口径 = 员工页面 + /home，/roleSetting 仍不给', () => {
    for (const role of ['approver', 'deptApprover'] as const) {
      expect(canAccess(role, '/home')).toBe(true)
      expect(canAccess(role, '/mine')).toBe(true)
      expect(canAccess(role, '/analyze')).toBe(true)
      expect(canAccess(role, '/home/newStream')).toBe(false)
      expect(canAccess(role, '/roleSetting')).toBe(false)
    }
  })

  it('审批人员/部门审批人的规则可清洗注册（覆盖翻转同样生效）', () => {
    expect(normalizeRouteAccessRule({ role: 'deptApprover', paths: ['/home', '//x.com', 42] }))
      .toEqual({ role: 'deptApprover', paths: ['/home'] })
    registerRouteAccessOverrides([{ role: 'approver', paths: [] }])
    // 空覆盖 + 保底页：只有 /home 放行
    expect(canAccess('approver', '/home')).toBe(true)
    expect(canAccess('approver', '/mine')).toBe(false)
  })
})
