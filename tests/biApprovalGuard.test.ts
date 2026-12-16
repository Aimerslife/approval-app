import { describe, expect, it } from 'vitest'
import { approvalProtectedSetsOf, splitApprovalProtected } from '../server/biApprovalGuard'

/**
 * 审批行保护（2026-12-16 业务拍板）：审批中(0)/已通过(1)的数据行，上传/同步整行跳过。
 * 这里只测纯函数；PB 拉取（loadApprovalProtectedRows）在 server/biSync 里，软回落空集。
 */
describe('审批行保护：键集折叠', () => {
  it('relation 与 sync_key 都收进保护集（trim、空键不贡献、去重）', () => {
    const sets = approvalProtectedSetsOf([
      { relation: ' abcdefghijklm ', sync_key: 'k1' },
      { relation: 'abcdefghijklm', sync_key: ' ' },
      { relation: '', sync_key: 'k2' },
      {},
    ])
    expect([...sets.ids]).toEqual(['abcdefghijklm'])
    expect([...sets.keys].sort()).toEqual(['k1', 'k2'])
  })

  it('空单据列表 = 两把空集（软回落口径）', () => {
    const sets = approvalProtectedSetsOf([])
    expect(sets.ids.size).toBe(0)
    expect(sets.keys.size).toBe(0)
  })
})

describe('审批行保护：待写行分流', () => {
  const sets = { ids: new Set(['row1']), keys: new Set(['k9']) }

  it('行 id 命中或 sync_key 命中都拦下，其余放行（保序）', () => {
    const rows = [
      { id: 'row1', key: 'k1' },
      { id: 'row2', key: 'k9' },
      { id: 'row3', key: 'k3' },
    ]
    const { keep, skipped } = splitApprovalProtected(rows, sets)
    expect(skipped.map(r => r.id)).toEqual(['row1', 'row2'])
    expect(keep.map(r => r.id)).toEqual(['row3'])
  })

  it('空保护集 = 全部放行（单据读失败回落空集时同步照常）', () => {
    const rows = [{ id: 'a', key: 'k1' }, { id: 'b', key: 'k2' }]
    const { keep, skipped } = splitApprovalProtected(rows, { ids: new Set(), keys: new Set() })
    expect(keep).toHaveLength(2)
    expect(skipped).toHaveLength(0)
  })
})
