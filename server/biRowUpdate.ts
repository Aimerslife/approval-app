import { BI_ROW_FIELD_BY_KEY } from '../src/utils/biRowFields'
import { DATA_UPDATE_EXTRA_FIELDS, eliminateTeamsOf } from '../src/utils/eliminateTeams'
import { fetchWithTimeout } from '../src/utils/fetchTimeout'
import { adminToken, assertUser, PB_URL } from './pbAdmin'

/**
 * 「数据修改」审批卡片的**写库入口**：按记录 id 把若干业务列改成指定值。
 *
 * 为什么必须走服务端（口径同 server/biHandleStatus.ts）：
 *   · `bi_rows` 的 createRule / updateRule 是 null（只有 superuser 能写），浏览器直写 403；
 *   · 审批流推进时要写**任意 BI 业务列**（不是某一固定列），必须经白名单归一，
 *     不能让前端直接拼 PATCH 载荷。
 *
 * 与 upsert 路径（biSync）的区别：upsert 按 sync_key **重建整行**（BI 镜像口径），
 * 这里是审批结论的**定向修改** —— 按记录 id 只改指定的列，其余列与 sync_key 不动。
 *
 * 字段名口径：入参的键是**中文列名**（表格里显示的那套，与 BI 返回一致），
 * 必须先过白名单（BI 字段映射表 + 特批表外列，见 resolveField）——
 * 不在表里的键直接跳过并报出来，绝不原样透传（否则前端拼什么就写什么，
 * 等于把列名交给调用方任意指定）。
 *
 * 追加语义（2026-12-15）：`appendFields` 里的中文列名不覆盖现值，而是读现值
 * （中英文逗号拆分去重）与新值按序合并后拼回 —— 目前仅支持特批表外列
 * 「淘汰团队」（DATA_UPDATE_EXTRA_FIELDS），普通映射列永远是覆盖写。
 *
 * ⚠️ 必须先读记录合并 `data` 快照再 PATCH：`data` 是整行快照（表格单元格的展示真源），
 *    只写结构化列不写快照，表格显示旧值、列里是新值，两边对不上。
 *    反过来只写快照不写列，筛选/排序就失真 —— 两个层面都要写。
 *
 * 权限：**任何已登录用户**（assertUser，与 handle-status 同档）——
 * 该写库动作由审批流推进自动触发，审批单能到谁手里谁就能推进它。
 */
/** 白名单解析：BI 字段映射表优先，特批表外列（如「淘汰团队」）兜底；都不在返回 undefined */
function resolveField (key: string): { field: string, type: 'text' | 'number' } | undefined {
  return BI_ROW_FIELD_BY_KEY[key] ?? (DATA_UPDATE_EXTRA_FIELDS[key]
    ? { field: DATA_UPDATE_EXTRA_FIELDS[key], type: 'text' as const }
    : undefined)
}

export async function updateBiRowFields (opts: {
  token: string
  id: string
  /** 中文列名 → 新值；不在白名单（映射表 + 特批表外列）里的键会被跳过（出现在返回的 skipped 里） */
  fields: Record<string, unknown>
  /** 需要「追加」而非覆盖的中文列名；仅对特批表外列生效（目前即「淘汰团队」） */
  appendFields?: string[]
}): Promise<{ id: string, updated: string[], skipped: string[], by: string }> {
  // PB 记录 id 是 15 位小写字母数字；挡住空值与乱传的 id（否则会拼进 URL）
  const id = String(opts.id ?? '').trim()
  if (!/^[a-z0-9]{15}$/.test(id)) {
    throw new Error('缺少或非法的数据行 id')
  }

  // 白名单归一：中文 key → 结构化列 + 类型化值（与 buildRecord 同一套类型规则）
  const updated: string[] = []
  const skipped: string[] = []
  const typed: Record<string, string | number> = {}
  for (const [rawKey, rawValue] of Object.entries(opts.fields ?? {})) {
    const key = String(rawKey).trim()
    const f = resolveField(key)
    if (!f) {
      skipped.push(key)
      continue
    }
    if (f.type === 'number') {
      // number 列空值落 0（PB number 列 NOT NULL，与 biSync.buildRecord 同口径）
      const n = rawValue === '' || rawValue === null || rawValue === undefined ? 0 : Number(rawValue)
      typed[f.field] = Number.isFinite(n) ? n : 0
    } else {
      typed[f.field] = rawValue === null || rawValue === undefined ? '' : String(rawValue)
    }
    updated.push(key)
  }
  if (updated.length === 0) {
    throw new Error('没有可写入的字段（列名不在 BI 字段映射表里，或 fields 为空）'
      + (skipped.length > 0 ? `；被跳过: ${skipped.join(', ')}` : ''))
  }

  const caller = await assertUser(opts.token)
  const admin = await adminToken()

  // 1. 读当前记录，拿 `data` 快照做合并（不是整行替换 —— 快照里其余键一律保留）；
  //    追加列还要读真列现值，fields 一并带上（eliminate_teams）
  const read = await fetchWithTimeout(
    new URL(`/api/collections/bi_rows/records/${id}?fields=id,data,eliminate_teams`, PB_URL).toString(),
    { headers: { Authorization: admin } },
  )
  if (!read.ok) {
    throw new Error(`读取数据行失败：HTTP ${read.status}`)
  }
  const row = await read.json().catch(() => null) as
    { data?: Record<string, unknown>, eliminate_teams?: string } | null
  if (!row) {
    throw new Error(`数据行不存在（id=${id}）`)
  }
  const data: Record<string, unknown> = { ...row.data }
  for (const [rawKey, value] of Object.entries(opts.fields ?? {})) {
    const key = String(rawKey).trim()
    if (resolveField(key)) {
      data[key] = value
    }
  }

  // 1.5 追加语义（仅特批表外列，目前即「淘汰团队」）：读现值 → 中英文逗号拆分 →
  //     与新值按序去重合并后拼回；普通映射列不在 appendKeys 里，永远是覆盖写。
  //     现值优先取真列（eliminate_teams），取不到再回退 data 快照（历史行可能只写了其一）。
  const appendKeys = (opts.appendFields ?? [])
    .map(k => String(k).trim())
    .filter(k => updated.includes(k) && DATA_UPDATE_EXTRA_FIELDS[k])
  for (const key of appendKeys) {
    const f = resolveField(key)!
    const rowNow = row as Record<string, unknown>
    const current = rowNow[f.field] ?? data[key]
    const merged = [...eliminateTeamsOf(current), ...eliminateTeamsOf(typed[f.field])]
      .filter((s, i, arr) => arr.indexOf(s) === i)
      .join(',')
    typed[f.field] = merged
    data[key] = merged
  }

  // 2. 结构化列 + data 快照一起 PATCH
  const patch = await fetchWithTimeout(
    new URL(`/api/collections/bi_rows/records/${id}`, PB_URL).toString(),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': admin },
      body: JSON.stringify({ ...typed, data }),
    },
  )
  if (!patch.ok) {
    const text = await patch.text().catch(() => '')
    throw new Error(`写入数据修改失败：HTTP ${patch.status} ${text.slice(0, 120)}`)
  }

  // 3. 回读校验（同 biHandleStatus 口径）：PB 对不存在的列是静默忽略的，
  //    列缺失时 PATCH 依然 200 —— 不校验的话界面会以为改成功了，一刷新就打回原形。
  const check = await fetchWithTimeout(
    new URL(
      `/api/collections/bi_rows/records/${id}?fields=id,${updated.map(k => resolveField(k)!.field).join(',')}`,
      PB_URL,
    ).toString(),
    { headers: { Authorization: admin } },
  )
  if (check.ok) {
    const saved = await check.json().catch(() => null) as Record<string, unknown> | null
    for (const key of updated) {
      const f = resolveField(key)!
      if (!saved || !Object.prototype.hasOwnProperty.call(saved, f.field)) {
        throw new Error(`数据库还没有 ${f.field} 列：请重启 PocketBase 让它执行迁移（pocketbase/pb_migrations/1795478400_add_bi_rows_spec_fields.js）`)
      }
    }
  } else {
    console.warn(`[biRowUpdate] 回读校验跳过（HTTP ${check.status}），id=${id}`)
  }

  if (skipped.length > 0) {
    console.warn(`[biRowUpdate] 有 ${skipped.length} 个列名不在映射表里被跳过: ${skipped.join(', ')}`)
  }

  return { id, updated, skipped, by: caller.name || caller.id }
}
