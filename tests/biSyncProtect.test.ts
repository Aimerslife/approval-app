import { describe, expect, it } from 'vitest'
// 服务端纯函数（导出仅为单测，见 server/biSync.ts 的注释）：保护清单的哈希剔除与载荷剔除
import { rowHashOf, stripProtectedFromRecord } from '@/../server/biSync'

describe('rowHashOf（差异判定的保护字段剔除口径）', () => {
  it('剔除保护字段后与「没有这些字段的行」同哈希 —— 否则每次同步都误报 updated', () => {
    const s = new Set(['总库存数量'])
    expect(rowHashOf({ SKU: 'A', 总库存数量: 5 }, s)).toBe(rowHashOf({ SKU: 'A' }, s))
  })

  it('未保护字段仍参与哈希：值变了就是变了', () => {
    const s = new Set(['总库存数量'])
    expect(rowHashOf({ SKU: 'A', 总库存数量: 5 }, s))
      .not
      .toBe(rowHashOf({ SKU: 'B', 总库存数量: 5 }, s))
  })

  it('保护清单为空 = 整行照常参与哈希', () => {
    expect(rowHashOf({ SKU: 'A', 总库存数量: 5 }, new Set()))
      .toBe(rowHashOf({ SKU: 'A', 总库存数量: 5 }, new Set()))
    expect(rowHashOf({ SKU: 'A' }, new Set()))
      .not
      .toBe(rowHashOf({ SKU: 'A', 总库存数量: 5 }, new Set()))
  })

  it('非对象入参按空对象兜底（data 缺失 / 损坏不炸）', () => {
    expect(rowHashOf(null, new Set(['SKU']))).toBe(rowHashOf({}, new Set()))
  })
})

describe('stripProtectedFromRecord（PATCH 载荷剔除）', () => {
  it('两个层面都剔：data 快照 + 结构化列（只剔一层，界面与筛选就会对不上）', () => {
    // 载荷形状与 buildRecord 一致（server/biSync.ts:1046）：结构化列是映射后的
    // PB 列名（snake_case，见 BI_ROW_FIELD_BY_KEY），中文 key 只在 data 快照里
    const record = {
      component_id: 'c1',
      sync_key: 'A|店|仓|组|待评估',
      data: { SKU: 'A', 总库存数量: 5, 售价: 9 },
      sku: 'A',
      qty_total: 5,
      price: 9,
    }
    const out = stripProtectedFromRecord(record, new Set(['SKU', '总库存数量']))
    // 快照层：保护字段没了，未保护字段保留
    expect(out.data).toEqual({ 售价: 9 })
    // 结构化列层：同样被剔（剔的是映射后的 PB 列，不是中文 key）
    expect(out).not.toHaveProperty('sku')
    expect(out).not.toHaveProperty('qty_total')
    expect(out).toHaveProperty('price', 9)
    // 不动原始对象（调用方还要用它做别的）
    expect(record.data['SKU']).toBe('A')
  })

  it('空保护集 = 原对象原样返回（零开销路径）', () => {
    const record = { SKU: 'A', data: { SKU: 'A' } }
    expect(stripProtectedFromRecord(record, new Set())).toBe(record)
  })
})
