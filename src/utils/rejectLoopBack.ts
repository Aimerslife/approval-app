import type {
  ApprovalBranch, ApprovalFlow, ApprovalFlowBranchNode, ApprovalFlowStep,
  BranchCondition, ConditionExpr,
} from '../types/approval'
import { branchConditions, uid } from '../types/approval'

/*
 * 驳回 → 回退上一级：给审批流的每个环节补一条「上一环节结论 = reject」的回退分支。
 *
 * 从 utils/approvalFlow.ts 抽出（原文件 2217 行，本块约 260 行）。这里的函数只依赖
 * branchConditions / uid 两个纯 helper，与画布转换（graphToFlowFrom）无关；
 * approvalFlow.ts 用 re-export 保留原有导入口径，调用方零改动。
 */

export const REJECT_BACK_NAME = '回退上一级'
/** 回退分支组里与驳回并列的主线分支名 */
const MAIN_LINE_NAME = '主线'

/** 回退分支的命中条件：上一环节审批结论 = reject */
function rejectCondition (): BranchCondition {
  return { field: 'result', op: 'eq', value: 'reject' }
}

/** 造一条「驳回 → 回退到 targetId 环节」的分支 */
function makeRejectBackBranch (targetId: string): ApprovalBranch {
  const c = rejectCondition()
  return {
    id: uid(),
    name: REJECT_BACK_NAME,
    // 兼容旧结构：单条件取首条；多条件走 conditions
    condition: c,
    logic: 'and',
    conditions: [c],
    // 回退分支不独占环节：命中后由 rebuildChain 的 loopBackTo 处理
    steps: [],
    loopBackTo: { stepId: targetId },
    // 明确非出口。不写的话旧数据会回查画布快照（terminalMap），
    // 而自动注入的分支不在画布上，查不到会被当「非出口」——写上更直白且不受快照影响
    isEnd: false,
  }
}

/**
 * 回退分支组的两个分支：[驳回→回退, 主线]。
 * 主线（无条件兜底分支）**必须**有：否则非驳回结论在 matchBranch 里拿不到兜底分支，
 * 会被判成「无分支命中 → 流程终止」，整个流程在第一个环节后就断了。
 */
function rejectBackBranches (targetId: string): ApprovalBranch[] {
  return [
    makeRejectBackBranch(targetId),
    {
      id: uid(),
      name: MAIN_LINE_NAME,
      condition: null,
      conditions: [],
      steps: [],
      isEnd: false,
    },
  ]
}

/**
 * legacy 的**单条件**字段（condition）只接受平条件（BranchCondition）。
 * conditions 里的元素可能是嵌套条件组 —— 直接赋给 condition 过不了类型检查；
 * 条件组不写进 condition：新数据一律看 conditions，legacy 字段只作兼容读取。
 */
function asSingleCondition (expr: ConditionExpr | undefined): BranchCondition | null {
  if (!expr || Array.isArray(expr) || !('field' in expr)) {
    return null
  }
  return expr
}

/** 该分支首个平条件的字段名（条件组不算）——同 asSingleCondition 的收窄理由 */
function firstConditionField (b: ApprovalBranch): string | undefined {
  const first = asSingleCondition(branchConditions(b)[0])
  return first?.field
}

/** 该分支组里是否已有「驳回 → targetId」的回退分支：重复保存时避免叠加 */
function hasRejectBack (branches: ApprovalBranch[], targetId: string): boolean {
  return branches.some(
    b => b.loopBackTo?.stepId === targetId && firstConditionField(b) === 'result',
  )
}

/** 往已有分支组里补一条回退分支；已存在则原样返回 */
function appendRejectBack (branches: ApprovalBranch[], targetId: string) {
  if (hasRejectBack(branches, targetId)) {
    return
  }
  branches.push(makeRejectBackBranch(targetId))
}

export function ensureRejectLoopBack (flow: ApprovalFlow): ApprovalFlow {
  const out: ApprovalFlow = []
  let prevId: string | undefined

  for (let i = 0; i < flow.length; i++) {
    const node = flow[i]

    if (node.type === 'branch') {
      out.push(node)
      for (const b of node.branches) {
        b.steps = ensureRejectLoopBackInSteps(b.steps, prevId)
      }
      continue
    }

    /* 轮询卡片：内部子流程同样要补回退；卡片作为整体占一个 prevId */
    if (node.type === 'loop') {
      out.push({ ...node, steps: ensureRejectLoopBackInSteps(node.steps, prevId) })
      prevId = node.id
      continue
    }

    /* 数据查询是容器：不占 prevId，分支里的步骤递归补回退 */
    if (node.type === 'probe') {
      out.push({
        ...node,
        branches: (node.branches ?? []).map(b => ({ ...b, steps: ensureRejectLoopBackInSteps(b.steps, prevId) })),
      })
      continue
    }

    /* 引用模板：整体占一个 prevId；branches 留到建单期展开时补 */
    if (node.type === 'ref') {
      out.push(node)
      prevId = node.id
      continue
    }

    /* 独立审批：旁路环节、不可被驳回回退 → 不占 prevId */
    if (node.type === 'independent') {
      out.push(node)
      continue
    }

    out.push(node)
    const next = flow[i + 1]
    if (prevId) {
      // 后面已紧跟分支组 → 并进去，保留手绘分支；否则新建一个分支组
      if (next && next.type === 'branch') {
        appendRejectBack(next.branches, prevId)
      } else {
        const group: ApprovalFlowBranchNode = {
          id: `${node.id}:reject-back`,
          type: 'branch',
          branches: rejectBackBranches(prevId),
        }
        out.push(group)
      }
    }
    prevId = node.id
  }
  return out
}

/**
 * 分支内的步骤序列同样处理；incomingPrev 是分支组之前最后一个审批环节。
 *
 * 幂等：已有「驳回 → targetId」的分支不会叠加，所以建单期可以再跑一遍
 * （引用模板把源模板内容搬进来之后给边界补回退，见 utils/templateRef）。
 */
export function ensureRejectLoopBackInSteps (
  steps: ApprovalFlowStep[],
  incomingPrev?: string,
): ApprovalFlowStep[] {
  const out: ApprovalFlowStep[] = []
  let prevId = incomingPrev

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]

    /* 分支组 / 数据查询是容器：不占 prevId，分支里的首个步骤拿最外层 prevId */
    if ((s.type === 'branch' || s.type === 'probe') && s.branches?.length) {
      out.push(s)
      for (const b of s.branches) {
        b.steps = ensureRejectLoopBackInSteps(b.steps, prevId)
      }
      continue
    }

    /* 轮询卡片：内部首个环节的上一级是卡片之前的环节 */
    if (s.type === 'loop') {
      out.push({ ...s, steps: ensureRejectLoopBackInSteps(s.steps ?? [], prevId) })
      prevId = s.id
      continue
    }

    /* 引用模板：整体占一个 prevId；branches 留到建单期补 */
    if (s.type === 'ref') {
      out.push(s)
      prevId = s.id
      continue
    }

    /* 独立审批：同顶层口径 —— 不占 prevId */
    if (s.type === 'independent') {
      out.push(s)
      continue
    }

    out.push(s)
    const next = steps[i + 1]
    if (prevId) {
      if (next && next.type === 'branch' && next.branches?.length) {
        appendRejectBack(next.branches, prevId)
      } else {
        out.push({
          id: `${s.id}:reject-back`,
          type: 'branch',
          branches: rejectBackBranches(prevId),
        })
      }
    }
    prevId = s.id
  }
  return out
}
