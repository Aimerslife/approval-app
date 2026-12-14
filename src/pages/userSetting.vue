<template>
  <v-container class="ig-page page-bg px-30 pb-6" fluid>
    <div class="mx-auto" style="max-width: 920px">
      <!-- 页头：PageHeader 统一三段式（与角色设置/提醒设置同款），右侧 chip 走 #actions -->
      <PageHeader
        class="mb-4"
        description="查看账号信息，管理字段列显隐"
        icon="mdi-account-cog-outline"
        title="设置"
      >
        <template #actions>
          <v-chip color="primary" label size="small" variant="tonal">账号信息</v-chip>
        </template>
      </PageHeader>

      <!-- 基本设置 -->
      <div class="ig-header ig-header--dense mb-3">基本设置</div>

      <v-sheet class="overflow-hidden mb-4 card-border p-4">
        <template v-for="(item, i) in basicListItems" :key="item.key">
          <div class="setting-row">
            <div class="setting-row-label">
              <v-icon class="mr-1" :icon="item.icon" size="15" />
              {{ item.title }}
            </div>

            <div class="setting-row-value">
              <template v-if="item.key === 'avatar_url'">
                <!-- 走 UserAvatar：URL 统一经 store 的 resolveAvatar 兜底，
                     图加载失败时退回姓名首字（原来这里直接读 user.avatar_url，会绕过兜底） -->
                <UserAvatar :size="42" />
              </template>
              <!-- 部门行把完整路径挂到 title 上，鼠标悬浮可见（如「总公司 / 财务部 / 财务BP组」） -->
              <span v-else :title="item.key === 'department' ? userStore.user?.department_path : undefined">{{
                fieldText(item.key) }}</span>
            </div>

            <v-spacer />

            <v-icon-btn
              v-if="item.editable"
              color="primary"
              icon="mdi-pencil-outline"
              size="small"
              title="编辑"
              variant="text"
              @click="handleEdit(item.key)"
            />

            <v-icon
              v-else
              class="mr-1"
              icon="mdi-lock-outline"
              size="15"
              title="该字段不可编辑"
            />
          </div>

          <!-- 纯下划线：1px + 压低不透明度，比 v-divider 默认的 medium-emphasis(0.6)
               淡得多，避免整块卡片被一道道灰线切开 -->
          <v-divider
            v-if="i !== basicListItems.length - 1"
            :key="`d-${item.key}`"
            class="row-underline"
            thickness="1px"
          />
        </template>
      </v-sheet>

      <!-- 字段设置：区块标题带计数 chips（与角色设置各区块工具栏同一写法） -->
      <div class="d-flex align-center flex-wrap ga-2 justify-space-between mb-2">
        <div class="ig-header ig-header--dense">字段设置</div>

        <div class="d-flex align-center ga-2">
          <v-chip color="success" label size="small" variant="tonal">
            显示 {{ headers.filter(h => h.visualable).length }}
          </v-chip>

          <v-chip label size="small" variant="tonal">共 {{ headers.length }} 项</v-chip>
        </div>
      </div>

      <p class="text-[12.5px] text-medium-emphasis mb-3 mt-1">
        控制「呆滞库存数据」中字段列的展示，关闭后数据列表将隐藏对应列。
      </p>

      <!-- 自动保存失败时的可见提示与重试入口（状态由 persistPreferences 回写） -->
      <v-alert
        v-if="prefSaveState === 'error'"
        class="mb-4"
        density="compact"
        type="error"
        variant="tonal"
      >
        {{ prefSaveError || '字段显隐保存失败，请重试' }}
        <template #append>
          <v-btn color="error" size="small" variant="text" @click="persistPreferences">重试</v-btn>
        </template>
      </v-alert>

      <v-sheet class="overflow-hidden mb-4 card-border p-4">
        <div class="d-flex align-center justify-space-between px-5 py-3">
          <div>
            <v-icon class="mr-2" color="primary" icon="mdi-table-eye" size="16" />
            <span class="text-[13px] font-semibold">字段显隐开关</span>
          </div>

          <!-- 开关变更后自动落库；这里只展示状态，不再放空操作的「保存」按钮 -->
          <span class="text-[12px] text-medium-emphasis">
            开关变更后自动保存
            <template v-if="prefSaveState === 'saving'">（保存中…）</template>
            <template v-else-if="prefSaveState === 'saved'">（已保存）</template>
            <template v-else-if="prefSaveState === 'error'">（保存失败）</template>
          </span>
        </div>

        <v-divider />

        <div class="field-grid pa-4">
          <div v-for="item in headers" :key="item.key" class="field-pill">
            <span class="field-title" :title="item.title">{{ item.title }}</span>

            <v-switch
              class="field-switch"
              color="primary"
              density="compact"
              false-icon="mdi-close"
              hide-details
              :model-value="item.visualable"
              true-icon="mdi-check"
              @update:model-value="handleVisual(item.key)"
            />
          </div>
        </div>
      </v-sheet>

      <!-- 程序信息：与「基本设置」同一套 setting-row 行式布局；版本号取 package.json -->
      <div class="ig-header ig-header--dense mb-2">程序信息</div>

      <v-sheet class="overflow-hidden mb-8 card-border p-4">
        <template v-for="(item, i) in appListItems" :key="item.key">
          <div class="setting-row">
            <div class="setting-row-label">
              <v-icon class="mr-1" :icon="item.icon" size="15" />
              {{ item.title }}
            </div>

            <div class="setting-row-value">{{ appInfoText(item.key) }}</div>

            <v-spacer />
          </div>

          <v-divider
            v-if="i !== appListItems.length - 1"
            :key="`d-${item.key}`"
            class="row-underline"
            thickness="1px"
          />
        </template>
      </v-sheet>
    </div>

    <!-- 编辑账号字段：basicListItems 里目前只有邮箱可编辑 -->
    <v-dialog v-model="editDialog" max-width="420">
      <v-card>
        <v-card-title class="text-[16px]">修改邮箱</v-card-title>

        <v-card-text>
          <v-text-field
            v-model="editEmail"
            autofocus
            density="compact"
            hide-details="auto"
            label="邮箱"
            type="email"
            variant="outlined"
            @keyup.enter="confirmEdit"
          />

          <v-alert
            v-if="editError"
            class="mt-3"
            density="compact"
            type="error"
            variant="tonal"
          >
            {{ editError }}
          </v-alert>
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="editDialog = false">取消</v-btn>
          <v-btn color="primary" :loading="editSaving" variant="flat" @click="confirmEdit">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>
<script lang="ts" setup>
  import type { UserInfo } from '@/stores/user'
  import PageHeader from '@/components/PageHeader.vue'
  import UserAvatar from '@/components/UserAvatar.vue'
  import { useUserStore } from '@/stores/user'
  import { errorDetail, errorMessage } from '@/utils/errorMessage'
  import { normalizeRole, ROLE_LABELS } from '@/utils/permissions'
  import { DEFAULT_VISUALABLE, PRODUCT_FIELDS } from '@/utils/productFields'
  // 版本号唯一来源：构建时会内联为常量字符串（不把整个 package.json 打进 bundle）
  import { version as appVersion } from '../../package.json'

  const userStore = useUserStore()

  /**
   * 安全读取用户字段的展示文本。
   * UserInfo 是具名接口、没有索引签名，模板里直接 user[key]（key: string）会触发
   * TS 报错；同时把「用户表里不存在的占位字段」统一兜底，避免永远空白却无人察觉。
   */
  function fieldText (key: string): string {
    const u = userStore.user
    if (!u) return ''
    if (!(key in u)) return '未设置' // 用户表确实没这个字段时的占位（如历史数据缺 company_name）
    // 角色库里存的是 superAdmin / approval / normal 原始档位，这里翻成中文名展示；
    // 口径与路由守卫、菜单共用 utils/permissions.ts —— 未知值按最低档 normal（fail-closed），
    // 不能因为数据脏就显示成一个人类看不懂的原始串。
    if (key === 'role') return ROLE_LABELS[normalizeRole(u.role)]
    const v = u[key as keyof UserInfo]
    return v == null || v === '' ? '未填写' : String(v)
  }
  const basicListItems = [
    {
      title: '企业',
      key: 'company_name',
      icon: 'mdi-domain',
      editable: false,
    },
    {
      title: '姓名',
      key: 'name',
      icon: 'mdi-account-outline',
      editable: false,
    },
    {
      title: '头像',
      key: 'avatar_url',
      icon: 'mdi-image-outline',
      editable: false,
    },
    {
      title: '邮箱',
      key: 'email',
      icon: 'mdi-email-outline',
      editable: true,
    },
    {
      title: '部门',
      key: 'department',
      icon: 'mdi-sitemap-outline',
      editable: false,
    },
    {
      title: '角色',
      key: 'role',
      icon: 'mdi-shield-account-outline',
      editable: false,
    },
  ]

  const appListItems = [
    {
      title: '版本号',
      key: 'version',
      icon: 'mdi-tag-outline',
    },
    {
      title: '问题反馈',
      key: 'contact',
      icon: 'mdi-comment-question-outline',
    },
  ]

  /** 程序信息行的展示值：版本号取 package.json；未配置的行给「—」占位 */
  function appInfoText (key: string): string {
    if (key === 'version') return appVersion || '—'
    if (key === 'contact') return '找管理员处理，或在群里 @开发'
    return '—'
  }

  // 字段清单统一取自 productFields.ts（BI 增 / 删字段只改那一处，三份副本已合并）
  const headers = ref(
    PRODUCT_FIELDS.map(f => ({ title: f.title, key: f.key, visualable: f.visualable })),
  )

  /** 用 PB 里的偏好覆盖默认值；数据异常（非布尔）时忽略，回落 productFields.ts 的默认值 */
  function applyPreferences () {
    const saved = userStore.preferences.columnVisibility
    if (!saved) return
    for (const item of headers.value) {
      const v = saved[item.key]
      if (typeof v === 'boolean') item.visualable = v
    }
  }
  /** 字段显隐自动保存的状态：由 persistPreferences 回写，失败时提供重试入口 */
  const prefSaveState = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const prefSaveError = ref('')

  // —— 账号字段编辑：basicListItems 里目前只有 email 标了 editable ——
  const editDialog = ref(false)
  const editEmail = ref('')
  const editSaving = ref(false)
  const editError = ref('')

  function handleEdit (key: string) {
    if (key !== 'email') return
    editEmail.value = userStore.user?.email ?? ''
    editError.value = ''
    editDialog.value = true
  }

  async function confirmEdit () {
    if (editSaving.value) return
    editSaving.value = true
    editError.value = ''
    try {
      await userStore.updateProfile({ email: editEmail.value.trim() })
      editDialog.value = false
    } catch (error) {
      console.error('[userSetting] 更新邮箱失败:', error)
      // PocketBase 的字段级校验详情在 err.response.data 里
      editError.value = errorDetail(error, '保存失败，请稍后重试')
    } finally {
      editSaving.value = false
    }
  }

  /** 只把「与默认值不同」的项写回 PB，避免存一份会过期的全量快照 */
  function persistPreferences () {
    const diff: Record<string, boolean> = {}
    for (const item of headers.value) {
      if (item.visualable !== DEFAULT_VISUALABLE[item.key]) diff[item.key] = item.visualable
    }
    // 只加状态回写：防抖与 diff 口径不变，仍由开关变更后自动落库（可手动重试）
    prefSaveState.value = 'saving'
    prefSaveError.value = ''
    return userStore.savePreferences({ columnVisibility: diff })
      .then(() => {
        prefSaveState.value = 'saved'
      })
      .catch(error => {
        console.error('[userSetting] 保存字段显隐失败:', error)
        prefSaveState.value = 'error'
        prefSaveError.value = errorDetail(error, '保存失败，请稍后重试')
      })
  }

  let saveTimer: ReturnType<typeof setTimeout> | undefined

  function handleVisual (key: string) {
    const item = headers.value.find(h => h.key === key)
    if (!item) return
    item.visualable = !item.visualable
    // 开关可能连点，防抖后再落库，避免每个开关都发一次请求
    clearTimeout(saveTimer)
    saveTimer = setTimeout(persistPreferences, 400)
  }
  // 登录态是异步恢复的（authStore 初始化 / 重新登录），偏好到位后再覆盖一次
  watch(() => userStore.preferences.columnVisibility, applyPreferences, { deep: true })
  onMounted(() => {
    applyPreferences()
  })
</script>
<style scoped lang="scss">
/* 基本设置行 */
.setting-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
}

.border-1px {
    height:1px;
    background: var(--ig-line);
    transform: scaleY(0.5);
    transform-origin:0 0;
    overflow: hidden;
}

/* 行间分隔：细下划线。v-divider 自带的 border-color 用 --v-medium-emphasis-opacity(0.6)，
   默认偏重，这里再压一档；ig-line 令牌深浅主题自动切换。 */
.row-underline {
  color: var(--ig-line);
}

.setting-row-label {
  width: 100px;
  flex: none;
  font-size: 13px;
  color: var(--ig-text-dim);
}

.setting-row-value {
  display: flex;
  align-items: center;
  min-width: 0;
  font-size: 13.5px;
  color: rgb(var(--v-theme-on-surface));
}

/* 字段显隐栅格 */
.field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(235px, 1fr));
  gap: 6px 10px;
}

.field-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px 4px 12px;
  border-radius: 8px;
  border: 1px solid var(--ig-line);
}

.field-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.field-switch {
  flex: none;
  transform: scale(0.82);
  transform-origin: right center;
}
</style>
