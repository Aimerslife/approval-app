<template>
  <div
    class="ig-page d-flex flex-column"
    :class="fullSceen ? 'screen-full' : 'h-[calc(100vh-32px)]'"
    @dblclick="onDblClick"
    @pointerdown="onPointerDown"
  >
    <!-- 设计系统页头（紧凑档）：渐变短线 + 眉标胶囊 + 主标题；右侧 = 数据元信息 + 页面级操作 -->
    <header class="ig-header ig-header--dense">
      <div class="ig-header-main">
        <div class="ig-hero-line" />
        <div class="d-flex align-center ga-3">
          <h1 class="ig-title ig-title--sm"><span class="ig-hl">数据</span></h1>
          <span class="ig-eyebrow"><span class="ig-pulse" />总体数据</span>
        </div> 
      </div>

      <div class="ig-meta-row d-flex align-center">
        <span class="ig-tag">读取 {{ fetchedAt || '—' }}</span>
        <!-- totalItems 是 PB 按当前筛选统计的总行数（**不是**当前页行数） -->
        <span class="ig-tag">共 {{ totalItems }} 行</span>

        <!-- 数据操作 = 页面级操作，与 icon 工具组一起收进页头（原统计行搬来） -->
        <v-btn
          color="primary"
          :disabled="loading"
          size="x-small"
          variant="flat"
          @click="exportToExcel"
        >导出</v-btn>

        <v-btn
          color="primary"
          :disabled="!canUpload || pendingRows.length === 0 || uploading"
          :loading="uploading"
          size="x-small"
          :title="canUpload ? '把选中的文件写入数据库，并删除库里多出来的旧行' : NO_UPLOAD_TIP"
          variant="flat"
          @click="uploadDatas"
        >上传到数据库</v-btn>

        <v-btn
          v-if="canSnapshot"
          color="primary"
          :disabled="snapshotting"
          prepend-icon="mdi-database-sync-outline"
          size="x-small"
          title="把库里的真实列写进 data 快照（只更新快照，不动列与唯一键）"
          variant="tonal"
          @click="openSnapshotDialog"
        >同步快照</v-btn>

        <v-btn
          v-if="canPurge"
          color="error"
          prepend-icon="mdi-database-remove-outline"
          size="x-small"
          variant="tonal"
          @click="openPurgeDialog"
        >清空 BI 数据</v-btn>

        <v-icon-btn
          color="var(--ig-text-dim)"
          icon="mdi-refresh"
          :loading="loading"
          size="small"
          title="从数据库重新读取（读的是 data 快照；直接在库里改了列请用「同步快照」）"
          variant="text"
          @click="reload(true)"
        />

        <v-icon-btn
          color="var(--ig-text-dim)"
          icon="mdi-cog-outline"
          size="small"
          title="列设置"
          variant="text"
          @click="settingsOpen = true"
        />

        <v-icon-btn
          color="var(--ig-text-dim)"
          :icon="fullSceen ? 'mdi-arrow-collapse-all' : 'mdi-arrow-expand-all'"
          size="small"
          :title="fullSceen ? '退出全屏' : '全屏'"
          variant="text"
          @click="setFullScreen"
        />
      </div>
    </header>

    <!-- 内容列：吃掉页头剩下的高度；筛选卡 / 提示行 / 表格从上往下排，表格吃剩余全部 -->
    <div class="sd-body d-flex flex-column ga-2 px-4 pb-3">
      <v-sheet class="filter-bar sd-filters p-3 d-flex flex-wrap align-center ga-3 justify-space-between" elevation="0">
        <div class="d-flex flex-wrap align-center ga-2">
          <v-text-field
            v-model="draft.search"
            class="filter-input"
            density="compact"
            flat
            hide-details
            label="搜索"
            prepend-inner-icon="mdi-magnify"
            single-line
            variant="solo-filled"
            @keyup.enter="applyFilters"
          />

          <v-select
            v-for="ctl in selectControls"
            :key="ctl.key"
            v-model="draft[ctl.key]"
            class="filter-select"
            clearable
            density="compact"
            flat
            hide-details
            :items="ctl.items"
            :label="ctl.label"
            :menu-props="{ contentClass: 'filter-menu' }"
            single-line
            variant="outlined"
          />

          <div class="d-flex align-center ga-2">
            <v-btn color="surface-variant" size="small" variant="flat" @click="resetFilters">
              <span>重置</span>
            </v-btn>

            <v-btn color="primary" size="small" variant="flat" @click="applyFilters">确认</v-btn>
          </div>
        </div>
        <!--
        右侧操作区默认收起：开启任务 / 上传附件都不是高频动作，常显会把这条筛选栏挤成两行，
        白吃掉一截表格高度。点这个箭头才在下面展开一行，再点一次收回。
      -->
        <div class="d-flex align-center flex-shrink-0">
          <v-btn
            :color="actionsOpen ? '#0052D9' : undefined"
            density="comfortable"
            :icon="actionsOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'"
            size="small"
            :title="actionsOpen ? '收起操作' : '更多操作（开启任务 / 上传附件）'"
            variant="text"
            @click="actionsOpen = !actionsOpen"
          />
        </div>

        <div v-if="actionsOpen" class="actions-row d-flex flex-wrap align-center  ga-2">
          <!-- 开启任务（勾选数据行 → 建审批单）：与数据页（pages/workStream）共用同一套逻辑与组件，
             判断与建单都在 composables/useTaskStarter 里 -->
          <TaskStartBar :starter="taskStarter" />

          <div class="d-flex align-center">
            <v-file-input
              ref="fileInputRef"
              v-model="attachment"
              accept=".xlsx,.xls,.csv"
              class="attachment-input"
              density="compact"
              :disabled="!canUpload"
              hide-input
              @update:model-value="onFileChange"
            >
              <template #prepend>
                <v-icon color="primary" size="14">mdi-paperclip</v-icon>
              </template>
            </v-file-input>

            <span
              v-if="attachment"
              class="text-app-body text-medium-emphasis text-decoration-underline text-truncate"
              :title="attachment.name"
            >
              {{ attachment.name }}
            </span>

            <div
              v-else
              class="text-app-body text-medium-emphasis"
              :class="canUpload ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'"
              :title="canUpload ? undefined : NO_UPLOAD_TIP"
              @click="openFilePicker"
            >上传附件
              <v-btn
                v-if="attachment"
                density="compact"
                icon="mdi-close"
                variant="plain"
                @click="attachment = null"
              >
                <v-icon icon="mdi-close" size="15" />
              </v-btn>
            </div>
          </div>
        </div>
      </v-sheet>

      <!--
        状态提示行：仅在「有筛选 / 没上传权限 / 有待上传文件 / 读取失败」时出现
        （读取时间与行数已升级进页头元信息，导出与数据操作按钮同上——这行只留真正需要用户注意到的事）。
      -->
      <div
        v-if="activeFilterCount || fetchError || hasFailureList || !canUpload || pendingRows.length > 0"
        class="sd-statline"
      >
        <span v-if="activeFilterCount" class="text-primary">已启用 {{ activeFilterCount }} 项筛选</span>

        <!-- 按钮为什么点不动要写出来：看不到原因只会以为页面坏了 -->
        <span v-if="!canUpload" class="text-medium-emphasis">{{ NO_UPLOAD_TIP }}</span>

        <!-- 待上传文件：先告诉用户入库后是多少行，避免上传完以为丢了数据 -->
        <span v-if="pendingRows.length > 0">待上传 {{ pendingRows.length }} 行</span>

        <span
          v-if="pendingRows.length > 0 && (dedupePreview.duplicated || dedupePreview.missingKey)"
          class="text-warning"
        >唯一键去重后 {{ dedupePreview.unique }} 行<template v-if="dedupePreview.duplicated">，{{ dedupePreview.duplicated }} 行重复</template><template v-if="dedupePreview.missingKey">，{{ dedupePreview.missingKey }} 行无 SKU 会被跳过</template></span>

        <span v-if="fetchError" class="text-error">{{ fetchError }}</span>

        <v-btn
          v-if="hasFailureList"
          color="primary"
          prepend-icon="mdi-download"
          size="x-small"
          variant="text"
          @click="downloadFailureList"
        >下载失败清单</v-btn>
      </div>

      <!-- 确认框：先把"要删多少、不动什么"摆出来，再要求手动输入才能执行 -->
      <v-dialog v-model="purgeDialog" max-width="620" persistent>
        <v-card>
          <v-card-title class="text-error">清空 BI 数据（bi_rows）</v-card-title>

          <v-card-text>
            <p class="text-app-head mb-2">
              将<strong>永久删除</strong> BI 数据表（<code>bi_rows</code>）的全部记录。
              它是 BI 同步进来的镜像，之后可以用「BI 同步」再拉回来；但同步之前的这段时间
              <strong>页面上的数据是空的</strong>，建议先用「导出」留一份备份。
            </p>

            <v-table v-if="purgeSummary" class="purge-table" density="compact">
              <thead>
                <tr>
                  <th>集合</th>
                  <th class="text-right">现有条数</th>
                </tr>
              </thead>

              <tbody>
                <tr v-for="c in purgeSummary.collections" :key="c.name">
                  <td>{{ c.name }}</td>
                  <td class="text-right">{{ c.count }}</td>
                </tr>
              </tbody>
            </v-table>

            <div v-else class="text-app-body text-medium-emphasis">正在统计…</div>

            <div v-if="purgeSummary" class="text-app-body mt-2">
              共 <strong>{{ purgeSummary.totalCount }}</strong> 条将被删除；
              <strong>不会动</strong>：{{ purgeSummary.kept.join('、') }}（账号留着才登得进来）
            </div>

            <v-text-field
              v-model="purgeConfirmText"
              class="mt-3"
              density="compact"
              :disabled="purging"
              hide-details
              label="输入「清空」以确认"
              variant="outlined"
            />
          </v-card-text>

          <v-card-actions>
            <v-spacer />
            <v-btn :disabled="purging" variant="text" @click="purgeDialog = false">取消</v-btn>

            <v-btn
              color="error"
              :disabled="purgeConfirmText !== '清空' || purging"
              :loading="purging"
              variant="flat"
              @click="doPurge"
            >确认清空</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <v-dialog v-model="snapshotDialog" max-width="620" persistent>
        <v-card>
          <v-card-title class="text-[15px]">同步快照（列 → data）</v-card-title>

          <v-card-text>
            <p class="text-app-head mb-2">
              把 <code>bi_rows</code> 的<strong>真实列</strong>写进表格读的 <code>data</code> 快照 ——
              <strong>只更新快照</strong>：列、审批单都不动；唯一键（<code>sync_key</code>）只有勾上最后那项才会写。
            </p>

            <p class="text-app-body mb-2 text-medium-emphasis">
              什么时候用它：你直接在库里改了列（筛选跟着变了、单元格值不变），用它把界面刷成列的值。
            </p>

            <div v-if="snapshotSummary" class="text-app-body">
              扫描 <strong>{{ snapshotSummary.scanned }}</strong> 行：
              将更新快照 <strong>{{ snapshotSummary.changed }}</strong>
              行，未变 {{ snapshotSummary.unchanged }} 行。
              <template v-if="snapshotSummary.rekey">
                <div class="mt-1">
                  <span>将重算唯一键 <strong>{{ snapshotSummary.keyChanged }}</strong> 行</span>

                  <span v-if="snapshotSummary.keyConflicts > 0" class="text-warning">
                    ，{{ snapshotSummary.keyConflicts }} 行因键冲突跳过（只同步快照）
                  </span>
                </div>

                <div v-for="(k, i) in snapshotSummary.keySamples.slice(0, 4)" :key="`k${i}`" class="text-app-xs">
                  {{ k.sku || k.id }}：{{ k.from }} → {{ k.to }}
                  <span v-if="k.reason" class="text-warning">（{{ k.reason }}，只同步快照不改键）</span>
                </div>
              </template>

              <div v-if="snapshotSummary.skippedBlanks > 0" class="mt-1 text-medium-emphasis">
                另有 <strong>{{ snapshotSummary.skippedBlanks }}</strong> 处「列里是 0 / 空」——
                <template v-if="snapshotSummary.includeBlanks">已勾选，<strong>会写下去</strong>（快照里对应的值会变成 0）。</template>
                <template v-else>默认<strong>跳过</strong>（那些列多半从没被写过，写下去会把金额刷成 0）。</template>
              </div>

              <template v-if="snapshotSummary.fieldChanges.length > 0">
                <div class="mt-2 text-medium-emphasis">改动最多的字段：</div>

                <div v-for="f in snapshotSummary.fieldChanges.slice(0, 6)" :key="f.key">
                  {{ f.key }}（{{ f.column }}）：{{ f.rows }} 行<template v-if="f.zeroed">，跳过 {{ f.zeroed }} 处
                    0/空</template>
                </div>
              </template>

              <template v-if="snapshotSummary.samples.length > 0">
                <div class="mt-2 text-medium-emphasis">例子：</div>

                <div v-for="(s, i) in snapshotSummary.samples.slice(0, 4)" :key="i" class="text-app-xs">
                  {{ s.sku || s.id }} · {{ s.key }}：{{ s.from }} → {{ s.to }}
                </div>
              </template>
            </div>

            <div v-else class="text-app-body text-medium-emphasis">正在统计差异…</div>

            <!--
              「列里是 0/空」默认跳过：那些列的 0 多半是"从没被写过"（金额类最常见），
              写下去等于把界面上的金额刷成 0。只有"我故意把某列改成 0"才需要勾上。
            -->
            <v-checkbox
              v-model="snapshotIncludeBlanks"
              class="mt-2"
              color="primary"
              density="compact"
              :disabled="snapshotting"
              hide-details
              @update:model-value="refreshSnapshotPreview"
            >
              <template #label>
                <span class="text-app-body">连「列为 0 / 空」的值也写进快照</span>
              </template>
            </v-checkbox>

            <v-checkbox
              v-model="snapshotRekey"
              class="mt-1"
              color="primary"
              density="compact"
              :disabled="snapshotting"
              hide-details
              @update:model-value="refreshSnapshotPreview"
            >
              <template #label>
                <span class="text-app-body">同时重算唯一键 sync_key（按当前列）</span>
              </template>
            </v-checkbox>
          </v-card-text>

          <v-card-actions>
            <v-spacer />
            <v-btn :disabled="snapshotting" variant="text" @click="snapshotDialog = false">取消</v-btn>

            <v-btn
              color="primary"
              :disabled="!canExecuteSnapshot || snapshotting"
              :loading="snapshotting"
              variant="flat"
              @click="doSnapshot"
            >执行同步</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!--
        取数中：表格上方一条细进度条。表格自己也有 loading（表体遮罩），
        但首屏"暂无数据"那几秒尤其需要这条，否则看不出是在读还是真没数据。
      -->
      <v-progress-linear v-if="loading" color="primary" height="2" indeterminate />

      <v-data-table-server
        v-model="selectedIds"
        v-model:items-per-page="itemsPerPage"
        v-model:page="page"
        class="sd-table text-app-body"
        density="compact"
        fixed-footer
        fixed-header
        :headers="tableHeaders"
        height="100%"
        hover
        :item-selectable="isRowSelectable"
        :items="rows"
        :items-length="totalItems"
        :items-per-page-options="[20, 50, 100, 200]"
        items-per-page-text="每页条数"
        :loading="loading"
        :no-data-text="noDataText"
        show-select
        striped="odd"
        @update:options="onTableOptions"
      >
        <!-- 取数中：骨架占位（Vuetify 4 的 loading 行与空态行互斥，loading 态走 #loading 插槽） -->
        <template #loading>
          <TableEmptyState skeleton />
        </template>
        <!-- 空态：读取失败可重试 / 筛选无结果可一键清空 / 纯空给提示，替代默认一行灰字 -->
        <template #no-data>
          <TableEmptyState
            :error="fetchError"
            :filter-count="activeFilterCount"
            hint="BI 数据为空，可重新拉取或等下一次同步"
            @clear-filters="resetFilters"
            @retry="loadPage(true)"
          />
        </template>
        <template #item.图片链接="{ value }">
          <!-- hover 在原图右侧浮出大图（右侧放不下自动翻到左边），空值仍显示 — -->
          <div class="d-flex justify-center">
            <HoverImage :src="value ? String(value) : null" />
          </div>
        </template>
        <!-- 产品名称最多两行，超出省略号；悬浮 v-tooltip 看全名，空值显示 — -->
        <template #item.产品名称="{ value }">
          <v-tooltip v-if="value" location="top" max-width="360" open-delay="200">
            <template #activator="{ props: tipProps }">
              <span v-bind="tipProps" class="prod-name-2">{{ value }}</span>
            </template>

            <span>{{ value }}</span>
          </v-tooltip>

          <span v-else>—</span>
        </template>
        <!-- 待评估列的值本身就是可读中文「待评估 / 无需评估」（归一化见 utils/productFields.ts 的 BI_VALUE_MAP），
           直接显示即可；「待评估」= 原来的「呆滞」，用红色标出来。 -->
        <template #item.是否属于待评估库存="{ value }">
          <v-chip v-if="value" :color="String(value) === '待评估' ? 'error' : '#00BCD4'" label size="x-small">
            <span>{{ value }}</span></v-chip>

          <span v-else>—</span>
        </template>

        <template #item.是否属于灯具="{ value }">
          <v-chip :color="value == '是' ? 'primary' : 'success'" size="x-small">
            <span>{{ value == '是' ? '灯具' : '非灯具' }}</span></v-chip>
        </template>

        <!--
        任务状态：一行数据只对应一张单 —— 有单的行显示状态，且勾选框是灰的（见 isRowSelectable）。
        「进行中」但实际办不下去（流程卡住 / 该环节没有审批人）时补警示图标，悬浮提示给出原因。
      -->
        <template #item.__task_status__="{ item }">
          <v-chip v-bind="taskChip(item.id)" class="text-app-xs" size="x-small">
            {{ taskOf(item.id).text }}
            <v-icon v-if="taskOf(item.id).alert" class="ml-1" size="12">mdi-alert-circle-outline</v-icon>
          </v-chip>
        </template>

        <!-- 测算：进入该产品的损失测算页（决策前模拟），按 PB 记录 id 传参 -->
        <template #item.__loss_calc__="{ item }">
          <v-btn
            class="text-app-xs"
            color="primary"
            prepend-icon="mdi-calculator-variant-outline"
            size="x-small"
            variant="tonal"
            @click="openLossCalc(item.id)"
          >测算</v-btn>
        </template>
      </v-data-table-server>
    </div><!-- /.sd-body -->

    <!-- 列设置：显示哪些字段 + 拖动调顺序。
         70 个字段所以列表要能滚；排序用原生 HTML5 拖拽（项目没装 sortablejs，不引新依赖）。 -->
    <v-dialog v-model="settingsOpen" max-width="520" scrollable>
      <v-card>
        <v-card-title class="d-flex align-center ga-3 text-[15px]">
          <span>列设置</span>

          <v-chip color="success" label size="x-small" variant="tonal">
            显示 {{ visibleFields.length }} / {{ orderedFields.length }}
          </v-chip>

          <v-spacer />
          <v-btn size="small" variant="text" @click="resetColumnSettings">恢复默认</v-btn>
        </v-card-title>

        <v-divider />

        <v-card-text class="pa-2">
          <div
            v-for="(item, index) in orderedFields"
            :key="item.key"
            class="col-item"
            :class="{ 'col-item--drag': dragIndex === index, 'col-item--over': overIndex === index }"
            draggable="true"
            @dragend="onDragEnd"
            @dragover.prevent="onDragOver(index)"
            @dragstart="onDragStart(index)"
            @drop.prevent="onDrop(index)"
          >
            <v-icon class="col-item__handle" icon="mdi-drag-vertical" size="16" />
            <span class="col-item__title" :title="item.title">{{ item.title }}</span>

            <v-switch
              class="col-item__switch"
              color="primary"
              density="compact"
              false-icon="mdi-close"
              hide-details
              :model-value="isVisible(item.key)"
              true-icon="mdi-check"
              @update:model-value="toggleVisible(item.key)"
            />
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-4">
          <span class="text-caption text-medium-emphasis text-app-head">拖动左侧手柄调整顺序，改动自动保存</span>
          <v-spacer />
          <v-btn color="primary" size="small" variant="flat" @click="settingsOpen = false">完成</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

  </div><!-- /.ig-page -->
</template>

<script lang="ts" setup>
  import { errorMessage } from '@/utils/errorMessage'
  import { useRouter } from 'vue-router'
  import {
    biColumnOf, type BiRowQuery, fetchAllBiRows, fetchBiFacets, fetchBiRows,
    purgeBiData, type PurgeSummary, type SnapshotSyncSummary, syncBiSnapshots, uploadBiRows,
  } from '@/api/api'
  import HoverImage from '@/components/HoverImage.vue'
  import TableEmptyState from '@/components/TableEmptyState.vue'
  import TaskStartBar from '@/components/task/TaskStartBar.vue'
  import { isEditorFullscreen } from '@/composables/useEditorFullscreen'
  // 「勾选数据行 → 开启任务」的全部逻辑（任务状态 / 闸门 / 模板解析 / 建单 / 执行记录）都在这里，
  // 与「数据页」（pages/workStream）共用同一份实现
  import { useTaskStarter } from '@/composables/useTaskStarter'
  import { useUserStore } from '@/stores/user'
  import { useAppStore } from '@/stores/app'
  // 与服务端**同一个**唯一键实现，用来预告「这份文件入库后是多少行」
  import { makeSyncKey } from '@/utils/biRowFields'
  // Excel 解析放在独立模块里（纯函数，能被 tsx 直接跑单测），页面只负责接线
  import { type ParsedExcelSheet, parseExcelSheet } from '@/utils/excelTable'
  import { canAct } from '@/utils/permissions'
  import { PRODUCT_FIELDS, type ProductField } from '@/utils/productFields'
  import { type ExportColumn, exportExcel, formatDatas } from '@/utils/utils'

  /** BI 组件 id */
  const COMPONENT_ID = '0c356d17-3c48-4c3b-b133-e6406a88c5fe'

  const page = ref(1)
  const itemsPerPage = ref(20)
  const fullSceen = ref(false)

  /* ---------- 表格数据：**全部来自 PocketBase**（服务端分页 / 排序 / 筛选） ---------- */

  /** 当前页的行。已是「中文 key 的视图对象」，并做过千分位格式化 */
  const rows = ref<Record<string, unknown>[]>([])
  /**
   * `id → 未格式化的原始行`。
   *
   * 表格行被 formatDatas 做过千分位格式化（数字 → "1,234"），而建单时要用**原始值**：
   * 分支条件按业务数据选路，`Number("1,234")` 是 NaN，所有数值条件都会判 false
   * （见 utils/approvalFlow 的 toFlowContext）。
   */
  const rawRows = ref<Record<string, Record<string, unknown>>>({})
  /** 满足当前筛选条件的总行数（PB 返回，分页器用它） */
  const totalItems = ref(0)
  /** 本次读取完成的时间 */
  const fetchedAt = ref('')
  /** 排序：PB 的 sort 串（'qty_total' 升序 / '-qty_total' 降序） */
  const sortBy = ref('')
  /**
   * 筛选下拉的选项：PB 列名 → 去重后的取值数组。
   * 由服务端一条 SQL 算好（见 api.ts 的 fetchBiFacets），不在浏览器里扫全量。
   */
  const facets = ref<Record<string, string[]>>({})
  /** 读取 / 解析过程中的提示 */
  const fetchError = ref('')

  const loading = ref(false)

  /* ---------- 待上传的文件：解析后先放着，**点按钮才写库** ---------- */

  /**
   * 已解析、等待上传的行。
   *
   * ⚠️ 表格**不显示**它 —— 表格永远显示 PB 里的数据（上面那个 rows）。
   * 只有点了「上传到数据库」才会把它写进 PB，并按唯一键删掉库里多出来的旧行。
   * 这样「看数据」和「改数据」互不干扰：翻页 / 筛选看到的一定是库里的现状。
   */
  const pendingRows = ref<Record<string, unknown>[]>([])
  const uploading = ref(false)
  const attachment = ref<File | null>(null)
  const fileInputRef = ref<{ click: () => void } | null>(null)

  /**
   * 解析 / 上传的失败明细。
   *
   * 以前界面只有一句红字（或「详见控制台」），未匹配列连表头行号都没有，
   * 用户没法把问题反馈给做表的人。这里直接拿 parseExcelSheet / uploadBiRows
   * 已经返回的数据生成清单：顶部给一句分类汇总，明细可下载成 CSV。
   * 不碰 Excel 解析核心逻辑。
   */
  interface FailureLine {
    category: '未匹配列' | '重复列' | '解析失败' | '上传失败'
    where: string
    target: string
    reason: string
  }
  const failureLines = ref<FailureLine[]>([])
  const hasFailureList = computed(() => failureLines.value.length > 0)

  function csvCell (value: unknown): string {
    return `"${String(value ?? '').replace(/"/g, '""')}"`
  }

  function downloadFailureList () {
    if (!hasFailureList.value) return
    const rows = [
      ['类别', '位置', '对象', '原因'],
      ...failureLines.value.map(l => [l.category, l.where, l.target, l.reason]),
    ]
    const csv = rows.map(r => r.map(v => csvCell(v)).join(',')).join('\r\n')
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `数据导入失败清单-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  /** 把 parseExcelSheet 的结果转成带表头行号的清单 + 一句分类汇总 */
  function reportParseProblems (res: ParsedExcelSheet) {
    const headerAt = `Excel 第 ${res.headerIndex + 1} 行（表头）`
    const lines: FailureLine[] = []

    if (res.columns.length === 0) {
      lines.push({ category: '解析失败', where: headerAt, target: `识别到 ${res.headerHits} 个已知列名`, reason: '表头没有任何一列匹配到字段' })
    } else if (res.rows.length === 0) {
      lines.push({ category: '解析失败', where: headerAt, target: '', reason: '表头下没有数据行' })
    }
    for (const name of res.unmatched) {
      lines.push({ category: '未匹配列', where: headerAt, target: name, reason: '列名未在字段清单中，整列数据不会入库' })
    }
    for (const name of res.duplicated) {
      lines.push({ category: '重复列', where: headerAt, target: name, reason: '同一页面字段已有前一列，后出现的列被忽略' })
    }
    if (res.skippedEmptyRows > 0) {
      lines.push({ category: '解析失败', where: '表头之后的数据行', target: '', reason: `${res.skippedEmptyRows} 行没有取到任何有效字段值，已跳过` })
    }

    failureLines.value = lines
    const count = (category: FailureLine['category']) => lines.filter(l => l.category === category).length
    const parts: string[] = []
    if (count('解析失败')) parts.push(`解析失败 ${count('解析失败')} 项`)
    if (count('未匹配列')) parts.push(`未匹配列 ${count('未匹配列')} 个`)
    if (count('重复列')) parts.push(`重复列 ${count('重复列')} 个`)
    fetchError.value = parts.length > 0 ? `${parts.join('、')}（表头第 ${res.headerIndex + 1} 行；明细见「下载失败清单」）` : ''
  }

  /** 上传结果里真正需要人工处理的三类：唯一键冲突 / 未入库列 / 写入失败 */
  function reportUploadProblems (res: {
    conflicts: { key: string, count: number }[]
    unmappedColumns: string[]
    failures: string[]
  }) {
    const lines: FailureLine[] = []
    for (const c of res.conflicts) {
      lines.push({ category: '上传失败', where: '唯一键', target: c.key, reason: `同键不同内容 ${c.count} 行，按先到者保留丢弃` })
    }
    for (const name of res.unmappedColumns) {
      lines.push({ category: '上传失败', where: '字段映射', target: name, reason: '映射表里找不到真列，数据只进 data 快照' })
    }
    for (const [i, detail] of res.failures.entries()) {
      lines.push({ category: '上传失败', where: `写入失败 ${i + 1}`, target: detail, reason: '写入 PocketBase 失败' })
    }
    failureLines.value = lines
  }

  /**
   * 筛选栏右侧「开启任务 / 上传附件」是否展开。
   *
   * 默认收起：这两块常显会把整条筛选栏撑成两行（筛选控件本身已经会换行），
   * 白白吃掉表格高度。收起后右侧只留一个「更多操作」图标，点开才在下面展开一行。
   * 不持久化 —— 每个进来的人应该看到干净的筛选栏。
   */
  const actionsOpen = ref(false)

  /**
   * 选中 Excel → **只解析**，不写库、也不切换表格数据。
   *
   * 解析结果放进 pendingRows，由「上传到数据库」按钮决定什么时候真正写进 PB。
   * 表格始终展示库里的现状 —— 否则「选中文件」这个动作看起来像已经改了数据。
   */
  async function onFileChange (value: File | File[]) {
    const file = Array.isArray(value) ? value[0] : value
    fetchError.value = ''
    failureLines.value = []
    pendingRows.value = []
    if (!file) return

    loading.value = true
    try {
      const res = parseExcelSheet(await file.arrayBuffer())
      pendingRows.value = res.rows
      reportParseProblems(res)
    } catch (error) {
      console.error('[setDatas] 解析 Excel 失败:', error)
      pendingRows.value = []
      failureLines.value = [{
        category: '解析失败',
        where: '文件解析',
        target: file.name,
        reason: errorMessage(error),
      }]
      fetchError.value = `解析失败：${errorMessage(error)}（明细见「下载失败清单」）`
    } finally {
      loading.value = false
    }
  }

  const dedupePreview = computed(() => {
    const seen = new Set<string>()
    let missingKey = 0
    for (const row of pendingRows.value) {
      const key = makeSyncKey(row)
      if (!key) {
        missingKey++
        continue
      }
      seen.add(key)
    }
    return {
      unique: seen.size,
      missingKey,
      duplicated: pendingRows.value.length - seen.size - missingKey,
    }
  })
  const CELL_PADDING = 44

  /** 各列的默认宽度（内容宽度 + 单元格内边距），也是「双击恢复默认」的依据 */
  const DEFAULT_WIDTHS: Record<string, number> = Object.fromEntries(
    PRODUCT_FIELDS.map(f => [f.key, f.width + CELL_PADDING]),
  )

  const RESIZE_ZONE = 8
  /** 列宽下限，防止拖到抓不回来 */
  const MIN_COL_WIDTH = 48

  const colLayout = ref<Array<{ field: string, width?: number }>>([])
  const colVisible = ref<Record<string, boolean>>({})

  const userStore = useUserStore()
  const appStore = useAppStore()

  /** 提示与按钮的 title 共用一份，免得"按钮说的"和"点了之后弹的"对不上 */
  const NO_UPLOAD_TIP = '仅管理员可上传数据'

  /**
   * 能不能上传 BI 数据 —— **操作级**权限，与"能不能进本页面"无关
   * （数据页三档都能进，但上传会按唯一键删旧行，是整库级写操作）。
   * 判定表在 utils/permissions.ts，不要在这里写死角色比较：那样下一条规则又会是另一种写法。
   */
  const canUpload = computed(() => canAct(userStore.appRole, 'bi:upload'))

  /* ==================== 快照同步（列 → data，仅超级管理员） ==================== */

  /**
   * 能不能同步快照 —— 同样走权限判定表（见 utils/permissions 的 ACTION_ROLES：
   * 未知动作 fail-closed）。界面藏起来只是礼貌，真正的拦截在服务端
   * （server/snapshotSync.ts 拿调用者 token 去问 PocketBase 的 role）。
   */
  const canSnapshot = computed(() => canAct(userStore.appRole, 'bi:snapshot'))

  const snapshotDialog = ref(false)
  const snapshotting = ref(false)
  /** dryRun 的统计结果（确认框里显示"将更新多少行 / 哪些字段 / 跳过多少处 0"） */
  const snapshotSummary = ref<SnapshotSyncSummary | null>(null)
  /**
   * 是否连「列里是 0/空」的值一起写。
   *
   * 默认**不写**：那些列的 0 多半是"从没被写过"（金额类的回款/毛利润实测 6 万多处），
   * 写下去等于把界面上的金额刷成 0。默认语义因此是一句话：
   * **只把列里确实有值、且与快照不同的字段同步过去**。只有"我故意把某列改成 0"时才勾。
   */
  const snapshotIncludeBlanks = ref(false)

  /**
   * 是否顺带**重算 `sync_key`**（唯一键 = `SKU|团队|仓位|是否属于待评估库存|店铺`）。
   *
   * 什么时候需要：直接在库里改了**参与键的那几列**（SKU / 团队 / 仓位 / 待评估 / 店铺）——
   * 行的键还停在旧值上，下次全量同步就认不出它（会"新建一条同键行 + 把这条当 orphan"）。
   *
   * 默认**不勾**：改键会改变下次同步的匹配结果；冲突（两行同一个新键）的行会被跳过并报出来。
   */
  const snapshotRekey = ref(false)

  /** 预演结果显示"确实有活可干"（快照有改动，或勾了重算且有键要换）才允许执行 */
  const canExecuteSnapshot = computed(() => {
    const s = snapshotSummary.value
    return !!s && (s.changed > 0 || s.keyChanged > 0)
  })

  /** 按当前开关重新跑一遍预演（勾选切换时用，让界面上的数字和实际会写的一致） */
  async function refreshSnapshotPreview () {
    try {
      snapshotSummary.value = await syncBiSnapshots({
        dryRun: true,
        includeBlanks: snapshotIncludeBlanks.value,
        rekey: snapshotRekey.value,
      })
    } catch (error) {
      appStore.notify(errorMessage(error), 'error')
    }
  }

  /**
   * 打开确认框：**先 dryRun** 把差异摆出来再让人确认。
   *
   * 为什么必须有这一步：快照同步是按列覆盖 data，一次可能动上千行；
   * 而库里金额类列与快照本来就不一致（实测 25%~70%，6 万多处），
   * 不先看一眼 skippedBlanks 就执行，可能把界面上的金额刷成 0。
   */
  async function openSnapshotDialog () {
    if (!canSnapshot.value) {
      appStore.notify('只有超级管理员可以同步快照', 'warning')
      return
    }
    snapshotSummary.value = null
    snapshotIncludeBlanks.value = false
    snapshotRekey.value = false
    snapshotDialog.value = true
    await refreshSnapshotPreview()
  }

  /** 执行：写库后重新取数 —— 表格的值来自 data，写完必须重取才看得见 */
  async function doSnapshot () {
    // 双保险：按钮已按权限/差异禁用，这里再拦一次（权限不能只靠"按钮点不到"保证）
    if (!canSnapshot.value) {
      appStore.notify('只有超级管理员可以同步快照', 'warning')
      return
    }
    snapshotting.value = true
    try {
      const res = await syncBiSnapshots({
        includeBlanks: snapshotIncludeBlanks.value,
        rekey: snapshotRekey.value,
      })
      snapshotDialog.value = false
      const parts = [`已写入 ${res.written} 行`]
      if (res.changed > 0) parts.push(`其中快照 ${res.changed} 行`)
      if (res.keyChanged > 0) parts.push(`重算唯一键 ${res.keyChanged} 行`)
      if (res.keyConflicts > 0) parts.push(`${res.keyConflicts} 行键冲突被跳过`)
      if (res.failed > 0) parts.push(`${res.failed} 行失败（明细见控制台）`)
      appStore.notify(parts.join('，'), res.failed > 0 ? 'error' : 'success')
      if (res.failures.length > 0) {
        console.warn('[setDatas] 快照同步失败明细:', res.failures)
      }
      // force：参数签名可能没变，必须绕过短路；下拉选项也跟着重取一遍（列没变，保持一致）
      await reload(true)
    } catch (error) {
      console.error('[setDatas] 同步快照失败:', error)
      appStore.notify(errorMessage(error), 'error')
    } finally {
      snapshotting.value = false
    }
  }

  /* ==================== 清空数据（仅超级管理员） ==================== */

  /**
   * 能不能清空数据 —— 同样走权限判定表，不在这里写死角色比较
   * （见 utils/permissions 的 ACTION_ROLES 说明：未知动作 fail-closed）。
   *
   * ⚠️ 这是**界面**权限：真正拦住人的是服务端 —— server/purgeData.ts 拿我们带过去的 token
   * 去问 PocketBase 这是谁、role 是不是 superAdmin；而且这些集合在 PB 里的 deleteRule 是空的
   * （只有 superuser 能删），前端哪怕绕过界面也删不掉。
   */
  const canPurge = computed(() => canAct(userStore.appRole, 'bi:purge'))

  const purgeDialog = ref(false)
  const purging = ref(false)
  /** 必须手动输入这个字才能点确认 —— 不可恢复的操作，不给"手滑连点两下就没了"的机会 */
  const purgeConfirmText = ref('')
  const purgeSummary = ref<PurgeSummary | null>(null)

  /** 打开确认框：先 dry-run 统计一次，把"将要删掉多少"摆出来再让人确认 */
  async function openPurgeDialog () {
    if (!canPurge.value) {
      appStore.notify('只有超级管理员可以清空数据', 'warning')
      return
    }
    purgeConfirmText.value = ''
    purgeSummary.value = null
    purgeDialog.value = true
    try {
      purgeSummary.value = await purgeBiData(true)
    } catch (error) {
      purgeDialog.value = false
      appStore.notify(errorMessage(error), 'error')
    }
  }

  async function doPurge () {
    // 双保险：按钮已经禁用/藏起来了，这里再拦一次（与 uploadDatas 同一套口径）
    if (!canPurge.value) {
      appStore.notify('只有超级管理员可以清空数据', 'warning')
      return
    }
    if (purgeConfirmText.value !== '清空') {
      return
    }
    purging.value = true
    try {
      const res = await purgeBiData(false)
      purgeDialog.value = false
      const touched = res.collections.filter(c => c.count > 0).length
      appStore.notify(`已清空 ${touched} 个集合，共删除 ${res.totalDeleted} 条记录`, 'success')
      // 清完把表格置空：否则页面上还列着已经不存在的行
      rows.value = []
      rawRows.value = {}
      totalItems.value = 0
    } catch (error) {
      console.error('[setDatas] 清空失败:', error)
      appStore.notify(errorMessage(error), 'error')
    } finally {
      purging.value = false
    }
  }

  /**
   * 打开文件选择器。
   * 无权限时**不静默 return**：点了没反应会让人以为页面坏了，所以补一条提示。
   */
  function openFilePicker () {
    if (!canUpload.value) {
      appStore.notify(NO_UPLOAD_TIP, 'warning')
      return
    }
    fileInputRef.value?.click()
  }

  /** 字段清单里该列的默认显隐 */
  function defaultVisible (key: string): boolean {
    return PRODUCT_FIELDS.find(f => f.key === key)?.visualable ?? true
  }

  /** 该列当前是否显示 */
  function isVisible (key: string): boolean {
    return colVisible.value[key] ?? defaultVisible(key)
  }

  /** 该列当前宽度：用户调过用调过的，否则用字段清单的默认值（内容宽 + 内边距） */
  function widthOf (key: string): number {
    const saved = colLayout.value.find(item => item.field === key)?.width
    return typeof saved === 'number' && saved >= MIN_COL_WIDTH ? saved : DEFAULT_WIDTHS[key]
  }
  /**
   * 导出用的列：与表格**同一份**口径 —— 当前顺序、当前显隐、当前标题与列宽。
   *
   * 不要直接把行对象丢给 xlsx：`json_to_sheet` 会拿**第一行对象的键顺序**当表头，
   * 那是 PB 记录的原始字段顺序（id / created / data / 中文列名…），
   * 与页面上看到的列顺序、显隐完全对不上（见 utils/exportExcel 的说明）。
   */
  function exportColumns (): ExportColumn[] {
    return visibleFields.value.map(f => ({ key: f.key, title: f.title, width: widthOf(f.key) }))
  }
  /**
   * 导出：按**当前生效的筛选条件**从 PB 取全量（不是只导当前那一页）。
   * 取回来的是中文 key 的行，与上传导入用的是同一套列名，可以来回倒。
   */
  async function exportToExcel () {
    loading.value = true
    try {
      const all = await fetchAllBiRows(currentQuery({ page: undefined, perPage: undefined }))
      await exportExcel(all.map(item => formatDatas(item)), '导出数据', exportColumns())
    } catch (error) {
      console.error('[setDatas] 导出失败:', error)
      appStore.notify(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      loading.value = false
    }
  }

  function ensureFullOrder (): Array<{ field: string, width?: number }> {
    const byKey = new Map(PRODUCT_FIELDS.map(f => [f.key, f]))
    const order: string[] = []
    for (const item of colLayout.value) {
      if (byKey.delete(item.field)) order.push(item.field)
    }
    order.push(...byKey.keys())
    const widthByKey = new Map(colLayout.value.map(i => [i.field, i.width]))
    return order.map(field => {
      const w = widthByKey.get(field)
      return typeof w === 'number' ? { field, width: w } : { field }
    })
  }

  /** 按当前顺序排好、含隐藏列的全部字段。面板用它，下标与 colLayout 一一对应 */
  const orderedFields = computed(() => {
    const byKey = new Map(PRODUCT_FIELDS.map(f => [f.key, f]))
    const out: ProductField[] = []
    for (const item of colLayout.value) {
      const f = byKey.get(item.field)
      // 过滤掉已经不在字段清单里的（BI 删了字段）
      if (f) {
        out.push(f)
        byKey.delete(item.field)
      }
    }
    // 剩下的 = BI 新增、偏好里还没有的，按默认顺序追加到末尾，保证老用户看得到新字段
    out.push(...byKey.values())
    return out
  })

  /** 表格实际渲染的字段 */
  const visibleFields = computed(() => orderedFields.value.filter(f => isVisible(f.key)))

  /** 字段清单的默认顺序，用于判定「顺序有没有被改过」以及补齐缺失字段 */
  const DEFAULT_ORDER = PRODUCT_FIELDS.map(f => f.key)

  function mergeWidths (
    order: Array<{ field: string, width?: number }>,
    widths: Record<string, number> | undefined,
  ): Array<{ field: string, width?: number }> {
    const byField = new Map(order.map(i => [i.field, i]))
    for (const f of PRODUCT_FIELDS) {
      if (byField.has(f.key)) continue
      const item: { field: string, width?: number } = { field: f.key }
      order.push(item)
      byField.set(f.key, item)
    }
    if (widths && typeof widths === 'object') {
      for (const [field, w] of Object.entries(widths)) {
        if (typeof w !== 'number' || w < MIN_COL_WIDTH) continue
        byField.get(field)!.width = w
      }
    }
    return order
  }

  /** 用 PB 偏好覆盖默认值；数据异常（非布尔 / 非数字 / 太小）时忽略，回落字段清单的默认值 */
  function applyLayoutPrefs () {
    const prefs = userStore.preferences

    const layout = Array.isArray(prefs?.columnLayout) ? prefs.columnLayout : []
    colLayout.value = mergeWidths(
      layout
        .filter(item => item && typeof item.field === 'string')
        .map(item =>
          typeof item.width === 'number' && item.width >= MIN_COL_WIDTH
            ? { field: item.field, width: item.width }
            : { field: item.field },
        ),
      prefs?.columnWidths,
    )

    const vis = prefs?.columnVisibility
    if (vis && typeof vis === 'object') {
      const next: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(vis)) {
        if (typeof value === 'boolean') next[key] = value
      }
      colVisible.value = next
    }
  }
  applyLayoutPrefs()
  // 登录态是异步恢复的（authStore 初始化 / 重新登录），偏好到位后再覆盖一次
  watch(() => userStore.preferences, applyLayoutPrefs, { deep: true })

  let layoutSaveTimer: ReturnType<typeof setTimeout> | undefined

  /** 把当前顺序 + 调过的列宽 + 显隐差异写回 PB */
  function persistLayout () {
    const full = ensureFullOrder()
    const order = full.map(i => i.field)

    // 列宽：稀疏存，只存与默认不同的
    const widths: Record<string, number> = {}
    for (const item of full) {
      if (typeof item.width === 'number' && item.width !== DEFAULT_WIDTHS[item.field]) {
        widths[item.field] = item.width
      }
    }

    const reordered
      = order.length !== DEFAULT_ORDER.length || order.some((k, i) => k !== DEFAULT_ORDER[i])

    const visibilityDiff: Record<string, boolean> = {}
    for (const f of PRODUCT_FIELDS) {
      const v = colVisible.value[f.key]
      if (typeof v === 'boolean' && v !== defaultVisible(f.key)) visibilityDiff[f.key] = v
    }

    userStore
      .savePreferences({
        columnWidths: widths,
        // ⚠️ 顺序**只有真的重排过才写**：全量 65 项约 1.9KB，
        // 会把 PB 的登录 cookie 撑过 4096 字节上限而被浏览器静默丢弃（详见 stores/user.ts）。
        // 没重排就写空数组，读取侧回落字段清单的默认顺序。
        columnLayout: reordered
          ? full.map(({ field, width }) => (typeof width === 'number' ? { field, width } : { field }))
          : [],
        columnVisibility: visibilityDiff,
      })
      .catch(error => {
        console.error('[setDatas] 保存列设置失败:', error)
      })
  }

  /** 拖拽调宽 / 连点开关都会高频触发，防抖后落库一次 */
  function scheduleLayoutSave () {
    clearTimeout(layoutSaveTimer)
    layoutSaveTimer = setTimeout(persistLayout, 400)
  }

  /** 改某一列的宽度（不动它的位置） */
  function setColumnWidth (key: string, width: number) {
    colLayout.value = ensureFullOrder().map(item =>
      item.field === key ? { field: key, width } : item,
    )
  }

  /** 去掉某列的宽度，回落默认 */
  function resetColumnWidth (key: string) {
    colLayout.value = ensureFullOrder().map(item =>
      item.field === key ? { field: key } : item,
    )
  }

  // ==================== 列设置面板 ====================

  const settingsOpen = ref(false)

  /** 面板里正在拖的项 / 拖到哪一项上面（只用于显示落点提示） */
  const dragIndex = ref(-1)
  const overIndex = ref(-1)

  function onDragStart (index: number) {
    dragIndex.value = index
  }

  function onDragOver (index: number) {
    overIndex.value = index
  }

  function onDragEnd () {
    dragIndex.value = -1
    overIndex.value = -1
  }

  function onDrop (index: number) {
    const from = dragIndex.value
    onDragEnd()
    if (from < 0 || from === index) return
    const layout = ensureFullOrder()
    const [moved] = layout.splice(from, 1)
    layout.splice(index, 0, moved)
    colLayout.value = layout
    scheduleLayoutSave()
  }

  /** 切换某一列的显隐 */
  function toggleVisible (key: string) {
    colVisible.value = { ...colVisible.value, [key]: !isVisible(key) }
    scheduleLayoutSave()
  }

  /** 恢复全部默认（顺序 + 宽度 + 显隐） */
  function resetColumnSettings () {
    colLayout.value = []
    colVisible.value = {}
    scheduleLayoutSave()
  }

  function setFullScreen () {
    fullSceen.value = !fullSceen.value
    isEditorFullscreen.value = fullSceen.value
  }

  // 表格高度改由 flex 布局分配（.sd-body 锁高 + 表格 height="100%"），
  // 不再用视口 calc 手工预留量——筛选卡/提示行的实际高度变了数字就失真。

  // 离开页面必须还原：isEditorFullscreen 是跨组件共享的，
  // 不还原的话顶栏和侧边栏会一直藏着，整个应用都回不来。
  onBeforeUnmount(() => {
    isEditorFullscreen.value = false
  })

  onMounted(() => document.body.classList.add('data-table-page'))
  onBeforeUnmount(() => document.body.classList.remove('data-table-page'))

  /** 「任务状态」列的 key（不在 PRODUCT_FIELDS 里，是表格另外关联算出来的，见 useTaskStarter） */
  const TASK_STATUS_KEY = '__task_status__'

  // 「测算」入口列的 key（同任务状态列一样是表格自造列，不是 bi_rows 的字段）
  const LOSS_CALC_KEY = '__loss_calc__'

  const router = useRouter()

  /** 进入该行的损失测算页（决策前模拟），按 PB 记录 id 传参 */
  function openLossCalc (id: unknown) {
    void router.push({ path: '/lossCalc', query: { id: String(id) } })
  }

  const headers = computed(() => [
    ...visibleFields.value.map(({ title, key, sortable, fixed }) => {
      const w = widthOf(key)
      // 只有「用户调过宽度」的列才给 width，没调过的只给 minWidth（原因见上方注释）
      const resized = colLayout.value.some(i => i.field === key && typeof i.width === 'number')
      return {
        title,
        key,
        sortable: sortable ?? false,
        align: 'center' as const,
        fixed,
        ...(resized || fixed ? { width: w, minWidth: w } : { minWidth: w }),
      }
    }),
    // 任务状态：永远排在最后、固定在右侧（Vuetify 的 fixed: 'end' 自带 sticky / 背景 / 左分隔线）
    {
      title: '任务状态',
      key: TASK_STATUS_KEY,
      sortable: false,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 100,
      minWidth: 100,
    },
    // 测算入口：固定在「任务状态」右侧（数组里更靠后的 end 列贴右边缘，偏移自动累加）
    {
      title: '测算',
      key: LOSS_CALC_KEY,
      sortable: false,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 76,
      minWidth: 76,
    },
  ])

  /**
   * 左侧「复选框 + 产品图片」两列要**一起**钉住。
   *
   * 复选框列本由 Vuetify 为 `show-select` 内部 `unshift` 进来，**不带 fixed** ——
   * 而「产品图片」列是 fixed: true（fixedOffset 从 0 起算），横向滚动时图片会滑到复选框上面。
   * 这里自己声明同一 key（`data-table-select`）并 `fixed: 'start'`：Vuetify 见到该 key 就不再注入
   * 自己那份（见 createHeaders 里 `keys.has('data-table-select')`），两列偏移按 48 + 图片宽依次累加。
   * 同时「多列固定」要求每列都有静态宽度，所以这里必须给死 width。
   */
  const SELECT_HEADER = {
    title: '',
    key: 'data-table-select',
    sortable: false,
    width: 48,
    minWidth: 48,
    fixed: 'start' as const,
  }

  /**
   * 表格实际用的表头 = 复选框列 + 字段列。
   *
   * ⚠️ 不能把它并进 `headers`：列宽拖拽靠 th 下标减 LEADING_COLUMNS 映射回字段列，
   * 多一列会让映射整体错位一格（拖 A 列却改了 B 列的宽度）。
   */
  const tableHeaders = computed(() => [SELECT_HEADER, ...headers.value])

  // —— 拖拽 ——

  /** 表头行里「字段列」前面还有几列（只有复选框列） */
  const LEADING_COLUMNS = 1

  /** 正在拖的列（null = 没在拖） */
  let resizing: { key: string, startX: number, startWidth: number } | null = null

  function resizeTargetOf (e: { target: EventTarget | null, offsetX: number }) {
    const th = (e.target as HTMLElement | null)?.closest?.('th')
    if (!th) return null
    if (th.clientWidth - e.offsetX > RESIZE_ZONE) return null
    // th 序号减掉前面的复选框列，才是 headers（字段列 + 任务状态列）的序号
    const row = th.parentElement
    const index = (row ? Array.from(row.children).indexOf(th) : -1) - LEADING_COLUMNS
    const header = index >= 0 ? headers.value[index] : undefined
    if (!header) return null
    return { key: String(header.key), width: th.clientWidth }
  }

  function endResize () {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (!resizing) return
    resizing = null
    // 拖拽中每帧都写 PB 显然不行，松手后防抖落库一次
    scheduleLayoutSave()
  }

  function onPointerUp () {
    endResize()
  }

  function onPointerMove (e: PointerEvent) {
    if (!resizing) return
    const next = Math.max(
      MIN_COL_WIDTH,
      Math.round(resizing.startWidth + (e.clientX - resizing.startX)),
    )
    setColumnWidth(resizing.key, next)
  }

  function onPointerDown (e: PointerEvent) {
    const hit = resizeTargetOf(e)
    if (!hit) return
    // 阻止默认行为，否则拖动时会把表头文字选中；触屏上还会把页面滚走
    e.preventDefault()
    resizing = { key: hit.key, startX: e.clientX, startWidth: hit.width }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp, { once: true })
  }

  /** 双击热区 = 该列恢复默认宽度 */
  function onDblClick (e: MouseEvent) {
    const hit = resizeTargetOf(e)
    if (!hit) return
    resetColumnWidth(hit.key)
    scheduleLayoutSave()
  }

  onBeforeUnmount(() => {
    endResize()
    clearTimeout(layoutSaveTimer)
  })
  // 排序改为**服务端**做（见 onTableOptions → sortBy → PB 的 sort 参数）：
  // 分页之后客户端排序只能排当前页，那是错的。
  // 也因此不再需要「收集数值列 + 自定义比较器」那套 —— PB 按真列的原生类型排，
  // 比原来把千分位字符串解析回数字再比更准。

  const SEARCH_FIELDS = ['SKU', 'SPU', '主MODEL', '产品名称']

  /** 日期范围按哪一列过滤。BI 返回 'YYYY-MM-DD' 字符串，可直接按字典序比大小 */
  const DATE_FILTER_FIELD = '最早开售日期-SKU'

  type FilterKey
    = | 'type' | 'sale' | 'model' | 'manager' | 'department'
      | 'remain' | 'category1' | 'category2' | 'lamp'
      | 'group' | 'platform' | 'warehouse'

  const SELECT_CONFIGS: { key: FilterKey, field: string, mode: 'eq' | 'includes' }[] = [
    { key: 'sale', field: '供应商', mode: 'eq' },
    // { key: 'model', field: '主MODEL', mode: 'eq' },
    { key: 'manager', field: '组长', mode: 'eq' },
    { key: 'department', field: '部门', mode: 'eq' },
    { key: 'remain', field: '评估状态', mode: 'eq' },
    { key: 'category1', field: '一级品类', mode: 'eq' },
    { key: 'category2', field: '二级品类', mode: 'eq' },
    // { key: 'lamp', field: '是否属于灯具', mode: 'eq' },
    { key: 'group', field: '团队', mode: 'eq' },
    { key: 'platform', field: '平台', mode: 'eq' },
    { key: 'warehouse', field: '仓位', mode: 'eq' },
  ]

  /* ==================== 从 PocketBase 读（服务端分页 / 排序 / 筛选） ==================== */

  /** 参与筛选的列在 PB 里的 ASCII 列名（去重；映射不出来的列自动跳过） */
  const FACET_COLUMNS = [...new Set(
    SELECT_CONFIGS.map(c => biColumnOf(c.field)).filter((c): c is string => !!c),
  )]

  /**
   * 把当前**已生效**的筛选条件翻译成 PB 查询。
   * 列名必须用 ASCII 列名（见 api.ts 的 biColumnOf），否则 PB 会报「字段不存在」。
   */
  function currentQuery (extra: Partial<BiRowQuery> = {}): BiRowQuery {
    const f = applied.value
    const equals: Record<string, string> = {}
    const contains: Record<string, string> = {}
    for (const cfg of SELECT_CONFIGS) {
      const v = f[cfg.key]
      if (!v) continue
      const col = biColumnOf(cfg.field)
      if (!col) continue
      if (cfg.mode === 'includes') contains[col] = v
      else equals[col] = v
    }
    const searchColumns = SEARCH_FIELDS.map(key => biColumnOf(key)).filter((c): c is string => !!c)
    const from = f.dateRange[0]
    const to = f.dateRange.at(-1)
    return {
      componentId: COMPONENT_ID,
      page: page.value,
      perPage: itemsPerPage.value,
      ...(sortBy.value ? { sort: sortBy.value } : {}),
      equals,
      contains,
      search: { columns: searchColumns, value: f.search },
      range: {
        column: biColumnOf(DATE_FILTER_FIELD) ?? 'first_sale_date',
        from: from ? toISO(from) : undefined,
        to: to ? toISO(to) : undefined,
      },
      ...extra,
    }
  }

  /**
   * 上一次查询的参数签名。
   *
   * 作用：参数没变就**不重复发请求**。必须要有，因为进页面时表自身的首次
   * `update:options` 会和 `onMounted` 撞车，日志里就是两条相隔 47ms 的相同请求。
   * 顺带也让「翻回上一页」不再重查。
   */
  let lastQueryKey = ''

  /** 读当前页。库里存的是数字（供排序 / 比较），千分位只在显示时加 */
  async function loadPage (force = false) {
    const query = currentQuery()
    const key = JSON.stringify(query)
    if (!force && key === lastQueryKey) return
    lastQueryKey = key

    loading.value = true
    fetchError.value = ''
    try {
      const res = await fetchBiRows(query)
      rows.value = res.rows.map(row => formatDatas(row))
      // 原始行留一份（见 rawRows 的说明）：建单时用它算条件、算唯一键，不能用被格式化过的值
      rawRows.value = Object.fromEntries(
        (res.rows as unknown as Record<string, unknown>[]).map(r => [String(r.id ?? ''), r]),
      )
      totalItems.value = res.totalItems
      fetchedAt.value = new Date().toLocaleString('zh-CN')
      // 任务状态是另外关联查出来的（approval_chain），不阻塞表格渲染
      void loadTaskStatus(res.rows as unknown as Record<string, unknown>[])
    } catch (error) {
      console.error('[setDatas] 从 PB 读取失败:', error)
      rows.value = []
      rawRows.value = {}
      totalItems.value = 0
      const raw = errorMessage(error)
      // 「连接被中断」这类错误原本只显示 Failed to fetch，看不出所以然。
      // PB 的日志里对应的是 `write tcp ... wsasend: An established connection was aborted` ——
      // 即服务端还在写响应时客户端把连接关了，通常是页面刷新 / HMR 打断了请求，重试即可。
      fetchError.value = /aborted|Failed to fetch|NetworkError|network/i.test(raw)
        ? `连接被中断（${raw}）—— 多为页面刷新/热更新打断，点右上角刷新重试`
        : raw
      // 失败时清掉签名，下次（比如点刷新）能原样重试
      lastQueryKey = ''
    } finally {
      loading.value = false
    }
  }

  /**
   * 筛选下拉的选项是否已经取过。
   *
   * 服务端做得很快（一条 DISTINCT，几十毫秒），但仍没必要每次翻页都取：
   * 选项只在「进页面」和「上传成功后（数据变了，可能出现新取值）」时才需要刷新。
   */
  let facetsLoaded = false

  /** 读筛选下拉的选项（服务端一条 DISTINCT，一个请求） */
  async function loadFacets (force = false) {
    if (facetsLoaded && !force) return
    try {
      facets.value = await fetchBiFacets(COMPONENT_ID, FACET_COLUMNS)
      facetsLoaded = true
    } catch (error) {
      // 失败不置标志，下次进来会重试
      console.error('[setDatas] 读取筛选选项失败:', error)
    }
  }

  /**
   * 重新读一遍。
   * @param force 忽略「参数没变」的短路，强制重查（刷新按钮 / 上传成功后用）
   */
  async function reload (force = false) {
    await Promise.all([loadFacets(force), loadPage(force)])
  }

  /**
   * 控件绑定的**草稿**值。
   * 改控件不动表格，点「确认」才生效 —— 否则每敲一个字都要重算 7900 行 × 70 列。
   * 每个 FilterKey 都要在这里有一条，漏了就会在 f[c.key] 处报索引类型错误。
   */
  const draft = reactive<{ search: string, dateRange: Date[] } & Record<FilterKey, string | null>>({
    search: '',
    dateRange: [],
    type: null,
    sale: null,
    model: null,
    manager: null,
    department: null,
    remain: null,
    category1: null,
    category2: null,
    lamp: null,
    group: null,
    platform: null,
    warehouse: null,
  })

  /** 快照草稿。dateRange 必须复制：直接展开会与 draft 共享同一个数组引用 */
  function snapshotFilters () {
    return { ...draft, dateRange: [...draft.dateRange] }
  }

  /** 已生效的筛选条件，点「确认」时快照 */
  const applied = ref(snapshotFilters())

  /** 当前生效的条件个数 */
  const activeFilterCount = computed(() => {
    const f = applied.value
    let n = 0
    if (f.search.trim()) n++
    for (const c of SELECT_CONFIGS) if (f[c.key]) n++
    if (f.dateRange.length > 0) n++
    return n
  })

  /** 空表文案：有筛选条件时必须说清是「筛没的」，否则会被当成数据没入库 */
  const noDataText = computed(() =>
    activeFilterCount.value > 0 ? '没有符合筛选条件的数据，试试放宽条件' : '暂无数据',
  )

  function toISO (value: Date | string): string {
    if (typeof value === 'string') return value.slice(0, 10)
    const m = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${value.getFullYear()}-${m}-${day}`
  }

  // 筛选改为**服务端**做（见 currentQuery → PB 的 filter）：
  // 客户端筛选只能筛当前这一页，分页之后是错的。
  // matchesFilters / filteredRows 那套已删除。

  /**
   * 下拉选项：直接取服务端算好的去重值（列名要从中文 key 翻译成 PB 的 ASCII 列名）。
   *
   * 选项取自**全量**（不随当前筛选收窄）—— 否则选了「亚马逊」之后其它平台就从列表里消失，
   * 用户没法改选别的。
   */
  function distinctValues (field: string): string[] {
    const col = biColumnOf(field)
    return col ? (facets.value[col] ?? []) : []
  }

  const filterOptions = computed(() => {
    const map = {} as Record<FilterKey, string[]>
    for (const cfg of SELECT_CONFIGS) map[cfg.key] = distinctValues(cfg.field)
    return map
  })

  /** 列 key → 界面标题。取自字段清单，标题不再抄第二份 */
  const TITLE_BY_KEY: Record<string, string> = Object.fromEntries(
    PRODUCT_FIELDS.map(f => [f.key, f.title]),
  )

  /*
   * 这里原本有一张「0 → 呆滞 / 1 → 未呆滞」的显示映射表（OPTION_LABELS）。
   * 现在待评估列的取值本身就是可读中文（见 utils/productFields.ts 的 BI_VALUE_MAP），
   * 筛选下拉直接显示去重后的原始值即可，映射表已随之删掉。
   */
  const selectControls = computed(() =>
    SELECT_CONFIGS.map(cfg => ({
      key: cfg.key,
      label: TITLE_BY_KEY[cfg.field] ?? cfg.field,
      items: filterOptions.value[cfg.key],
    })),
  )

  /** 「确认」：草稿转生效条件，回到第 1 页并重新查（否则筛选后会停在越界的空白页） */
  function applyFilters () {
    applied.value = snapshotFilters()
    page.value = 1
    void loadPage()
  }

  /** 「重置」：清空全部条件 */
  function resetFilters () {
    draft.search = ''
    draft.dateRange = []
    // 用 SELECT_CONFIGS 驱动，以后加筛选项不会再漏清
    for (const cfg of SELECT_CONFIGS) draft[cfg.key] = null
    applyFilters()
  }

  /**
   * v-data-table-server 的 options 变化（翻页 / 改每页条数 / 点表头排序）→ 重新查。
   *
   * 排序 key 是**列 key（中文）**，要翻译成 PB 的 ASCII 列名；
   * 翻译不出来（该列在库里没有对应列）就当没排序，避免 PB 报「字段不存在」。
   * 排序交给服务端：分页之后客户端排序只能排当前页，那是错的。
   */
  function onTableOptions (opts: {
    page: number
    itemsPerPage: number
    sortBy: { key: string, order: 'asc' | 'desc' }[]
  }) {
    page.value = opts.page
    itemsPerPage.value = opts.itemsPerPage
    const first = opts.sortBy[0]
    const col = first ? biColumnOf(String(first.key)) : undefined
    sortBy.value = first && col ? `${first.order === 'desc' ? '-' : ''}${col}` : ''
    void loadPage()
  }
  /*
   * 「勾选数据行 → 开启任务」的实例。
   *
   * 逻辑全在 composables/useTaskStarter：任务状态（表格列 + 勾选闸门）、模板按行解析
   * （模板名 = 该行的「团队」+「模板」）、建单前的空跑拦截、批量进度、本机执行记录 ——
   * 与「数据页」（pages/workStream）共用同一份，建单口径要改只改那一处。
   */
  const taskStarter = useTaskStarter({
    rows,
    rawRows,
    showMsg: (text, color) => appStore.notify(text, color ?? 'info'),
    // 两个页面各存各的执行记录，互不覆盖
    runsKey: 'approval.setDatas.taskRuns',
    logTag: '[setDatas]',
  })
  const { taskOf, taskChip, isRowSelectable, loadTaskStatus } = taskStarter

  /**
   * 勾选的行 id。
   *
   * 为什么用 computed 中转、而不是直接从 taskStarter 解构那个 ref：
   * 表格的 `v-model` 会**写回来**（勾选 / 取消 / 全选），这里给一个明确的 setter，
   * 写入一定落到 composable 里那一份 ref 上；建完单后它清空勾选，表格也会跟着刷新。
   */
  const selectedIds = computed<string[]>({
    get: () => taskStarter.selectedIds.value,
    set: value => {
      taskStarter.selectedIds.value = value
    },
  })

  /**
   * 「上传到数据库」—— **唯一会改库的入口**。
   *
   * 语义是「替换」：把这份文件写进 bi_rows，并按唯一键删掉库里多出来的旧行（传 prune）。
   * 服务端是**先写后删**而不是先删后写，所以中途失败时旧数据仍在，
   * 不会出现「删完了没写进去」的空表。
   *
   * 写完重新从 PB 读一次，表格立刻反映新数据。
   */
  async function uploadDatas () {
    // 双保险：按钮已按权限禁用，这里再拦一次 —— 权限不能只靠"按钮点不到"来保证
    if (!canUpload.value) {
      appStore.notify(NO_UPLOAD_TIP, 'warning')
      return
    }
    const pending = pendingRows.value
    if (pending.length === 0) {
      appStore.notify('没有可上传的数据，请先选择 Excel 文件', 'error')
      return
    }
    uploading.value = true
    try {
      const res = await uploadBiRows(pending, { componentId: COMPONENT_ID, prune: true })
      const parts = [`新增 ${res.created}`, `更新 ${res.updated}`, `未变 ${res.unchanged}`]
      if (res.pruned) parts.push(`删除旧数据 ${res.pruned} 行`)
      if (res.missingKey) parts.push(`跳过 ${res.missingKey} 行（无 SKU）`)
      if (res.conflictRows) parts.push(`同键冲突丢弃 ${res.conflictRows} 行`)
      const failed = res.failures.length
      const detailCount = res.conflicts.length + res.unmappedColumns.length + failed
      const failedTail = detailCount ? `；${detailCount} 项需处理（见「下载失败清单」）` : ''
      appStore.notify(
        `已替换：${pending.length} 行 → 入库 ${res.unique} 行；${parts.join('，')}${failedTail}`,
        detailCount ? 'error' : 'success',
      )
      // 明细同时给界面和控制台：冲突键 / 未入库列 / 失败原因都要能查到
      reportUploadProblems(res)
      if (res.conflicts.length > 0) console.warn('[setDatas] 唯一键冲突（同键不同内容）:', res.conflicts)
      if (res.unmappedColumns.length > 0) console.warn('[setDatas] 未入库的列:', res.unmappedColumns)
      if (failed) console.warn('[setDatas] 写入失败明细:', res.failures)

      // 成功后清掉待传文件，并回到第 1 页重新读（数据变了，旧页码可能越界）
      if (!failed) {
        attachment.value = null
        pendingRows.value = []
        page.value = 1
      }
      // force：数据变了，参数签名可能没变，必须绕过短路；下拉选项也要重取（新值可能出现）
      await reload(true)
    } catch (error) {
      console.error('[setDatas] 上传失败:', error)
      failureLines.value = [{
        category: '上传失败',
        where: '上传请求',
        target: attachment.value?.name ?? '',
        reason: errorMessage(error),
      }]
      appStore.notify(`上传失败：${errorMessage(error)}（明细见「下载失败清单」）`, 'error')
    } finally {
      uploading.value = false
    }
  }

  // 进页面就从 PB 读（数据源已经是库，不再直连 BI）。
  // 表自身的首次 update:options 也会触发一次 loadPage，靠 lastQueryKey 短路掉重复。
  onMounted(() => reload())
</script>
<style scoped lang="scss">
/* —— 产品名称列：最多两行省略，悬浮 v-tooltip 看全名 —— */
.prod-name-2 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  white-space: normal;
  word-break: break-all;
  min-width: 0;
}

/* —— 筛选栏右侧操作区（默认收起，点「更多操作」才展开）—— */
/* v-sheet 是 flex-wrap，给 100% 的 basis 才能稳定落到下面一整行 */
.actions-row {
  flex-basis: 100%;
}

/* —— 列设置面板 —— */
.col-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px;
  border-radius: 4px;
  cursor: grab;
}

.col-item:hover {
  background: rgba(var(--v-border-color), calc(var(--v-hover-opacity) * 0.5));
}

/* 拖动中：原位置变淡、落点画一条上边线 —— 不然完全看不出会插到哪 */
.col-item--drag {
  opacity: 0.4;
}

.col-item--over {
  box-shadow: inset 0 2px 0 rgb(var(--v-theme-primary));
}

.col-item__handle {
  flex: 0 0 auto;
  color: rgba(var(--v-theme-on-surface), 0.35);
}

/* 标题占满剩余宽度把开关顶到右边；超长省略，否则 65 行宽度参差 */
.col-item__title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.col-item__switch {
  flex: 0 0 auto;

  /* v-switch 默认上下留白很大，65 行会很拖沓，压扁一点 */
  :deep(.v-switch__track) {
    height: 14px;
    min-width: 28px;
  }
}

/*
 * 全屏：让「筛选 + 表格」这一块铺满视口。
 *
 * 为什么不能只靠 App.vue 的 isEditorFullscreen 隐藏侧边栏：
 * 侧边栏是 v-show 隐藏的，v-main 的 padding-left（--v-layout-left）不一定跟着收回，
 * 那 240px 未必真能拿到；fixed 铺满则与布局实现无关。
 *
 * z-index 取 1000：高于普通内容；而 v-navigation-drawer(1004)、v-menu 的浮层(2400+)
 * 都在它之上 —— 所以侧边栏必须靠 isEditorFullscreen 隐藏，
 * 同时筛选下拉的菜单反而能正常浮在它上面，不会被压住。
 *
 * position: fixed 相对视口定位、绕开 v-main 的 padding，
 * 所以顶部系统栏那 36px 也就真正省了出来（脚本里表格高度相应改成 calc(100vh - 162px)）。
 */
.screen-full {
  position: fixed;
  inset: 0;
  z-index: 1000;
  /* 与原来的 pa-3 一致，全屏时也不贴边 */
  padding: 12px;
  /* 不铺 surface 实底，让 .ig-page 的网格底色与光晕延续到全屏 */
  /* 内部自己滚动，别把 body 撑出滚动条 */
  overflow: hidden;
}

/* ---- ig 接线：内容列 / 筛选卡 / 提示行 / 表格（与 workStream 的 ws-* 同款骨架） ---- */

/* 内容列：吃掉 ig 页头剩下的高度；页内唯一的滚动区在表格内部 */
.sd-body {
  flex: 1 1 auto;
  min-height: 0;
}

/* 筛选卡：ig 表面（替代 v-sheet 的 border + rounded 属性——宽度/底色都走令牌） */
.sd-filters {
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
}

/* 状态提示行：仅在有事要说时出现，虚线弱化成"次要信息" */
.sd-statline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding: 6px 10px;
  font-size: 13px;
  background: color-mix(in srgb, var(--ig-surface) 55%, transparent);
  border: 1px dashed var(--ig-line);
  border-radius: var(--ig-radius-lg);
}

/* 表格：ig 表面。height="100%" 在 flex 列里吃剩余高度，内滚 */
.sd-table {
  flex: 1 1 auto;
  min-height: 0;
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
  overflow: hidden;
}
:deep(.v-data-table .v-table__wrapper > table > thead > tr > th.v-data-table-column--fixed) {
  z-index: 3;
}

:deep(.v-data-table .v-table__wrapper > table > thead > tr > th)::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  /* 必须与脚本里的 RESIZE_ZONE 保持一致 */
  width: 8px;
  height: 100%;
  cursor: col-resize;
  z-index: 4;
}

/* 悬停时给一条竖线做提示 —— 否则用户不知道这里可以拖 */
:deep(.v-data-table .v-table__wrapper > table > thead > tr > th:hover)::after {
  box-shadow: inset -1px 0 0 rgba(var(--v-border-color), var(--v-border-opacity));
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list) {
  padding-block: 2px;
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list-item) {
  /* Vuetify 默认行高 40px 上下，4 个选项撑得很空 */
  min-height: 26px;
  padding-block: 2px;
}

:global(body.data-table-page .v-overlay-container .v-overlay__content:not(.filter-menu) .v-list-item-title) {
  font-size: 12px;
}

:deep(.v-data-table-footer__items-per-page > .v-select) {
  /* 覆盖 Vuetify 的 width: 90px。选项是 20/50/100/200，最多 3 个字，62px 足够 */
  width: 70px;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field) {
  /* 用 CSS 变量压高度，和 .filter-input/.filter-select 是同一套做法 */
  --v-input-control-height: 30px;
  --v-field-padding-top: 1px;
  --v-field-padding-bottom: 0px;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field__input) {
  min-height: 26px;
  padding-top: 0;
  padding-bottom: 0;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field__append-inner) {
  align-self: center;
  padding-top: 0;
}
</style>
