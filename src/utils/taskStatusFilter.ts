import type { BiRowQuery } from '@/api/api'
import { APPROVAL_STATUS } from '@/types/approval'
import {
  getOrderRowKeys, MAX_STATUS_FILTER_VALUES, orderKeyGroupCount, orderKeyGroups,
} from '@/utils/collection'

/**
 * 「任务状态」筛选的**共享层**（任务页 / 数据管理页同一份实现）。
 *
 * 为什么必须抽出来：任务状态不存在 `bi_rows` 里 —— 它是按行关联单（`approval_chain`）
 * 反查拼出来的查询条件。这段"先查关联单 → 分组 → 拼条件 → 超限报错"的链路原来只在
 * workStream.vue 里，setDatas 的状态列能用却筛不了，两边口径迟早漂移。
 */

/** 下拉选项。⚠️ 必须与 useTaskStarter 里 statusView() 的文案逐字一致（原因见 workStream 的历史注释） */
export const TASK_STATUS_FILTER_ITEMS: string[] = ['未开启任务', '进行中', '已通过', '已驳回']

/**
 * 「任务状态」筛选 → bi_rows 查询条件片段。
 *
 * 口径与状态列（currentOrderOf）一致：**进行中优先**，否则最新一张：
 *   · 进行中 = 关联到 status=0 的单；
 *   · 已通过 = 关联到 status=1 的单，且**没有** status=0 的单（少了"排除进行中"这步，
 *     一行既有历史已通过单又有进行中单时，两个选项都能筛出它，与列上显示矛盾）；
 *   · 已驳回 = 同理，基于 status=2；
 *   · 未开启 = 与任何单都不关联。
 *
 * 为什么是 async：要先反查关联单（`getOrderRowKeys`）。
 *
 * @param wanted 下拉选中的状态词（来自 TASK_STATUS_FILTER_ITEMS）；空 = 不过滤
 * @throws 条件值超出 MAX_STATUS_FILTER_VALUES 时明确报错，不静默截断
 *   —— 截断的表现是"筛出来的行莫名少了一批"，URL 超长的表现是接口直接拒；
 *   两者都很难往"条件塞不下"想，所以当场把话说清（原 workStream 的 guardTaskFilterSize）。
 */
export async function taskStatusQueryOf (wanted: string | null | undefined): Promise<Partial<BiRowQuery>> {
  if (!wanted) {
    return {}
  }

  const orders = await getOrderRowKeys()
  const pending = orders.filter(o => o.status === APPROVAL_STATUS.PENDING)

  if (wanted === '未开启任务') {
    const groups = orderKeyGroups(orders)
    guardTaskFilterSize(groups, orders.length, wanted)
    return { matchNone: groups }
  }

  const target = wanted === '进行中'
    ? pending
    : orders.filter(o => o.status === (wanted === '已通过' ? APPROVAL_STATUS.APPROVED : APPROVAL_STATUS.REJECTED))
  const groups = orderKeyGroups(target)
  guardTaskFilterSize(groups, target.length, wanted)

  const extra: Partial<BiRowQuery> = { matchAny: groups }
  if (wanted !== '进行中' && pending.length > 0) {
    extra.matchNone = orderKeyGroups(pending)
  }
  return extra
}

/** 该状态涉及的单在当前库里的张数（筛选 chips 提示 / 调试用，可选能力） */
export async function taskStatusOrderCount (wanted: string | null | undefined): Promise<number> {
  if (!wanted) {
    return 0
  }
  const orders = await getOrderRowKeys()
  if (wanted === '未开启任务') {
    return orders.length
  }
  if (wanted === '进行中') {
    return orders.filter(o => o.status === APPROVAL_STATUS.PENDING).length
  }
  return orders.filter(o => o.status === (wanted === '已通过' ? APPROVAL_STATUS.APPROVED : APPROVAL_STATUS.REJECTED)).length
}

/**
 * 条件值太多就**明确报错**，不静默截断（原 workStream 的 guardTaskFilterSize 原样搬来）。
 */
function guardTaskFilterSize (groups: Array<{ column: string, values: string[] }>, orders: number, wanted: string) {
  const n = orderKeyGroupCount(groups)
  if (n > MAX_STATUS_FILTER_VALUES) {
    throw new Error(
      `「${wanted}」涉及 ${orders} 张单，需要 ${n} 个查询条件（上限 ${MAX_STATUS_FILTER_VALUES}），`
      + '无法按任务状态筛选。请先用其它条件收窄范围。',
    )
  }
}
