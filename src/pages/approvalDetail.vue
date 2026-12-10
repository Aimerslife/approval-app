<template>
  <div class="ig-page">
    <v-container fluid>
      <!-- 兜底：路由将重定向到审批页，旧书签仍可能进来；明确告知已弃用，别让人按这里的假流程操作 -->
      <v-alert
        border="start"
        class="mb-4"
        prominent
        type="warning"
        variant="tonal"
      >
        <span class="text-[15px] font-bold">该页面已弃用，请到审批页办理</span>
      </v-alert>

      <div class="ig-header ig-header--dense">
        <div class="ig-eyebrow">审批中心</div>
        <div class="ig-title ig-title--sm">审批单详情</div>
      </div>

      <v-sheet class="ad-panel" rounded="lg">
        <div class="ig-header ig-header--dense">审批单号</div>
        <v-divider class="my-3" />

        <v-data-table
          class="text-body-small"
          density="compact"
          :headers="headers"
          hide-default-footer
          hover
          item-value="name"
          :items="chians"
          :loading="loading"
        >
          <template #item="{ item }">
            <tr class="text-no-wrap">
              <td>{{ item.name }}</td>
              <td>{{ item.approver }}</td>

              <td>
                <v-chip
                  :color="item.result === 1 ? 'success' : item.result === 2 ? 'warning' : 'error'"
                  size="small"
                  variant="flat"
                >
                  {{ item.result === 1 ? '通过' : item.result === 2 ? '退回' : '待审批' }}
                </v-chip>
              </td>

              <td>{{ item.opinion }}</td>

              <td>
                <span class="text-grey">{{ formatDate(item.cost) }}</span>
              </td>

              <td class="text-start">
                <v-btn
                  class="pe-2 mr-3"
                  color="primary"
                  disabled
                  size="small"
                  variant="tonal"
                >
                  <span class="">通过</span>

                  <v-dialog activator="parent" max-width="500">
                    <template #default="{ isActive }">
                      <v-card rounded="lg">
                        <v-card-text>
                          <div class="mb-2">审批意见</div>

                          <v-textarea :counter="300" persistent-counter rows="2" variant="outlined" />

                          <div class="d-flex align-center ga-2">
                            <input ref="fileInput" class="d-none" type="file" @change="onFileSelected">

                            <v-btn
                              class="text-none pa-0"
                              color="primary"
                              prepend-icon="mdi-link-variant"
                              size="small"
                              variant="text"
                              @click="fileInput?.click()"
                            >
                              上传附件
                            </v-btn>

                            <span
                              v-if="fileName"
                              class="text-caption text-grey text-truncate text-[13px] text-decoration-underline"
                            >
                              {{ fileName }}
                              <v-btn
                                class="ml-2"
                                icon
                                size="20px"
                                variant="text"
                                @click="fileName = ''"
                              >
                                <v-icon class="text-grey" size="15px">mdi-close</v-icon>
                              </v-btn>
                            </span>
                          </div>
                        </v-card-text>

                        <v-divider />

                        <v-card-actions class="my-2 d-flex justify-end">
                          <v-btn class="text-none" rounded="xl" text="取消" @click="isActive.value = false" />

                          <v-btn
                            class="text-none"
                            color="primary"
                            disabled
                            rounded="xl"
                            text="提交"
                            variant="flat"
                            @click="isActive.value = false"
                          />
                        </v-card-actions>
                      </v-card>
                    </template>
                  </v-dialog>
                </v-btn>

                <v-btn color="error" disabled size="small" variant="text">驳回</v-btn>
              </td>
            </tr>
          </template>
        </v-data-table>
      </v-sheet>

      <v-dialog v-model="dialog" width="auto">
        <v-card min-width="400" prepend-icon="mdi-delete" text="确认删除当前模板" title="删除审批模板">
          <template #actions>
            <v-btn class="ms-auto" text="确认" @click="dialog = false" />
            <v-btn text="取消" @click="dialog = false" />
          </template>
        </v-card>
      </v-dialog>
    </v-container>
  </div>
</template>

<script lang="ts" setup>
  import { formatDate } from '@/utils/utils'

  const dialog = ref(false)
  const fileInput = ref<HTMLInputElement>()
  const fileName = ref('')

  /** 审批链取数中（挂到 v-data-table 的 `:loading` 上：表格自带上进度条 + 遮罩） */
  const loading = ref(true)

  // function calculateTime(time){
  //     const now=new Date()
  //     const diff=now.getTime()-time.getTime()
  //     return diff
  // }

  function onFileSelected (event: Event) {
    const input = event.target as HTMLInputElement
    fileName.value = input.files?.[0]?.name ?? ''
  // TODO: 上传附件
  }

  interface ApprovalDetailItem {
    name: string
    approver: string
    result: number // 0 待审批 1 通过 2 退回
    opinion: string
    cost: string
  }

  const chians = ref<ApprovalDetailItem[]>([])

  /** mock 数据（种子固定）：当前同步生成，接真实接口时只换 loadData 里这一处 */
  const MOCK_CHAIN: ApprovalDetailItem[] = [
    {
      name: '部门经理审批',
      approver: '张伟',
      result: 1,
      opinion: '同意，预算合理',
      cost: '2026-08-01 09:30',
    },
    {
      name: '财务复核',
      approver: '李娜',
      result: 1,
      opinion: '金额无误，准予报销',
      cost: '2026-08-01 14:12',
    },
    {
      name: '总经理审批',
      approver: '王强',
      result: 2,
      opinion: '请补充差旅明细',
      cost: '2026-08-02 10:05',
    },
    {
      name: '分管副总审批',
      approver: '赵敏',
      result: 0,
      opinion: '等待材料补充',
      cost: '2026-08-03 16:40',
    },
    {
      name: '归档',
      approver: '系统',
      result: 0,
      opinion: '',
      cost: '',
    },
  ]

  async function loadData () {
    loading.value = true
    try {
      // mock 是同步数据，套一层微任务让 loading 至少走一帧（进度条可见）；
      // 接真实接口时把下一行换成 await xxxApi 即可，finally 兜底不变。
      await Promise.resolve()
      chians.value = MOCK_CHAIN
    } finally {
      // 失败也要落回 false，不能让进度条永远转着
      loading.value = false
    }
  }

  const headers = [
    { title: '节点名称', key: 'name' },
    { title: '审批人', key: 'approver' },
    { title: '审批结果', key: 'result' },
    { title: '审批意见', key: 'opinion' },
    { title: '审批时长', key: 'cost' },
    { title: '操作', key: 'action' },
  ] as const

  function goEdit () {
  // TODO: 跳转到编辑页
  }

  onMounted(loadData)
</script>

<style lang="scss" scoped>
/* ig 面板：surface 底 + 细边 + ig 圆角（原为虚线边框 v-sheet） */
.ad-panel {
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  padding: 16px;
}
</style>
