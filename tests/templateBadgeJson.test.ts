import { describe, expect, it } from 'vitest'
import { buildTemplateJson, parseTemplateJson, type TemplateJsonFile } from '@/utils/templateJson'

/*
 * 模板 JSON 导出 / 导入里的「标志」（badge）字段回归（2026-12-09）：
 * 标志是模板的搬运属性之一（与 name / status 同一批）—— 导出带上、导入认回，
 * 旧版文件没有这个字段时按未设置处理（不报错、不给默认值）。
 */

describe('templateJson badge', () => {
  const baseChain = { chain: [{ id: 's1' }] }

  it('导出：设了标志就写进文件，未设置不写这一行', () => {
    const withBadge = buildTemplateJson({ name: '美2组模板', status: 1, badge: 'discard', chain: baseChain })
    expect((withBadge as TemplateJsonFile).badge).toBe('discard')

    const withoutBadge = buildTemplateJson({ name: '美2组模板', status: 1, chain: baseChain })
    expect('badge' in withoutBadge).toBe(false)
  })

  it('导入：新版文件认回标志；中文 label 归一回预设码', () => {
    const parsed = parseTemplateJson(JSON.stringify({
      format: 'approval-template',
      version: 1,
      name: '导入模板',
      status: 1,
      badge: 'discard',
      chain: baseChain,
    }))
    expect(parsed.badge).toBe('discard')

    // 手工整理的文件常写中文 label：解析时归一回码，落库口径与编辑弹窗一致
    const labeled = parseTemplateJson(JSON.stringify({ name: '导入模板', status: 1, badge: '正常审批流', chain: baseChain }))
    expect(labeled.badge).toBe('normal')

    // 自定义原文原样认回
    const custom = parseTemplateJson(JSON.stringify({ name: '导入模板', status: 1, badge: '重点跟进', chain: baseChain }))
    expect(custom.badge).toBe('重点跟进')
  })

  it('导入：旧版文件没有 badge 字段 → 未设置（不报错也不造默认值）', () => {
    const legacy = parseTemplateJson(JSON.stringify({ name: '老文件', status: 0, chain: baseChain }))
    expect('badge' in legacy).toBe(false)

    // 显式空串同样按未设置
    const empty = parseTemplateJson(JSON.stringify({ name: '老文件', status: 0, badge: '', chain: baseChain }))
    expect('badge' in empty).toBe(false)
  })

  it('导入：template 包一层 + badge 在内层时也认（与既有 box 口径一致）', () => {
    const boxed = parseTemplateJson(JSON.stringify({
      template: { name: '包一层的', status: 1, badge: 'ref', chain: baseChain },
    }))
    expect(boxed.badge).toBe('ref')
  })
})
