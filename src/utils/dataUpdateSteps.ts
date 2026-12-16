import type { ApprovalFlow, ApprovalOrder, DataUpdateSpec, FlowContext, NodeDecision } from '@/types/approval'
import { updateBiRowFields } from '@/api/api'
import pb from '@/pocketbase'
import { collectDataUpdateSteps } from '@/types/approval'
// 到达差分的纯逻辑：与「到达提醒」同一份公共前缀算法（不依赖 PB 客户端）
import { arrivedFrom } from '@/utils/arrivalNotice'
import { updateApprovalOrder } from '@/utils/collection'

/**
 * 「数据修改」环节的**执行器** —— 流程推进时把新到达的写库环节真正执行掉。
 *
 * ## 为什么只能挂在"流程推进"这个动作上
 * `rebuildChain` 是**纯函数且每次读取都重算**（审批页 / 首页抽屉 / 我的都会调它），
 * 写库放在重算里必然重复执行。于是与「到达提醒」（utils/notifySteps）同一套差分：
 * 拿"推进前 / 推进后"两次 chain 的 `stepIds` 取公共前缀（arrivedFrom），
 * 出现在 after 新那一段里的写库环节，就是这一轮刚到达、该执行的。
 *
 * ## ⚠️ 与提醒的关键差别：**没有「已在链上不重发」这道闸**
 * 提醒环有 reachedBefore（同一个提醒环节只提醒一次，见 notifySteps 的文件头），
 * 写库**故意不加** —— 需求口径是「驳回后可以重新写库」：单据被驳回意味着此前的
 * 修改作废，重新走到这一环时要**再执行一遍**，按新结论重写数据。
 * 所以这里只做两件事防止失控：
 *   1. 同一轮到达（一次推进穿过多个写库环节 / 驳回链路里同一 id 出现多次）用
 *      Set 去重 —— 一次推进同一环只执行一次；
 *   2. 每次执行都往 decisions 里追加一条留痕（result='data_update'），
 *      时间线上取**最后一条**展示（驳回重走后旧留痕被新留痕盖住，可追溯不刷屏）。
 *
 * ## 「需要确认」闸（requireConfirm，2026-12-15）
 * 卡片配了 requireConfirm 的环节，写库前要办理人**勾选确认**（确认框 checkbox 默认勾选）：
 * 勾选 = 正常写库；不勾选 = 绕过写库、只留痕（detail 写明原因，时间线可见）。
 * 确认与否由调用方传 `confirmed` 进来 —— **建单期**到达（collection.ts）传 false：
 * 那一刻没有人可以确认，配了确认的环节一律绕过（需求口径：勾选才触发写库）。
 *
 * ## 失败口径
 * 写库失败**只收集、不抛**：调用方是在审批主流程**已经写库之后**才执行这里，
 * 一列写不进去绝不能让用户以为提交失败而重复提交 —— 与 notifySteps 同一条铁律。
 * 失败照样留痕（extra.ok=false + detail），时间线上看得见"没写成、为什么"。
 */

/** 一轮「数据修改」的执行结果 */
export interface DataUpdateRunResult {
  /** 执行成功的环节名 */
  done: string[]
  /** 执行失败的说明（环节名 + 原因；同样已留痕到 decisions） */
  failed: string[]
  /** 跳过的环节名及原因（未启用 / 没配字段 / 定位不到数据行） */
  skipped: string[]
}

/** `{:列名}` 占位符：值里出现的 `{:X}` 换成当前审批单上下文里 X 的值 */
const PLACEHOLDER_RE = /\{:([^:}]+)\}/g

/**
 * 解析配置值里的 `{:列名}` 占位符（导出仅为单测）。
 *
 * 占位符取的是**建单时冻结的业务上下文**（order.chain.context）—— 与分支条件同一份
 * 数据源。名字取不到值时替换成空串并收集到 unknown（调用方拼进失败说明，不静默）。
 */
export function resolveDataUpdateValue (
  value: string,
  context: FlowContext,
): { text: string, unknown: string[] } {
  const unknown: string[] = []
  const text = String(value ?? '').replace(PLACEHOLDER_RE, (_all, name: string) => {
    const key = name.trim()
    const v = (context as Record<string, unknown>)[key]
    if (v === undefined || v === null) {
      unknown.push(key)
      return ''
    }
    return String(v)
  })
  return { text, unknown }
}

/** 定位写库目标行：优先单据上已关联的 relation，失效（bi_rows 重写换 id）再按 sync_key 反查 */
async function resolveRowId (order: ApprovalOrder): Promise<string | null> {
  if (order.relation) {
    return order.relation
  }
  const key = String(order.sync_key ?? '').trim()
  if (!key) {
    return null
  }
  try {
    const rec = await pb.collection('bi_rows').getFirstListItem<{ id: string }>(
      pb.filter('sync_key = {:k}', { k: key }),
      { fields: 'id', requestKey: 'dataUpdateRowLookup' },
    )
    return rec?.id ?? null
  } catch {
    return null
  }
}

/**
 * 算一轮「数据修改」该执行什么 —— **纯函数，不写库**。
 *
 * 口径与 planArrivedNotifies 同源（见上方文件头）：
 *   · 公共前缀差分（arrivedFrom）定位新到达段；
 *   · 同轮 Set 去重（一次推进同一环只执行一次）；
 *   · **没有 reachedBefore** —— 驳回重走到同一环照样进 pending（需求口径）；
 *   · 未启用 / 没配字段的不执行，给 skip 理由（不静默）。
 */
export interface DataUpdatePlanItem {
  stepId: string
  name: string
  spec: DataUpdateSpec
}

export interface DataUpdatePlan {
  /** 新到达从 after 的第几个开始（公共前缀，见 utils/arrivalNotice 的 arrivedFrom） */
  from: number
  /** 这一轮要执行的写库环节 */
  pending: DataUpdatePlanItem[]
  /** 有理由跳过的环节（未启用 / 没配字段） */
  skipped: { name: string, why: string }[]
}

export function planArrivedDataUpdates (opts: {
  flow: ApprovalFlow
  before: string[]
  after: string[]
}): DataUpdatePlan {
  const steps = collectDataUpdateSteps(opts.flow)
  const from = arrivedFrom(opts.before, opts.after)
  // 同一个环节 id 一轮只执行一次（驳回重审的链路里同一个 id 可能出现多次）
  const arrived = new Set<string>()
  const pending: DataUpdatePlanItem[] = []
  const skipped: { name: string, why: string }[] = []

  for (let i = from; i < opts.after.length; i++) {
    const stepId = opts.after[i]
    if (arrived.has(stepId)) {
      continue
    }
    arrived.add(stepId)
    const info = steps[stepId]
    if (!info) {
      continue
    }
    const spec = info.spec
    if (spec.enabled === false) {
      skipped.push({ name: info.name, why: '未启用，跳过写库' })
      continue
    }
    if (spec.fields.length === 0) {
      skipped.push({ name: info.name, why: '没有配置要修改的字段，跳过写库' })
      continue
    }
    pending.push({ stepId, name: info.name, spec })
  }
  return { from, pending, skipped }
}

/**
 * 执行这一轮新到达的「数据修改」环节，并把执行留痕追加进单据的 decisions。
 *
 * @param opts.flow   该单的流程快照
 * @param opts.before 推进前的 chain stepIds（用推进前的 decisions 重算）
 * @param opts.after  推进后的 chain stepIds
 * @param opts.order  当前单据（定位写库行 + 回填 decisions 都用它）
 * @param opts.context 业务上下文（建单冻结的快照）：`{:列名}` 从这里取值
 * @param opts.by     执行人姓名（留痕用）
 */
export async function runArrivedDataUpdates (opts: {
  flow: ApprovalFlow
  before: string[]
  after: string[]
  order: ApprovalOrder
  context?: FlowContext
  by?: string
  /**
   * 「需要确认」环节是否已勾选确认（见文件头「需要确认」闸）：
   * 缺省 = 已确认（正常写库）；false = 配了 requireConfirm 的环节绕过写库、只留痕。
   */
  confirmed?: boolean
  /**
   * 内联勾选通道（需求 2026-12-16）：办理弹窗里「写入数据」**未勾选**的环节 id ——
   * 这些环绕过写库、只留痕（extra.skipped = true，时间线整环不展示，见 pushDataUpdate /
   * ApprovalNode）。与 confirmed 的分工：confirmed 是「需要确认」环的默认闸
   * （建单期没有人可确认，传 false 一律绕过）；skip 是办理人**就地逐环勾选**的结果
   * （勾了的环 —— 含 requireConfirm 环 —— 视为已确认，正常写库）。
   */
  skip?: string[]
}): Promise<DataUpdateRunResult> {
  const out: DataUpdateRunResult = { done: [], failed: [], skipped: [] }
  const plan = planArrivedDataUpdates(opts)
  for (const s of plan.skipped) {
    out.skipped.push(`「${s.name}」${s.why}`)
  }
  if (plan.pending.length === 0) {
    return out
  }

  const context = (opts.context ?? {}) as FlowContext

  /*
   * 定位一次、整轮共用：一次推进穿过多个写库环节时，目标行是同一行
   * （单据只关联一条数据），没必要每个环节各查一遍。
   * 定位不到 → 这一轮全部环节失败（留痕里写清原因），不静默。
   */
  const rowId = await resolveRowId(opts.order)
  if (!rowId) {
    const why = `定位不到数据行（单据既没有 relation 也无法按 sync_key=${opts.order.sync_key ?? '空'} 反查）`
    for (const item of plan.pending) {
      out.failed.push(`「${item.name}」${why}`)
    }
  }

  /** 执行留痕（最后一次性追加进 decisions 写库，见下方 updateApprovalOrder） */
  const trails: NodeDecision[] = []
  const handledAt = new Date().toISOString()

  for (const item of plan.pending) {
    const { stepId, name: stepName, spec } = item

    /*
     * 「需要确认」未勾选 = 绕过写库、只留痕（见文件头「需要确认」闸）。
     * 留痕照常追加（result='data_update' + ok=false），时间线上看得见
     * "这一环到了但被绕过"；驳回重走时还有机会再确认。
     */
    /*
     * 内联「写入数据」未勾选 = 绕过写库、只留痕（需求 2026-12-16 口径③：没勾选的环
     * 时间线**什么都不显示** —— 留痕带 skipped = true，pushDataUpdate 透传给
     * ApprovalNode 据此整环隐藏）。留痕照常追加，可追溯"到过但被绕过"。
     */
    if (opts.skip?.includes(stepId)) {
      const why = '未勾选「写入数据」，本次绕过写库'
      out.skipped.push(`「${stepName}」${why}`)
      trails.push({
        stepId,
        result: 'data_update',
        result_label: '数据修改',
        by: opts.by,
        handled_at: handledAt,
        extra: { ok: false, skipped: true, detail: why },
      })
      continue
    }

    if (spec.requireConfirm === true && opts.confirmed === false) {
      const why = '未勾选「确认写入」，本次绕过写库'
      out.skipped.push(`「${stepName}」${why}`)
      trails.push({
        stepId,
        result: 'data_update',
        result_label: '数据修改',
        by: opts.by,
        handled_at: handledAt,
        extra: { ok: false, detail: why },
      })
      continue
    }

    const fields: Record<string, unknown> = {}
    /** 需要「追加」而非覆盖的字段（f.append === true，目前即「淘汰团队」表外列） */
    const appendFields: string[] = []
    const shown: { field: string, value: string, append?: boolean }[] = []
    let placeholderMiss = false
    for (const f of spec.fields) {
      const { text, unknown } = resolveDataUpdateValue(f.value, context)
      if (unknown.length > 0) {
        placeholderMiss = true
        out.failed.push(`「${stepName}」字段「${f.field}」的值引用了上下文里没有的列: ${unknown.join('、')}`)
        break
      }
      if (f.append === true) {
        // 追加字段不并进覆盖 fields —— 服务端读现值合并后拼回（见 server/biRowUpdate）
        appendFields.push(f.field)
      } else {
        fields[f.field] = text
      }
      shown.push(f.append === true
        ? { field: f.field, value: text, append: true }
        : { field: f.field, value: text })
    }
    if (placeholderMiss) {
      trails.push({
        stepId,
        result: 'data_update',
        result_label: '数据修改',
        by: opts.by,
        handled_at: handledAt,
        extra: { ok: false, detail: '占位符取不到值', fields: shown },
      })
      continue
    }

    try {
      if (rowId) {
        await updateBiRowFields(rowId, fields, { appendFields })
      }
      out.done.push(stepName)
      trails.push({
        stepId,
        result: 'data_update',
        result_label: '数据修改',
        by: opts.by,
        handled_at: handledAt,
        extra: { ok: true, detail: `已写入 ${shown.length} 个字段`, fields: shown },
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      out.failed.push(`「${stepName}」写库失败: ${detail}`)
      trails.push({
        stepId,
        result: 'data_update',
        result_label: '数据修改',
        by: opts.by,
        handled_at: handledAt,
        extra: { ok: false, detail, fields: shown },
      })
    }
  }

  // 留痕追加进 decisions：复用 updateApprovalOrder 的链路写库（chain 引用化 / 解包都在它里面做）。
  // ⚠️ 不新增 approval_chain 列 —— decisions 本来就是"按顺序追加的办理流水"，
  // 写库留痕只是其中一种流水（result='data_update'），时间线回填走 rebuildChain 的 pushDataUpdate。
  if (trails.length > 0) {
    try {
      const chain = opts.order.chain
      if (chain) {
        await updateApprovalOrder(opts.order.id, {
          chain: { ...chain, decisions: [...(chain.decisions ?? []), ...trails] },
        })
      }
    } catch (error) {
      // 留痕写失败不影响已完成的写库本身，但要大声记下来 —— 时间线会因此缺这环的留痕
      console.warn('[dataUpdateSteps] 执行留痕写库失败（写库本身已生效）:', error)
    }
  }

  if (out.failed.length > 0) {
    console.warn('[dataUpdateSteps] 本轮数据修改未全部成功:', out.failed.join('；'))
  }
  return out
}
