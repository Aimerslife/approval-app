import type { ApprovalChainItem, ApprovalFlow, ApprovalOrder } from '../src/types/approval'
import { isFlowRef } from '../src/types/approval'
/*
 * 「我的审批」的四个分类判据**直接复用前端那一套纯函数** —— 这是本模块最重要的约定：
 *   · orderPendingOn  —— 当前待办环节的负责人是他（待办）
 *   · orderHandledBy  —— 任一环节作为审批人办掉了（已审批）
 *   · orderCcTo       —— 链上有 type='cc' 的他（抄送我的）
 *   · orderCreatedBy  —— 建单 creator 是他（我发起的）
 * 在这里另写一份判定，等于给"什么算我的单"开了第二个口径：
 * 页面与接口一旦有分歧，表现就是"列表里有一张、点开却说不是你的"。
 */
import {
  orderCcTo,
  orderCreatedBy,
  orderHandledBy,
  orderPendingOn,
} from '../src/utils/approvalRuntime'
import {
  approverDeptsOf,
  type ApproverIdentityCtx,
  deptOwnsOrder,
} from '../src/utils/approverIdentity'
import { fetchWithTimeout } from '../src/utils/fetchTimeout'
import { adminToken, assertUser, type CallerIdentity, PB_URL } from './pbAdmin'
import { readPeople } from './people'
import { readDirectoryMembers } from './userRoles'

/** 左栏的五个分类（与 pages/mine.vue 的 MineTab 一一对应） */
export type MineTab = 'pending' | 'approved' | 'cc' | 'created' | 'history'

const TABS = new Set<MineTab>(['pending', 'approved', 'cc', 'created', 'history'])

export interface MineOrdersResult {
  /** 本次返回的是哪一档（服务端纠正过非法值） */
  tab: MineTab
  /** **五档各自的条数**：左栏的角标要显示它们，而按 tab 懒加载时只回来一档，所以每次都一起算 */
  counts: Record<MineTab, number>
  /** 该档的整单（含 expand.relation，前端渲染产品信息要用） */
  rows: ApprovalOrder[]
}

/**
 * 按 tab 读「我的审批」。
 *
 * ## 为什么放在服务端
 *
 * 四档的判据都要**按 flow + decisions 重算链路**（utils/approvalRuntime 的 runtimeOf），
 * PocketBase 的 filter 表达不了。放在前端就只能"先把全部单拉回来再本地筛" ——
 * 这正是改懒加载前的做法：进页面就拖着所有单（每条都带完整流程快照，几十 KB）跑一遍。
 * 挪到服务端后，浏览器每次只拿当前这一档。
 *
 * ## 身份
 *
 * 默认不接受前端传来的 open_id / email：拿调用者的 PB token 去问 PocketBase（assertUser）。
 * 否则随便伪造一个 open_id 就能看别人的待办。
 *
 * **唯一的例外**是「测试视角」的身份覆盖（`as` = 被模拟者的 PB 用户 id）：
 * 门禁有两道 —— 调用者真实角色必须是 superAdmin（与模拟入口同一门槛），
 * 且只认 PB 用户 id、按 id 现查他的真实记录（姓名等可伪造字段一律不采信）。
 * 查不到显性报错，不悄悄回落自己 —— 那会让超管以为在看别人的单。
 */
export async function readMineOrders (opts: { token: string, tab: string, as?: string }): Promise<MineOrdersResult> {
  const caller = await assertUser(opts.token)
  let me = caller
  if (opts.as && opts.as !== caller.id) {
    if (caller.role !== 'superAdmin') {
      throw new Error('只有超级管理员可以按他人身份查看审批单')
    }
    me = await readUserById(opts.as)
  }
  // 与 stores/user 的 member 同一个形状（sameApprover 先比邮箱、没有邮箱才比姓名）
  const who: ApprovalChainItem = {
    ...(me.open_id ? { open_id: me.open_id } : {}),
    ...(me.name ? { name: me.name } : {}),
    ...(me.email ? { email: me.email } : {}),
  }

  const [orders, approverCtx] = await Promise.all([readAllOrders(), readApproverCtx()])
  /*
   * 「审批单可见范围」的三档口径（2026-12-16 权限收口，口径见 utils/approverIdentity）：
   *   · 管理员及以上（superAdmin / approval）→ 全部单（原有口径不变）；
   *   · 部门审批人（人员配置 parentManager / dept_approvers 命中）→ **我相关** ∪ **部门内**；
   *   · 其余（一般员工 / 仅团队审批人）→ 只看与我相关的四档并集 —— "审批人员只能审批
   *     流到自己手上的单子"（团队审批人）、"一般员工没有审批权限"都在这条里落地。
   */
  const isAdminUp = me.role === 'superAdmin' || me.role === 'approval'
  const myDepts = approverDeptsOf(me.name ?? '', approverCtx)
    .map(d => d.replace(/\s+/g, '').toLowerCase())
  const isDeptApprover = myDepts.length > 0

  const buckets: Record<MineTab, ApprovalOrder[]> = {
    pending: [],
    approved: [],
    cc: [],
    created: [],
    history: [],
  }

  for (const order of orders) {
    const mine
      = orderPendingOn(order, who)
        || orderHandledBy(order, who)
        || orderCcTo(order, who)
        || orderCreatedBy(order, me.id)
    if (orderPendingOn(order, who)) {
      buckets.pending.push(order)
    }
    /*
     * 「已审批」= **我经手过的历史单**，与「待办」**不互斥**。
     *
     * 早先这里写的是 `!pending && handled`（当成一对补集），于是这类单会整块消失：
     * 一张单我在第 1 环办过、现在又轮到我办第 5 环 —— 它既在「待办」，也该在「已审批」
     * （"我办过哪些"是历史事实，不会因为单子转回我手上而抹掉）。现场反馈"我经手的单不在
     * 已审批里"就是这个（实测单号 1792744889839：第 1 环他办过、第 5 环等他办）。
     */
    if (orderHandledBy(order, who)) {
      buckets.approved.push(order)
    }
    if (orderCcTo(order, who)) {
      buckets.cc.push(order)
    }
    if (orderCreatedBy(order, me.id)) {
      buckets.created.push(order)
    }
    /*
     * 「所有审批单」（history 档）收口：
     *   · 管理员及以上 → 全部（原有口径不动）；
     *   · 部门审批人 → 我相关（四个判据任一命中）∪ **部门内的单**（数据行「部门」列
     *     ∈ 他担任部门审批人的部门清单，squash 比较）；
     *   · 其余 → 只收我相关的单 —— 与他无关的单子不再出现（原来这里无条件全收）。
     */
    if (isAdminUp || mine || (isDeptApprover && deptOwnsOrder(order, myDepts))) {
      buckets.history.push(order)
    }
  }

  const tab = normalizeTab(opts.tab)
  return {
    tab,
    counts: {
      pending: buckets.pending.length,
      approved: buckets.approved.length,
      cc: buckets.cc.length,
      created: buckets.created.length,
      history: buckets.history.length,
    },
    rows: buckets[tab],
  }
}

function normalizeTab (raw: unknown): MineTab {
  const tab = String(raw ?? '').trim() as MineTab
  // 认不出就按「待办」：这是进页面默认看的那一档，不会给出一个空表格
  return TABS.has(tab) ? tab : 'pending'
}

/**
 * 按 PB 用户 id 取一个用户的身份（测试视角的服务端依据）。
 *
 * 用管理员凭据查：普通 token 只能读自己，而这里的调用者已经过了 superAdmin 门禁。
 * 只取判据需要的五个字段；查不到显性报错（调用方不回落自己，见 readMineOrders 的身份说明）。
 */
async function readUserById (id: string): Promise<CallerIdentity> {
  // 「仅通讯录」成员没有 PB 账号：弹窗清单里他们的 id 是 `org:<open_id>` 占位
  // （见 userRoles 合并通讯录的口径），拿去查 users 记录必然 404 —— 改按组织架构
  // 缓存反查身份。role 置空（与清单口径一致，前端 normalizeRole 归一 normal）；
  // 建单走 PB 账号，这类成员永远没有"我发起的单"（org: 前缀撞不上任何 PB 记录 id），
  // 链上认人 open_id/name/email 足够（sameApprover 先比 open_id）。
  if (id.startsWith('org:')) {
    const openId = id.slice('org:'.length)
    const directory = await readDirectoryMembers()
    const member = directory.get(openId)
    if (!member) {
      throw new Error(`被模拟的用户不在通讯录中（open_id: ${openId}，试试刷新组织架构后重进）`)
    }
    return { id, open_id: openId, name: member.name, email: member.email, role: '' }
  }
  const token = await adminToken()
  const url = new URL(`/api/collections/users/records/${encodeURIComponent(id)}`, PB_URL)
  url.searchParams.set('fields', 'id,open_id,name,email,role')
  const res = await fetchWithTimeout(url.toString(), { headers: { Authorization: token } })
  if (!res.ok) {
    throw new Error(`被模拟的用户不存在（HTTP ${res.status}）`)
  }
  const rec = await res.json() as Record<string, unknown>
  return {
    id: String(rec.id ?? ''),
    open_id: String(rec.open_id ?? ''),
    name: String(rec.name ?? ''),
    email: String(rec.email ?? ''),
    role: String(rec.role ?? ''),
  }
}

/**
 * 组装「审批人身份」判定上下文：人员配置文件 + PB 两张覆盖表（group_approvers /
 * dept_approvers，管理员凭据分页拉全量）。
 *
 * 覆盖表拉取失败**降级为空表**（只认人员配置默认列）而不炸接口：审批人身份判定
 * 失败不该让整个"我的审批"挂掉 —— 降级的表现是"角色设置里换过的审批人暂时按
 * 默认表认"，比整页 500 好得多。
 */
async function readApproverCtx (): Promise<ApproverIdentityCtx> {
  const rows = (await readPeople()).map(r => ({
    parent: String(r.parent ?? ''),
    group: String(r.group ?? ''),
    manager: String(r.manager ?? ''),
    ...(r.parentManager ? { parentManager: String(r.parentManager) } : {}),
  }))
  const [groupOverrides, deptOverrides] = await Promise.all([
    readOverrideRows('group_approvers', 'group'),
    readOverrideRows('dept_approvers', 'dept'),
  ])
  return { rows, groupOverrides, deptOverrides }
}

/**
 * 分页拉一张覆盖表（PB 集合 → { key, manager } 行）。
 *
 * 失败返回空数组并打日志（见 readApproverCtx 的降级说明），不向上抛。
 */
async function readOverrideRows (collection: string, keyField: string) {
  try {
    const token = await adminToken()
    const out: Array<{ key: string, manager: string }> = []
    for (let page = 1; ; page++) {
      const url = new URL(`/api/collections/${collection}/records`, PB_URL)
      url.searchParams.set('perPage', '200')
      url.searchParams.set('page', String(page))
      url.searchParams.set('fields', `${keyField},manager`)
      const res = await fetchWithTimeout(url.toString(), { headers: { Authorization: token } })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
      const body = await res.json() as { items?: Array<Record<string, unknown>>, totalPages?: number }
      for (const rec of body.items ?? []) {
        const key = String(rec[keyField] ?? '').trim()
        const manager = String(rec.manager ?? '').trim()
        if (key && manager) {
          out.push({ key, manager })
        }
      }
      if (page >= (body.totalPages ?? 1)) {
        break
      }
    }
    return out
  } catch (error) {
    console.warn(`[mineOrders] 读取覆盖表 ${collection} 失败（按空表降级）:`, error instanceof Error ? error.message : error)
    return []
  }
}

/**
 * 读**全部**审批单（管理员凭据）。
 *
 * 用管理员而不是调用者的 token：`approval_chain` 的 listRule 对普通员工是受限的
 * （只能看到与自己相关的单），而这里要先拿到全部才能算出"哪些与我相关"。
 * 权限边界由 assertUser + 本函数只读不写来保证：调用者最终只拿到属于自己的那几档。
 *
 * 分页按 PB 的上限 200 走；`sort=-created` 与列表页同序（新的在前）。
 */
async function readAllOrders (): Promise<ApprovalOrder[]> {
  const token = await adminToken()
  const out: ApprovalOrder[] = []
  for (let page = 1; ; page++) {
    const url = new URL('/api/collections/approval_chain/records', PB_URL)
    url.searchParams.set('perPage', '200')
    url.searchParams.set('page', String(page))
    url.searchParams.set('sort', '-created')
    // 与 getApprovalOrder 一致：expand 要写字段名 relation（写集合名会被静默忽略）
    url.searchParams.set('expand', 'relation')
    const res = await fetchWithTimeout(url.toString(), { headers: { Authorization: token } })
    if (!res.ok) {
      throw new Error(`读取审批单失败：HTTP ${res.status}`)
    }
    const body = await res.json() as { items?: ApprovalOrder[], totalPages?: number }
    out.push(...(body.items ?? []))
    if (page >= (body.totalPages ?? 1)) {
      break
    }
  }
  return materializeFlowRefs(out)
}

/**
 * 出口解包：引用形状的 chain.flow（`{ snap: id }`，见 utils/flowSnapshot 的文件头）就地还原成数组
 * —— 四档判据（orderPendingOn 等）内部是 runtimeOf(order)，只认数组。
 *
 * 与前端 materializeOrders 的**唯一差别**在传输层（这里拿管理员凭据走 raw fetch，
 * 前端走 SDK），口径完全一致：批量拉、缺快照显性报错（mine 接口的判据全靠链路重算，
 * 悄悄置空会让单据"消失"，宁可把部署问题暴露出来）。
 */
async function materializeFlowRefs (orders: ApprovalOrder[]): Promise<ApprovalOrder[]> {
  const snapIds = new Set<string>()
  for (const order of orders) {
    const ref = (order.chain as { flow?: unknown } | undefined)?.flow
    if (isFlowRef(ref)) {
      snapIds.add(ref.snap)
    }
  }
  if (snapIds.size === 0) {
    return orders
  }
  const token = await adminToken()
  const flows = new Map<string, ApprovalFlow>()
  const ids = [...snapIds]
  for (let i = 0; i < ids.length; i += 80) {
    const url = new URL('/api/collections/flow_snapshots/records', PB_URL)
    url.searchParams.set('perPage', '500')
    // raw fetch 没有 pb.filter：单引号转义成 \'（PB 字符串字面量的转义口径）；
    // id 是 PB 自产的 15 位记录 id，防御转义只为不信任任何拼接值
    const filter = ids.slice(i, i + 80).map(id => `id='${id.replace(/'/g, String.raw`\'`)}'`).join('||')
    url.searchParams.set('filter', filter)
    const res = await fetchWithTimeout(url.toString(), { headers: { Authorization: token } })
    if (!res.ok) {
      throw new Error(`读取流程快照失败：HTTP ${res.status}`)
    }
    const body = await res.json() as { items?: Array<{ id: string, flow: unknown }> }
    for (const row of body.items ?? []) {
      if (Array.isArray(row.flow)) {
        flows.set(row.id, row.flow as ApprovalFlow)
      }
    }
  }
  for (const order of orders) {
    const chain = order.chain as { flow?: unknown } | undefined
    if (!chain || !isFlowRef(chain.flow)) {
      continue
    }
    const flow = flows.get(chain.flow.snap)
    if (!flow) {
      throw new Error(`流程快照缺失：${chain.flow.snap}（检查 flow_snapshots 集合与 1792000000 迁移）`)
    }
    chain.flow = flow
  }
  return orders
}
