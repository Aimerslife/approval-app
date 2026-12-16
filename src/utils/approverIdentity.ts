/*
 * ===== 审批人身份判定（「审批人员」/「部门审批人」的唯一事实口径） =====
 *
 * ## 这两个身份是什么
 *
 * 「角色设置 → 权限设置」要新增的两个权限项**不对人勾选**，而是**自动对齐人员配置**：
 *   · **审批人员** —— 在人员配置里被设为任一团队的「团队审批人」（`manager` 列，
 *     含 group_approvers 覆盖值）的人；
 *   · **部门审批人** —— 被设为任一部门的「部门审批人」（`parentManager` 列，
 *     含 dept_approvers 覆盖值）的人。
 *
 * ## 为什么单独一个零依赖模块
 *
 * 这套判定要被**两端**复用：
 *   · 前端 —— utils/organazation 包一层（喂内存团队表 + 覆盖 Map），审批页队列、角色设置展示用；
 *   · 服务端 —— server/mineOrders 的 history 收口用它（服务端 tsx 直接跑源码，见
 *     types/approval.ts 文件头的说明：根 tsconfig 没有 paths，`@/` 别名在服务端解析不了）。
 *
 * 所以本模块**不 import 任何东西**（类型也是本地定义的形状，不引 types/people ——
 * 那边带 `@/` 别名注释里写明服务端会炸）。在别处另写一份判定 = 给"谁是审批人"
 * 开第二个口径：页面显示他是部门审批人、列表里却看不到部门内的单，这类分歧就是
 * 两份口径跑偏的典型表现。改口径只改这里。
 */

/** 人员配置的一行的**判定所需子集**（与 types/people 的 PersonRow 同形，但只取这几列） */
export interface ApproverPersonRow {
  /** 所属部门（`parent`） */
  parent: string
  /** 团队名（`group`） */
  group: string
  /** 团队审批人（`manager`） */
  manager: string
  /** 部门审批人（`parentManager`，可缺省） */
  parentManager?: string
}

/** 一条覆盖值（PB group_approvers / dept_approvers 的一行：团队/部门 + 换过的人） */
export interface ApproverOverrideRow {
  /** 团队名（group_approvers.group）或部门名（dept_approvers.dept），原始写法 */
  key: string
  /** 覆盖后的审批人姓名 */
  manager: string
}

/** 判定所需的全部数据（两端各喂各的：前端喂内存态，服务端喂文件 + PB 覆盖表） */
export interface ApproverIdentityCtx {
  rows: readonly ApproverPersonRow[]
  groupOverrides: readonly ApproverOverrideRow[]
  deptOverrides: readonly ApproverOverrideRow[]
}

/**
 * 姓名的比较键：**去所有空白 + 忽略大小写**。
 *
 * 与 utils/organazation 的 nameKeyOf 同一口径（那边不导出，这里按同一规则另写一份，
 * 注释即契约：两边谁改了口径都必须同步）。人员表与通讯录里常有多余空格
 * （「魏燕玲 」「魏燕玲」），业务上是同一个人。
 */
function nameKeyOf (name?: string | null): string {
  return String(name ?? '').replace(/\s+/g, '').toLowerCase()
}

/**
 * 这个**姓名**担任「团队审批人」的团队清单（覆盖值优先，默认表兜底，去重保序）。
 *
 * 返回空数组 = 他不是任何团队的审批人（也就没有「审批人员」权限）。
 * 团队名取人员表里的原始写法（展示用）；覆盖值命中的团队在表里找不到时退回覆盖行的键。
 */
export function approverTeamsOf (name: string | null | undefined, ctx: ApproverIdentityCtx): string[] {
  const key = nameKeyOf(name)
  if (!key) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  const push = (squashed: string, display: string) => {
    if (squashed && !seen.has(squashed)) {
      seen.add(squashed)
      out.push(display || squashed)
    }
  }
  // ① 覆盖值（group_approvers）：覆盖行的 manager 是他 → 那个团队
  for (const ov of ctx.groupOverrides) {
    if (nameKeyOf(ov.manager) === key) {
      const squashed = String(ov.key ?? '').replace(/\s+/g, '')
      // 团队名展示用人员表里的原始写法，找不到才退覆盖行的键
      const hit = ctx.rows.find(r => r.group.replace(/\s+/g, '') === squashed)
      push(squashed, hit?.group ?? String(ov.key ?? ''))
    }
  }
  // ② 默认表（人员配置的 manager 列）
  for (const r of ctx.rows) {
    if (nameKeyOf(r.manager) === key) {
      push(r.group.replace(/\s+/g, ''), r.group)
    }
  }
  return out
}

/**
 * 这个**姓名**担任「部门审批人」的部门清单（覆盖值优先，默认表兜底，去重保序）。
 *
 * 口径与 approverTeamsOf 完全同构，差别只在取哪一列（parentManager / dept_approvers）。
 * 返回空数组 = 他不是任何部门的审批人。
 */
export function approverDeptsOf (name: string | null | undefined, ctx: ApproverIdentityCtx): string[] {
  const key = nameKeyOf(name)
  if (!key) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  const push = (squashed: string, display: string) => {
    if (squashed && !seen.has(squashed)) {
      seen.add(squashed)
      out.push(display || squashed)
    }
  }
  // ① 覆盖值（dept_approvers）：覆盖行的 manager 是他 → 那个部门
  for (const ov of ctx.deptOverrides) {
    if (nameKeyOf(ov.manager) === key) {
      const squashed = String(ov.key ?? '').replace(/\s+/g, '')
      const hit = ctx.rows.find(r => r.parent.replace(/\s+/g, '') === squashed)
      push(squashed, hit?.parent ?? String(ov.key ?? ''))
    }
  }
  // ② 默认表（人员配置的 parentManager 列，该部门第一条非空即可 —— 与 parentManagerOf 同口径）
  for (const r of ctx.rows) {
    if (nameKeyOf(r.parentManager) === key) {
      push(r.parent.replace(/\s+/g, ''), r.parent)
    }
  }
  return out
}

/**
 * 是不是「审批人员」：任一**团队审批人**或**部门审批人**都算（两者取并集）。
 *
 * 一般员工（两张清单都空）没有审批权限 —— 这是权限设置页两项的判定口径，
 * 审批范围（能看/能办谁的单子）由消费方在身份之上再叠加部门归属计算。
 */
export function isApprover (name: string | null | undefined, ctx: ApproverIdentityCtx): boolean {
  return approverTeamsOf(name, ctx).length > 0 || approverDeptsOf(name, ctx).length > 0
}

/* ==================== 单据的部门归属（"这张单是不是他部门内的"） ==================== */

/**
 * 单据的部门归属判定所需子集（审批单 `expand.relation` 的形状 —— bi_rows 数据行）。
 *
 * 结构化最小类型：消费方传 ApprovalOrder / 任意带 expand.relation 的对象都行，
 * 本模块保持零依赖（不 import types/approval —— 那边的运行时 import 带 `@/` 别名）。
 */
export interface OrderDeptSource {
  expand?: { relation?: Record<string, unknown> | null } | null
}

/**
 * 这张单的**业务部门**：数据行「部门」列（与 mine.vue 的 `p['部门']` 同一列），squash 后返回。
 *
 * 列缺失 / 为空返回空串 —— 调用方按"归属不明"处理（宁可少展示，不误放）。
 */
export function orderDeptKeyOf (order: OrderDeptSource): string {
  return String(order.expand?.relation?.['部门'] ?? '').replace(/\s+/g, '').toLowerCase()
}

/**
 * 这张单是不是"这些部门内的"：数据行「部门」列 ∈ 部门清单（squash 比较）。
 *
 * 前端（审批页队列）与服务端（mineOrders 的 history 收口）共用这一个判定 ——
 * 两边各写一份的结局就是"列表里看得见、点开队列却翻不到"。
 */
export function deptOwnsOrder (order: OrderDeptSource, depts: readonly string[]): boolean {
  if (depts.length === 0) {
    return false
  }
  const dept = orderDeptKeyOf(order)
  return !!dept && depts.includes(dept)
}
