import {
  type ApprovalChainItem,
  type ApprovalOrder,
  branchTerminalMapOf,
  rebuildChain,
  sameApprover,
  type SubApprovalState,
  subApprovalStateOf,
} from '@/types/approval'
import { flowContextOfOrder } from '@/utils/approvalFlow'

/** 徽标计数用的「认人」上下文：调用方从 userStore + canAct 组装 */
export interface IndependentTodoCtx {
  /** 当前登录者的成员位（userStore.member）；缺位时计数恒 0（不登录就没有"我的"待办） */
  me?: ApprovalChainItem | null
  /** 管理员以上能看见所有环（canAct(role, 'approval:manageAll')） */
  canSeeAll: boolean
  /** 超管可代批（canAct(role, 'approval:independent')） */
  adminCanOverride: boolean
}

/**
 * 数「责任审批」侧边栏角标的待办数 —— 与 pages/singleJudge.vue 表格 **todo 档完全同一口径**：
 * 行 = `canHandle`（轮到我办、还没交）|| `canOverride`（超管代批，按行成员一人一条）。
 *
 * 为什么是前端派生而不是服务端 COUNT：独立审批环埋在主单的 chain JSON 快照里，
 * 「上一环已提交、轮到我」只能 `rebuildChain` + `subApprovalStateOf` 推出来，PB 过滤器表达不了。
 * 这里是页面 `deriveOrderRows` / `buildRow` 判定的**只数版**（不组装展示行）——
 * 两边判定如果只改一处，就会出现"角标 2、点进去 4 条"（项目里最难解释的一类 bug），改判定时务必同步。
 * 行/计数粒度 = **一环 × 每成员一条**（2026-12-11 与页面的按人拆行同步）。
 *
 * 取数时机刻意克制（见 stores/pending.refreshSj）：登录后算一次 + 责任审批页每次 load 后回写，
 * 不进 60s 轮询 —— 这条路径要拉全量单据，比 /mine 的 COUNT 重得多，轮询会造成持续浪费。
 */
export function countIndependentTodo (orders: ApprovalOrder[], ctx: IndependentTodoCtx): number {
  const me = ctx.me
  if (!me) {
    return 0
  }
  // 与页面同一套认人口径：handled 按 name 精确对号（handled 与 members 同序按姓名回填）
  const meName = String(me.name ?? '').trim()
  let count = 0

  for (const order of orders) {
    // 每单独立容错：一张单的数据脏只跳过它自己，不让整份计数报废（与页面 load 的循环同一策略）
    try {
      const snapshot = order.chain
      const flow = snapshot?.flow
      if (!order?.id || !snapshot || !flow?.length) {
        continue
      }

      const decisions = snapshot.decisions ?? []
      // 子链分支要承接主链前面卡片的结论，context 必须与展示/提交侧同源
      const context = flowContextOfOrder(order)
      const reachedIds = new Set(
        rebuildChain(flow, decisions, branchTerminalMapOf(snapshot), context).stepIds,
      )
      const states = subApprovalStateOf(flow, decisions, reachedIds, context)

      for (const state of states) {
        // 主链还没推进到这个独立审批（还没"发起"）：不可能轮到任何人办，不计
        if (!state.reached) {
          continue
        }

        /*
         * 计数粒度 = **一个环节 × 一个成员一条**（与 singleJudge deriveOrderRows
         * 2026-12-11 起的行粒度完全一致 —— 每个成员各占一行/各计一条，不再一环计一条）。
         * 判定写在 perMember 里，两个循环（子流程每环 / 单环节）都走它，保证口径唯一。
         */
        const perMember = (member: ApprovalChainItem, step?: NonNullable<SubApprovalState['steps']>[number]): void => {
          const handled = step?.handled ?? state.handled
          const stepDone = step?.done ?? state.done
          const stepUnlocked = step?.unlocked ?? true
          const mine = member?.type === 'manager' && sameApprover(member, me)
          // 普通成员只关心"分配给我"的行（与页面表格行的可见性过滤一致）
          if (!mine && !ctx.canSeeAll) {
            return
          }

          const memberName = String(member?.name ?? '').trim()
          const myEntry = meName ? handled.find(h => h.name === meName && h.result) : undefined

          // 轮到我办：我是这一行的成员、还没交过结论、整环没走完、环已解锁
          if (mine && !myEntry && !stepDone && stepUnlocked) {
            count += 1
            return
          }
          // 超管代批（按行成员一人一条）：环没走完、已解锁、这一行的成员还没提交
          const pendingMembers = handled.filter(h => !h.result).map(h => h.name).filter(Boolean)
          if (
            ctx.adminCanOverride && !stepDone && stepUnlocked
            && memberName !== '' && pendingMembers.includes(memberName)
          ) {
            count += 1
          }
        }

        // 行的粒度与页面一致：子流程每环每人一条、简单模式每人一条
        if (state.steps?.length) {
          for (const step of state.steps) {
            for (const member of step.members) {
              perMember(member, step)
            }
          }
        } else {
          for (const member of state.members) {
            perMember(member)
          }
        }
      }
    } catch (error) {
      console.error(`[independentTodo] 单 ${order.order_no ?? order.id} 待办计数失败，已跳过:`, error)
    }
  }
  return count
}
