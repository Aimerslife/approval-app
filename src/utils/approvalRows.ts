import type { ApprovalChain, ApprovalChainItem, ApprovalOrder } from '@/types/approval'
import { useUserStore } from '@/stores/user'
import { APPROVAL_STATUS, receivedQuantities } from '@/types/approval'
import { APPROVAL_STAGE_META, type ApprovalStage, approvalStageOf, type FilterableRow, MISSING, toCellText } from '@/utils/approvalFilters'
import { flowContextOfOrder } from '@/utils/approvalFlow'
import {
  APPROVAL_PROGRESS_META,
  type ApprovalProgress,
  approvalProgressDetail,
  approvalProgressOf,
  stepWaitHours,
} from '@/utils/approvalProgress'
import { type FlowScope, flowScopeOf, lastHandledOf, mainOf, runtimeOf } from '@/utils/approvalRuntime'
// PB 的 bi_rows 记录（含 data 快照）→ 界面用的中文 key 产品对象
import { toProductView } from '@/utils/biRowFields'
import { formatDate, formatTimeDiff, trimTextDecimals } from '@/utils/utils'

/**
 * 审批单「表格行」的组装与列定义。
 *
 * 为什么抽出来：home.vue（所有审批单，两个 tab）与 mine.vue（我的审批单）各自复制了一份，
 * 加一列要改两处、还容易只改一处。现在这是唯一的一份。
 *
 * ⚠️ 本模块**不是**纯模块：`formatTimeDiff` 来自 utils/utils，而后者间接 import 了
 * PocketBase 客户端（`import.meta.env`），因此 tsx 里 import 不进来。
 * 需要断言的纯逻辑放在 utils/approvalRuntime（重算）与 utils/approvalFilters（筛选）里。
 */

/**
 * 表格行。继承 FilterableRow —— "能被筛选的字段"由类型保证：
 * 以后往筛选项里加字段却忘了在这里补上，type-check 会报错
 * （以前靠人肉对齐，漏掉的表现是"筛出来永远是空"）。
 */
export interface ApprovalRow extends FilterableRow {
  id: string
  /** 当前待办环节的审批人；流程已走完则显示最后一个环节的审批人 */
  approver: string
  /** 建单人姓名。展开不到 creator 且不是登录者自己发起的单 → '—'
   *  （users.viewRule 限制，见 toApprovalRow 里 creatorName 的解析说明） */
  creatorName: string
  duration: string
  /** 环节进度文案：办结 = 「第 N/N 环」；流转中只给「第 X 环」（总环数取决于分支走向，静态数不出来） */
  progress: string
  /** 办结 = 最后一次办理的绝对时间；流转中 = 从最近办理（没人办过则从建单）到现在的闲置时长 */
  idle: string
  /**
   * **本环节**已等待的工作日小时数（流转中）；已办结 = 0。
   *
   * 与「审批时长」(duration，整单从建单到现在) 区分开：管理员要回答的是
   * "这张单卡在当前这个环节多久了"，整单时长会被前面办得很快的环节稀释掉。
   * 计时口径与超时提醒完全一致（见 approvalProgress.stepWaitHours）。
   */
  waitHours: number
  /** 本环节的时效档（正常 / 超时 / 滞留）—— 阈值取「提醒设置」里的 overdueHours */
  waitProgress: ApprovalProgress
  /** 时效档文案（表格「时效档」列 / 筛选选项）；已办结的是 '—' */
  waitText: string
  /** 时效档的悬浮说明（等了多久、对着哪个阈值） */
  waitDetail: string
  /** 最近一次**成功**催办的时间（来自服务端催办日志）；没催过 = ''。页面层回填 */
  nudgeAt?: string
  /** 剩余接收数量（快照缺「总库存数量」时为 '—'，口径见 receivedQuantities） */
  remainingQty: string
  /** 展示状态**取值** 0..6（未审批/审批中/待定/通过/驳回/已接收/异常，见 utils/approvalFilters 的 APPROVAL_STAGE） */
  statusStage: ApprovalStage
  /** 展示状态的 chip 颜色（文案见 FilterableRow.statusText） */
  statusColor: string
  /**
   * **最后的审批结论**（如「通过」「驳回」「待定」「选择接收组别」）。
   *
   * 只对**走完流程**的单有意义（见 approvalRows 的说明）—— 还在流转的单给 `—`。
   */
  conclusion: string
  /** 结论的补充说明（办理人 · 结论 · 意见 · 时间），给单元格做悬浮提示 */
  conclusionDetail: string
  /**
   * 流转范围（订单号旁的「内部 / 外部流转」标识，口径见 utils/approvalRuntime 的 flowScopeOf）：
   * 全程同一部门 = internal；出现过跨部门流转 = external；识别不出团队信息 = null（不显示标识）。
   */
  flowScope?: FlowScope | null
  /**
   * 责任划分摊责文案：「运营承担40%，开发承担60%」（本单原因对应的各部门承担比率，
   * 规则维护在角色设置页）。没选过原因 / 规则表里没配这条原因 → ''（单元格显示空）。
   * 摊责句子在**页面层**填（rows 组装时行对象还没有规则数据，见 home.vue / mine.vue 的 respStore）。
   */
  respText?: string
}

/** 表格列定义：加一列只改这里（home.vue 两个 tab 共用；mine.vue 用的是自己更精简的一份列） */
export const APPROVAL_TABLE_HEADERS = [
  // 14 列远超卡片宽度，必须「定宽 + 不换行 + 横向滚动」：不定宽时 HTML table 会把每列
  // 压到内容能收缩的极限 —— 中文可逐字断行，结果整表挤压成竖排文字（表头 108px 三行高、
  // 时间戳折三行），页面结构直接破坏。nowrap 让 th/td 都 white-space:nowrap，总宽超出容器
  // 后由 .v-table__wrapper 天然横向滚动；单号（行标识）钉左、操作钉右，滚动时始终可见。
  { title: '审批单号', key: 'order_no', align: 'start', width: 140, nowrap: true, fixed: 'start' },
  { title: 'SKU', key: 'sku', width: 160, nowrap: true },
  { title: '主MODEL', key: '主MODEL', width: 130, nowrap: true },
  { title: '部门', key: '部门', width: 80, nowrap: true },
  // 业务快照字段：建单时认定的平台（有筛选下拉、没列，这次把列补上）
  { title: '平台', key: '平台', width: 80, nowrap: true },
  // 建单人姓名（旧单 creator 为空 / 普通角色看别人发起的单 → '—'，见 toApprovalRow）
  { title: '发起人', key: 'creatorName', width: 80, nowrap: true },
  // 环节进度：办结显示 第N/N环；流转中只显示当前是第几环（见 toApprovalRow）
  { title: '环节进度', key: 'progress', width: 84, nowrap: true },
  { title: '当前审批人', key: 'approver', width: 96, nowrap: true },
  { title: '状态', key: 'status', align: 'center', width: 84, nowrap: true },
  // 最后的审批结论：只有走完流程的单才有内容（见 toApprovalRow）
  { title: '审批结论', key: 'conclusion', width: 120, nowrap: true },
  // 责任划分：本单原因对应的各部门摊责（句子形态，没配规则时空）
  { title: '责任划分', key: 'respText', width: 200, nowrap: true },
  // 剩余接收数量：与审批页数量台账同口径；快照无「总库存数量」时 '—'
  { title: '剩余接收数量', key: 'remainingQty', width: 110, nowrap: true },
  { title: '创建时间', key: 'created', width: 170, nowrap: true },
  { title: '审批时长', key: 'duration', width: 100, nowrap: true },
  // 办结 = 最后办理时间；流转中 = 闲置时长（见 toApprovalRow）
  { title: '最近办理 / 闲置', key: 'idle', width: 150, nowrap: true },
  { title: '操作', key: 'actions', align: 'center', sortable: false, width: 96, nowrap: true, fixed: 'end' },
] as const

/*
 * 行组装的各个「口径」拆成下面这些小函数 —— toApprovalRow 只负责取数与拼装。
 * （单函数复杂度有 lint 上限，口径继续往里堆迟早爆表；拆开还能各自看住自己的注释。）
 */

/** 「当前审批人」姓名：在办取**当前待办环节**的负责人，已办结取**最后一条已办**的人。
 *  为什么已办结不能取"链尾那一环"：链尾往往不是人 —— 可能是单据中途收尾后**从没办过**的环节，
 *  也可能是收尾的「飞书提醒」节点（实测一张单的链尾是「回收通知」）。口径与其它页面保持一致。 */
function approverNameOf (currentStep: number, chain: ApprovalChain): string | undefined {
  const picked = currentStep >= 0 ? mainOf(chain[currentStep]) : lastHandledOf(chain)
  return picked?.name
}

/** 「发起人」姓名：优先用建单时展开的 users 记录姓名（getApprovalOrder 带 expand creator）。
 *  展开拿不到时只有一种情况能兜底 —— 这张单是**登录者自己**发起的。users.viewRule 只放行
 *  superAdmin 与本人，approval 角色展开别人发起的单时 PB 会直接省略 expand.creator；
 *  组织目录按 open_id / email 索引，对不上 users 记录 id，没法兜底 —— 宁可返回 ''（调用方
 *  显示 '—'）也不能猜一个名字上去。历史单（加 creator 字段之前建的）同样返回 ''。 */
function creatorNameOf (order: ApprovalOrder): string {
  const userStore = useUserStore()
  return order.expand?.creator?.name
    || (order.creator && order.creator === userStore.user?.id ? userStore.user?.name ?? '' : '')
}

/** 办结时间 = 链上最后一个有办理时间的环节；还没办结 → undefined（调用方算到当下） */
function finishedAtOf (chain: ApprovalChain): string | undefined {
  let finishedAt: string | undefined
  for (const step of chain) {
    const m = mainOf(step)
    if (m?.handled_at) {
      finishedAt = m.handled_at
    }
  }
  return finishedAt
}

/** 「环节进度」：办结的单链路已完整展开（rebuildChain 按 decisions 走完实际路径），totalSteps
 *  就是实际总环数 → 第 N/N 环；还在流转的单链路**只展开到当前待办环节**（分支流程的总环数
 *  取决于走向，静态数不出来），只诚实显示当前是第几环。旧单没有 flow 快照（currentStep = -1
 *  且没办结）→ '—'。 */
function progressTextOf (finished: boolean, currentStep: number, totalSteps: number): string {
  if (finished && totalSteps > 0) {
    return `第 ${totalSteps}/${totalSteps} 环`
  }
  if (currentStep >= 0) {
    return `第 ${currentStep + 1} 环`
  }
  return '—'
}

/** 「最近办理 / 闲置」：办结显示最后一次办理的绝对时间；流转中的单显示从最近一次办理
 *  （还没人办过则从建单 startedAt 起算）到现在的闲置时长 —— 挂了多久一目了然。 */
function idleTextOf (finished: boolean, lastHandledAt: string | undefined, startedAt?: string): string {
  if (!finished) {
    return formatTimeDiff(lastHandledAt ?? startedAt, null)
  }
  return lastHandledAt ? formatDate(lastHandledAt) : '—'
}

/** 结论详情（办理人 · 结论 · 意见 · 时间），给单元格做悬浮提示；没有已办记录 → '' */
function conclusionDetailOf (last: ApprovalChainItem | undefined, conclusion: string): string {
  if (!last) {
    return ''
  }
  return [
    last.name || '',
    conclusion,
    last.opinion ? `意见：${last.opinion}` : '',
    last.handled_at ? formatDate(last.handled_at) : '',
  ].filter(Boolean).join(' · ')
}

/** 单据 → 表格行 */
export function toApprovalRow (order: ApprovalOrder): ApprovalRow {
  const p = toProductView(order.expand?.relation)
  const rt = runtimeOf(order)
  /*
   * 业务字段取**建单时的快照**（flowContextOfOrder 优先返回 chain.context），
   * 而不是关联行的当前值：审批单记录的是"当时那批货的情况"，筛选也该按当时的值。
   * 没有快照的旧单会得到 '—'，被筛选选项排除掉（不会误导成"这单没有平台"）。
   */
  const ctx = flowContextOfOrder(order)
  // 「审批人」口径见 approverNameOf
  const approverName = approverNameOf(rt.currentStep, rt.chain)
  // 「发起人」口径见 creatorNameOf
  const creatorName = creatorNameOf(order)
  const finishedAt = finishedAtOf(rt.chain)

  /*
   * 展示状态：7 档取值（0 未审批 / 1 审批中 / 2 待定 / 3 通过 / 4 驳回 / 5 已接收 / 6 异常），
   * 见 approvalStageOf 的表。存储仍然是 0/1/2 —— 这里只派生展示口径，不动库、不影响引擎与跑批。
   * end.kind 传进去是为了认出「卡住」的单（它还是"进行中"，但谁也办不了）。
   */
  const statusStage = approvalStageOf(order.status, order.chain?.decisions, rt.end?.kind)
  const stageMeta = APPROVAL_STAGE_META[statusStage]
  /*
   * 最后的审批结论：**只对走完流程的单**给出。
   *
   * 还在流转的单没有"最后结论"可言（现在这条结论只是中间某一环的），给它显示一个结论
   * 反而误导 —— 所以那种情况一律 '—'。走完的单取**最后一条已办**（含办理人/意见/时间，
   * 放进 conclusionDetail 当悬浮提示）。
   */
  const finished = Number(order.status ?? APPROVAL_STATUS.PENDING) !== APPROVAL_STATUS.PENDING
  const last = finished ? lastHandledOf(rt.chain) : undefined
  /*
   * 结论文案里可能拼着件数 / 金额（「部分接收 1.2000000000000002 件」）：展示前裁到两位小数。
   * 新记录在拼标签时已经裁过（见 ApprovalHandleForm 的 numText），这里兜的是老单 ——
   * 表格的「审批结论」列是归档给人看的，不能留着浮点尾巴。
   */
  const conclusion = last ? trimTextDecimals(last.result_label || last.result || '—') : '—'

  const progress = progressTextOf(finished, rt.currentStep, rt.chain.length)
  const idle = idleTextOf(finished, last?.handled_at, order.created)
  /*
   * 本环节等待：把链上**所有**办理时间交给 stepWaitHours 取最晚的那条（没有就是建单时间）——
   * 与服务端超时跑批同一口径，表格说"等了 2 小时"提醒才会在同一时刻发。
   * 已办结的单没有"这一环还在等"可言，计 0、文案 '—'（历史表不摆这一列）。
   */
  const waitHours = finished
    ? 0
    : stepWaitHours(rt.chain.flat().map(m => m?.handled_at), order.created, new Date())
  // 阈值在这里先用默认 48；页面拿到「提醒设置」里的 overdueHours 后会用同一算法覆盖（见 home.vue）
  const waitProgress = approvalProgressOf(waitHours)
  /*
   * 「剩余接收数量」：与审批页 qtyLedger 同一算法（receivedQuantities，扣接收量与净分配量）。
   * 快照里没有「总库存数量」时不给 remaining —— 未知不当成成立，显示 '—'。
   */
  const ledger = receivedQuantities(order.chain?.decisions ?? [], ctx)

  return {
    id: order.id,
    order_no: order.order_no ?? order.id,
    status: Number(order.status ?? APPROVAL_STATUS.PENDING),
    statusStage,
    statusText: stageMeta.text,
    statusColor: stageMeta.color,
    sku: String(p.SKU ?? p['库存SKU'] ?? '—'),
    主MODEL: String(p['主MODEL'] ?? '—'),
    部门: String(p['部门'] ?? '—'),
    approver: approverName ?? '—',
    creatorName: creatorName || '—',
    progress,
    idle,
    waitHours,
    waitProgress,
    waitText: finished ? '—' : APPROVAL_PROGRESS_META[waitProgress].text,
    waitDetail: finished ? '已办结' : approvalProgressDetail(waitProgress, waitHours),
    nudgeAt: '',
    // 筛「时效档」按文案比（与「状态」筛选同一套逻辑，见 approvalFilters 的 filterValueOf）
    progressText: finished ? MISSING : APPROVAL_PROGRESS_META[waitProgress].text,
    remainingQty: ledger.remaining === undefined ? '—' : String(ledger.remaining),
    duration: formatTimeDiff(order.created, finishedAt ?? null),
    created: order.created ?? '',
    conclusion,
    conclusionDetail: conclusionDetailOf(last, conclusion),
    // 流转范围（内部 / 外部流转）：复用本行已重算的链路，不重复跑 runtimeOf
    flowScope: flowScopeOf(order, rt),
    平台: toCellText(ctx['平台']),
    // 责任划分摊责句子：页面层在 rows 组装后回填（utils 层不碰 store / PocketBase，见 respText 字段说明）
    respText: '',
  }
}
