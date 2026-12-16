import type { Route } from '../router'
import Database from 'better-sqlite3'
import { filterFacetValues } from '../../src/utils/biQuery'
import { errorMessage } from '../../src/utils/errorMessage'
import { setBiRowHandleStatus } from '../biHandleStatus'
import { updateBiRowFields } from '../biRowUpdate'
import { fetchBiToken, runBiSync, uploadRows } from '../biSync'
import { config } from '../config'
import { json, readBody } from '../http'
import { purgeBiData } from '../purgeData'
import { syncSnapshots } from '../snapshotSync'

/*
 * BI 数据相关路由（token / 筛选选项 / 上传 / 同步 / 清空 / 快照）。
 * 密钥全部不出服务端（见 config.ts）；浏览器拿到的是短期 token。
 */

/** PB 的库文件路径（筛选选项直接走 SQL DISTINCT，不走 REST 分页） */
const PB_DB_PATH = config.pbDbPath

export const biRoutes: Route[] = [
  {
    // ─── BI token（服务端代取，前端不再持有永久密钥）────
    // POST /api/bi/token  用服务端的 BI_ACCESS_KEY_* 换一个短期 token 交给前端。
    //
    // 为什么必须由服务端换：前端原来读 `VITE_ACCESSKEYID/SECRET` —— VITE_ 变量会被
    // **打进浏览器产物**，部署到公网后任何人打开 DevTools 就能拿到**永久**密钥。
    // 现在密钥不出服务端，浏览器拿到的是一次性 token（过期即失效，也能在 BI 侧吊销）。
    method: 'POST',
    path: '/api/bi/token',
    async handle ({ res }) {
      try {
        const token = await fetchBiToken()
        json(res, 200, { code: 0, data: { token } })
      } catch (error) {
        console.error('[biToken] 获取失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '获取 BI token 失败') })
      }
    },
  },
  {
    // ─── BI 筛选选项（去重值） ─────────────────
    // GET /api/bi/facets?componentId=xxx&columns=platform,department,...
    //
    // 为什么必须在服务端做：页面原来是自己分页扫全量再去重 —— PB 的 perPage 上限是 500，
    // 8059 行要 17 个请求、约 2 秒、1.2MB，而且中途被打断（页面切换/热更新）时
    // 一个选项都拿不到，表现就是「每次进页面都得刷新一次」。
    // 这里直接用 SQL 的 DISTINCT：一个请求、几十毫秒。
    //
    // 直连 SQLite 是安全的：只读打开、PB 用 WAL，并发读不会互相影响。
    method: 'GET',
    path: '/api/bi/facets',
    async handle ({ res, url }) {
      try {
        const componentId = url.searchParams.get('componentId') || ''
        if (!componentId) {
          json(res, 400, { code: -1, msg: '缺少 componentId' })
          return
        }
        // 列名白名单校验：这些名字最终会拼进 SQL，必须挡住注入
        const columns = (url.searchParams.get('columns') || '')
          .split(',')
          .map(c => c.trim())
          .filter(c => /^[a-z_][a-z0-9_]*$/.test(c))
        if (columns.length === 0) {
          json(res, 400, { code: -1, msg: 'columns 为空或不合法' })
          return
        }

        const db = new Database(PB_DB_PATH, { readonly: true, fileMustExist: true })
        try {
          const facets: Record<string, string[]> = {}
          for (const col of columns) {
            const rows = db
              .prepare(
                `SELECT DISTINCT \`${col}\` AS v FROM bi_rows`
                + ` WHERE component_id = ? AND \`${col}\` IS NOT NULL AND \`${col}\` != ''`
                + ` ORDER BY v`,
              )
              .all(componentId) as { v: unknown }[]
            // 「待补充」这类占位值不进下拉（见 biQuery.ts 的 FACET_PLACEHOLDER_VALUES）；
            // 库里的行不受影响，只挡下拉这一个消费口。
            facets[col] = filterFacetValues(rows.map(r => String(r.v)))
          }
          json(res, 200, { code: 0, data: facets })
        } finally {
          db.close()
        }
      } catch (error) {
        console.error('[biFacets] 失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── BI 数据上传（Excel） ───────────────────
    // POST /api/bi/upload           把前端解析好的行写进 bi_rows（唯一键去重 + upsert）
    // POST /api/bi/upload?dryRun=1  只算差异、不写库
    //   请求体：{ rows: Record<string, unknown>[], componentId?: string }
    //
    // 为什么不让浏览器直接写 bi_rows：
    //   1) 该集合的 createRule / updateRule 是 null（只有管理员可写），浏览器写会 403；
    //   2) 唯一键去重（dedupeBySyncKey）与差异比对（upsertBySyncKey）已经完整地在本服务里，
    //      前端再来一份必然分叉 —— 两条路对同一份数据会得出不同行数，且不会报错。
    method: 'POST',
    path: '/api/bi/upload',
    async handle ({ req, res, url }) {
      try {
        const body = await readBody(req)
        const rows = Array.isArray(body?.rows) ? body.rows : []
        if (rows.length === 0) {
          json(res, 400, { code: -1, msg: '缺少 rows（应为对象数组）' })
          return
        }
        const summary = await uploadRows(rows, body?.componentId, {
          dryRun: url.searchParams.get('dryRun') === '1' || url.searchParams.get('dryRun') === 'true',
          // prune 默认关闭：上传的往往只是全量的一个子集，一 prune 会把没覆盖到的行删掉
          prune: url.searchParams.get('prune') === '1',
        })
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[biUpload] 上传失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── BI 数据同步 ───────────────────────────
    // POST /api/bi/sync             拉 BI → 去重 → 写进 bi_rows（一行一条记录）
    // POST /api/bi/sync?dryRun=1    只拉数据、只报差异，**不写库**
    //                               ← 上线前先用它验 SKU 唯一性（会报 conflicts）
    // POST /api/bi/sync?prune=1     额外删除「库里存在但 BI 已不再返回」的行（破坏性）
    method: 'POST',
    path: '/api/bi/sync',
    async handle ({ res, url }) {
      try {
        const summary = await runBiSync(url.searchParams)
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[biSync] 同步失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 清空 BI 数据（仅超级管理员） ───────────
    // POST /api/bi/purge            真正清空（**只清 bi_rows**，它是 BI 的镜像，能再同步回来）
    // POST /api/bi/purge?dryRun=1   只统计条数、不删（确认框先用它把"要删多少"摆出来）
    //   请求头：Authorization: <调用者的 PB token>
    //
    // 为什么权限判定在服务端：bi_rows 的 deleteRule 是空的（只有管理员能删），浏览器直删会被 PB 拒；
    // 这里用管理员凭据绕过规则执行，所以"调用者是不是 superAdmin"必须拿**他的 token** 去问 PB，
    // 前端隐藏按钮只是界面礼貌（见 server/purgeData.ts 的说明）。
    method: 'POST',
    path: '/api/bi/purge',
    async handle ({ req, res, url }) {
      try {
        const token = String(req.headers.authorization ?? '')
        const dryRun = url.searchParams.get('dryRun') === '1' || url.searchParams.get('dryRun') === 'true'
        const summary = await purgeBiData({ token, dryRun })
        if (!dryRun) {
          console.log(`[biPurge] ${summary.by.email ?? summary.by.id} 清空 ${summary.totalDeleted} 条`)
        }
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[biPurge] 清空失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 快照同步（把真实列回填进 data，仅超级管理员） ───
    // POST /api/bi/snapshot            只重写 data 快照（列 / sync_key / 审批单都不动）
    // POST /api/bi/snapshot?dryRun=1   只统计差异、不写库（界面先用它把"将更新多少行"摆出来）
    // POST /api/bi/snapshot?ids=a,b    只处理指定行（调试 / 单行修复）
    // POST /api/bi/snapshot?limit=100  只处理前 N 行
    // POST /api/bi/snapshot?includeBlanks=1  连「列里是 0/空」的值一起写（默认跳过）
    // POST /api/bi/snapshot?rekey=1    顺带按当前列重算 sync_key（唯一键；冲突的跳过并报出来）
    //   请求头：Authorization: <调用者的 PB token>
    //
    // 为什么需要它：表格的单元格值来自 data 快照，而筛选/排序/唯一键走真实列 ——
    // 直接在库里改列，界面看不到（详见 server/snapshotSync.ts 的说明）。
    method: 'POST',
    path: '/api/bi/snapshot',
    async handle ({ req, res, url }) {
      try {
        const summary = await syncSnapshots({
          token: String(req.headers.authorization ?? ''),
          // 不传就让模块用默认组件（见 snapshotSync.ts 的 DEFAULT_COMPONENT_ID）
          componentId: url.searchParams.get('componentId') ?? undefined,
          dryRun: url.searchParams.get('dryRun') === '1' || url.searchParams.get('dryRun') === 'true',
          ids: (url.searchParams.get('ids') ?? '').split(',').map(s => s.trim()).filter(Boolean),
          limit: Number(url.searchParams.get('limit') ?? 0) || 0,
          includeBlanks: url.searchParams.get('includeBlanks') === '1' || url.searchParams.get('includeBlanks') === 'true',
          rekey: url.searchParams.get('rekey') === '1' || url.searchParams.get('rekey') === 'true',
        })
        json(res, 200, { code: 0, data: summary })
      } catch (error) {
        console.error('[biSnapshot] 同步失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 处理情况（人工标记：淘汰 / 留存） ───────
    // POST /api/bi/handle-status   body: { id: 'bi_rows 记录 id', value: '淘汰' | '留存' | '' }
    //   请求头：Authorization: <调用者的 PB token>
    //
    // 为什么单开一个接口而不复用 upload/sync：handle_status 是**人工维护**列，
    // 不在 BI 字段映射表里（见 src/utils/biRowFields.ts 的说明），它只按记录 id PATCH
    // 这一个字段；走 upload 会按 sync_key 重建整行并把这一格清掉。
    // 权限见 server/biHandleStatus.ts：任何登录用户可标记（与「开启任务」同档）。
    method: 'POST',
    path: '/api/bi/handle-status',
    async handle ({ req, res }) {
      try {
        const body = await readBody(req)
        const out = await setBiRowHandleStatus({
          token: String(req.headers.authorization ?? ''),
          id: String(body?.id ?? ''),
          value: String(body?.value ?? ''),
        })
        json(res, 200, { code: 0, data: out })
      } catch (error) {
        console.error('[biHandleStatus] 保存失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
  {
    // ─── 数据修改（审批「数据修改」卡片推进时定向写列） ───────
    // POST /api/bi/row-update   body: { id: 'bi_rows 记录 id', fields: { '中文列名': 值, ... },
    //   appendFields?: ['需要追加而非覆盖的中文列名'] }
    //   请求头：Authorization: <调用者的 PB token>
    //
    // 与 handle-status 同一条路：审批结论要写**任意业务列**，
    // 不能走 upload 的 upsert（那会按 sync_key 重建整行），按记录 id 定向改。
    // 列名白名单归一、类型转换、追加合并与 data 快照合并都在服务端（见 server/biRowUpdate）——
    // 浏览器对 bi_rows 没有写权限。
    method: 'POST',
    path: '/api/bi/row-update',
    async handle ({ req, res }) {
      try {
        const body = await readBody(req)
        const out = await updateBiRowFields({
          token: String(req.headers.authorization ?? ''),
          id: String(body?.id ?? ''),
          fields: (body?.fields && typeof body.fields === 'object' ? body.fields : {}) as Record<string, unknown>,
          appendFields: Array.isArray(body?.appendFields) ? body.appendFields.map(String) : undefined,
        })
        json(res, 200, { code: 0, data: out })
      } catch (error) {
        console.error('[biRowUpdate] 写入失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error) })
      }
    },
  },
]
