<template>
  <v-container class="ig-page page-bg px-30 pb-6" fluid>
    <!-- 页头：PageHeader 统一三段式（与角色设置/提醒设置同款），新增入口收进 #actions -->
    <PageHeader
      class="my-3"
      description="沉淀审批口径与操作说明；点卡片「详情」查看全文"
      icon="mdi-file-document-outline"
      title="说明文档"
    >
      <template #actions>
        <v-btn
          color="primary"
          prepend-icon="mdi-plus"
          size="small"
          variant="flat"
          @click="goAdd"
        >新增文档</v-btn>
      </template>
    </PageHeader>

    <div class="d-flex align-center gap-2 flex-wrap mt-2">
      <!-- 读取中：顶部细进度条（表格类页面的 :loading 同一口径，卡片列表没有 loading prop） -->
      <v-progress-linear v-if="loading" class="mb-2" color="primary" indeterminate />

      <v-card
        v-for="item in data"
        :key="item.id"
        class="card-border p-1"
        height="150"
        variant="flat"
        width="300"
      >
        <v-card-title class="text-[13px] d-flex align-center gap-2">
          <div class="card-border p-1 rounded-2">
            <v-icon color="primary" size="25">mdi-podium-silver</v-icon>
          </div>

          <div class="d-flex flex-col gap-0.5">
            <span>{{ item.title }}</span>
            <span class="text-[11px] ig-faint">{{ formatDate(item.created) }}</span>
          </div>

          <v-spacer />
          <v-icon>mdi-dots-vertical</v-icon>
        </v-card-title>

        <v-card-text class="h-10">
          <!-- 摘要最多两行，超出省略号（与任务/数据页产品名称列同一套 line-clamp 口径） -->
          <div class="text-[12px] ig-faint subscribe-2">{{ item.subscribe }}</div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="d-flex justify-between">
          <!-- 详情：带上这一篇的 id 跳 /logic，那边按 query.id 读它（见 pages/logic.vue） -->
          <v-btn size="small" text="详情" @click="goDetail(item)" />

          <!-- 删除：先弹确认（删掉不可恢复），确认后走 utils/collection 的 deleteDocument -->
          <v-btn color="error" icon="mdi-trash-can" size="small" @click="askDelete(item)" />
        </v-card-actions>
      </v-card>

      <!-- 空态：统一用 v-empty-state（与分析页同款），读取中/失败/真空 三种口径分开 -->
      <v-empty-state
        v-if="data.length === 0"
        class="mt-6"
        :headline="fetchError ? '加载失败' : loading ? '正在读取' : '还没有文档'"
        icon="mdi-file-document-outline"
        :text="fetchError || (loading ? '正在读文档…' : '点右上「新增文档」写下第一篇说明')"
      >
        <template v-if="fetchError" #actions>
          <v-btn
            color="primary"
            prepend-icon="mdi-refresh"
            size="small"
            variant="tonal"
            @click="getDates"
          >点击重试</v-btn>
        </template>
      </v-empty-state>
    </div>

    <!-- 删除确认：库里删掉就没了，所以不提供"误点即删"；结构与角色设置确认弹窗同款 -->
    <v-dialog v-model="confirmDelete" max-width="460">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center ga-2 px-6 py-4">
          <v-avatar color="error" size="28" variant="tonal">
            <v-icon size="16">mdi-delete-outline</v-icon>
          </v-avatar>

          <span class="text-[15px] font-semibold">删除这篇文档？</span>
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-5 text-[13px]">
          确定删除「<b>{{ pending?.title || '(未命名文档)' }}</b>」吗？删除后不能恢复。
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="confirmDelete = false">取消</v-btn>
          <v-btn color="error" :loading="deleting" variant="flat" @click="runDelete">删除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script setup lang="ts">
  import PageHeader from '@/components/PageHeader.vue'
  import { useAppStore } from '@/stores/app'
  import { deleteDocument, type DocumentModel, getDocument } from '@/utils/collection'
  import { errorMessage } from '@/utils/errorMessage'
  import { formatDate } from '@/utils/utils'

  const router = useRouter()
  const appStore = useAppStore()
  const data = ref<DocumentModel[]>([])
  const loading = ref(false)
  /** 读取失败原因（非空时空态显示「加载失败，点击重试」，不再误报"还没有文档"） */
  const fetchError = ref('')
  const deleting = ref(false)
  /** 待删除的那一篇（确认弹窗里显示标题，也保证"删的就是点的那篇"） */
  const pending = ref<DocumentModel | null>(null)
  const confirmDelete = ref(false)

  async function getDates () {
    loading.value = true
    fetchError.value = ''
    try {
      data.value = (await getDocument()) ?? []
    } catch (error) {
      fetchError.value = errorMessage(error, '加载失败，请稍后重试')
    } finally {
      loading.value = false
    }
  }

  function goAdd () {
    router.push('/editRule')
  }
  onMounted(() => {
    void getDates()
  })

  /**
   * 详情：把这一篇的 id 带过去。
   *
   * 以前是 `router.push('/logic')`（不带 id），而 /logic 读的是列表第一条 ——
   * 于是"点哪一篇都打开同一篇"，标题对不上内容。
   */
  function goDetail (item: DocumentModel) {
    router.push({
      path: '/logic',
      query: {
        id: item.id,
      },
    })
  }

  /** 删除第一步：先把要删的那篇记下来、弹确认 */
  function askDelete (item: DocumentModel) {
    pending.value = item
    confirmDelete.value = true
  }

  /**
   * 删除第二步：真删 + 刷新列表。
   *
   * `deleteDocument` 返回 `{ code, message }`（与 deleteApproval 同一口径）：
   * 失败时**不能**当成删成功 —— 提示失败原因并保留列表，否则用户只会看到"删了还在"。
   */
  async function runDelete () {
    const item = pending.value
    if (!item) {
      return
    }
    deleting.value = true
    try {
      const res = await deleteDocument(item.id)
      if (res.code !== 0) {
        appStore.notify(res.message, 'error')
        return
      }
      confirmDelete.value = false
      pending.value = null
      appStore.notify('文档已删除', 'success')
      await getDates()
    } finally {
      deleting.value = false
    }
  }
</script>

<style lang="scss" scoped>
.ig-faint {
  color: var(--ig-text-faint);
}

/* —— 摘要：最多两行省略（超出部分裁掉并显示 …，与任务/数据页产品名称列同一套写法） —— */
.subscribe-2 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  white-space: normal;
  word-break: break-all;
  min-width: 0;
}
</style>
