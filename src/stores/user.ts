import type { ApprovalChainItem } from '@/types/approval'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import pb from '@/pocketbase.ts'
import { useRoleSimulationStore } from '@/stores/roleSimulation'
import { resolveAvatar } from '@/utils/avatar'
import { normalizeRole } from '@/utils/permissions'

export interface UserInfo {
  id: string
  email?: string
  username?: string
  name?: string
  /** 飞书 open_id（OAuth2 登录后由 PocketBase 自动写入） */
  open_id?: string
  /** 自定义 text 字段：飞书完整头像 URL（file 字段 avatar 不存 URL） */
  avatar_url?: string
  avatar?: string
  verified?: boolean
  /**
   * 权限档位，取 `users.role` 原始值：`superAdmin` / `approval` / `normal`。
   * 用前请经 `normalizeRole()` 收敛（未知值按最低档），别直接拿字符串比较。
   */
  role?: string
  preferences?: UserPreferences
  /** 飞书租户标识：登录时与 VITE_COMPANY_ID 比对，只有匹配才允许登录 */
  tenant_key?: string
  /** 企业名（服务端写死的常量，见 server/config.ts 的 companyName；登录时落库） */
  company_name?: string
  /** 所在部门名 */
  department?: string
  /** 部门完整路径，如「总公司 / 财务部 / 财务BP组」 */
  department_path?: string
}

/**
 * users 集合上的 preferences（json 字段）。
 * 只放**用户级偏好**；账号事实字段（name / email / avatar_url / role）不要往这里塞。
 */
export interface UserPreferences {
  /**
     * 「字段设置」里各 BI 字段的显隐。
     * 只存**与代码默认值不同**的项，key 是 BI 字段名：
     * BI 增 / 删字段后，没存过的字段自动回落代码默认值，
     * 老用户不会被 PB 里的旧快照永久锁定（新字段永远隐藏）。
     */
  columnVisibility?: Record<string, boolean>
  /**
     * 「数据」表格的列布局：**数组顺序即列顺序**，width 为列宽。
     * 只存被用户调过的项；BI 新增的字段不会出现在这里，读取侧追加到末尾（见 pages/setDatas.vue）。
     */
  columnLayout?: Array<{ field: string, width?: number }>
  /**
     * 「数据」表格**被调过**的列宽（稀疏，key → px）。
     *
     * 为什么不塞进 columnLayout：那里要存全量顺序（65 项 ≈ 1.9KB），
     * 而 PB 登录 cookie 的硬上限只有 4096 字节 —— 实测带上它必然超限、
     * cookie 被浏览器静默丢弃，偏好就"存了也读不回来"。
     * 顺序**只有真的重排过才写**，列宽走这个独立的小字段。
     */
  columnWidths?: Record<string, number>
  /**
   * 产品字段的显隐。**两处共用同一份**：
   *   · 审批抽屉里的「产品详情」（components/GoodsInfo.vue，表格形态，另有高亮 / 排序）；
   *   · 审批页右侧的产品卡（components/ProductInfoCard.vue，按分组的字段卡）。
   * 两者展示的是同一条产品的同一批字段、默认口径也一致（都默认全显示），所以共用一份；
   * 各存一份会出现"详情里关掉的字段，卡片里还显示着"，用户只会当成 bug。
   *
   * 为什么不复用 columnVisibility：那个是**数据表格**的列显隐，默认口径不同，混用会出问题 ——
   *   数据表格默认只显示 15 列（SKU / 产品名称 / 图片链接这些默认是关的，见 visualable），
   *   而详情视图默认「有值就显示」，SKU 正是它最关键的字段。
   * 共用的话，详情里会莫名其妙少了 SKU。
   *
   * 同样只存**与默认值（显示）不同**的项，所以内容是 `{ 字段: false }` 这种「被关掉的」。
   * ⚠️ 两个写入方都必须**遍历同一份 PRODUCT_FIELDS** 算 diff：写的是整个对象，
   *    而 savePreferences 只做浅合并 —— 清单不一致会互相抹掉对方关掉的字段。
   */
  goodsFieldVisibility?: Record<string, boolean>
  /**
   * 同一面板里的**高亮**开关（被勾上的字段在详情表格里加粗强调）。
   *
   * 与显隐的存法**相反**：显隐的默认是"显示"，所以只存被关掉的；
   * 高亮的默认是"不高亮"，所以只存被勾上的。两边都守着同一条口径 ——
   * **只存与默认值不同的项**，BI 增删字段后没存过的字段自动回落默认。
   */
  goodsFieldHighlight?: Record<string, boolean>
  /**
   * 审批抽屉「产品详情」（components/GoodsInfo.vue）字段面板里的**排列顺序**（字段 key 数组）。
   *
   * 与 goodsFieldVisibility / goodsFieldHighlight 同一套「只存与默认值不同」的口径：
   * **没重排过就是空数组**，读取侧回落 `utils/productFields.ts` 的默认顺序 ——
   * 这样 BI 新增字段会自然出现在默认位置，老用户不会被旧快照锁死在末尾。
   */
  goodsFieldOrder?: string[]
  /**
   * 审批页底部「办理」面板的**默认状态**：true = 进页面就展开，false / 没存过 = 收起。
   *
   * 用户在面板上手动展开 / 收起时写入（见 pages/approvalPage.vue 的 togglePanel），
   * 下次进页面按它初始化 —— 这就是"平时是否展开"的个人设置。
   */
  approvalPanelOpen?: boolean
  /**
   * **责任审批页**（pages/singleJudge.vue）产品行内列的显隐 —— 与 goodsFieldVisibility
   * **独立**的一份。那边是「审批抽屉 / 产品卡」详情视图的偏好（每字段一行纵排），
   * 这边是表格行内列，粒度与场景都不同，各存一套互不干扰。
   * 存法同口径：只存被**关掉**的（默认全显示），BI 增删字段自动回落默认。
   */
  sjGoodsVisibility?: Record<string, boolean>
  /** 责任审批页产品行内列的高亮。只存被**勾上**的（默认不高亮），与 goodsFieldHighlight 独立 */
  sjGoodsHighlight?: Record<string, boolean>
  /** 责任审批页产品行内列的排列顺序（字段 key 数组）。没重排过是空数组，读取侧回落默认顺序 */
  sjGoodsOrder?: string[]
  /** 预留：以后新增偏好类型直接加字段，读取侧做好兜底即可 */
  // eslint-disable-next-line @typescript-eslint/member-ordering -- 索引签名放最后：上面按功能分组写说明，插到开头会打断
  [key: string]: unknown
}

export const useUserStore = defineStore('user', () => {
  const user = ref<UserInfo | null>(null)
  const token = ref('')
  // 「测试视角」：appRole / effectiveDepartment* 会在模拟激活时切到被模拟者的口径
  const simulation = useRoleSimulationStore()

  const isLoggedIn = computed(() => !!token.value && !!user.value)

  /**
   * 当前登录者 → **审批链成员的形状**（只带认人要用的 name / email / open_id）。
   *
   * 用途：判断"这张单是不是我的"（我的待办 / 我经手过，见 utils/approvalRuntime 的两个谓词）、
   * 以及审批页右上角「上一个 / 下一个」按谁锚定队列。与链上成员**同一套比较口径**
   * （name → email → open_id），所以别在页面里另拼一个对象。
   *
   * 未登录时返回 undefined —— 调用方按"不是我的"处理（fail-closed）。
   */
  const member = computed<ApprovalChainItem | undefined>(() => {
    const u = user.value
    if (!token.value || !u) {
      return undefined
    }
    return {
      ...(u.open_id ? { open_id: u.open_id } : {}),
      ...(u.name ? { name: u.name } : {}),
      ...(u.email ? { email: u.email } : {}),
    }
  })
  /**
   * 登录者**本人**的权限档位（已收敛，永远是三档之一）。
   *
   * 「测试视角」期间菜单/守卫要看被模拟者的档位，所以门控一律读下面的 `appRole`；
   * 只有"判断我自己是不是超管"这类**真实身份**判定（如测试视角入口自身）才用 realRole。
   */
  const realRole = computed(() => normalizeRole(user.value?.role))
  /**
   * 当前**生效**的权限档位：「测试视角」激活时是被模拟者的角色，否则是本人角色。
   * 菜单过滤、路由守卫、动作门控（canAct）都读它 —— 模拟一开，全站口径同时切换，
   * 不会出现"菜单变了守卫没变"的两处口径。
   */
  const appRole = computed(() => (simulation.active ? simulation.role ?? realRole.value : realRole.value))
  /** 当前生效的部门名（模拟时显示被模拟者的部门，与菜单口径同步切换） */
  const effectiveDepartment = computed(() => simulation.active
    ? simulation.person?.department || ''
    : user.value?.department || '')
  /** 当前生效的部门完整路径（口径同上） */
  const effectiveDepartmentPath = computed(() => simulation.active
    ? simulation.person?.department_path || ''
    : user.value?.department_path || '')
  /**
   * 测试视角下**生效的审批链成员位**：模拟激活时是被模拟者本人 —— open_id / name /
   * email 都取 PB users 里**他的**真实记录（server/userRoles 列出来的就是这套字段），
   * 与链上成员同源，sameApprover 按它认人最准；未模拟时就是登录者自己（member）。
   *
   * 口径边界（与 appRole / effectiveDepartment* 同一条线）：**门控与展示**按它算 ——
   * 办理归属闸、审批页队列锚点、部门审批人身份、独立环"这一环是不是我办"；
   * **数据归属与写操作不跟它走** ——「我的待办」谓词、提交落库的 by、服务端鉴权
   * 仍按真实登录态（member + 真实 token），模拟绝不替人办事。
   */
  const effectiveMember = computed<ApprovalChainItem | undefined>(() => {
    if (simulation.active) {
      const p = simulation.person
      if (p) {
        return {
          ...(p.open_id ? { open_id: p.open_id } : {}),
          ...(p.name ? { name: p.name } : {}),
          ...(p.email ? { email: p.email } : {}),
        }
      }
    }
    return member.value
  })
  const displayName = computed(
    () => user.value?.name || user.value?.email || user.value?.username || '未登录',
  )
  const avatar = computed(() => resolveAvatar(user.value?.avatar_url || user.value?.avatar))

  /** 以 pb.authStore 为唯一数据源，同步状态到 Pinia */
  function syncFromPb () {
    const model = pb.authStore.record
    user.value = model
      ? ({
          id: model.id,
          email: model.email,
          username: model.username,
          name: model.name,
          open_id: model.open_id,
          avatar_url: model.avatar_url,
          avatar: model.avatar,
          verified: model.verified,
          role: model.role,
          preferences: model.preferences,
          tenant_key: model.tenant_key,
          company_name: model.company_name,
          department: model.department,
          department_path: model.department_path,
        } as UserInfo)
      : null
    token.value = pb.authStore.token
  }

  /**
     * 从服务端拉一次最新记录，覆盖 cookie 里的快照。
     *
     * ⚠️ 为什么必须有这一步：PB 的登录态是把 `base64({token, model})` 塞进**单个 cookie** 的，
     * 而浏览器对单个 cookie 的硬上限是 **4096 字节**，超了会**静默丢弃**（旧 cookie 保留）。
     * 实测加了 preferences 后 cookie 已到 4100~4900 字节（随 token 长度），必然超限 ——
     * 于是刷新后 loadFromCookie 读到的是**没有 preferences 的旧记录**，
     * 表现就是「设置明明保存了，下次打开又重置了」。
     *
     * 任何"存在 users 记录上、需要跨刷新保留"的偏好都依赖这里兜底：
     * cookie 只当快照用，**库才是唯一事实源**。
     */
  async function refreshFromServer () {
    if (!pb.authStore.isValid) {
      return
    }
    try {
      // authRefresh 会顺带回写 authStore（也就刷新了 cookie），onChange → syncFromPb
      await pb.collection('users').authRefresh()
      syncFromPb()
    } catch (error) {
      // 拉不到就退回 cookie 快照，不阻断启动
      console.warn('[user] 拉取最新用户记录失败，暂用 cookie 快照:', error)
    }
  }

  /** 防止 init 重复注册 onChange 监听 */
  let bound = false

  /**
     * 应用启动时调用（如 App.vue）。
     * 初始化状态，并监听 pb 登录状态变化自动同步，
     * 覆盖密码登录 / 飞书 OAuth2 登录 / 登出 / 刷新恢复 全部场景。
     */
  function init () {
    syncFromPb()
    if (bound) {
      return
    }
    bound = true
    pb.authStore.onChange(() => {
      syncFromPb()
    })
  }

  /** 邮箱密码登录 */
  async function login (email: string, password: string) {
    const authData = await pb.collection('users').authWithPassword(email, password)
    syncFromPb()
    return authData
  }

  /** 登出并清空状态（测试视角随登录会话结束，一并清掉） */
  async function logout () {
    simulation.clear()
    pb.authStore.clear()
    syncFromPb()
  }

  /**
     * 用户偏好。存在**独立集合 user_preferences**（每个用户一条，用 user 关联），
     * **不再挂在 users 记录上** —— 挂在上面会让 PB 的登录 cookie（base64({token, model}）
     * 单个 cookie，浏览器上限 4096 字节）超限而被静默丢弃，表现就是「设置存了又重置」。
     */
  const preferences = ref<UserPreferences>({})
  /** 是否已从服务端读过一次（用来区分「没有偏好」和「还没读」） */
  const preferencesLoaded = ref(false)

  const PREF_COLLECTION = 'user_preferences'
  /** 该用户的偏好记录 id；缓存它，避免每次写入前都要先查一次 */
  let preferencesRecordId = ''

  /** 只挑已知的偏好字段，避免把 created / updated 之类的元数据也带进来 */
  function pickPreferences (src: Record<string, unknown>): UserPreferences {
    const out: UserPreferences = {}
    if (src.columnVisibility && typeof src.columnVisibility === 'object') {
      out.columnVisibility = src.columnVisibility as Record<string, boolean>
    }
    if (Array.isArray(src.columnLayout)) {
      out.columnLayout = src.columnLayout as UserPreferences['columnLayout']
    }
    if (src.columnWidths && typeof src.columnWidths === 'object') {
      out.columnWidths = src.columnWidths as Record<string, number>
    }
    // ⚠️ 新增的偏好键必须加进这个白名单：它决定「从服务端读回来时保留哪些字段」，
    //    漏了的话偏好**存得进去、读不回来**（保存看起来成功，一刷新就重置）。
    if (src.goodsFieldVisibility && typeof src.goodsFieldVisibility === 'object') {
      out.goodsFieldVisibility = src.goodsFieldVisibility as Record<string, boolean>
    }
    if (src.goodsFieldHighlight && typeof src.goodsFieldHighlight === 'object') {
      out.goodsFieldHighlight = src.goodsFieldHighlight as Record<string, boolean>
    }
    if (Array.isArray(src.goodsFieldOrder)) {
      out.goodsFieldOrder = src.goodsFieldOrder.filter((key): key is string => typeof key === 'string')
    }
    if (typeof src.approvalPanelOpen === 'boolean') {
      out.approvalPanelOpen = src.approvalPanelOpen
    }
    // ⚠️ 新增键同样必须加进白名单（漏了 = 存得进去、读不回来，见上面 248 行的说明）
    if (src.sjGoodsVisibility && typeof src.sjGoodsVisibility === 'object') {
      out.sjGoodsVisibility = src.sjGoodsVisibility as Record<string, boolean>
    }
    if (src.sjGoodsHighlight && typeof src.sjGoodsHighlight === 'object') {
      out.sjGoodsHighlight = src.sjGoodsHighlight as Record<string, boolean>
    }
    if (Array.isArray(src.sjGoodsOrder)) {
      out.sjGoodsOrder = src.sjGoodsOrder.filter((key): key is string => typeof key === 'string')
    }
    return out
  }

  /**
     * 读自己的偏好。没有记录就建一条，并把历史遗留的 users.preferences **迁过来后清空** ——
     * 那个字段正是把 cookie 撑爆的元凶，不清掉的话登录态还是会被丢。
     */
  async function loadPreferences (): Promise<void> {
    const uid = user.value?.id
    if (!uid) {
      return
    }
    try {
      const rec = await pb
        .collection(PREF_COLLECTION)
      // 泛型里带上 id：只写 Record<string, unknown> 的话 rec.id 是 unknown，
      // 赋给 preferencesRecordId（string）会报 TS2322
        .getFirstListItem<{ id: string } & Record<string, unknown>>(`user = "${uid}"`)
      preferencesRecordId = rec.id
      preferences.value = pickPreferences(rec)
    } catch {
      // 没有记录（404），或集合还没建（还没跑 migration）——都按「首次」处理
      const legacy = (user.value?.preferences ?? {}) as Record<string, unknown>
      try {
        const created = await pb.collection(PREF_COLLECTION).create<{ id: string } & Record<string, unknown>>({
          user: uid,
          ...pickPreferences(legacy),
        })
        preferencesRecordId = created.id
        preferences.value = pickPreferences(created)
      } catch (error) {
        console.warn('[user] 创建偏好记录失败（集合可能还没建，先只放内存）:', error)
      }
      if (Object.keys(legacy).length > 0) {
        try {
          await pb.collection('users').update(uid, { preferences: {} })
          syncFromPb()
        } catch (error) {
          console.warn('[user] 清空遗留的 users.preferences 失败（不影响使用）:', error)
        }
      }
    }
    preferencesLoaded.value = true
  }

  /** 写回偏好。patch 与已有偏好浅合并，避免以后新增偏好类型时互相覆盖。 */
  async function savePreferences (patch: UserPreferences): Promise<void> {
    const uid = user.value?.id
    if (!uid) {
      console.warn('[user] 未登录，偏好仅在当前页面生效')
      return
    }
    const next: UserPreferences = { ...preferences.value, ...patch }
    // 本地先乐观更新：调用方的 watch 会立刻看到结果，不用等往返
    preferences.value = next
    try {
      if (!preferencesRecordId) {
        await loadPreferences()
      }
      if (preferencesRecordId) {
        await pb.collection(PREF_COLLECTION).update(preferencesRecordId, next)
      } else {
        const created = await pb
          .collection(PREF_COLLECTION)
          .create<{ id: string } & Record<string, unknown>>({ user: uid, ...next })
        preferencesRecordId = created.id
      }
    } catch (error) {
      console.error('[user] 保存偏好失败:', error)
      /*
       * 必须抛出去：调用方（GoodsInfo / setDatas）本来就写了 `.catch` 在等它，
       * 吞掉错误等于那些 catch 全是死代码 —— 而这一类的失败恰恰最难发现：
       * user_preferences 里没建 goods* 字段时，PB 会**静默忽略**未知字段，
       * 请求返回 200、库里一个字没写，界面上"设置改了、刷新又回去"，
       * 前后端都不报错（这次就是这么踩的）。
       */
      throw error
    }
  }

  /**
     * 更新账号字段（目前「基本设置」里只有邮箱可编辑）。
     * PB 对 auth 集合改 email 可能要求重新验证，失败时把错误抛给调用方展示。
     */
  async function updateProfile (patch: { email?: string }) {
    const id = user.value?.id
    if (!id) {
      throw new Error('未登录，无法修改账号信息')
    }
    const rec = await pb.collection('users').update(id, patch)
    // 改的是登录者本人：写回 authStore，保证刷新后读到的仍是最新值
    if (pb.authStore.record?.id === id) {
      pb.authStore.save(pb.authStore.token, rec)
    }
    syncFromPb()
  }

  return {
    user,
    token,
    isLoggedIn,
    member,
    effectiveMember,
    realRole,
    appRole,
    effectiveDepartment,
    effectiveDepartmentPath,
    displayName,
    avatar,
    preferences,
    preferencesLoaded,
    loadPreferences,
    syncFromPb,
    init,
    refreshFromServer,
    login,
    logout,
    savePreferences,
    updateProfile,
  }
})
