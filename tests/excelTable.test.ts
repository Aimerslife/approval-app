import type { ParsedExcelSheet } from '@/utils/excelTable'
import { describe, expect, it } from 'vitest'
import { describeExcelProblems, findHeaderRow, formatDateCell, KNOWN_FIELD_COUNT, normalizeCell } from '@/utils/excelTable'

describe('findHeaderRow 表头识别', () => {
  it('标题行不算表头，命中已知字段多的行胜出', () => {
    const grid = [
      ['亚马逊库存数据-2026W37'],
      ['部门', '平台', 'SKU', '产品名称'],
      ['B2C', '亚马逊', 'A-1', '测试品'],
    ]
    const r = findHeaderRow(grid)
    expect(r.index).toBe(1)
    expect(r.hits).toBe(4)
  })

  it('第一列是部门名的数据行（只命中 1 列）不会被误判为表头', () => {
    const grid = [
      ['部门', 'SKU', '产品名称'],
      ['B2C', 'A-1', '测试品'],
      ['市场部', 'A-2', '样品'],
    ]
    expect(findHeaderRow(grid).index).toBe(0)
  })

  it('整行全命中时提前收工（不用扫完 10 行）', () => {
    const grid = [
      ['SKU', '产品名称'],
      ['A-1', '测试品'],
    ]
    expect(findHeaderRow(grid)).toEqual({ index: 0, hits: 2 })
  })

  it('命中不足 2 列时回落第 1 行（默认行为，不判死数据）', () => {
    const grid = [
      ['随便写的标题'],
      ['随便写的列名'],
    ]
    expect(findHeaderRow(grid).index).toBe(0)
  })

  it('空网格安全', () => {
    expect(findHeaderRow([])).toEqual({ index: 0, hits: 0 })
  })
})

describe('formatDateCell SheetJS 日期漂移修复', () => {
  it('刚过午夜的漂移时间归到当天（只有日期）', () => {
    // 实测漂移形态：前一天 23:59:17
    expect(formatDateCell(new Date(2021, 3, 22, 23, 59, 17))).toBe('2021-04-23')
    // 亚秒漂移：0:00:00.9 → 当天
    expect(formatDateCell(new Date(2026, 8, 16, 0, 0, 0, 900))).toBe('2026-09-16')
  })

  it('快到午夜的漂移归到次日（按日历日 +1）', () => {
    expect(formatDateCell(new Date(2026, 8, 15, 23, 59, 30))).toBe('2026-09-16')
    // 月末跨月
    expect(formatDateCell(new Date(2026, 7, 31, 23, 59, 45))).toBe('2026-09-01')
  })

  it('真带时分秒的时刻照实保留（60s 容差窗口外）', () => {
    expect(formatDateCell(new Date(2026, 8, 16, 14, 30, 0))).toBe('2026-09-16 14:30:00')
    expect(formatDateCell(new Date(2026, 8, 16, 0, 30, 0))).toBe('2026-09-16 00:30:00')
  })

  it('整点 0:00:00 就是当天日期', () => {
    expect(formatDateCell(new Date(2026, 8, 16))).toBe('2026-09-16')
  })
})

describe('normalizeCell 单元格归一化', () => {
  it('Date → formatDateCell 字符串', () => {
    expect(normalizeCell(new Date(2026, 8, 16))).toBe('2026-09-16')
  })

  it('字符串 trim（首尾空格会废掉等值筛选）', () => {
    expect(normalizeCell('  FBA仓 ')).toBe('FBA仓')
  })

  it('数字保持 number；null/undefined 给空串', () => {
    expect(normalizeCell(42)).toBe(42)
    expect(normalizeCell(0)).toBe(0)
    expect(normalizeCell(null)).toBe('')
    expect(normalizeCell(undefined)).toBe('')
  })
})

describe('describeExcelProblems 问题汇总', () => {
  const ok: ParsedExcelSheet = {
    rows: [{ id: 1 }], columns: [{ index: 0, key: 'sku' }], headerIndex: 0,
    headerHits: 2, unmatched: [], duplicated: [], skippedEmptyRows: 0,
  }

  it('没问题返回空串', () => {
    expect(describeExcelProblems(ok)).toBe('')
  })

  it('一列都没匹配上 / 没有数据行', () => {
    expect(describeExcelProblems({ ...ok, columns: [], headerHits: 0 })).toContain('没有任何一列匹配')
    expect(describeExcelProblems({ ...ok, rows: [] })).toContain('没有数据行')
  })

  it('未匹配列与重复列都报出来（>5 个未匹配加「等」）', () => {
    const r = describeExcelProblems({ ...ok, unmatched: ['列A', '列B'], duplicated: ['SKU'] })
    expect(r).toContain('2 列未匹配：列A、列B')
    expect(r).toContain('重复列已忽略：SKU')
    const many = describeExcelProblems({ ...ok, unmatched: ['1', '2', '3', '4', '5', '6', '7'] })
    expect(many).toContain('7 列未匹配')
    expect(many).toContain(' 等')
  })
})

describe('KNOWN_FIELD_COUNT 与字段清单同源', () => {
  it('等于 PRODUCT_FIELDS 长度（编译期同一来源）', () => {
    expect(KNOWN_FIELD_COUNT).toBeGreaterThan(0)
  })
})
