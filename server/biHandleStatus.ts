import { fetchWithTimeout } from '../src/utils/fetchTimeout'
import { normalizeHandleStatus } from '../src/utils/handleStatus'
import { adminToken, assertUser, PB_URL } from './pbAdmin'

/**
 * 「处理情况」（bi_rows.handle_status）的**写入口**。
 *
 * 为什么必须走服务端：
 *   · `bi_rows` 的 createRule / updateRule 是 null（只有 superuser 能写），浏览器直写 403；
 *   · 这一列是**人工维护**列，不在 BI 字段映射表里 —— 不能用 upload 的 upsert 路径写
 *     （那会按 sync_key 重建整行），只需要按记录 id PATCH 这一个字段。
 *
 * 权限：**任何已登录用户**都可以标记。与「开启任务」同档 —— 那一步同样是普通员工
 * 在数据页/任务页发起的、会写业务数据的动作；而这里只是一行上一格可撤销的备注。
 * 真正的防线仍是服务端：先拿调用者自己的 token 找 PB 核实身份，再用管理员凭据落库
 * （前端隐藏入口只是界面礼貌，见 server/pbAdmin.ts 的说明）。
 * 若之后要收紧到「管理员及以上」，只需把 assertUser 换成 assertSuperAdmin。
 *
 * ⚠️ PATCH 只带 handle_status 一个字段：`data` 快照与 70 个业务列一律不动 ——
 *    这是「人工值不被 BI 同步覆盖」的另一半保证（另一半是 buildRecord 不遍历该列）。
 */
export async function setBiRowHandleStatus (opts: {
  token: string
  id: string
  value: string
}): Promise<{ id: string, handling: string, by: string }> {
  // PB 记录 id 是 15 位小写字母数字；挡住空值与乱传的 id（否则会拼进 URL）
  const id = String(opts.id ?? '').trim()
  if (!/^[a-z0-9]{15}$/.test(id)) {
    throw new Error('缺少或非法的数据行 id')
  }
  // 只认 淘汰 / 留存，空串 = 清除标记；其它值归零，不猜语义
  const handling = normalizeHandleStatus(opts.value)

  const caller = await assertUser(opts.token)
  const admin = await adminToken()

  const res = await fetchWithTimeout(
    new URL(`/api/collections/bi_rows/records/${id}`, PB_URL).toString(),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': admin },
      body: JSON.stringify({ handle_status: handling }),
    },
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`保存处理情况失败：HTTP ${res.status} ${text.slice(0, 120)}`)
  }

  /*
   * 回读校验：**PB 对不存在的字段是静默忽略的**。
   *
   * 实测（PB 0.2x）：`bi_rows` 还没有 handle_status 列时，PATCH `{handle_status:'淘汰'}`
   * 返回 **200 + 完整记录**，但什么都没写进去。若不校验，界面会提示"已标记为「淘汰」"、
   * 表格也改了颜色 —— 一刷新就没了，而且没有任何报错可追。
   * 所以用管理员凭据把这一格读回来对一遍：对不上就直接报"迁移未执行"，别让人以为标上了。
   *
   * 代价是每次标记多一个只读请求（单格保存、量很小），换来"失败一定看得见"。
   */
  const check = await fetchWithTimeout(
    new URL(`/api/collections/bi_rows/records/${id}?fields=id,handle_status`, PB_URL).toString(),
    { headers: { Authorization: admin } },
  )
  if (check.ok) {
    const saved = await check.json().catch(() => null) as { handle_status?: string } | null
    // 字段不存在时 PB 连键都不返回（不是返回 undefined 的空值）
    if (!saved || !Object.prototype.hasOwnProperty.call(saved, 'handle_status')) {
      throw new Error('数据库还没有 handle_status 列：请重启 PocketBase 让它执行迁移（pocketbase/pb_migrations/1797200000_add_bi_rows_handle_status.js）')
    }
    if (String(saved.handle_status ?? '') !== handling) {
      throw new Error(`保存处理情况未生效（库里的值仍是「${String(saved.handle_status ?? '') || '空'}」）`)
    }
  } else {
    // 写入已成功、只是没读回来校验：不把这种情况报成失败（会让人以为没存上），留一条日志备查
    console.warn(`[biHandleStatus] 回读校验跳过（HTTP ${check.status}），id=${id}`)
  }

  return { id, handling, by: caller.name || caller.id }
}
