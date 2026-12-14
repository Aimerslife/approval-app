import { describe, expect, it } from 'vitest'
// 被测对象：PocketBase 清单请求键注册表（见 src/utils/pocketbase.ts 的自动取消说明）
import { PB_REQUEST_KEY } from '../src/utils/pbRequestKeys'

describe('PB_REQUEST_KEY 注册表', () => {
  /*
   * SDK 的自动取消键是 `method + baseCrudPath`（不含查询串），同键的并发清单读会互相 abort，
   * 而项目里的读函数大多 catch 成空结果 —— 撞键的表现是"数据莫名空白 / 覆盖值莫名回默认"。
   * 所以注册表里出现重复值，基本就是一个已经踩进去的坑。
   */
  it('键值全局唯一', () => {
    const owner = new Map<string, string>()
    const dup: string[] = []
    for (const [name, key] of Object.entries(PB_REQUEST_KEY)) {
      const prev = owner.get(key)
      if (prev) {
        dup.push(`${prev} 与 ${name} 同为 "${key}"`)
      } else {
        owner.set(key, name)
      }
    }
    expect(dup).toEqual([])
  })

  /**
   * 这两对是本项目真踩过的：登录后 `void hydrateApproverOverrides()` 不 await 就 router.push，
   * 落在角色设置页时 loadApprovers 立刻读同一张表，同键会把先发的那条取消，
   * 被取消的一方正是"失败就返回空数组"的入口 —— 审批人静默退回默认值。
   */
  it('审批人覆盖值：hydrate 与列表读各自独立', () => {
    expect(PB_REQUEST_KEY.groupApproversHydrate).not.toBe(PB_REQUEST_KEY.groupApproversList)
    expect(PB_REQUEST_KEY.deptApproversHydrate).not.toBe(PB_REQUEST_KEY.deptApproversList)
  })

  it('键值带集合前缀，排查时能一眼看出读的是哪张表', () => {
    expect(PB_REQUEST_KEY.groupApproversList.startsWith('group_approvers:')).toBe(true)
    expect(PB_REQUEST_KEY.deptApproversList.startsWith('dept_approvers:')).toBe(true)
  })
})
