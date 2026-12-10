import { describe, expect, it } from 'vitest'
import { renderNotifyText } from '@/utils/notifyText'

describe('renderNotifyText 占位符插值', () => {
  it('基础替换：{{字段}} 换成上下文值', () => {
    expect(renderNotifyText('库存 {{SKU}} 在 {{仓位}} 已呆滞', { SKU: 'A-1', 仓位: 'FBA仓' }))
      .toBe('库存 A-1 在 FBA仓 已呆滞')
  })

  it('占位符两侧允许空白（{{ SKU }}）', () => {
    expect(renderNotifyText('hello {{ name }}!', { name: 'x' })).toBe('hello x!')
  })

  it('取不到就原样保留占位符（字段不存在 / null / 空串）', () => {
    const tpl = '数量 {{qty}}，负责人 {{owner}}'
    expect(renderNotifyText(tpl, {})).toBe(tpl)
    expect(renderNotifyText(tpl, { qty: 3, owner: null })).toBe('数量 3，负责人 {{owner}}')
    expect(renderNotifyText(tpl, { qty: 3, owner: '' })).toBe('数量 3，负责人 {{owner}}')
  })

  it('0 与 false 是合法取值，不许被吞（不能用 falsy 判断）', () => {
    expect(renderNotifyText('数量 {{qty}}', { qty: 0 })).toBe('数量 0')
    expect(renderNotifyText('已确认 {{ok}}', { ok: false })).toBe('已确认 false')
  })

  it('对象值不展开，原样保留占位符', () => {
    const tpl = '行数据 {{row}}'
    expect(renderNotifyText(tpl, { row: { a: 1 } })).toBe(tpl)
  })

  it('不递归展开：替换值里再带 {{}} 不二次求值', () => {
    expect(renderNotifyText('值是 {{v}}', { v: '{{evil}}' })).toBe('值是 {{evil}}')
  })

  it('没写占位符 / 空模板原样返回（旧模板零影响）', () => {
    expect(renderNotifyText('纯文本文案', {})).toBe('纯文本文案')
    expect(renderNotifyText('', { a: 1 })).toBe('')
  })

  it('{{}} 空占位符原样保留', () => {
    expect(renderNotifyText('a{{}}b{{  }}c', { a: 1 })).toBe('a{{}}b{{  }}c')
  })
})
