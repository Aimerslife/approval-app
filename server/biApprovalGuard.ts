/**
 * 审批行保护（2026-12-16 业务拍板：**审批中 / 已通过的数据行，上传/同步整行跳过**）。
 *
 * 背景：Excel 上传与 BI 同步共用 upsertBySyncKey（server/biSync），按 sync_key 匹配后
 * 整行 PATCH —— 全程不感知审批状态，审批中/已通过的行会被后写者覆盖。
 * 这里把「哪些行不许覆盖」折成两把键集合，供 upsertBySyncKey 过滤：
 *   · ids —— 审批单 relation 指到的行 id（主口径）；
 *   · keys —— 单据上留存的 sync_key（兜底口径：行被重写换 id 后 relation 会悬空，
 *             与 dataUpdateSteps.resolveRowId 的「relation 失效按 sync_key 反查」同一套）。
 *
 * 边界：
 *   · 只拦**更新与删除（prune）**，不拦**新增** —— 库里没有的行没有可保护的现值；
 *     审批推进落库时自会按 relation/sync_key 定位到它要写的那一行；
 *   · 驳回(2)的单不保护：它没改过库，行值仍是办理前的原样，上传照常覆盖；
 *   · 读单据失败由调用方回落空集（保护是增强能力，不能因单据读失败把同步搞挂）。
 */

/** 会保护数据行的审批单状态（approval_chain.status，数值口径同 src/types/approval 的 APPROVAL_STATUS：0=审批中 1=已通过 2=已驳回） */
export const PROTECTING_ORDER_STATUSES: readonly number[] = [0, 1]

/** 纯函数：把「会保护的审批单」折成两把禁止覆盖的键（导出仅为单测；trim，空键不贡献） */
export function approvalProtectedSetsOf (
  orders: Array<{ relation?: unknown, sync_key?: unknown }>,
): { ids: Set<string>, keys: Set<string> } {
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const o of orders ?? []) {
    const id = String(o?.relation ?? '').trim()
    if (id) {
      ids.add(id)
    }
    const key = String(o?.sync_key ?? '').trim()
    if (key) {
      keys.add(key)
    }
  }
  return { ids, keys }
}

/** 待写行的最小形状：库内行 id + 唯一键 */
export interface GuardedRow {
  id: string
  key: string
}

/** 纯函数：按保护集把待写行拆成 放行 / 拦下 两拨（导出仅为单测） */
export function splitApprovalProtected<T extends GuardedRow> (
  items: readonly T[],
  sets: { ids: Set<string>, keys: Set<string> },
): { keep: T[], skipped: T[] } {
  const keep: T[] = []
  const skipped: T[] = []
  for (const it of items ?? []) {
    if (sets.ids.has(it.id) || sets.keys.has(it.key)) {
      skipped.push(it)
    } else {
      keep.push(it)
    }
  }
  return { keep, skipped }
}
