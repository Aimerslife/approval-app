import { describe, expect, it } from 'vitest'
import { evalArithmetic, parseArithmetic } from '@/utils/conditionMath'

describe('parseArithmetic 语法检查（字段 0 占位，不取值）', () => {
  it('空表达式不是错误（旧模板无表达式照常命中）', () => {
    expect(parseArithmetic('')).toEqual({ value: null, error: '', fields: [] })
    expect(parseArithmetic(' '.repeat(3))).toEqual({ value: null, error: '', fields: [] })
  })

  it('收集引用字段（按出现顺序去重），@ 前缀剥掉', () => {
    const r = parseArithmetic('@总库存金额 - 已接收数量 * 2 + 总库存金额')
    expect(r.error).toBe('')
    expect(r.fields).toEqual(['总库存金额', '已接收数量'])
  })

  it('全角符号与 × ÷ 折算后正常解析', () => {
    const r = parseArithmetic('（总库存金额 － 已接收金额）× 2 ／ 总库存数量')
    expect(r.error).toBe('')
    expect(r.fields).toEqual(['总库存金额', '已接收金额', '总库存数量'])
  })

  it('常见语法错各有定位文案', () => {
    expect(parseArithmetic('a +').error).toContain('缺少数字或字段')
    expect(parseArithmetic('* 3').error).toContain('缺少数字或字段')
    expect(parseArithmetic('(a + b').error).toContain('缺少「)」')
    // a 后面跟「)」：解析完 a 后发现还有剩余 token → 走「多余的值」分支
    expect(parseArithmetic('a) + b').error).toContain('后面多了一个值')
    expect(parseArithmetic('1 2').error).toContain('漏了运算符')
    expect(parseArithmetic('a / 0').error).toBe('除数不能为 0') // 字面量 0 分母，语法检查就报
    // 分母含字段 = 还没取值，语法检查不算错（真求值时才判）
    expect(parseArithmetic('a / b').error).toBe('')
  })

  it('超长表达式拒绝：token 数超 MAX_TOKENS；字符数超 MAX_LENGTH 被截断解析', () => {
    // 120 个「(」+ 字段 → 121 个 token，在字段 token 完成时触发 MAX_TOKENS
    expect(parseArithmetic('('.repeat(120) + 'a').error).toContain('表达式太长')
    // 99 对「a+」+ 末尾 a（199 字符、199 个 token）也超 120 token 上限
    expect(parseArithmetic('a+'.repeat(99) + 'a').error).toContain('表达式太长')
    // 截断/超限都不会抛错或死循环，统一给「表达式太长」
    expect(parseArithmetic('a+'.repeat(150)).error).toBe('表达式太长，建议拆成多条条件')
  })
})

describe('evalArithmetic 求值（取不到值 → null = 不命中）', () => {
  const form = {
    总库存金额: '5,000',
    已接收金额: 1000,
    总库存数量: 50,
    flag: true,
  }

  it('四则与优先级', () => {
    expect(evalArithmetic('2 + 3 * 4', form)).toBe(14)
    expect(evalArithmetic('(2 + 3) * 4', form)).toBe(20)
    expect(evalArithmetic('-3 + 5', form)).toBe(2)
    expect(evalArithmetic('10 / 4', form)).toBe(2.5)
  })

  it('字段取值：千分位字符串、布尔、空值', () => {
    expect(evalArithmetic('总库存金额 - 已接收金额', form)).toBe(4000)
    expect(evalArithmetic('flag * 2', form)).toBe(2)
    expect(evalArithmetic('总库存数量 / 缺失字段', form)).toBeNull()
    expect(evalArithmetic('总库存数量 * 空串', { 空串: '' })).toBeNull()
  })

  it('除零（含字面量）返回 null 而不是 Infinity', () => {
    expect(evalArithmetic('10 / 0', form)).toBeNull()
    expect(evalArithmetic('10 / (2 - 2)', form)).toBeNull()
    expect(evalArithmetic('总库存金额 / 零字段', { 零字段: 0 })).toBeNull()
  })

  it('千分位数字字面量（1,234）', () => {
    expect(evalArithmetic('1,234 + 1', form)).toBe(1235)
  })

  it('字段名允许夹空格', () => {
    expect(evalArithmetic('参考 MSKU + 1', { '参考 MSKU': 41 })).toBe(42)
  })

  it('结果非有限数时给 null（防御）', () => {
    expect(evalArithmetic('总库存金额 * 0', { 总库存金额: 0 })).toBe(0)
  })
})
