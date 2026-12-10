<template>
  <div class="ig-page edit-rule-page">
    <v-container class="p-8" fluid>
      <div class="d-flex align-center gap-1 mb-3 justify-between">
        <BackNode :title="id ? '修改文档' : '新增文档'" />

        <div class="d-flex align-center ga-2">
          <!--
          暗色开关。翻的是**全局**主题（theme.global.name），与 App.vue 顶栏那个按钮
          是同一份状态、同一份 localStorage 'app-theme' —— 所以编辑器、预览、整页一起切，
          也不会出现"顶栏亮着、编辑器黑着"的错位。
        -->
          <v-btn size="small" variant="tonal" @click="toggleTheme">
            <v-icon size="16" start>{{ isDark ? 'mdi-weather-night' : 'mdi-white-balance-sunny' }}</v-icon>
            {{ isDark ? '暗色' : '亮色' }}
          </v-btn>

          <v-btn color="primary" size="small" variant="flat" @click="openPublish">发布</v-btn>
        </div>
      </div>

      <!--
      md-editor-v3（v7）—— 取代原来的 @kangc/v-md-editor。

      不传 toolbars = 用它的 allToolbar，也就是**完整工具栏**：
        bold / underline / italic / strikeThrough / title / sub / sup / quote /
        unorderedList / orderedList / task / codeRow / code / link / image / table /
        mermaid / katex / revoke / next / save / prettier / pageFullscreen / fullscreen /
        preview / previewOnly / htmlPreview / catalog
      只把 github 剔掉 —— 那是跳到编辑器自己仓库的外链，内部系统里没有意义。
      （prettier / echarts 两个按钮单独关掉，本仓库没装这两个依赖，留着点了会抛错。）

      几个关键 prop：
        · theme        'light' | 'dark'（**不是** 'default'，见 lib/types 里的 Themes）
        · previewTheme 'github'，跟原来那套 v-md-editor 的观感保持一致
        · codeTheme    亮色用 github、暗色用 atom（后者本身就是深色底）
        · style        高度沿用旧版的 87vh

      回调是 **prop 不是 emit**（包里的声明是 `editorProps.onSave`），
      所以写 `:on-save` 而不是 `@on-save`。
    -->
      <v-sheet class="z-1000">
        <MdEditor
          v-model="content"
          :code-theme="isDark ? 'atom' : 'github'"
          :footers="editorFooters"
          :language="'zh-CN'"
          :no-echarts="true"
          :no-prettier="true"
          :on-save="onSave"
          :on-upload-img="onUploadImg"
          :preview-theme="'github'"
          :show-code-row-number="true"
          :style="{ height: editorHeight }"
          :theme="isDark ? 'dark' : 'light'"
          :toolbars-exclude="['github']"
        />
      </v-sheet>

      <!--
      发布弹窗：标题 + 简略信息（对应库里的 title / subscribe）。
      这两项就是文档列表卡片上显示的东西（见 pages/knowledge.vue），所以发布时一起收齐 ——
      否则列表里会出现"没名字的卡片"。两项都必填。
    -->
      <v-dialog v-model="publishOpen" max-width="460">
        <v-card>
          <v-card-title class="text-[15px]">发布文档</v-card-title>

          <v-card-text>
            <div class="text-[12px] text-medium-emphasis mb-3">
              这两项会显示在文档列表的卡片上；确认后这篇文档才会出现在列表里。
              <span v-if="contentDirty" class="text-error font-weight-medium">
                正文有未保存改动，确认发布的是最近一次保存的正文；当前编辑内容不会生效。
              </span>

              <span v-else>正文以最近一次保存为准。</span>
            </div>

            <v-text-field
              v-model="publishForm.title"
              density="compact"
              hide-details="auto"
              label="标题"
              :rules="[requiredRule]"
              variant="outlined"
            />

            <v-text-field
              v-model="publishForm.subscribe"
              class="mt-3"
              density="compact"
              hide-details="auto"
              label="简略信息"
              :rules="[requiredRule]"
              variant="outlined"
            />
          </v-card-text>

          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="publishOpen = false">取消</v-btn>

            <v-btn
              v-if="contentDirty"
              color="warning"
              :loading="loading || publishing"
              variant="tonal"
              @click="saveAndPublish"
            >保存并发布</v-btn>

            <v-btn color="primary" :loading="publishing" variant="flat" @click="confirmPublish">确认发布</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!-- 正文有未保存改动时的发布确认：明确「发布的是旧正文」，并给一步到位的保存并发布 -->
      <v-dialog v-model="publishDirtyOpen" max-width="460">
        <v-card>
          <v-card-title class="text-[15px]">正文尚未保存</v-card-title>

          <v-card-text class="text-[13px]">
            当前编辑的正文与最近一次保存的内容不一致。此时发布只会发布<b>最近一次保存的正文</b>，本次改动不会生效。
            可点「保存并发布」先保存当前正文再发；标题与简略信息若为空，会在下一步弹窗里补齐。
          </v-card-text>

          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="publishDirtyOpen = false">取消</v-btn>
            <v-btn color="warning" variant="text" @click="publishOldContent">仍要发布旧正文</v-btn>
            <v-btn color="primary" :loading="loading || publishing" variant="flat" @click="saveAndPublish">保存并发布</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </v-container>
  </div>
</template>
<script setup lang="ts">
  import { config, type Footers, MdEditor } from 'md-editor-v3'
  import { useTheme } from 'vuetify'
  import BackNode from '@/components/BackNode.vue'
  import { useAppStore } from '@/stores/app'
  import { createDocument, type DocumentModel, getDocumentByOne, publishDocument, saveDocument } from '@/utils/collection'
  import { devLog } from '@/utils/devLog'
  import hljs from '@/utils/mdHljs'
  import 'md-editor-v3/lib/style.css'

  const appStore = useAppStore()

  /*
   * highlight.js 配成本地实例（setup 期同步执行，先于任何代码块渲染）——
   * md-editor-v3 默认从 jsdelivr CDN 拉 hljs，内网部署会高亮失效（见 utils/mdHljs.ts）。
   */
  config({ editorExtensions: { highlight: { instance: hljs } } })

  const route = useRoute()
  const router = useRouter()
  const data = ref<DocumentModel>({} as DocumentModel)
  const loading = ref(false)
  const content = ref('')
  /** 最近一次成功保存的正文：与编辑器内容比对，用来判断发布的是不是当前编辑的版本 */
  const savedContent = ref('')
  const contentDirty = computed(() => content.value !== savedContent.value)
  const id = ref('')
  const publishing = ref(false)

  /* ============================ 主题（明 / 暗） ============================ */

  const theme = useTheme()
  /** 当前是否暗色。编辑器 / 预览 / 代码高亮三处都跟着它走 */
  const isDark = computed(() => theme.global.name.value === 'dark')

  /**
   * 切换明暗。与 App.vue 顶栏那个按钮**完全同源**：翻全局主题 + 记进 localStorage，
   * 刷新后仍生效（App.vue 启动时读的就是这个键）。
   */
  function toggleTheme () {
    const next = isDark.value ? 'light' : 'dark'
    theme.global.name.value = next
    localStorage.setItem('app-theme', next)
  }

  /* ============================ 编辑器配置 ============================ */

  /** 编辑器高度：沿用旧版 v-md-editor 的 87vh，与顶部按钮行、页面留白大致齐平 */
  const editorHeight = '87vh'

  /**
   * 底部状态栏：字数统计 / 分隔符 / 「跟随滚动」开关。
   * 这三个就是 md-editor-v3 的默认组合（见类型里的 Footers），显式写出来是为了将来好改。
   */
  // 组件 prop 要的是可变的 `Footers[]`，所以这里标注类型而不是 `as const`（只读元组赋不过去）
  const editorFooters: Footers[] = ['markdownTotal', '=', 'scrollSwitch']

  /**
   * 图片上传。
   *
   * ⚠️ 现在**没有后端可传**：`document` 集合只有 title / content / subscribe 这几列，
   * 没有 file 字段（见 pocketbase/pb_migrations/*document*）。所以这里把文件读成 dataURL
   * 直接插进正文 —— 「上传图片」这条链是通的，代价是 base64 会一起存进 content。
   *
   * 以后要真上传：给 document 集合加一个 file 字段，把下面换成 pb 的 FormData 上传，
   * 再 `callback([pb.files.getURL(record, filename)])` 即可。回调签名是
   * `(files: File[], callback: (urls: string[] | {url,alt,title}[]) => void) => void`。
   */
  function onUploadImg (files: File[], callback: (urls: string[]) => void) {
    Promise.all(files.map(file => new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.addEventListener('load', () => resolve(String(reader.result ?? '')))
      reader.addEventListener('error', () => reject(reader.error))
      reader.readAsDataURL(file)
    }))).then(callback).catch(() => appStore.notify('图片读取失败，请重试', 'error'))
  }

  /**
   * 保存正文（编辑器里 Ctrl+S，或工具栏的保存按钮）。
   *
   * id 用 `targetIdOf()` 而不是 `data.value.id`：读单条失败时 `data` 还是 `{}`，
   * 那一刻只有地址栏的 id 可用 —— 用 `data.value.id` 等于拿空 id 去写，必然失败。
   *
   * 结果按 `code` 分岔：`saveDocument` 失败时**不能**再弹「已保存!」（那是静默失败），
   * 否则用户以为存住了，回头一看内容没了。
   */
  async function onSave (text: string) {
    const targetId = targetIdOf()
    loading.value = true
    appStore.notify('保存中', 'info')
    try {
      if (!targetId) {
        // 新增流程：列表页「新增」进来时还没有记录，首次保存直接落库创建
        const created = await createDocument(text)
        if (!created) {
          appStore.notify('创建文档失败，请重试', 'error')
          return
        }
        data.value = created
        savedContent.value = text
        // 新 id 回写地址栏：之后 Ctrl+S 走更新、刷新页面也能续编同一篇
        router.replace({ query: { ...route.query, id: created.id } })
        appStore.notify('已创建文档草稿（发布并填标题后才会出现在列表）', 'success')
        return
      }
      const res = await saveDocument(text, targetId, data.value.published)
      if (res.code !== 0) {
        appStore.notify(res.message, 'error')
        return
      }
      appStore.notify('已保存!', 'success')
      savedContent.value = text
    } finally {
      loading.value = false
    }
  }
  async function getDates (id: string) {
    const dates = await getDocumentByOne(id)
    if (dates) {
      data.value = dates
      content.value = data.value.content
      // 加载即干净基准：之后编辑器的改动才计入 dirty
      savedContent.value = content.value
    }
    devLog(dates)
  }

  /*
   * 这里原来有个 `@fullscreen-change` 回调，用来把 isEditorFullscreen 置位、
   * 好让 App.vue 把顶栏和侧边栏 v-show 掉。换成 md-editor-v3 后不需要了：
   * 它的全屏是 `position: fixed; inset: 0; z-index: 10000`（见 lib/style.css 的
   * .md-editor-fullscreen），已经压住顶栏(1000)、侧边栏(1004) 与菜单浮层(2400+)，
   * 不需要再靠隐藏布局给它腾地方。
   */

  /** 发布弹窗：标题 + 简略信息（库里是 title / subscribe，也正是列表卡片显示的两项） */
  const publishOpen = ref(false)
  const publishDirtyOpen = ref(false)
  const publishForm = ref({ title: '', subscribe: '' })

  /** 两个输入都必填（"要求输入标题和简略信息"）：空 / 纯空白都算没填 */
  const requiredRule = (v: unknown) => String(v ?? '').trim() !== '' || '请填写'

  /** 当前要发布的那篇的 id（地址栏带的 id，与加载正文时同一份来源） */
  function targetIdOf (): string {
    return data.value.id || String(route.query.id ?? '').trim()
  }

  /**
   * 打开发布弹窗。
   *
   * 预填库里已有的 title / subscribe：改一下简介再发一次是很常见的操作，
   * 每次都让人重打一遍纯属折腾。
   * 没有 id（新增的文档还没落库）就没得发布 —— 现在没有 create 接口，提示先去保存。
   */
  function openPublish () {
    if (!targetIdOf()) {
      appStore.notify('这篇文档还没有保存过（没有可发布的记录）：先在编辑器里按 Ctrl+S 保存', 'warning')
      return
    }
    // 正文有改动时先拦一道：避免用户以为发布的就是刚编辑的内容
    if (contentDirty.value) {
      publishDirtyOpen.value = true
      return
    }
    publishForm.value = {
      title: String(data.value.title ?? '').trim(),
      subscribe: String(data.value.subscribe ?? '').trim(),
    }
    publishOpen.value = true
  }

  /** 明知有改动仍只发布旧正文：发布弹窗里会再次提示「以已保存内容为准」 */
  function publishOldContent () {
    publishDirtyOpen.value = false
    publishForm.value = {
      title: String(data.value.title ?? '').trim(),
      subscribe: String(data.value.subscribe ?? '').trim(),
    }
    publishOpen.value = true
  }

  /** 一步操作：先按当前正文落库，再走发布；标题/简略信息不齐时补齐后再确认 */
  async function saveAndPublish () {
    await onSave(content.value)
    // onSave 失败时已自行提示，dirty 仍为 true，不再往下走
    if (contentDirty.value) return
    publishDirtyOpen.value = false
    // 保留用户在弹窗里已填过的内容，只补空的
    publishForm.value.title = publishForm.value.title || String(data.value.title ?? '').trim()
    publishForm.value.subscribe = publishForm.value.subscribe || String(data.value.subscribe ?? '').trim()
    if (!publishForm.value.title || !publishForm.value.subscribe) {
      publishOpen.value = true
      appStore.notify('正文已保存，请补齐标题与简略信息后确认发布', 'warning')
      return
    }
    await confirmPublish()
  }

  /**
   * 确认发布：写 **title + subscribe + published = 1**。
   *
   * 三项一起写：列表卡片显示的就是这两项，只置标记不写它们，列表里会出现"没名字的卡片"。
   * 成功后同步本地那份 —— ① 卡片文案立刻对上；② Ctrl+S 时 `onSave` 会把 `data.published`
   * 一起写回去，不同步就会把刚发布的标记又改回未发布。
   */
  async function confirmPublish () {
    const targetId = targetIdOf()
    if (!targetId) {
      publishOpen.value = false
      appStore.notify('这篇文档还没有保存过（没有可发布的记录）：先在编辑器里按 Ctrl+S 保存', 'warning')
      return
    }
    const title = publishForm.value.title.trim()
    const subscribe = publishForm.value.subscribe.trim()
    if (!title || !subscribe) {
      appStore.notify('请填写标题与简略信息', 'warning')
      return
    }
    publishing.value = true
    try {
      const res = await publishDocument(targetId, { title, subscribe })
      if (res.code !== 0) {
        appStore.notify(res.message, 'error')
        return
      }
      data.value.title = title
      data.value.subscribe = subscribe
      // 口径是 status（1 = 已发布）；published 只是保持同步的旧字段
      data.value.status = 1
      data.value.published = true
      publishOpen.value = false
      appStore.notify('已发布（正文以最近一次保存为准）', 'success')
    } finally {
      publishing.value = false
    }
  }

  onMounted(async () => {
    id.value = route.query.id as string
    if (id.value) {
      await getDates(id.value)
    }
  })
</script>
