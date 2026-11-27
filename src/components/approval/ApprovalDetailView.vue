<template>
  <div class="approval-detail-view d-flex flex-column">
    <div class="detail-head d-flex align-center ga-2 px-3 py-2">
      <span class="text-[14px] font-bold">审批详情</span>

      <v-chip v-if="statusMeta && order" :color="statusMeta.color" label size="x-small">
        {{ statusMeta.text }}
      </v-chip>

      <v-spacer />

      <v-btn v-if="order" size="small" variant="text" @click="goApproval">
        <span class="text-[12px]">打开审批页</span>
      </v-btn>

      <v-icon-btn
        v-if="closable"
        size="x-small"
        title="关闭"
        variant="text"
        @click="emit('close')"
      >
        <v-icon size="18">mdi-close</v-icon>
      </v-icon-btn>
    </div>

    <v-divider />
    <!-- 没有选中单：我的审批单的卡片模式常驻右栏，没选中时留一块空态，避免整块消失导致布局跳动 -->
    <div v-if="!order" class="detail-empty d-flex flex-column align-center justify-center">
      <v-icon color="medium-emphasis" size="44">mdi-clipboard-text-clock-outline</v-icon>
      <span class="text-[13px] text-medium-emphasis mt-2">选择一张审批单，查看审批流程</span>
    </div>

    <template v-else>
      <div class="detail-body px-3 pb-2">
        <!--
          单据信息：每行「key 左 / value 右」两端对齐。
          上/下一条挪到**单号这一行**里（单号旁边），并带上 n/总数 —— 切换的是同一列表里的相邻单，
          放在单号旁边比挂在整个面板头部更贴近它作用的对象。
        -->
        <div class="info-list">
          <div class="info-row">
            <span class="info-key">审批单号:</span>

            <div class="d-flex align-center ga-1 min-w-0">
              <span class="info-value">{{ order.order_no ?? order.id }}</span>
              <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
              <FlowScopeChip :scope="flowScope" />

              <v-icon-btn
                :disabled="!hasPrev"
                size="x-small"
                title="上一条"
                variant="text"
                @click="emit('prev')"
              >
                <v-icon size="16">mdi-menu-left</v-icon>
              </v-icon-btn>

              <span v-if="positionText" class="info-index">{{ positionText }}</span>

              <v-icon-btn
                :disabled="!hasNext"
                size="x-small"
                title="下一条"
                variant="text"
                @click="emit('next')"
              >
                <v-icon size="16">mdi-menu-right</v-icon>
              </v-icon-btn>
            </div>
          </div>

          <div class="info-row">
            <span class="info-key">当前审批人:</span>
            <span class="info-value">{{ approverName }}</span>
          </div>

          <div class="info-row">
            <span class="info-key">创建时间:</span>
            <span class="info-value">{{ formatDate(order.created) }}</span>
          </div>
        </div>

        <!--
          损耗测算：优先展示 /lossCalc 测算页「回写审批单」落下的快照（loss_calc，
          json 字段，见 pb_migrations/1795760000）；从未回写的单用 lossCalcCore 按
          relation 实时测算兜底（打开即显示最佳结果，带「实时」徽标），金额统一 USD；
          无 relation / 费表拉取失败时整块隐藏。摆在责任划分之前（审批人最先看测算结论）。
        -->
        <!-- 内核 = LossCalcResult 共用组件（一行最佳方案 + 方案对比 + 去测算）；
             外壳维持详情弹窗原样：loss-calc-block 边框块 + 头部（标题 + 快照日期 + 「实时」徽标）
             + 「当前分布总净损益」行 -->
        <div v-if="calcCard || liveCalcLoading" class="loss-calc-block mt-2">
          <div class="d-flex align-center ga-2 mb-1">
            <v-icon color="primary" size="15">mdi-calculator-variant-outline</v-icon>
            <span class="text-[13px] text-primary">损耗测算</span>
            <v-spacer />
            <span v-if="calcCard?.at" class="text-[11px] text-disabled">{{ calcCard.at.slice(0, 10) }}</span>
            <v-chip v-if="calcIsLive" color="info" label size="x-small" variant="tonal">实时</v-chip>
          </div>
          <LossCalcResult :card="calcCard" :loading="liveCalcLoading" :relation="calcRelation" />
          <div v-if="calcCard" class="d-flex align-center ga-2 mt-1">
            <span class="text-grey-darken-1 text-[12px]">当前分布总净损益：</span>
            <span class="text-[13px] font-weight-medium" :class="calcPnlCls(calcCard.totalPnl)">
              {{ lcUsd(calcCard.totalPnl) }}
            </span>
          </div>
        </div>

        <!--
          责任划分：本单最新一次「原因」决策对应的各部门承担比率（规则维护在角色设置页，
          数据与维护页同源 loadResponsibilities）。摆在审批内容（产品信息）之前，
          办理前先看责任归属；本单还没选原因 / 规则表里没配这条原因时整块隐藏。
        -->
        <div v-if="activeResp" class="resp-block mt-2">
          <div class="text-[12px] text-medium-emphasis mb-1">责任划分（{{ activeResp.reason }}）</div>

          <div class="d-flex flex-wrap ga-1">
            <v-chip
              v-for="[dept, ratio] in sortedRespEntries"
              :key="dept"
              color="primary"
              label
              size="x-small"
              variant="tonal"
            >
              {{ dept }} {{ formatRatio(ratio) }}
            </v-chip>
          </div>
        </div>

        <GoodsInfo :product="order.expand?.relation" />

        <!--
          审批结束后，在时间线**上方**给一张归档表（单号 / 发起人与时长 / 各团队接收数量与金额 /
          剩余 / 结论），右上角可导出 PDF —— 与审批页同一份实现，口径见 utils/approvalSummary。
        -->
        <ApprovalSummaryTable v-if="finished" class="mt-2" :order="order" />

        <!-- 轮询各团队已接多少（只读；没有轮询环时组件自己不渲染） -->
        <RotationReceipts class="mt-2" :items="rotationReceipts" label="轮询接收情况" />

        <div class="d-flex align-center ga-2 mt-1 mb-1">
          <span class="text-[13px] font-bold">审批流程</span>
          <v-chip label size="x-small" variant="tonal">{{ stepGroups.length }} 个环节</v-chip>
        </div>

        <div class="timeline-wrap rounded bg-app px-4 py-3">
          <v-timeline density="compact" side="end" truncate-line="both" width="100%">
            <!--
              时间线按**合并后的节点**渲染：同一审批人连续办理的相邻环节合成一条（见 groupApproverSteps），
              办理时把这一串动作连着办（办完自动接下一环）。
            -->
            <ApprovalNode
              v-for="(g, gi) in stepGroups"
              :key="`${order.id}-${g.stepIds[0] || gi}`"
              :allowed-options="optionItems[g.stepIds[0]]"
              :allowed-results="resultOptions[g.stepIds[0]]"
              :can-handle="g.indexes.includes(currentStep)"
              :data="g.steps[0]"
              :discard-segment-size="discardMarkOf(g, discardMarks)?.size"
              hide-handle
              :in-discard-segment="discardMarkOf(g, discardMarks)?.seq"
              :index="g.indexes[0]"
              :length="chain.length"
              :next-steps="nextStepsOf(g, optionItems, resultOptions)"
              :option-context="optionContextOf(order, chain, g.indexes[0])"
              :prev-time="g.startTimes[0]"
              :receiver-team="receiverTeam"
              :remaining-qty="remainingQty"
              :start-time="order.created"
              :step-name="stepNameOf(g.stepIds[0])"
              :stock-amount="stockAmount"
              :stock-qty="stockQty"
              :type-templates="order.chain?.types"
              @submit-independent="payload => emit('submitIndependent', payload)"
            />

            <!-- 时间线最后一条：流转为什么停下（与审批页同一口径） -->
            <FlowEndNote :end="flowEnd" />
          </v-timeline>
        </div>
      </div>

      <!-- 办理面板钉在底部：在滚动区之外，内容再长也始终可见 -->
      <div class="detail-dock">
        <HandleDock
          :chain="chain"
          :current-step="currentStep"
          :groups="stepGroups"
          mode="dialog"
          :option-items="optionItems"
          :order="order"
          :receiver-team="receiverTeam"
          :remaining-qty="remainingQty"
          :result-options="resultOptions"
          :stock-amount="stockAmount"
          :stock-qty="stockQty"
          @submit="payload => emit('submit', payload)"
        >
          <template #extra>
            <SelectNode :disabled="readonly" @select="payload => emit('select', payload)" />
          </template>
        </HandleDock>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
  import { fetchAllBiRows, fetchBiRowById, type UserBrief } from '@/api/api'
  import type { ApprovalChainItem, ApprovalOrder, NodeSubmitPayload } from '@/types/approval'
  import type { LossCalcSnapshot } from '@/types/approval'
  // 损耗测算核心：与 /lossCalc 测算页同一份公式（打开即测的实时口径）。
  // 费用明细表（分项 + Excel 导出）已迁到测算页 /lossCalc，详情页只保留方案条。
  import { buildLiveLossCalcSnapshot, lcUsd, strOf } from '@/utils/lossCalcCore'
  // 独立审批办理的收集载荷类型（emit submitIndependent 用，落库在调用方的 useIndependentSubmit）
  import type { IndependentSubmitPayload } from '@/composables/useNodeSubmit'
  import { useRouter } from 'vue-router'
  // 办结后的「审批信息表」（含导出 PDF）：与审批页同一个组件、同一份数据
  import ApprovalSummaryTable from '@/components/approval/ApprovalSummaryTable.vue'
  // 损耗测算展示块（快照 / 实时共用渲染）：审批页产品卡上方也是这一份
  import LossCalcResult from '@/components/approval/LossCalcResult.vue'
  // 抄送 / 转办：选人组件，与审批页共用同一份
  // 订单号旁的「内部 / 外部流转」标识（可见范围与判定口径见组件与 utils/approvalRuntime）
  import FlowScopeChip from '@/components/approval/FlowScopeChip.vue'
  // 办理面板：与审批页共用（内含 ApprovalHandleForm）
  import HandleDock from '@/components/approval/HandleDock.vue'
  // 轮询各团队的接收汇总（与办理面板 / 审批页同一份展示口径）
  import RotationReceipts from '@/components/approval/RotationReceipts.vue'
  import ApprovalNode from '@/components/ApprovalNode.vue'
  // 时间线最后一条：流转为什么停下（见 types/approval 的 FlowEndInfo）
  import FlowEndNote from '@/components/FlowEndNote.vue'
  import GoodsInfo from '@/components/GoodsInfo.vue'
  import SelectNode from '@/components/streamNodes/SelectNode.vue'
  // 组织目录（按 open_id 补全成员的 department）：固定接收环节的分组名靠它（见下面 rotationReceipts）
  import { useAvatarDirectory } from '@/stores/avatarDirectory'
  import {
    APPROVAL_STATUS,
    collectStepNames,
    collectStepOptionItems,
    receivedQuantities,
  } from '@/types/approval'
  import { APPROVAL_STAGE_META, approvalStageOf } from '@/utils/approvalFilters'
  // 条件求值上下文（建单快照优先）：算剩余接收数量、取「平台」快照都要用它，与流程引擎同源
  import { flowContextOfOrder, optionContextOf, receiverTeamOf } from '@/utils/approvalFlow'
  import {
    discardMarkOf,
    discardMarksOf,
    flowScopeOf,
    groupApproverSteps,
    lastHandledOf,
    mainOf,
    nextStepsOf,
    rotationReceiptsOf,
    runtimeOf,
    stepStartTimesOf,
  } from '@/utils/approvalRuntime'
  // 「单子是不是已经审批结束」：与审批页共用同一判据（status + 链路待办）
  import { isOrderFinished } from '@/utils/approvalSummary'
  // PB 的 bi_rows 记录（含 data 快照）→ 界面用的中文 key 产品对象
  import { toProductView } from '@/utils/biRowFields'
  // 责任划分清单：与「角色设置 → 责任划分」同源（维护表为准，空表回落默认）
  import { loadResponsibilities } from '@/utils/collection'
  // 比率 → 展示文案（0.6 → '60%'）：与独立审批办理弹窗同一份实现
  import { formatRatio, type ResponsibilityRow } from '@/utils/responsibility'
  import { formatDate } from '@/utils/utils'

  /**
   * 审批详情（首页抽屉 / 我的审批单右栏共用）。
   *
   * 以前两处各写一份：首页在 v-navigation-drawer 里、我的审批单在右栏 v-sheet 里，
   * 时间线和办理选项的计算几乎逐行重复 —— 改一处口径（比如合并节点、弃置段标注、
   * 接收数量的账）另一处就漂。现在计算**全部收在这里**，两边只给：
   *   · `order`（选中的单）；
   *   · 上下条是否可用（各自的列表行序不同，由调用方算）；
   *   · `closable` / `readonly`（是否显示关闭、是否禁用抄送与转办）。
   * 办理、抄送、转办的落库仍由调用方通过事件接（各自的 useNodeSubmit / useApprovalSelect 实例）。
   */
  interface DetailViewProps {
    /** 选中的审批单；null = 没选中（显示空态） */
    order?: ApprovalOrder | null
    /** 当前列表里有没有上/下一条（由调用方按它自己的行序算） */
    hasPrev?: boolean
    hasNext?: boolean
    /**
     * 这一单在列表里的位置（1 起）与列表总数 → 单号旁边显示「1/12」。
     * 位置由调用方算：首页按筛选后的表格行、我的审批单按当前板块的行，与上/下一条同一套行序。
     * 传 0 / 不传就不显示这个计数（比如列表还没加载出来）。
     */
    index?: number
    total?: number
    /** 显示右上角关闭按钮（首页抽屉、我的审批单历史板块点行打开时用） */
    closable?: boolean
    /**
     * 只读：把「抄送 / 转办」一起置灰。
     *
     * 历史审批单（已办结 / 已不在我这一环）只做查看，不能再往流程里塞抄送人或转办。
     * 办理按钮不用这里管：HandleDock 内部本来就按「当前环节是不是我」自己判断可用性。
     */
    readonly?: boolean
  }

  const props = withDefaults(defineProps<DetailViewProps>(), {
    order: null,
    hasPrev: false,
    hasNext: false,
    index: 0,
    total: 0,
    closable: false,
    readonly: false,
  })

  const emit = defineEmits<{
    submit: [payload: NodeSubmitPayload]
    select: [payload: { action: 'cc' | 'transfer', user: UserBrief }]
    /**
     * 独立审批提交自己的结论：落库仍由调用方接（useIndependentSubmit）——
     * 与 submit 同一架构（组件收集、页面落库），但**不走 submit 通道**：
     * 独立审批不推进流程、不改主单 status（见 useNodeSubmit 的 useIndependentSubmit）。
     */
    submitIndependent: [payload: IndependentSubmitPayload]
    close: []
    prev: []
    next: []
  }>()

  const router = useRouter()

  /** 运行期视图（链路 / 当前环节 / 结束依据）：与页面表格、审批页同一份实现 */
  const runtime = computed(() => (props.order ? runtimeOf(props.order) : null))
  const chain = computed<ApprovalChainItem[][]>(() => runtime.value?.chain ?? [])
  const stepIds = computed(() => runtime.value?.stepIds ?? [])
  const currentStep = computed(() => runtime.value?.currentStep ?? -1)
  const flowEnd = computed(() => runtime.value?.end)

  /** 单据是否已审批结束（决定归档表出不出来）：与审批页共用同一判据 */
  const finished = computed(() => isOrderFinished(props.order))

  // ---------- 损耗测算（打开即测） ----------
  // 单上已有回写快照（/lossCalc 点「回写审批单」）就直接用（业务确认过的结论）；
  // 没有则按 relation 现算一份（默认参数：15% 佣金/8% 回收/推算成本/汇率 7.2，
  // 方案 A 自动在 5 折/8 折两档中取单件损益更高者参与最优解，分布=最优方案全部承接），
  // 让每张单打开就看到最佳结论——历史单同样生效，不再依赖有人先去测算页手动回写。
  // 拉不到产品行就不显示，不拦详情。
  const liveCalc = ref<LossCalcSnapshot | null>(null)
  const liveCalcLoading = ref(false)
  let calcToken = 0

  /** 展示口径：回写快照优先，没有才用实时测算 */
  const calcCard = computed<LossCalcSnapshot | null>(() => props.order?.loss_calc ?? liveCalc.value)
  const calcIsLive = computed(() => !props.order?.loss_calc && !!liveCalc.value)
  /** 「去测算」跳转参数：单据 relation（BI 行 id），测算页（/lossCalc）按 query.id 取数 */
  const calcRelation = computed(() => String(props.order?.relation ?? '').trim())

  /** 总净损益配色：正绿负红，零 / 缺省不染色（与内核对比表同口径） */
  function calcPnlCls (n: number | null | undefined) {
    if (n == null) return ''
    return n > 0 ? 'text-success' : n < 0 ? 'text-error' : ''
  }

  async function loadLiveCalc () {
    const rel = String(props.order?.relation ?? '').trim()
    const token = ++calcToken
    liveCalc.value = null
    if (!rel) {
      liveCalcLoading.value = false
      return
    }
    liveCalcLoading.value = true
    try {
      const row = await fetchBiRowById(rel)
      if (token !== calcToken) return // 单据已切换，丢弃过期结果
      if (!row) return
      // 同 SKU 全部库存行合计口径与测算页一致（失败回落入口行本身）
      const sku = strOf(row['SKU'])
      const componentId = String(row.component_id ?? '').trim()
      const stock = componentId && sku
        ? await fetchAllBiRows({ componentId, equals: { sku } }).catch(() => [] as Record<string, unknown>[])
        : []
      if (token !== calcToken) return
      liveCalc.value = buildLiveLossCalcSnapshot(row, stock)
    } catch {
      // 拉取异常（网络/PB）→ 保持隐藏
    } finally {
      if (token === calcToken) liveCalcLoading.value = false
    }
  }
  watch(() => props.order?.relation, () => { void loadLiveCalc() }, { immediate: true })

  /**
   * 「组间轮询」里各团队已接多少（只读展示，与办理面板同一个口径）。
   *
   * 放在详情里而不只在办理弹窗：审批人打开一张单先判断"要不要接、还能接多少"，
   * 这一步往往发生在点「办理」之前 —— 只在办理面板里给出，等于要先点开才知道。
   *
   * 部门补全必须带（与审批页 / 办理面板同一口径）：**模板把第一棒接收配成固定环节**时
   * 那一环没有 `role.dept`，组名只能按 open_id 从组织目录现查 —— 不带补全时那一行整个丢失
   * （实测：美1组先接 50 件、之后轮询美2/美3 组，面板只剩后两组）。
   */
  const memberDir = useAvatarDirectory()
  void memberDir.ensure()
  const rotationReceipts = computed(() =>
    rotationReceiptsOf(chain.value, m => memberDir.detailOf(m).department))

  const startTimes = computed(() =>
    props.order ? stepStartTimesOf(props.order, chain.value) : [],
  )

  /** 同一审批人连续办理的相邻环节合并成一条节点（与审批页 / 首页同一口径） */
  const stepGroups = computed(() =>
    groupApproverSteps(chain.value, stepIds.value, startTimes.value),
  )

  /*
   * 时间线**只画到当前待办**为止（与 rebuildChain 的选路口径一致）。
   * 曾经在这里按默认线把"还没走到"的环节也画出来，但业务口径是：还没审批的单不展示后续环节 ——
   * 后面的走向本来就取决于这一环怎么选，画出来反而会误导。
   */

  /** 弃置审批段的标注（与 chain 下标一一对应，口径集中在 utils/approvalRuntime） */
  const discardMarks = computed(() =>
    discardMarksOf({
      chain: chain.value,
      stepIds: stepIds.value,
      flow: props.order?.chain?.flow,
    }),
  )

  /*
   * 各环节可选的审批结论 / 办理选项 = **该环节在模板里配置的结论原样**
   * （collectStepOptionItems，2026-11-16 定稿：审批类型清单是 mockRun 沙盒的独立功能，
   * 不参与真实链路的办理选项 —— 之前拿 enabled 全集铺表或取交集，要么把环节没配的
   * 选项摆上来、要么把类型里停用结论对应的配置选项筛掉）。
   * 环节在 flow 里查不到（无出线）时，表单自带 通过/驳回 兜底（见 ApprovalHandleForm）。
   */
  const optionItems = computed(() => {
    const flow = props.order?.chain?.flow
    return flow?.length ? collectStepOptionItems(flow) : {}
  })
  const resultOptions = computed(() =>
    Object.fromEntries(Object.entries(optionItems.value).map(([id, list]) => [id, list.map(o => o.result)])))

  /**
   * 各环节的**名字**（模板画布上给这一环起的标题）：时间线卡片显示「这是哪一环」用。
   * chain 只带成员、名字只在 flow 上（见 types/approval 的 collectStepNames）。
   */
  const stepNames = computed(() => {
    const flow = props.order?.chain?.flow
    return flow?.length ? collectStepNames(flow) : {}
  })

  /** 环节名兜底：存量单的轮询环没存名字，靠 id 的 `#N` 后缀标出「第 N 环」 */
  function stepNameOf (stepId?: string) {
    const id = String(stepId ?? '')
    const hit = stepNames.value[id]
    if (hit) {
      return hit
    }
    const m = /#(\d+)$/.exec(id)
    return m ? `第 ${m[1]} 环` : ''
  }

  /** 流转范围（订单号旁的「内部 / 外部流转」标识）：整条办理流水是否跨部门，见 utils/approvalRuntime 的 flowScopeOf */
  const flowScope = computed(() => (props.order ? flowScopeOf(props.order) : null))

  /** 接收数量的账：总库存数量 / 已接收 / 剩余（与流程引擎共用，见 receivedQuantities） */
  const qtyLedger = computed(() =>
    receivedQuantities(props.order?.chain?.decisions ?? [], flowContextOfOrder(props.order)),
  )
  const stockQty = computed(() =>
    String(qtyLedger.value.total ?? toProductView(props.order?.expand?.relation)['总库存数量'] ?? ''),
  )
  const remainingQty = computed(() =>
    (qtyLedger.value.remaining === undefined ? '' : qtyLedger.value.remaining),
  )
  const stockAmount = computed(() =>
    String(toProductView(props.order?.expand?.relation)['总库存金额'] ?? ''),
  )
  /** 本单所属团队（按快照里的「组别」反查团队表）：接收组别候选限定在它之内 */
  const receiverTeam = computed(() => receiverTeamOf(props.order))

  /* ---------------- 责任划分（审批内容前显示） ---------------- */

  /**
   * 责任划分清单：与「角色设置 → 责任划分」同源（loadResponsibilities，维护表为准、
   * 空表回落默认 24 条）。规则很少变，进场拉一次即可；读取失败时内部已回落默认清单，
   * 这里再兜一层 catch —— 只影响这块不显示，不拦审批查看。
   */
  const respRows = ref<ResponsibilityRow[]>([])
  onMounted(() => {
    loadResponsibilities()
      .then(list => { respRows.value = list.rows })
      .catch(error => console.error('[ApprovalDetailView] 责任划分清单读取失败:', error))
  })

  /**
   * 本单最新一次原因决策对应的责任划分规则（与独立审批办理弹窗同款口径）：
   * 决策倒序取最近一次 extra.reason（原因可能在多环里被改选，以最新为准）；
   * 原因键同源 —— 办理选项叶子写入 extra.reason 的值 = 规则表的 reason 键。
   * 没选过原因 / 规则表里没配 → null，整块不显示。
   */
  const activeResp = computed<ResponsibilityRow | null>(() => {
    const decisions = props.order?.chain?.decisions ?? []
    for (let i = decisions.length - 1; i >= 0; i--) {
      const reason = String(decisions[i]?.extra?.reason ?? '').trim()
      if (!reason) continue
      return respRows.value.find(r => r.reason === reason) ?? null
    }
    return null
  })

  /** chips 按承担比率降序摆，「谁承担大头」不用逐个读数字 */
  const sortedRespEntries = computed(() =>
    Object.entries(activeResp.value?.ratios ?? {}).sort((a, b) => b[1] - a[1]),
  )

  /** 头部的状态 chip：与表格 / 时间线同一套展示口径（含「卡住」那一档） */
  const statusMeta = computed(() => {
    const order = props.order
    if (!order) {
      return null
    }
    const stage = approvalStageOf(
      order.status ?? APPROVAL_STATUS.PENDING,
      order.chain?.decisions,
      runtime.value?.end?.kind,
    )
    return APPROVAL_STAGE_META[stage]
  })

  /** 当前待办环节的负责人；已办结取最后一条已办的人（与表格「当前审批人」同口径） */
  const approverName = computed(() => {
    const rt = runtime.value
    if (!rt) {
      return '—'
    }
    const name = (rt.currentStep >= 0 ? mainOf(rt.chain[rt.currentStep]) : lastHandledOf(rt.chain))?.name
    return name || '—'
  })

  /** 单号旁边的「1/12」：位置和总数都有效才显示（index 从 0 起算的调用方请先 +1） */
  const positionText = computed(() => {
    if (props.total <= 0 || props.index <= 0) {
      return ''
    }
    return `${props.index}/${props.total}`
  })

  /** 「打开审批页」：带单号跳转，审批页按 order_no 定位（见 pages/approvalPage） */
  function goApproval () {
    const no = props.order?.order_no ?? props.order?.id
    router.push({ path: '/approvalPage', query: no ? { order_no: no } : {} })
  }
</script>

<style lang="scss" scoped>
.approval-detail-view {
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
}

.detail-head {
  flex: 0 0 auto;
}

/* 损耗测算块外壳：细边框圆角容器（内核 LossCalcResult 只管内容，壳由本页自己包） */
.loss-calc-block {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  border-radius: 8px;
  padding: 10px 12px;
}

/*
   * 关键：内容区吃掉「面板高度 − 头部 − 办理栏」剩下的部分，办理栏才能被挤到底部。
   * 只写 overflow-y: auto 是不够的 —— 不设 flex 时高度只有内容那么高。
   */
.detail-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.detail-empty {
  flex: 1 1 auto;
  min-height: 200px;
}

/*
   * 办理面板：在滚动区之外，天然贴底。
   * 底色必须不透明 —— 内容从它上面滚过去时否则文字会透出来糊成一片。
   */
.detail-dock {
  flex: 0 0 auto;
  background: rgb(var(--v-theme-surface));
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

/* 单据信息：一行一条，key 左 / value 右（两端对齐） */
.info-list {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0 4px;
}

.info-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
}

.info-key {
  flex: 0 0 auto;
  font-size: 12px;
  // color: rgba(var(--v-theme-on-surface), 0.55);
}

.info-value {
  min-width: 0;
  font-size: 13px;
  // font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 「1/12」：等宽数字，翻页时宽度不跳 */
.info-index {
  flex: 0 0 auto;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  font-variant-numeric: tabular-nums;
}

.timeline-wrap {
  /* 时间线本身有左右留白，这里只补一点上下，避免右栏显得太空 */
  // padding-inline: 4px;
}
</style>
