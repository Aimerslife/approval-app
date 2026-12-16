import type {
  ApprovalAttachment,
  ApprovalChain,
  ApprovalFlow,
  ApprovalOrder,
  NodeDecision,
  NodeSubmitPayload,
} from '@/types/approval'
import { ref, type Ref } from 'vue'
import { usePendingStore } from '@/stores/pending'
import { useUserStore } from '@/stores/user'
import {
  APPROVAL_STATUS,
  branchTerminalMapOf,
  collectIndependentSteps,
  PICK_MEMBERS_RESULT,
  PICK_TEAM_RESULT,
  rebuildChain,
  subApprovalStateOf,
} from '@/types/approval'
import { flowContextOfOrder } from '@/utils/approvalFlow'
// 「下一环还是不是同一个人办」：与页面上「连续同人环节合并成一条节点」同一口径
import { nextStepSameApprover } from '@/utils/approvalRuntime'
import { updateApprovalOrder, uploadApprovalFile } from '@/utils/collection'
// 数据修改：这一步办完后**新到达**的「数据修改」环要写库（见 utils/dataUpdateSteps）
import { planArrivedDataUpdates, resolveDataUpdateValue, runArrivedDataUpdates } from '@/utils/dataUpdateSteps'
// 到达提醒：这一步办完后**新到达**的「飞书提醒」环要发消息（与建单时同一套，见 utils/notifySteps）
import { sendArrivedNotifies } from '@/utils/notifySteps'

/**
 * 到达提醒：把这一步办完**新到达**的「飞书提醒」环发给它们的提醒对象。
 *
 * 与建单时同一套（`sendArrivedNotifies` 的文件头就是按"刚推进到"设计的）：
 * 拿"推进前 / 推进后"两次 chain 的 `stepIds` 差分，定位这一轮刚到达的提醒环。
 * "推进前"那份用**提交前**的 decisions 重算（此刻 decisions 里已追加了本次结论）。
 *
 * ⚠️ 故意**不 await**：库已经写完了，消息慢（飞书一跳几百毫秒）不该把用户的弹窗卡住；
 *    发失败只记日志 —— 与"发送失败绝不能回滚审批"同一口径（见 utils/notifySteps 的文件头）。
 * ⚠️ 测试期由 NOTIFY_TEST_GATE 收口（只发给指定姓名那个人）。
 */
function fireArrivedNotifies (args: {
  flow: ApprovalFlow
  /** 提交**前**的整份快照（只用它的 decisions 重算"推进前"到过哪些提醒环） */
  snapshot: ApprovalOrder['chain']
  terminalMap: ReturnType<typeof branchTerminalMapOf>
  context: ReturnType<typeof flowContextOfOrder>
  afterStepIds: string[]
  /** 推进后的链路（与 afterStepIds 同序）：到达通知里要据此取「上一轮审批信息」 */
  afterChain?: ApprovalChain
  orderNo?: string
}) {
  void sendArrivedNotifies({
    flow: args.flow,
    before: rebuildChain(args.flow, args.snapshot?.decisions ?? [], args.terminalMap, args.context).stepIds,
    after: args.afterStepIds,
    afterChain: args.afterChain,
    orderNo: args.orderNo,
    context: args.context,
  }).catch(error => {
    console.warn('[useNodeSubmit] 到达提醒发送异常（不影响已保存的审批）:', error)
  })
}

/**
 * 数据修改：把这一步办完**新到达**的「数据修改」环真正执行掉（写库）。
 *
 * 与 fireArrivedNotifies 同一套差分（见 utils/dataUpdateSteps 的文件头）：
 * ⚠️ **没有 reachedBefore 闸** —— 需求口径「驳回后可以重新写库」：
 * 驳回回退后再走到同一环，要**再执行一遍**按新结论重写数据。
 *
 * ⚠️ 故意**不 await**：审批主链路已经落库，写库慢（读保护清单 + PATCH）不该把弹窗卡住；
 *    失败只记日志并留痕（decisions 里 extra.ok=false）—— 与"失败绝不回滚审批"同口径。
 */
function fireArrivedDataUpdates (args: {
  flow: ApprovalFlow
  /** 提交**前**的整份快照（只用它的 decisions 重算"推进前"到过哪些写库环节） */
  snapshot: ApprovalOrder['chain']
  terminalMap: ReturnType<typeof branchTerminalMapOf>
  context: ReturnType<typeof flowContextOfOrder>
  afterStepIds: string[]
  /** 当前单据（定位写库目标行 + 回填执行留痕都靠它） */
  order: ApprovalOrder
  by?: string
  /** 「需要确认」环节是否已勾选确认（见 submitNode 的 3.8 确认闸；false = 绕过写库只留痕） */
  confirmed?: boolean
  /**
   * 内联勾选通道（需求 2026-12-16）：办理弹窗「写入数据」**未勾选**的环节 id，
   * 这些环绕过写库只留痕（extra.skipped = true，时间线不展示；见 utils/dataUpdateSteps）。
   * 不传 = 未启用内联，requireConfirm 环照旧由 confirmed 闸把关。
   */
  skip?: string[]
}) {
  void runArrivedDataUpdates({
    flow: args.flow,
    before: rebuildChain(args.flow, args.snapshot?.decisions ?? [], args.terminalMap, args.context).stepIds,
    after: args.afterStepIds,
    order: args.order,
    context: args.context,
    by: args.by,
    confirmed: args.confirmed,
    skip: args.skip,
  }).catch(error => {
    console.warn('[useNodeSubmit] 数据修改执行异常（不影响已保存的审批）:', error)
  })
}

/**
 * 审批环节「提交办理」的**唯一实现**：
 * 上传附件 → 追加一条办理流水 → 用流水重算 chain → 定终态 status → 写库。
 *
 * 为什么要抽出来：这段逻辑原先只写在 approvalPage.vue 的 onNodeSubmit 里。
 * 首页抽屉（home.vue）的 onDrawerSubmit 没有它，只能「关掉弹窗 + 跳到审批页」，
 * 用户填的结论 / 意见 / 附件被**静默丢弃**。两边各写一份必然漂
 * （结论结构、终态判定、必填校验都可能不一致），所以只留一份。
 *
 * 为什么**不**塞进 ApprovalNode.vue：它是纯表单组件，只负责收集并 emit。
 * 把写库放进去，就得给它喂整张审批单，它还得引入路由 / 提示 / 集合调用 ——
 * 「又画界面又写库」。页面负责落库、组件负责收集，职责边界更清楚，也更好复用。
 */
export function useNodeSubmit (options: {
  /** 要办理的审批单（本函数只读它；写回由 onUpdated 交回调用方决定） */
  order: Ref<ApprovalOrder | null | undefined>
  /** 落库成功后回调（调用方据此更新自己的列表 / 详情） */
  onUpdated?: (updated: ApprovalOrder) => void
  /** 提示回调（各页面的 snackbar 不同，交回调用方展示） */
  onMessage?: (text: string, color: 'success' | 'error' | 'warning') => void
  /**
   * 「需要确认」数据修改环节的确认回调（卡片配了 requireConfirm 且本次推进会到达时触发）：
   * resolve(true) = 勾选确认 → 正常写库；resolve(false) = 不勾选 → 绕过写库（留痕）；
   * resolve(null) = 取消 → 中止本次提交（主链不写、办理表单保持打开）。
   * 不传 = 默认确认（与确认框 checkbox 默认勾选同一口径）。
   */
  onDataUpdateConfirm?: (info: {
    /** 将到达的写库环节名（多个用「、」相连；需求口径：一次只穿一个） */
    name: string
    /** 要写入的字段预览（占位符已按当前上下文解出；解不出的保留原样；append=追加语义） */
    fields: { field: string, value: string, append?: boolean }[]
    /** 自定义确认框正文（卡片配了 confirmText 时透传；空 = 确认框用默认文案） */
    text: string
  }) => Promise<boolean | null>
}) {
  /** 提交中：防止连点造成两条流水 */
  const submitting = ref(false)
  /** 主链提交会挪动独立审批待办（推进到独立环 → 新增待办；环走完 → 待办消失），提交成功后补刷侧边栏角标 */
  const pending = usePendingStore()

  /**
     * 最近一次写入成功的记录。
     *
     * ⚠️ 为什么要自己记：一次提交是「读现有 decisions → 追加 → 写回」（读-改-写）。
     * 若只读 order.value，一旦调用方在 onUpdated 里**忘了回写**（onUpdated 是可选的
     * 通知机制，不是必须的动作），第二次提交就会拿着旧 decisions 覆盖上一次的结果 ——
     * 已经办过的流水凭空消失，而且不报任何错。
     * 在这里自己跟踪，调用方回不回写都不影响正确性。
     */
  let latest: ApprovalOrder | null = null

  /** 以哪份记录为准：同一条单优先用本地这份（它来自服务端响应，不会比 order.value 旧） */
  function currentRecord (): ApprovalOrder | null | undefined {
    const o = options.order.value
    return latest && o?.id === latest.id ? latest : o
  }

  /**
     * 提交一个环节的办理结果。
     *
     * @returns 落库后的最新审批单；校验失败或写入失败返回 null（此时已调用 payload.done(false)）
     *
     * 约定：无论成败都会调用 payload.done(ok) —— ApprovalNode 靠它决定
     * 关闭弹窗（true）还是保持打开便于重试（false）。
     */
  async function submitNode (payload: NodeSubmitPayload): Promise<ApprovalOrder | null> {
    // 已经在提交：保持弹窗打开，不重复写入
    if (submitting.value) {
      payload.done(false)
      return null
    }

    const order = currentRecord()
    const snapshot = order?.chain
    const flow = snapshot?.flow
    // 旧单（只有 chain 没有 flow）没有流水结构，无法按 decisions 重算 —— 与审批页同一口径
    if (!order?.id || !flow?.length) {
      options.onMessage?.('审批单数据未加载，请稍后重试', 'warning')
      payload.done(false)
      return null
    }
    // 审批意见**选填**（需求变更：不再强制留痕）。提交前仍会 trim（见 ApprovalHandleForm），
    // 空串就当作没写，落库时不做特殊处理。

    // stepId 由 flow + decisions **重算**得出，不从页面注入 ——
    // 注入的话，页面手里那份 stepIds 一旦和当前 decisions 不同步，
    // 结论就会被记到别的环节上（而且看不出来）。
    const terminalMap = branchTerminalMapOf(snapshot)
    // ⚠️ 业务上下文必须与展示侧**完全一致**：分支条件会按它选路，
    //    上下文不同 → 算出的 stepIds 不同 → 结论记到别的环节上
    const context = flowContextOfOrder(order)
    const stepId = rebuildChain(flow, snapshot?.decisions ?? [], terminalMap, context).stepIds[payload.index]
    if (!stepId) {
      options.onMessage?.('环节不存在，提交失败', 'error')
      payload.done(false)
      return null
    }

    submitting.value = true
    try {
      // 1. 上传该环节的附件（approval_chain 没有 file 字段，文件单独存 approval_files）
      const files: ApprovalAttachment[] = []
      for (const file of payload.files) {
        files.push(await uploadApprovalFile(order.id, payload.index, file))
      }

      // 2. 追加办理流水。重审 = 同一 stepId **再追加一条**，旧结论完整保留可追溯
      const decisions: NodeDecision[] = [
        ...(snapshot?.decisions ?? []),
        {
          stepId,
          result: payload.result,
          result_label: payload.result_label,
          extra: payload.extra,
          opinion: payload.opinion,
          handled_at: new Date().toISOString(),
          ...(files.length > 0 ? { files } : {}),
        },
      ]

      // 3. 用最新流水重算 chain（结论落到各环节的审批人上，供 ApprovalNode 展示）
      const rebuilt = rebuildChain(flow, decisions, terminalMap, context)

      /*
       * 3.1 结论必须真的让流程往前挪（或者结束它）。
       *
       * rebuildChain 碰到"这个结论没有命中任何一条出线、也没有兜底主线"时会把它当成流程卡住，
       * 并把 currentStep 停在刚办完的这一环（end.kind = 'stuck'）。这种结论写进库里，
       * 现场看到的就是「审批完了，但没进入下一环节」：本环节显示已办，后面一片空白，谁也没法接着办，
       * 而且单据状态还是"进行中"，只能靠改模板 + 洗数据来救。
       * 与其把单子写死，不如当场拦下、让办理人改选一个（或让管理员补上这一条出线）。
       */
      if (!rebuilt.done && rebuilt.currentStep === payload.index) {
        options.onMessage?.('该结论在流程里没有对应的后置环节，请改选其它选项（或联系管理员检查流程模板）', 'error')
        payload.done(false)
        return null
      }

      /*
       * 3.5 「选择接收团队 / 选择接收部门」：只校验"选了没有"，**不往后续环节写人**。
       *
       * 接收方是**结论的成果**（谁接下这批货），不是下一环的审批人 —— 选中的团队 / 部门
       * 记在本环节的办理流水里（decisions[].extra.members），时间线按「接收团队」或
       * 「接收部门」展示（粒度看 ReceiverTeam.pick）。
       *
       * 流程走向：这两个码 2026-11-10 起是**普通结论**（不再终结流程，见 CLOSE_FLOW_RESULTS
       * 的变更说明），后续是否还有环节由模板里这条结论命中的分支决定。
       *
       * 没选人仍然拦下来（与"审批意见必填"同一档）：这条结论就是"选了谁"，不选等于没办。
       */
      if ((payload.result === PICK_MEMBERS_RESULT || payload.result === PICK_TEAM_RESULT)
        && !hasPickedMember(payload.extra?.members)) {
        options.onMessage?.(payload.result === PICK_TEAM_RESULT ? '请选择接收部门' : '请选择接收团队', 'warning')
        payload.done(false)
        return null
      }

      /*
       * 3.8 数据修改确认闸（需求口径 2026-12-15）：本次推进若会到达配了「需要确认」
       *     的写库环节，先弹确认框（checkbox 默认勾选）——
       *     取消 = 中止本次提交（主链还没写，弹窗保持打开）；
       *     不勾选 = 继续提交但绕过写库（时间线留痕）；
       *     勾选 = 正常写库。没接确认弹窗的调用方 = 默认确认。
       *     预览字段按当前上下文解出 {:列名} 占位符；解不出的保留原样（执行时会报出来）。
       */
      const duBefore = rebuildChain(flow, snapshot?.decisions ?? [], terminalMap, context).stepIds
      const duPlan = planArrivedDataUpdates({ flow, before: duBefore, after: rebuilt.stepIds })
      const duToConfirm = duPlan.pending.filter(p => p.spec.requireConfirm === true)
      let duConfirmed = true
      /*
       * 内联勾选通道（需求 2026-12-16）：办理弹窗已按环摆出「写入数据」勾选并随提交体上交
       * （dataUpdateInline / dataUpdateSkip，见 ApprovalHandleForm 的预览卡）——
       * 确认框不再弹：勾了的（含 requireConfirm 环）视为已确认正常写库，
       * 未勾的走 skip 绕过（留痕 skipped = true，时间线整环不展示）。
       */
      const duInline = payload.dataUpdateInline === true
      if (!duInline && duToConfirm.length > 0 && options.onDataUpdateConfirm) {
        const answer = await options.onDataUpdateConfirm({
          name: duToConfirm.map(p => p.name).join('、'),
          fields: duToConfirm.flatMap(p => p.spec.fields.map(f => {
            const { text, unknown } = resolveDataUpdateValue(f.value, context)
            // append 透传给确认框（「+=」= 追加而非覆盖，见 DataUpdateNode 的说明）
            return f.append === true
              ? { field: f.field, value: unknown.length > 0 ? f.value : text, append: true as const }
              : { field: f.field, value: unknown.length > 0 ? f.value : text }
          })),
          // 自定义确认文案：口径一次只穿一个 dataUpdate，取第一个非空的 confirmText
          text: duToConfirm.map(p => p.spec.confirmText?.trim()).find(Boolean) ?? '',
        })
        if (answer === null) {
          payload.done(false)
          return null
        }
        duConfirmed = answer
      }

      // 4. 终态写进 status：还有环节待办 → 进行中；否则按终止走向判通过 / 驳回
      const status = STATUS_BY_OUTCOME[rebuilt.outcome]

      // 5. 写库（两个字段是一次请求，不会出现「chain 已推进但 status 没跟上」的中间态）
      const updated = await updateApprovalOrder(order.id, {
        chain: {
          ...snapshot, chain: rebuilt.chain, decisions,
        },
        status,
      })

      // 记下最新版本，供下一次提交的「读-改-写」使用（见 latest 的说明）
      latest = { ...order, ...updated }
      options.onUpdated?.(updated)
      // 侧边栏「责任审批」角标补刷：主链推进可能让独立审批环刚被"发起"（新增待办），
      // 也可能办结后环已走完（待办消失）。不 await —— 角标慢半拍没关系，别卡办理弹窗
      void pending.refreshSjMe()

      /*
       * 6. 到达提醒：这一步办完**新到达**的环节都发消息 ——
       *    「飞书提醒」环发给提醒对象；**审批环节**发给这一环的办理人，
       *    正文含单号 + 上一轮审批信息（见 utils/notifySteps 与 utils/arrivalNotice）。
       * 抽成独立函数（见文件下方 fireArrivedNotifies）：本函数的圈复杂度已经贴着上限，
       * 而且发送是"副作用尾巴"，独立出来后主流程一眼看得清。
       */
      fireArrivedNotifies({
        flow,
        snapshot,
        terminalMap,
        context,
        afterStepIds: rebuilt.stepIds,
        afterChain: rebuilt.chain,
        orderNo: order.order_no,
      })

      /*
       * 6.5 数据修改：这一步办完**新到达**的「数据修改」环执行写库 ——
       *     与到达提醒同一时机、同一差分（无 reachedBefore：驳回重走会再执行），
       *     异步不阻塞、失败只留痕（见 fireArrivedDataUpdates 与 utils/dataUpdateSteps）。
       */
      fireArrivedDataUpdates({
        flow,
        snapshot,
        terminalMap,
        context,
        afterStepIds: rebuilt.stepIds,
        order,
        by: useUserStore().member?.name,
        confirmed: duConfirmed,
        skip: duInline ? (payload.dataUpdateSkip ?? []) : undefined,
      })
      options.onMessage?.('审批信息已保存', 'success')
      /*
       * 回传「下一环还是不是同一个人办」：是的话弹窗**先不关** ——
       * 页面上那两个环节本来就会被合并成一条节点，父组件把新链路传回来后
       * activeStep 会落到下一环，用户在同一个窗口里接着办（见 ApprovalNode.handleConfirm）。
       */
      payload.done(true, { sameApproverNext: nextStepSameApprover(rebuilt.chain, payload.index) })
      return updated
    } catch (error) {
      console.error('[useNodeSubmit] 保存审批信息失败:', error)
      options.onMessage?.('保存失败，请稍后重试', 'error')
      payload.done(false)
      return null
    } finally {
      submitting.value = false
    }
  }

  return { submitNode, submitting }
}

/** 「独立审批」办理弹窗收集到的结论（时间线组件 emit 出来，见 components/ApprovalNode.vue） */
export interface IndependentSubmitPayload {
  /** 独立审批对应的流程节点 / 步骤 id（decisions.stepId 就是它） */
  nodeId: string
  /** 结论码（如 pass / reject / 自定义码） */
  result: string
  /** 结论文案（如「通过」；自定义码原样） */
  resultLabel: string
  /** 办理意见（选填） */
  opinion?: string
  /**
   * 超级管理员「代批」（'approval:independent'，见 utils/permissions）：把这条结论记到这些
   * **环内未提交成员**名下（逐人一条流水，by = 成员姓名；意见统一标注代批人留痕）。
   *
   * 为什么逐人一条而不是一条汇总：pushIndependent / handledOf 按 `by` 对号回填
   * （见 types/approval），认不上成员姓名的流水不会推进任何人的"已提交"。
   * 不传 / 空 = 成员本人提交（by = 登录人姓名，原行为不变）。
   */
  onBehalfOf?: string[]
  /** 收集组件的收尾回调：true 关弹窗 / false 保持打开便于重试（与 submitNode 同一约定） */
  done: (ok: boolean) => void
}

/**
 * 「独立审批」成员**提交自己的结论**（每人一条，互不阻塞）：
 * 追加一条带 `by` 的办理流水 → 用流水重算 chain（结论按 by 对号回填到时间线那一环）→ 写库。
 *
 * 为什么**不**走 submitNode：那是主链路语义 —— stepId 重算、流程前进、终态判定、
 * 「下一环还是不是我办」全是主链的事；独立审批**不阻塞主线**，提交后主单的
 * currentStep / status 都不能动。两条通道分开，各自的口径才不会互相污染。
 *
 * 主单已办结后补办也成立：decisions 追加 → 重算时这一环照样回填（时间线补记），
 * status 保持原值不动（不复活主单）。
 *
 * 为什么用 `by`（办理人姓名）对号而不是按顺序：独立审批是**各办各的**，
 * 不是会签顺序 —— 谁的结论记在谁头上，靠姓名精确匹配（见 pushIndependent 的同一套逻辑）。
 */
export function useIndependentSubmit (options: {
  order: Ref<ApprovalOrder | null | undefined>
  /** 落库成功后回调 */
  onUpdated?: (updated: ApprovalOrder) => void
  /** 提示回调 */
  onMessage?: (text: string, color: 'success' | 'error' | 'warning') => void
}) {
  const submitting = ref(false)
  // pinia store 必须在 composable 调用时（组件 setup 上下文里）取，模块顶层调用会崩
  const userStore = useUserStore()
  // 环里有人交结论（含代批）会改变责任审批待办数，落库成功后补刷侧边栏角标
  const pending = usePendingStore()
  /** 与 submitNode 的 latest 同一动机：读-改-写必须基于服务端最新那份（调用方回不回写都不影响正确性） */
  let latest: ApprovalOrder | null = null

  function currentRecord (): ApprovalOrder | null | undefined {
    const o = options.order.value
    return latest && o?.id === latest.id ? latest : o
  }

  async function submitIndependent (payload: IndependentSubmitPayload): Promise<ApprovalOrder | null> {
    if (submitting.value) {
      payload.done(false)
      return null
    }
    const order = currentRecord()
    const snapshot = order?.chain
    const flow = snapshot?.flow
    if (!order?.id || !flow?.length) {
      options.onMessage?.('审批单数据未加载，请稍后重试', 'warning')
      payload.done(false)
      return null
    }
    // 流程里必须有这个独立审批节点（防旧快照/过期页面提交到不存在的环节上）。
    // 传流水：子链 branch 求值后新出现的环节才注册得到（见 flattenIndependentChain）
    const decisions = snapshot?.decisions ?? []
    // 订单 context：子链分支要承接主链前面卡片的结论（见 mainChainFormOf）
    const infos = collectIndependentSteps(flow, decisions, snapshot?.context)
    const info = infos[payload.nodeId]
    if (!info) {
      options.onMessage?.('该独立审批不在当前流程快照中，请刷新后重试', 'warning')
      payload.done(false)
      return null
    }
    /*
     * 子流程模式（容器有 steps）：提交的环节必须是**已解锁**的。
     * 【2026-12-11 恢复运行期门控】串行容器 = 第一环恒解锁、后面每环等前一环全员提交
     * （并行容器 = 环节恒解锁，见 subApprovalStateOf 的 unlocked）——
     * 正常操作页面只会摆已解锁的行，这个护栏兜住过期页面 / 并发双开时
     * 拿着已不存在或还没解锁（分支变了 / 前环刚有人补交等）的环节 id 绕过 UI 提交。
     */
    const states = subApprovalStateOf(flow, decisions, new Set(), snapshot?.context)
    const containerState = states.find(s => s.steps?.some(st => st.id === payload.nodeId))
    const stepState = containerState?.steps?.find(st => st.id === payload.nodeId)
    if (stepState && !stepState.unlocked) {
      options.onMessage?.('该环节暂不能办理，请刷新页面后重试', 'warning')
      payload.done(false)
      return null
    }
    submitting.value = true
    try {
      // 登录人姓名：independent 流水的 by（与链成员比较同一口径取 name；没登录时页面本不该显示办理入口，这里兜一层）
      const by = String(userStore.member?.name ?? '').trim()
      if (!by) {
        options.onMessage?.('未获取到当前登录人，请刷新页面后重试', 'warning')
        payload.done(false)
        return null
      }
      const now = new Date().toISOString()
      const opinion = payload.opinion?.trim() ?? ''
      const decisions: NodeDecision[] = [...(snapshot?.decisions ?? [])]
      /*
       * 超管代批（onBehalfOf 非空）：逐个未提交成员写一条 by=成员姓名 的流水
       * （pushIndependent / handledOf 按 by 对号，认不上人的流水不推进任何人的"已提交"）；
       * 意见统一标注「超级管理员某某代批」——真正的办理人是登录的超管，不是成员本人。
       * 成员本人提交（onBehalfOf 不传）维持原样：by = 登录人。
       */
      const onBehalf = (payload.onBehalfOf ?? []).map(n => String(n).trim()).filter(Boolean)
      if (onBehalf.length > 0) {
        const marked = `超级管理员${by}代批${opinion ? `：${opinion}` : ''}`
        for (const name of onBehalf) {
          decisions.push({
            stepId: payload.nodeId,
            result: payload.result,
            result_label: payload.resultLabel,
            opinion: marked,
            by: name,
            handled_at: now,
          })
        }
      } else {
        decisions.push({
          stepId: payload.nodeId,
          result: payload.result,
          result_label: payload.resultLabel,
          ...(opinion ? { opinion } : {}),
          by,
          handled_at: now,
        })
      }
      const terminalMap = branchTerminalMapOf(snapshot)
      const context = flowContextOfOrder(order)
      const rebuilt = rebuildChain(flow, decisions, terminalMap, context)
      /*
       * ⚠️ status **原样保留**：独立审批不参与主链终态判定 ——
       * 主单进行中就还是进行中、已办结就还是已办结（补办只补时间线，不复活主单）。
       */
      const updated = await updateApprovalOrder(order.id, {
        chain: {
          ...snapshot, chain: rebuilt.chain, decisions,
        },
        status: order.status,
      })
      latest = { ...order, ...updated }
      options.onUpdated?.(updated)
      // 侧边栏「责任审批」角标补刷：环里有人交了结论（含超管代批）会改变待办数。
      // 责任审批页自己的提交靠 load() 回写也能覆盖，但主单详情弹窗（home/approvalPage）
      // 的提交不走那边 —— 统一在落库点补刷最稳。不 await，别卡弹窗
      void pending.refreshSjMe()
      options.onMessage?.('独立审批结论已回填', 'success')
      payload.done(true)
      return updated
    } catch (error) {
      console.error('[useNodeSubmit] 保存独立审批结论失败:', error)
      options.onMessage?.('保存失败，请稍后重试', 'error')
      payload.done(false)
      return null
    } finally {
      submitting.value = false
    }
  }

  return { submitIndependent, submitting }
}

/**
 * 「选择接收团队」是否真的选了团队。
 * 兼容两种形状：单选时 `extra.members` 是成员对象，多选时是成员数组。
 */
function hasPickedMember (raw: unknown): boolean {
  const arr = Array.isArray(raw) ? raw : (raw ? [raw] : [])
  return arr.some(item => !!item && typeof item === 'object'
    && String((item as { name?: unknown }).name ?? '').trim() !== '')
}

/** 流程终态 → 审批单状态（approval_chain.status） */
const STATUS_BY_OUTCOME = {
  pending: APPROVAL_STATUS.PENDING,
  approved: APPROVAL_STATUS.APPROVED,
  rejected: APPROVAL_STATUS.REJECTED,
} as const
