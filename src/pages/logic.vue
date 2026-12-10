<template>
  <div class="ig-page logic-page">
    <div
      class="sticky top-[30px] z-1000 p-5 h-[50px] d-flex justify-between w-full align-center gap-2 logic-topbar"
      :class="{ 'tabs-scrolled': scrolled }"
    >
      <div>
        <v-icon-btn size="20" @click="$router.back()">
          <v-icon size="20">mdi-chevron-left</v-icon>
        </v-icon-btn>

        <span class="text-[12px] logic-dim ml-1">最后更新：{{ formatDate(data.updated) }}</span>
      </div>

      <div>
        <v-icon-btn variant="text" @click="goEdit">
          <v-icon class="logic-dim">mdi-file-edit-outline</v-icon>
        </v-icon-btn>
      </div>
    </div>

    <v-container>
      <MdPreview
        v-if="data.id"
        class="logic-md"
        :model-value="data.content"
        preview-theme="github"
      />

      <div v-else class="m-2 text-[12px] logic-faint">
        {{ unpublished
          ? '这篇文档还没有发布：发布后才会在前端显示（编辑页仍可打开继续改）'
          : '没有找到这篇文档（可能已被删除，或者链接里的 id 不对）' }}
      </div>
    </v-container>
  </div>
</template>
<script setup lang="ts">
  import { type DocumentModel, getDocument, getDocumentByOne } from '@/utils/collection'
  // md 预览改 md-editor-v3（取代全局 v-md-editor）：异步组件按需加载，见 utils/mdPreview.ts
  import { createMdPreview } from '@/utils/mdPreview'
  import { formatDate } from '@/utils/utils'

  const MdPreview = createMdPreview()
  const scrolled = ref(false)
  function onScroll () {
    // 向上滚动（scrollTop > 0）时显示阴影
    scrolled.value = (window.scrollY || document.documentElement.scrollTop) > 4
  }
  const data = ref<DocumentModel>({} as DocumentModel)
  const router = useRouter()
  const route = useRoute()

  function goEdit () {
    router.push({
      path: '/editRule',
      query: {
        id: data.value.id,
      },
    })
  }

  /** 打开的是一篇**还没发布**的文档（直接拿 id 访问）：按"0 状态不在前端显示"的口径只给提示 */
  const unpublished = ref(false)

  async function getDates () {
    const id = String(route.query.id ?? '').trim()
    const one = id ? await getDocumentByOne(id) : undefined
    const first = id ? undefined : (await getDocument())[0]
    /*
     * 未发布 = `status !== 1`（口径与列表页的 `status = 1` 完全一致 ——
     * 不然会出现"列表里没有、直接开链接却看得到"这种半公开的怪状态）。
     */
    unpublished.value = !!one && Number(one.status ?? 0) !== 1
    data.value = (unpublished.value ? undefined : one) ?? first ?? ({} as DocumentModel)
    if (id && !one) {
      console.warn('[logic] 没有找到 id 对应的文档:', id)
    }
  }

  // 换 id 就重新读（同一个页面组件内跳转不会重新挂载）
  watch(() => route.query.id, () => {
    void getDates()
  })

  onMounted(() => {
    getDates()
    window.addEventListener('scroll', onScroll, { passive: true })
  })
  onUnmounted(() => window.removeEventListener('scroll', onScroll))
</script>

<style lang="scss" scoped>
/*
 * 正文留白。
 *
 * md-editor-v3 的**预览态**（MdPreview 自带 `.md-editor-previewOnly`）在
 * lib/preview.css 里把 `.md-editor-preview` 的内边距清零
 * （`.md-editor-previewOnly .md-editor-preview { padding: 0 }`）——
 * 它默认使用方会自己摆进带内边距的容器，所以组件本身不留白。
 * 换掉 v-md-editor 之后正文就整段贴着白色面板的边缘，读起来很挤；这里补回来：
 * 横向随视口收放（16~48px），顶部少量、底部多留一截（滚到底不顶格）。
 */
.logic-md :deep(.md-editor-preview) {
  padding: 8px clamp(16px, 4vw, 48px) 72px;
}

/* ig 吸顶横条：surface 半透明 + 模糊，滚后出细底线（原为实底 + 阴影） */
.logic-topbar {
  background: color-mix(in srgb, var(--ig-surface) 88%, transparent);
  backdrop-filter: blur(8px);
}

.tabs-scrolled {
  box-shadow: var(--ig-shadow);
  border-bottom: 1px solid var(--ig-line);
}

.logic-dim {
  color: var(--ig-text-dim);
}

.logic-faint {
  color: var(--ig-text-faint);
}
</style>
