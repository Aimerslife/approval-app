import { defineStore } from 'pinia'
import { ref } from 'vue'
import pb from '@/pocketbase.ts'
import { useUserStore } from '@/stores/user'
import { APPROVAL_STATUS } from '@/types/approval'
import { getApprovalOrder } from '@/utils/collection'
import { countIndependentTodo, type IndependentTodoCtx } from '@/utils/independentTodo'
import { PB_REQUEST_KEY } from '@/utils/pbRequestKeys'
import { canAct } from '@/utils/permissions'

/**
 * 周期刷新间隔。
 *
 * 取 60s：这是个 COUNT 请求（很轻），但也不能太密 —— 角标晚一分钟变化没人会注意，
 * 而 10s 一次会让每个开着的标签页都持续打请求。窗口聚焦时的刷新补上了"实时感"。
 */
export const PENDING_REFRESH_MS = 60_000

/**
 * 「未审批单数」角标（侧边栏「我的审批单」上那个红点数字）。
 *
 * 口径必须与「我的审批单」列表**完全一致** —— pages/mine.vue 的 `pendingRows`
 * 就是 `status === APPROVAL_STATUS.PENDING`，这里是同一个条件，只是搬到服务端 COUNT。
 * 两边不一致会出现"角标 3、点进去 5 条"，是最难解释的一类 bug。
 *
 * ⚠️ 这个数字是**全部用户**的未结束单，不是"分给我办的"：
 * `getApprovalOrder()`（utils/collection.ts）拉的是 approval_chain 全量（filter 为空），
 * mine.vue 也没有按登录人过滤。若要让角标只算"轮到我办的"，**必须列表页与角标一起改**，
 * 只改角标会让数字与列表对不上。
 *
 * 为什么用 `getList(1, 1)` 而不是复用 `getApprovalOrder()`：
 * 角标只要数量，`getList` 的 totalItems 就是服务端 COUNT 的结果；
 * 而列表页那个接口会把整张单（含 `chain` 的 JSON 快照、`expand: relation`）全拉回来，
 * 为了一个数字去拉全部单据没有必要。
 */
export const usePendingStore = defineStore('pending', () => {
  /** 未审批（未结束）单数：status === PENDING */
  const count = ref(0)
  /** 有请求在飞 */
  const loading = ref(false)

  /*
   * 「责任审批」（/singleJudge）角标：轮到我办 / 我可代批的独立审批环数。
   *
   * 口径与责任审批页表格的 todo 档一致（utils/independentTodo.countIndependentTodo），
   * 但判定埋在 chain JSON 快照里，PB 过滤器表达不了，只能拉全量单据前端派生 ——
   * 所以**刻意不进 refresh 的 60s 轮询**（那会持续拉全量单）。刷新时机 = 挪动待办的动作发生时：
   * 登录后算一次；责任审批页每次 load() 用已拉到的单回写；删除单据 / 主链提交 /
   * 独立审批提交成功后，由落库点调 refreshSjMe() 补刷（删单、主链推进到独立环、
   * 环里有人交结论，都会让这个数变化 —— 不补刷角标就残留旧值）。
   */
  const sjCount = ref(0)
  /** refreshSj 在飞：全量拉单比 COUNT 慢得多，独立互斥，不拖累轻量的 refresh */
  const sjLoading = ref(false)

  /**
   * 刷新「责任审批」角标。ctx 由调用方组装（App.vue 登录时用 userStore + canAct）。
   * 取数用独立请求键（orderSjCount）：与责任审批页 load() 并发时互不取消。
   */
  async function refreshSj (ctx: IndependentTodoCtx): Promise<void> {
    if (sjLoading.value) {
      return
    }
    sjLoading.value = true
    try {
      const orders = await getApprovalOrder(PB_REQUEST_KEY.orderSjCount)
      sjCount.value = countIndependentTodo(orders, ctx)
    } catch (error) {
      // 失败保留上一次的数字（与 refresh 同一取舍：角标闪没比稍旧更糟）
      console.warn('[pending] 责任审批待办数刷新失败（保留上次的值）:', error)
    } finally {
      sjLoading.value = false
    }
  }

  /**
   * 便捷入口：**当前登录人视角**的 refreshSj —— ctx 在这里组装，落库点（删除、提交）
   * 一行 `void pending.refreshSjMe()` 即可，不必各自拼 userStore + canAct。
   * 未登录直接跳过：没有"我"就没有待办，也不该打全量拉单请求。
   */
  async function refreshSjMe (): Promise<void> {
    const userStore = useUserStore()
    if (!userStore.isLoggedIn) {
      return
    }
    await refreshSj({
      me: userStore.member,
      canSeeAll: canAct(userStore.appRole, 'approval:manageAll'),
      adminCanOverride: canAct(userStore.appRole, 'approval:independent'),
    })
  }

  /** 周期刷新定时器，见下方 start() 的说明 */
  let timer: ReturnType<typeof setInterval> | undefined
  /** 是否已挂上监听/定时器 —— start() 会被多处调用（登录态变化、路由变化），靠它保证只挂一次 */
  let running = false

  async function refresh (): Promise<void> {
    /*
     * 上一次还没回来就跳过。这个请求会被定时器、窗口聚焦、路由切换、提交审批四处触发，
     * 重叠是常态（例如提交完立刻切页），不拦的话会同时打几个 COUNT 请求。
     */
    if (loading.value) {
      return
    }
    loading.value = true
    try {
      /*
       * 显式请求键（见 utils/pbRequestKeys）：这个 COUNT 在**每次路由切换 / 每 60s / 窗口聚焦**
       * 时都会发，和页面自己的单据列表（approval_chain:list）几乎必然并发 ——
       * 不给键的话两者会互相取消，重的那个是"进列表页整屏空白"。
       */
      const res = await pb.collection('approval_chain').getList(1, 1, {
        filter: `status = ${APPROVAL_STATUS.PENDING}`,
        requestKey: PB_REQUEST_KEY.orderPendingCount,
      })
      count.value = res.totalItems
    } catch (error) {
      /*
       * 失败**保留上一次的数字**，不清零。
       * 角标是辅助信息：网络抖动时闪成 0（角标直接消失）比显示一个稍旧的数字更糟 ——
       * 用户会以为"待办清了"，反而更困惑。
       * 未登录时也会走到这里（PB 拒绝匿名请求），所以只打日志、不弹提示。
       */
      console.warn('[pending] 未审批单数刷新失败（保留上次的值）:', error)
    } finally {
      loading.value = false
    }
  }

  /** 页面不可见时不请求（切到别的标签页/最小化时没必要刷） */
  function refreshIfVisible (): void {
    if (document.visibilityState === 'visible') {
      void refresh()
    }
  }

  /**
   * 开始跟踪。两个触发源：
   *
   *  1. **窗口聚焦 / 重新可见**：用户去飞书或别的系统办完事回来，数字应该已经变了；
   *  2. **定时**：这一条不能省 —— 列表是全量单据（见文件顶部说明），
   *     **别人**审批同样会改变这个数字，光靠"自己操作后刷新"是追不上的。
   */
  function start (): void {
    if (running) {
      return
    }
    running = true
    window.addEventListener('focus', refreshIfVisible)
    document.addEventListener('visibilitychange', refreshIfVisible)
    timer = setInterval(refreshIfVisible, PENDING_REFRESH_MS)
  }

  /**
   * 停止跟踪并清零。退出登录、App 卸载时调用 ——
   * 不清零会把上一个账号的数字留在角标上。
   */
  function stop (): void {
    running = false
    window.removeEventListener('focus', refreshIfVisible)
    document.removeEventListener('visibilitychange', refreshIfVisible)
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
    count.value = 0
    sjCount.value = 0
  }

  return { count, loading, refresh, start, stop, sjCount, refreshSj, refreshSjMe }
})
