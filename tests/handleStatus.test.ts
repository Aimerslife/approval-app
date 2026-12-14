import { describe, expect, it } from 'vitest'
import { biColumnOf } from '@/utils/biQuery'
import { BI_ROW_FIELDS } from '@/utils/biRowFields'
import {
  HANDLE_STATUS_COLUMN,
  HANDLE_STATUS_KEY,
  HANDLE_STATUS_OPTIONS,
  normalizeHandleStatus,
} from '@/utils/handleStatus'

/**
 * 「处理情况」是**页面人工维护**的列（淘汰 / 留存），设计上有两条不可动摇的约束：
 *   1. 不进 BI 字段映射表 —— 否则 BI 同步 / Excel 上传会把它按空值刷掉；
 *   2. 仍要能翻译成 PB 列名 —— 否则筛选 / 排序条件会被静默丢弃（页面表现为"筛了没效果"）。
 * 这两条都是"改一处就会静默坏掉"的类型，所以钉成断言。
 */
describe('normalizeHandleStatus', () => {
  it('只认 淘汰 / 留存', () => {
    expect(normalizeHandleStatus('淘汰')).toBe('淘汰')
    expect(normalizeHandleStatus('留存')).toBe('留存')
  })

  it('去首尾空白（含全角空格 / 不换行空格）', () => {
    expect(normalizeHandleStatus(' 淘汰 ')).toBe('淘汰')
    expect(normalizeHandleStatus('\u3000留存\u3000')).toBe('留存')
    expect(normalizeHandleStatus('\u00A0淘汰')).toBe('淘汰')
  })

  it('其它值一律归为未标记，不猜语义', () => {
    // 旧口径 0/1 与脏数据都不能被猜成某个标记
    for (const v of ['', ' '.repeat(3), '0', '1', '待定', null, undefined, 0, 1]) {
      expect(normalizeHandleStatus(v)).toBe('')
    }
  })
})

describe('处理情况 的列映射', () => {
  it('biColumnOf 能把它翻译成 PB 真列名', () => {
    expect(biColumnOf(HANDLE_STATUS_KEY)).toBe(HANDLE_STATUS_COLUMN)
  })

  it('刻意不在 BI 字段映射表里（否则同步会覆盖人工值）', () => {
    expect(BI_ROW_FIELDS.some(f => f.key === HANDLE_STATUS_KEY)).toBe(false)
    expect(BI_ROW_FIELDS.some(f => f.field === HANDLE_STATUS_COLUMN)).toBe(false)
  })

  it('可选值固定为 淘汰 / 留存', () => {
    expect([...HANDLE_STATUS_OPTIONS]).toEqual(['淘汰', '留存'])
  })
})
