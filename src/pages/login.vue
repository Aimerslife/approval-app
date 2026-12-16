<template>
  <!--
    登录页铺满整个视口，四周不留白。

    · 根节点用 position: fixed 是**故意的**：v-main 有 --v-layout-* 的 padding、
      v-container 自带 16px padding，只要中间还有一层 padding，四边就会露出白底、
      背景图也到不了边。fixed 相对**视口**定位，绕开所有祖先的 padding 与 margin
      （与其它页 screen-full 的思路一致）。
    · 背景图自己铺满整页，右侧登录面板是一块**不透明面板**压在它上面 ——
      即使某一侧尺寸算偏了，露出来的也是图，不会是白底。
  -->
  <div class="login-page">
    <v-img
      class="login-page__bg"
      cover
      gradient="to top right, rgba(100,115,201,.33), rgba(25,32,72,.7)"
      :src="background"
    />

    <div class="login-visual">
      <div class="word-badge absolute bottom-10 left-15">
        <v-rating
          active-color="#B6284E"
          empty-icon="mdi-heart-outline"
          full-icon="mdi-heart"
          half-icon="mdi-heart-half-full"
          :length="5"
          :model-value="4"
          readonly
          :size="40"
        />

        <v-sheet class="word-card" color="primary" rounded="10">
          <div class="d-flex align-center gap-2">
            <v-avatar :image="title" size="35" />
            <div class="word-card__title">今日鸡汤</div>
          </div>

          <div class="word-card__text p-2">{{ word }}</div>
        </v-sheet>
      </div>
    </div>

    <v-sheet class="login-panel d-flex flex-col gap-2 p-20 justify-center">
      <v-img max-height="50px" :src="logo" />

      <div class="d-flex flex-col gap-3 mb-10">
        <strong class="text-[20px]">欢迎回来</strong>
        <span class="text-[14px] login-dim">登录你的账号后开启流程</span>
      </div>

      <!-- 唯一登录方式：飞书扫码授权（整块主按钮，loading 期间禁用防重复点击） -->
      <v-btn
        class="mt-2"
        color="primary"
        :disabled="loading"
        :loading="loading"
        size="large"
        variant="tonal"
        @click="loginWithLarks"
      >
        <v-avatar class="mr-2" :image="feishu" size="20" />
        使用飞书登录
      </v-btn>
    </v-sheet>
  </div>

  <LarkAuthDialog :auth-url="authUrl" :open="authDialog" @close="authDialog = false" />
</template>

<script lang="ts" setup>
  import { getWord } from '@/api/api'
  import background from '@/assets/background.jpg'
  import feishu from '@/assets/feishu.png'
  import logo from '@/assets/logo.png'
  import title from '@/assets/title.png'
  import LarkAuthDialog from '@/components/LarkAuthDialog.vue'
  import pb from '@/pocketbase.ts'
  import { useAppStore } from '@/stores/app'
  import { useUserStore } from '@/stores/user'
  import { errorMessage } from '@/utils/errorMessage'
  import { loginWithLarkEmbedded } from '@/utils/oauth'
  import { entryPath, normalizeRole, safeRedirectPath } from '@/utils/permissions'

  const userStore = useUserStore()
  const appStore = useAppStore()
  const word = ref('可能又是愉快的一天')
  const loading = ref(false)
  const router = useRouter()
  const route = useRoute()
  /** 应用内嵌授权：要嵌的飞书授权地址（由 SDK 的 urlCallback 回调给出；关掉对话框就清掉） */
  const authUrl = ref<string | null>(null)
  const authDialog = ref(false)

  /**
   * 飞书登录（授权页嵌在应用内，成功后按 redirect / 角色入口跳转）。
   *
   * 为什么不用 PB 默认的方式：`authWithOAuth2` 默认走 `window.open` 弹一个独立窗口 ✗。
   * 这里用它的 `urlCallback` 把"打开方式"换成对话框里的 iframe ——
   * 取 code、换登录态仍由 SDK 负责（它靠 realtime 把 code 收回来，见 utils/oauth.ts 的注释）。
   *
   * 对话框只负责显示授权页：PB 回调后会把 iframe 307 到同源地址，那一刻对话框会把 iframe
   * 藏掉，所以**不会**把 PB 的界面或我们自己的站点显示在框里。
   *
   * 落点：先读 `?redirect=`（只接受站内路径，防开放重定向），没有就用角色入口
   * （管理员 /home、一般员工 /mine，见 utils/permissions.ts）。
   */
  async function loginWithLarks () {
    loading.value = true
    try {
      await loginWithLarkEmbedded(url => {
        authUrl.value = url
        authDialog.value = true
      })
      // 走到这里说明 SDK 已换到登录态：刷新 Pinia，企业 / 部门字段立刻可用
      await userStore.init()
      // 登录成功后同步审批人覆盖值（角色设置「更换」→ 动态审批人取人）；
      // 失败静默降级到文件默认值（未登录时 401 读不到，登录后这一把才真正拉得到）
      void import('@/utils/peopleOverrides').then(m => m.hydrateApproverOverrides())

      // 深链优先（如飞书卡片里的 /approvalPage?order_no=…）；非法值一律回落到角色入口
      const target = safeRedirectPath(route.query.redirect)
        || entryPath(normalizeRole(pb.authStore.record?.role))
      await router.push(target)
      // 跳转后就地返回：finally 只清 UI 状态，不再碰导航
      return
    } catch (error) {
      console.error('飞书登录失败:', error)
      appStore.notify(errorMessage(error, '飞书登录失败，请重试'), 'error')
    } finally {
      loading.value = false
      // 无论成败都关掉对话框：成功时已经在跳转了，失败时让用户看到提示再重来
      authDialog.value = false
      authUrl.value = null
    }
  }
  onMounted(async () => {
    try {
      const res = await getWord()
      /*
       * `?? word.value` 不能省：
       *   · 类型上：`res?.data?.hitokoto` 是 `string | undefined`，而 word 是 Ref<string>
       *     —— 直接赋值会报 TS2322（不能把 undefined 赋给 string）；
       *   · 行为上：一言接口失败 / 字段缺失时保留默认文案，否则卡片会变成空白。
       */
      word.value = res?.data?.hitokoto ?? word.value
    } catch (error) {
      // 接口异常不能让 onMounted 里出现未捕获的 promise rejection（那会打断页面后续初始化）
      console.error('[login] 获取一言失败，沿用默认文案:', error)
    }
  })
</script>

<style scoped>
/*
 * 铺满视口的根容器。
 * 用 fixed 而不是 height: 100vh 的理由：
 *   ① 100vh 只是"内容高度"，页面被祖先 padding 顶下去时会整体溢出、底部露白；
 *   ② fixed 绕开 v-main 的 --v-layout-* padding 与 v-container 自带的 16px padding，
 *      四边一定贴到视口边缘（不需要再去猜是哪一层留下的白边）。
 */
.login-page {
  position: fixed;
  inset: 0;
  display: flex;
  overflow: hidden;
}

/* 整页背景图：铺满视口。右侧登录面板不透明，会盖住自己那一块 */
.login-page__bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

/* 左半区：透明，只承载"今日鸡汤"角标 */
.login-visual {
  position: relative;
  /* 背景图是绝对定位的，同层里绝对定位元素会盖住普通块 —— 抬一层角标才看得见 */
  z-index: 1;
  flex: 1 1 auto;
  min-width: 0;
}

/* 右半区：不透明的登录面板，压在背景图之上 */
.login-panel {
  position: relative;
  z-index: 1;
  flex: 0 0 33.3333%;
  min-width: 380px;
  height: 100%;
  overflow-y: auto;
}

/* 窄屏：图退成背景，登录面板占满整屏（8/4 分栏在手机上没法用） */
@media (width <= 960px) {
  .login-visual {
    display: none;
  }

  .login-panel {
    flex: 1 1 auto;
    min-width: 0;
    padding: 24px;
  }
}

.word-badge {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  /* 整块不超出视口；宽屏下也不至于铺得太长 */
  max-width: min(88vw, 560px);
}

.word-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: fit-content;
  max-width: 100%;
  padding: 10px 14px;
  color: #fff;
}

.word-card__title {
  font-size: 13px;
  font-weight: 600;
}

.word-card__text {
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.95;
  /* 长文案在 max-width 处自然换行（不要 nowrap，否则会冲出容器） */
  white-space: normal;
  overflow-wrap: anywhere;
}

/* 次要文字走 ig 令牌（原为硬编码 #8B8B8B，暗色下过暗） */
.login-dim {
  color: var(--ig-text-dim);
}
</style>
