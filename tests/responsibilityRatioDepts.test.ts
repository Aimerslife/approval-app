import { describe, expect, it } from 'vitest'
import { DEFAULT_TYPE_TEMPLATES, SECOND_REASON_OPTIONS } from '@/utils/approvalTypes'
import { DEFAULT_RESPONSIBILITY_ROWS, ratioDeptsOfReason, RESPONSIBILITY_DEPTS, type ResponsibilityRow } from '@/utils/responsibility'

/*
 * 二级原因候选按责任规则过滤的口径（ApprovalHandleForm 的 secondRatioDepts）：
 *   · 「配了比率」= 合法数字且 > 0（0 与缺席同义，cleanRatio 落库时就会丢掉 0）；
 *   · 规则表里没这条原因 / 原因为空 → 空集合（二级候选全部不展示）；
 *   · 匹配沿用 findRowByReason 的归一化（容忍两份人工清单的标点漂移）。
 */

/** 默认 24 条的浅拷贝（避免用例间互相影响的心理负担） */
function defaultRows (): ResponsibilityRow[] {
  return DEFAULT_RESPONSIBILITY_ROWS.map(r => ({ ...r, ratios: { ...r.ratios } }))
}

describe('ratioDeptsOfReason', () => {
  it('默认清单的开发类原因 → 只给配了比率的部门', () => {
    const depts = ratioDeptsOfReason(defaultRows(), '产品质量问题')
    // eslint-disable-next-line unicorn/no-array-sort -- TS lib 未到 ES2023（无 toSorted）；断言里的两个临时数组都是本行新建的
    expect([...depts].sort()).toEqual(['开发', '研发', '合规管理', '采购部', '工厂'].sort())
    // 「包装及设计问题」没有给研发配比率
    expect(ratioDeptsOfReason(defaultRows(), '包装及设计问题').has('研发')).toBe(false)
    expect(ratioDeptsOfReason(defaultRows(), '包装及设计问题').has('开发')).toBe(true)
  })

  it('规则表里没有这条原因 → 空集合（二级候选整个落空）', () => {
    expect(ratioDeptsOfReason(defaultRows(), '不存在的二级原因').size).toBe(0)
  })

  it('原因为空（null / undefined / 空白）→ 空集合', () => {
    expect(ratioDeptsOfReason(defaultRows(), null).size).toBe(0)
    expect(ratioDeptsOfReason(defaultRows(), undefined).size).toBe(0)
    expect(ratioDeptsOfReason(defaultRows(), ' '.repeat(3)).size).toBe(0)
  })

  it('比率 0 与缺席同义：不进集合（cleanRatio 的落库口径）', () => {
    const rows: ResponsibilityRow[] = [
      { reason: '测试原因', category: '开发类', ratios: { 开发: 0, 研发: 0.4 } },
    ]
    const depts = ratioDeptsOfReason(rows, '测试原因')
    expect(depts.has('开发')).toBe(false)
    expect(depts.has('研发')).toBe(true)
  })

  it('标点漂移归一匹配（选项写「平台限制/政策调整等」、规则表写「平台限制、政策调整等」）', () => {
    const depts = ratioDeptsOfReason(defaultRows(), '平台限制/政策调整等')
    expect(depts.has('公司')).toBe(true)
  })

  it('非数字比率不进集合', () => {
    const rows = [{ reason: '脏数据', category: '开发类', ratios: { 开发: 'abc' as unknown as number } }]
    expect(ratioDeptsOfReason(rows, '脏数据').size).toBe(0)
  })
})

describe('二级候选与责任规则的一致性（过滤功能的守卫）', () => {
  it('SECOND_REASON_OPTIONS 的部门名与规则表的部门列对得上（trim 后），不然过滤会把候选滤光', () => {
    // 候选名单直接取真源（尾空格是原数据就有的，比对前 trim —— 与 isSecondDeptValue 同口径）
    const secondValues = new Set(SECOND_REASON_OPTIONS.map(o => String(o.value).trim()))
    for (const dept of RESPONSIBILITY_DEPTS) {
      if (dept === '公司') {
        // 「公司」不在二级原因候选里（历史上没让它出现在办理二级选择中），跳过
        continue
      }
      expect(secondValues.has(dept), `部门「${dept}」在二级原因候选里没有对应项`).toBe(true)
    }
  })

  it('默认清单里每个比率键都是合法部门列（手滑写错部门会静默丢比率）', () => {
    for (const row of DEFAULT_RESPONSIBILITY_ROWS) {
      for (const dept of Object.keys(row.ratios)) {
        expect(RESPONSIBILITY_DEPTS as readonly string[]).toContain(dept)
      }
    }
  })

  it('other_reason 模板确实带「二级原因」字段（过滤逻辑的挂载点别被人改没了）', () => {
    const template = DEFAULT_TYPE_TEMPLATES.find(t => t.code === 'other_reason')
    expect(template?.fields.some(f => f.key === 'second_reason')).toBe(true)
    const second = template?.fields.find(f => f.key === 'second_reason')
    // showWhen 仍是「开发类才显示」——本需求是在这基础上再按比率过滤，不是替换
    expect(second?.showWhen).toEqual({ key: 'reason_belong', in: ['开发类'] })
  })
})
