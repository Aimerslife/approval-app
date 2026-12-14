import type { DeptApproverOverride, GroupApproverOverride } from '@/utils/groupApprovers'
import pb from '@/pocketbase.ts'
import { applyApproverOverrides } from '@/utils/organazation'
import { PB_REQUEST_KEY } from '@/utils/pbRequestKeys'

/**
 * 审批人覆盖值（角色设置「更换」的产物）→ 动态审批人取人链路的**灌入口**。
 *
 * 覆盖值存在 PocketBase（group_approvers / dept_approvers，listRule 是"任何登录用户可读"），
 * 以前只有「角色设置」页自己读；动态审批人解析（organazation.teamManagerOf / parentManagerOf）
 * 不认它 —— 页面标着「已改」，建单时却仍按 data/people.json 默认值取人。
 * 现在取人函数先查覆盖值、默认值兜底（见 organazation 顶部说明），本模块负责把数据送进去。
 *
 * 什么时候拉：
 *   · 应用启动（main.ts，已登录才拉：游客反正马上会被送去登录页）；
 *   · 飞书登录成功（login.vue）—— 登录前拉会 401（未登录读不到这两张表）；
 *   · 「角色设置」页 loadApprovers —— 它本来就要拉这两张表做展示，顺手灌入（数据在手，不多发请求）。
 *
 * 失败一律**静默降级**到文件默认值：这是"锦上添花"的同步，不该让启动/登录/建单挂掉；
 * 角色设置页里的覆盖值没同步上时，表格自己会按默认值显示，用户看到的与生效的一致。
 */

/** 拉两张覆盖表并灌进取人状态。返回是否成功（失败 = 保持上一次/默认状态） */
export async function hydrateApproverOverrides (): Promise<boolean> {
  try {
    /*
     * requestKey 必须与角色设置页的读入口（collection.getGroupApproverOverrides /
     * getDeptApproverOverrides）分开：登录成功后本函数是 `void` 发起的，紧接着就 router.push，
     * 若落在角色设置页，那边会立刻读同一张表 —— 同键会被 SDK 自动取消，
     * 本函数的 catch 又会静默降级成默认值，表现就是「换过的人没生效」且无报错。
     */
    const [groups, depts] = await Promise.all([
      pb.collection('group_approvers').getFullList<GroupApproverOverride>({ requestKey: PB_REQUEST_KEY.groupApproversHydrate }),
      pb.collection('dept_approvers').getFullList<DeptApproverOverride>({ requestKey: PB_REQUEST_KEY.deptApproversHydrate }),
    ])
    applyApproverOverrides(groups, depts)
    return true
  } catch (error) {
    // 401（未登录）/ 集合没建（未应用迁移）/ 网络问题：都按"没有覆盖值"处理
    console.info('[peopleOverrides] 审批人覆盖值未同步（未登录或迁移未应用），动态审批人按文件默认值取人:', error)
    return false
  }
}
