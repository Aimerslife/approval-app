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

        <!-- A4：勾了行时出现，只导出勾中的那几行（按 id 反查，可跨页） -->
        <v-btn
          v-if="selectedIds.length > 0"
          color="primary"
          :disabled="exporting"
          :loading="exporting"
          size="x-small"
          variant="tonal"
          @click="exportSelectedToExcel"
        >导出勾选 {{ selectedIds.length }} 行</v-btn>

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

        <!-- 字段保护清单：BI 同步 / Excel 上传更新已有行时不覆盖勾选的字段 -->
        <v-btn
          color="primary"
          prepend-icon="mdi-shield-lock-outline"
          size="x-small"
          title="配置字段保护清单：同步 / 上传更新已有行时，勾选的字段不会被覆盖"
          variant="tonal"
          @click="openProtectDialog"
        >字段保护</v-btn>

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
      <!--
        筛选卡：分两层 flex —— 外层列方向（第一行筛选 + 第二行可展开的更多操作），
        内层第一行**不换行**，只有控件组（.filter-fields）在自己内部换行。
        这样「重置 / 确认」永远不会被推下去 —— 控件再多，它们也留在第一行右端。
      -->
      <v-sheet class="filter-bar sd-filters p-3 d-flex flex-column ga-2" elevation="0">
        <div class="d-flex align-center ga-3">
          <div class="filter-fields d-flex flex-wrap align-center ga-2 flex-grow-1">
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
              :class="{ 'filter-select--long': ctl.label.length > 4 }"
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
            <!--
            A2：任务状态筛选（与任务页同一套）。
            它不是 bi_rows 的列 —— 条件是反查关联单拼出来的（见 taskStatusQueryOf），
            所以不能由 SELECT_CONFIGS 驱动；选项固定四个（TASK_STATUS_FILTER_ITEMS）。
          -->
            <v-select
              v-model="draft.taskStatus"
              class="filter-select"
              clearable
              density="compact"
              flat
              hide-details
              :items="TASK_STATUS_FILTER_ITEMS"
              label="任务状态"
              :menu-props="{ contentClass: 'filter-menu' }"
              single-line
              variant="outlined"
            />
          </div>

          <!--
            重置 / 确认放在换行容器**之外**：控件再多，也只在上面那一组内部换行，
            这两个按钮始终留在第一行右端（放在容器里会跟着最后一个下拉一起被挤到第二行）。
          -->
          <div class="d-flex align-center ga-2 flex-shrink-0">
            <v-btn color="surface-variant" size="small" variant="flat" @click="resetFilters">
              <span>重置</span>
            </v-btn>

            <v-btn color="primary" size="small" variant="flat" @click="applyFilters">确认</v-btn>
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
        A3 生效筛选 chips：已生效的下拉 / 任务状态条件摊开成一排，点 × 单独撤销并立即重查。
        搜索词与日期范围不在其中 —— 控件自带可见状态，重复出现反而占地方。
      -->
      <FilterChips :chips="appliedChips" />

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

      <!-- 字段保护清单：勾选的字段在同步 / 上传更新**已存在的行**时不被覆盖（集合 bi_protect_fields） -->
      <v-dialog v-model="protectDialog" max-width="640" scrollable>
        <v-card>
          <v-card-title class="text-[15px]">字段保护清单</v-card-title>

          <v-divider />

          <v-card-text>
            <p class="text-app-head mb-1">
              勾选的字段在「BI 同步 / Excel 上传」更新<strong>已存在的行</strong>时<strong>不会被覆盖</strong>。
            </p>

            <p class="text-app-body mb-3 text-medium-emphasis">
              只保字段、不保行：整行从 BI 消失仍会按同步口径删掉；新出现的行照常全字段写入。
              「清空 BI 数据」<strong>不会删除</strong>本清单。
            </p>

            <v-text-field
              v-model="protectSearch"
              clearable
              density="compact"
              hide-details
              placeholder="搜索字段"
              variant="outlined"
            />

            <div v-if="protectLoading" class="text-app-body text-medium-emphasis mt-2">正在读取…</div>

            <div v-else class="protect-groups mt-2">
              <label v-for="f in filteredProtectFields" :key="f.field" class="protect-row">
                <input
                  :checked="protectedKeys.has(f.key)"
                  type="checkbox"
                  @change="toggleProtect(f.key, ($event.target as HTMLInputElement).checked)"
                >

                <span>{{ f.key }}</span>
              </label>
            </div>
          </v-card-text>

          <v-divider />

          <v-card-actions>
            <span v-if="protectError" class="text-error text-[12px] mr-2">{{ protectError }}</span>
            <v-spacer />
            <v-btn variant="text" @click="protectDialog = false">关闭</v-btn>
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
        处理情况：人工标记（淘汰 / 留存），表格内直接切换。
        值只存在 bi_rows.handle_status 真列里（不在 data 快照、不在 BI 映射表），
        所以 BI 同步 / Excel 上传不会把它刷掉；保存走 app server（见 components/HandleStatusCell）。
      -->
        <template #item.处理情况="{ item }">
          <HandleStatusCell
            :id="String(item.id ?? '')"
            :value="item[HANDLE_STATUS_KEY]"
            @updated="value => onHandleStatusUpdated(item.id, value)"
          />
        </template>

        <!--
        淘汰团队：只读展示。值只存在 bi_rows.eliminate_teams 真列里，
        不在 data 快照、不在 BI 映射表，BI 同步 / Excel 上传不会把它刷掉；
        写入由审批流程按需配置（原「不接收」自动追加逻辑已移除）。
      -->
        <template #item.淘汰团队="{ item }">
          <span
            class="text-[12px] text-truncate d-inline-block"
            style="max-width: 108px"
            :title="String(item[ELIMINATE_TEAMS_KEY] ?? '')"
          >{{ String(item[ELIMINATE_TEAMS_KEY] ?? '') || '—' }}</span>
        </template>

        <!--
        任务状态：一行数据只对应一张单 —— 有单的行显示状态，且勾选框是灰的（见 isRowSelectable）。
        「进行中」但实际办不下去（流程卡住 / 该环节没有审批人）时补警示图标，悬浮提示给出原因。
        A1：chip 可点 —— 直达该行的审批单（approvalPage 支持 ?order_no= 深链）；
        「未开启任务」没有单可看，保持不可点。
      -->
        <template #item.__task_status__="{ item }">
          <v-chip
            v-bind="taskChip(item.id)"
            class="text-app-xs"
            :class="{ 'task-chip--link': taskOf(item.id).orderNo }"
            size="x-small"
            @click="openOrder(item.id)"
          >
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

    <!-- 列设置（公共组件）：显示哪些字段 + 拖动调顺序。70 个字段所以列表要能滚。 -->
    <ColumnSettingsDialog
      v-model:open="settingsOpen"
      :drag-index="dragIndex"
      :is-forced-hidden="isForcedHidden"
      :is-visible="isVisible"
      :on-drag-end="onDragEnd"
      :on-drag-over="onDragOver"
      :on-drag-start="onDragStart"
      :on-drop="onDrop"
      :ordered-fields="orderedFields"
      :over-index="overIndex"
      :reset="resetColumnSettings"
      :toggle-visible="toggleVisible"
      :total-count="orderedFields.length"
      :visible-count="visibleFields.length"
    />

  </div><!-- /.ig-page -->
</template>

<script lang="ts" setup>
  import { useRouter } from 'vue-router'
  import {
    biColumnOf, type BiRowQuery, fetchAllBiRows, fetchBiRows,
    purgeBiData, type PurgeSummary, type SnapshotSyncSummary, syncBiSnapshots, uploadBiRows,
  } from '@/api/api'
  import ColumnSettingsDialog from '@/components/ColumnSettingsDialog.vue'
  import FilterChips from '@/components/FilterChips.vue'
  import HandleStatusCell from '@/components/HandleStatusCell.vue'
  import HoverImage from '@/components/HoverImage.vue'
  import TableEmptyState from '@/components/TableEmptyState.vue'
  import TaskStartBar from '@/components/task/TaskStartBar.vue'
  // 筛选公共层：草稿两段式 / facets 下拉选项 / 任务状态筛选（A2）/ 生效筛选 chips（A3）
  import { TASK_STATUS_FILTER_ITEMS, taskStatusQueryOf, useBiTableFilters } from '@/composables/useBiTableFilters'
  // 列布局公共层：显隐 / 顺序 / 列宽 / 表头构造 / 列宽拖拽
  import { type HeaderSpec, useDataTableLayout } from '@/composables/useDataTableLayout'
  import { isEditorFullscreen } from '@/composables/useEditorFullscreen'
  // 「勾选数据行 → 开启任务」的全部逻辑（任务状态 / 闸门 / 模板解析 / 建单 / 执行记录）都在这里，
  // 与「数据页」（pages/workStream）共用同一份实现
  import { useTaskStarter } from '@/composables/useTaskStarter'
  import pb from '@/pocketbase'
  import { useAppStore } from '@/stores/app'
  import { useUserStore } from '@/stores/user'
  // 与服务端**同一个**唯一键实现，用来预告「这份文件入库后是多少行」
  import { BI_ROW_FIELD_BY_KEY, BI_ROW_FIELDS, makeSyncKey } from '@/utils/biRowFields'
  import { ELIMINATE_TEAMS_KEY } from '@/utils/eliminateTeams'
  import { errorMessage } from '@/utils/errorMessage'
  // Excel 解析放在独立模块里（纯函数，能被 tsx 直接跑单测），页面只负责接线
  import { type ParsedExcelSheet, parseExcelSheet } from '@/utils/excelTable'
  import { HANDLE_STATUS_KEY, HANDLE_STATUS_OPTIONS, type HandleStatus } from '@/utils/handleStatus'
  import { canAct } from '@/utils/permissions'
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
      // parseExcelSheet 内部动态 import xlsx（大库按需加载），故这里 await
      const res = await parseExcelSheet(await file.arrayBuffer())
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
  /*
   * 列布局公共层（显隐 / 顺序 / 列宽 / 列设置面板 / 表头 / 列宽拖拽）。
   * 数据管理页展示全部字段（「是否属于待评估库存」在本页是可见列），无强制隐藏。
   */
  const layout = useDataTableLayout()
  const {
    orderedFields, visibleFields, widthOf, isVisible, isForcedHidden,
    settingsOpen, dragIndex, overIndex,
    onDragStart, onDragOver, onDragEnd, onDrop,
    toggleVisible, resetColumnSettings,
    fieldHeaders, SELECT_HEADER,
    onPointerDown, onDblClick,
    dispose: disposeLayout,
  } = layout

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

  /* ==================== 字段保护清单（bi_protect_fields） ==================== */

  /**
   * 保护清单 UI：直接经 PB client CRUD `bi_protect_fields` 集合。
   *
   * 为什么不走 app server：清单的写规则是「superAdmin || approval」（见迁移 1797500000），
   * 登录用户自己带着 token，PB 规则直接放行/拒绝 —— 没必要再绕一层；
   * 读规则是"登录用户"，同页其它查询也是这么读的。
   * 生效口径在**服务端同步侧**（server/biSync.ts 的 loadProtectedKeys）：
   * 这里只是改配置，改完下一次同步 / 上传即生效，无需刷新。
   */
  const protectDialog = ref(false)
  const protectLoading = ref(false)
  const protectError = ref('')
  const protectSearch = ref('')
  /** 库里当前受保护的中文列名 */
  const protectedKeys = ref<Set<string>>(new Set())

  const filteredProtectFields = computed(() => {
    const kw = (protectSearch.value ?? '').trim()
    if (!kw) {
      return BI_ROW_FIELDS
    }
    return BI_ROW_FIELDS.filter(f => f.key.includes(kw) || f.field.includes(kw))
  })

  async function openProtectDialog () {
    protectDialog.value = true
    protectError.value = ''
    protectLoading.value = true
    try {
      const recs = await pb.collection('bi_protect_fields').getFullList<{ field_key?: string }>({
        fields: 'id,field_key',
        requestKey: 'biProtectFieldsList',
        sort: 'field_key',
      })
      protectedKeys.value = new Set(recs.map(r => String(r.field_key ?? '')))
    } catch (error) {
      // 集合还没建（迁移未执行）也会走到这里：PB 对未知集合直接 404
      protectError.value = '读取保护清单失败（若刚加的集合请重启 PocketBase 执行迁移）: ' + errorMessage(error)
    } finally {
      protectLoading.value = false
    }
  }

  /** 勾上 = 建一条保护记录；取消 = 删掉那条。失败把错误摆在对话框底部，勾选状态回落。 */
  async function toggleProtect (key: string, on: boolean) {
    protectError.value = ''
    try {
      if (on) {
        if (protectedKeys.value.has(key)) {
          return
        }
        await pb.collection('bi_protect_fields').create({
          field_key: key,
          field: BI_ROW_FIELD_BY_KEY[key]?.field ?? '',
          note: '',
        })
        protectedKeys.value = new Set([...protectedKeys.value, key])
      } else {
        const rec = await pb.collection('bi_protect_fields').getFirstListItem<{ id: string }>(
          pb.filter('field_key = {:k}', { k: key }),
        )
        await pb.collection('bi_protect_fields').delete(rec.id)
        const next = new Set(protectedKeys.value)
        next.delete(key)
        protectedKeys.value = next
      }
    } catch (error) {
      protectError.value = '保存失败（写权限仅限超级管理员 / 审批角色）: ' + errorMessage(error)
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

  /**
   * 导出用的列：与表格**同一份**口径 —— 当前顺序、当前显隐、当前标题与列宽。
   *
   * 不要直接把行对象丢给 xlsx：`json_to_sheet` 会拿**第一行对象的键顺序**当表头，
   * 那是 PB 记录的原始字段顺序（id / created / data / 中文列名…），
   * 与页面上看到的列顺序、显隐完全对不上（见 utils/exportExcel 的说明）。
   */
  function exportColumns (): ExportColumn[] {
    return [
      ...visibleFields.value.map(f => ({ key: f.key, title: f.title, width: widthOf(f.key) })),
      // 处理情况不在字段清单里（人工列，见 utils/handleStatus），但它显示在右侧固定列上，
      // 导出必须跟着出去 —— 否则"筛了淘汰再导"，导出的文件里看不出哪些是淘汰。
      { key: HANDLE_STATUS_KEY, title: HANDLE_STATUS_KEY, width: 96 },
      // 淘汰团队同样不在字段清单里（审批自动追加，见 utils/eliminateTeams），跟着导出
      { key: ELIMINATE_TEAMS_KEY, title: ELIMINATE_TEAMS_KEY, width: 120 },
    ]
  }

  /** 导出进行中标记：「导出」与「导出勾选」共用，入口处挡掉重复点击 */
  const exporting = ref(false)

  /**
   * 导出：按**当前生效的筛选条件**从 PB 取全量（不是只导当前那一页）。
   * 取回来的是中文 key 的行，与上传导入用的是同一套列名，可以来回倒。
   * 任务状态筛选（A2）同样遵守 —— 否则"界面筛过的"和"导出出去的"两处口径不一致。
   */
  async function exportToExcel () {
    if (exporting.value) return
    exporting.value = true
    loading.value = true
    try {
      const all = await fetchAllBiRows(currentQuery({
        page: undefined,
        perPage: undefined,
        ...(await taskStatusQueryOf(applied.value.taskStatus)),
      }))
      await exportExcel(all.map(item => formatDatas(item)), '导出数据', exportColumns())
    } catch (error) {
      console.error('[setDatas] 导出失败:', error)
      appStore.notify(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      exporting.value = false
      loading.value = false
    }
  }

  /**
   * A4：只导出勾选的行。
   *
   * 按 PB 记录 id 精确反查（matchAny 拼 `id = xxx` 的 OR 组），不靠当前页内存里的行快照 ——
   * 勾选可以横跨多页，页面 rows 里只有当前页那批。
   */
  async function exportSelectedToExcel () {
    const ids = taskStarter.selectedIds.value
    if (ids.length === 0 || exporting.value) return
    exporting.value = true
    loading.value = true
    try {
      const all = await fetchAllBiRows(currentQuery({
        page: undefined,
        perPage: undefined,
        matchAny: [{ column: 'id', values: ids }],
      }))
      await exportExcel(all.map(item => formatDatas(item)), '导出数据', exportColumns())
    } catch (error) {
      console.error('[setDatas] 导出勾选失败:', error)
      appStore.notify(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      exporting.value = false
      loading.value = false
    }
  }

  function setFullScreen () {
    fullSceen.value = !fullSceen.value
    isEditorFullscreen.value = fullSceen.value
  }

  // 表格高度改由 flex 布局分配（.sd-body 锁高 + 表格 height="100%"），
  // 不再用视口 calc 手工预留量——筛选卡/提示行的实际高度变了数字就失真。

  // 离开页面必须还原：isEditorFullscreen 是跨组件共享的，
  // 不还原的话顶栏和侧边栏会一直藏着，整个应用都回不来。
  // 列宽拖拽的 window 级监听与防抖定时器在公共层里，统一 dispose。
  onBeforeUnmount(() => {
    isEditorFullscreen.value = false
    disposeLayout()
  })

  onMounted(() => document.body.classList.add('data-table-page'))
  onBeforeUnmount(() => document.body.classList.remove('data-table-page'))

  /** 「任务状态」列的 key（不在 PRODUCT_FIELDS 里，是表格另外关联算出来的，见 useTaskStarter） */
  const TASK_STATUS_KEY = '__task_status__'

  // 「测算」入口列的 key（同任务状态列一样是表格自造列，不是 bi_rows 的字段）
  const LOSS_CALC_KEY = '__loss_calc__'

  const router = useRouter()

  /**
   * 处理情况保存成功后**就地**改写这一行。
   *
   * 为什么不整页重查：翻页 / 排序都得重来一遍，点一格就跳位置很难用；
   * 而这一列不参与任何服务端计算的展示值（任务状态是另算的），改内存与库里是一致的。
   * rows 里那份是格式化过的副本、rawRows 里是原始行 —— 建单快照读后者，两处都要改。
   */
  function onHandleStatusUpdated (rowId: unknown, value: HandleStatus) {
    const id = String(rowId ?? '')
    if (!id) return
    const row = rows.value.find(r => String(r.id) === id)
    if (row) row[HANDLE_STATUS_KEY] = value
    const raw = rawRows.value[id]
    if (raw) raw[HANDLE_STATUS_KEY] = value
  }

  /** 进入该行的损失测算页（决策前模拟），按 PB 记录 id 传参 */
  function openLossCalc (id: unknown) {
    void router.push({ path: '/lossCalc', query: { id: String(id) } })
  }

  /**
   * A1：点任务状态 chip 直达该行的审批单（approvalPage 支持 `?order_no=` 深链）。
   * 「未开启任务」没有单可看（orderNo 为空），模板里根本不会给它挂可点样式，这里再兜一道。
   */
  function openOrder (rowId: unknown) {
    const orderNo = taskOf(rowId).orderNo
    if (!orderNo) return
    void router.push({ path: '/approvalPage', query: { order_no: orderNo } })
  }

  /** 表格右侧的固定列：处理情况 + 任务状态 + 测算入口（字段列在 layout.fieldHeaders 里）。
   * Vuetify 4 的 fixed: 'end' 自带 position: sticky / right: 0 / 背景色 / 左分隔线，不用另写样式。
   * 数组顺序 = 从左到右（更靠后的 end 列贴右边缘，偏移自动累加）。 */
  const headers = computed<HeaderSpec[]>(() => [
    // 处理情况：人工标记列，常点常改 —— 钉在右侧，翻到第几列都不用横向找
    {
      title: HANDLE_STATUS_KEY,
      key: HANDLE_STATUS_KEY,
      sortable: true,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 96,
      minWidth: 96,
    },
    // 淘汰团队：审批「不接收」自动追加的流程维护列，与处理情况并排钉在右侧
    {
      title: ELIMINATE_TEAMS_KEY,
      key: ELIMINATE_TEAMS_KEY,
      sortable: true,
      align: 'center' as const,
      fixed: 'end' as const,
      width: 120,
      minWidth: 120,
    },
    // 任务状态：永远排在最后、固定在右侧。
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
   * 表格实际用的表头 = 复选框列 + 字段列 + 右侧固定列。
   *
   * ⚠️ 字段列必须紧跟复选框列：列宽拖拽靠 `LEADING_COLUMNS` 把 th 下标减 1 映射回
   * **字段列**（见 useDataTableLayout 的 resizeTargetOf），中间多插一列映射会整体错位一格。
   */
  const tableHeaders = computed(() => [SELECT_HEADER, ...fieldHeaders.value, ...headers.value])
  // 排序改为**服务端**做（见 onTableOptions → sortBy → PB 的 sort 参数）：
  // 分页之后客户端排序只能排当前页，那是错的。
  // 也因此不再需要「收集数值列 + 自定义比较器」那套 —— PB 按真列的原生类型排，
  // 比原来把千分位字符串解析回数字再比更准。

  const SEARCH_FIELDS = ['SKU', 'SPU', '主MODEL', '产品名称']

  /** 日期范围按哪一列过滤。BI 返回 'YYYY-MM-DD' 字符串，可直接按字典序比大小 */
  const DATE_FILTER_FIELD = '最早开售日期-SKU'

  /** 参与下拉筛选的字段 key（type / model / lamp 本页未启用，见下方注释掉的配置） */
  type SelectKey
    = | 'sale' | 'manager' | 'department' | 'remain' | 'category1' | 'category2'
      | 'group' | 'platform' | 'warehouse' | 'handle'

  const SELECT_CONFIGS: { key: SelectKey, field: string, mode: 'eq' | 'includes', options?: readonly string[] }[] = [
    { key: 'sale', field: '供应商', mode: 'eq' },
    // { key: 'model', field: '主MODEL', mode: 'eq' },
    { key: 'manager', field: '组长', mode: 'eq' },
    { key: 'department', field: '部门', mode: 'eq' },
    // 评估状态 = 「是否属于待评估库存」这一列（PB 列 is_dead，取值「待评估 / 无需评估」）。
    // 这里以前写的是 '评估状态'，它在字段映射表里不存在 —— 下拉选项恒为空、条件被静默丢弃，
    // 看着能选其实筛不动，所以必须用真实列名。
    { key: 'remain', field: '是否属于待评估库存', mode: 'eq' },
    { key: 'category1', field: '一级品类', mode: 'eq' },
    { key: 'category2', field: '二级品类', mode: 'eq' },
    // { key: 'lamp', field: '是否属于灯具', mode: 'eq' },
    { key: 'group', field: '团队', mode: 'eq' },
    { key: 'platform', field: '平台', mode: 'eq' },
    { key: 'warehouse', field: '仓位', mode: 'eq' },
    // 处理情况：人工标记列，选项固定两个（不去 DISTINCT —— 没人标过时下拉就该是空的）
    { key: 'handle', field: HANDLE_STATUS_KEY, mode: 'eq', options: HANDLE_STATUS_OPTIONS },
  ]

  /* ==================== 从 PocketBase 读（服务端分页 / 排序 / 筛选） ==================== */

  /*
   * 筛选公共层：下拉 / 任务状态的草稿两段式、facets 选项、生效 chips 都在里面。
   * 「确认」或点掉 chips 后由 onApplied 通知页面 —— 翻回第 1 页并重新查
   * （否则筛选后会停在越界的空白页）。
   */
  const filters = useBiTableFilters({
    componentId: COMPONENT_ID,
    selectConfigs: SELECT_CONFIGS,
    onApplied: () => {
      page.value = 1
      void loadPage()
    },
  })
  const {
    applied, appliedChips,
    applyFilters: applyFilterDrafts, resetFilters: resetFilterDrafts,
    activeFilterCount: appliedDraftCount,
    loadFacets, selectControls,
  } = filters

  /*
   * 控件绑定的**草稿**：下拉 / 任务状态在筛选公共层里；搜索词与日期范围由页面自管，
   * 并进同一个对象给模板绑（模板上仍是一个 draft，绑定不用分家）。
   * 公共层的 draft 是 reactive 对象，直接合并引用即可 —— 绑定与快照都落在同一份上。
   */
  const draft = Object.assign(filters.draft, { search: '', dateRange: [] as Date[] })

  /** 搜索词 / 日期范围的生效快照（与下拉类条件的「确认」同一时刻刷新） */
  function snapshotSearch () {
    return { search: draft.search, dateRange: [...draft.dateRange] }
  }
  const appliedLocal = ref(snapshotSearch())

  /** 生效条件个数（下拉 / 任务状态在公共层里数，搜索词 / 日期范围在这里数） */
  const activeFilterCount = computed(() => {
    let n = appliedDraftCount.value
    if (appliedLocal.value.search.trim()) n++
    if (appliedLocal.value.dateRange.length > 0) n++
    return n
  })

  /** 「确认」：草稿（下拉 / 任务状态 + 搜索 / 日期）转生效，回到第 1 页并重新查 */
  function applyFilters () {
    appliedLocal.value = snapshotSearch()
    applyFilterDrafts()
  }

  /** 「重置」：清空全部条件（下拉 / 任务状态在公共层清，搜索 / 日期在这里清） */
  function resetFilters () {
    draft.search = ''
    draft.dateRange = []
    appliedLocal.value = snapshotSearch()
    resetFilterDrafts()
  }

  /**
   * 把当前**已生效**的筛选条件翻译成 PB 查询。
   * 列名必须用 ASCII 列名（见 api.ts 的 biColumnOf），否则 PB 会报「字段不存在」。
   * 任务状态筛选（A2）由调用方先 await taskStatusQueryOf(...) 拼进 extra
   * —— 它要先反查关联单（异步），见 loadPage。
   */
  function currentQuery (extra: Partial<BiRowQuery> = {}): BiRowQuery {
    const f = applied.value
    const local = appliedLocal.value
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
    const from = local.dateRange[0]
    const to = local.dateRange.at(-1)
    return {
      componentId: COMPONENT_ID,
      page: page.value,
      perPage: itemsPerPage.value,
      ...(sortBy.value ? { sort: sortBy.value } : {}),
      equals,
      contains,
      search: { columns: searchColumns, value: local.search },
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
    loading.value = true
    fetchError.value = ''
    try {
      /*
       * query 挪进 try 里构造：任务状态筛选（A2）要先反查关联单（异步），
       * 反查失败 / 条件值超限时走下面同一个 catch —— 把原因显示在页头，而不是静默不筛
       * （静默不筛最坑：用户以为筛过了，看到的其实是全部数据）。
       */
      const query = currentQuery(await taskStatusQueryOf(applied.value.taskStatus))
      const key = JSON.stringify(query)
      if (!force && key === lastQueryKey) return
      lastQueryKey = key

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
   * 重新读一遍。
   * @param force 忽略「参数没变」的短路，强制重查（刷新按钮 / 上传成功后用）
   */
  async function reload (force = false) {
    await Promise.all([loadFacets(force), loadPage(force)])
  }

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
      if (res.skippedInApproval) parts.push(`审批保护 ${res.skippedInApproval} 行（审批中/已通过，未覆盖）`)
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

/* 列设置面板样式在公共组件 ColumnSettingsDialog 里（两页共用一份） */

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

/*
 * 长标签的下拉（如「是否属于待评估库存」9 个汉字）：
 * .filter-bar 的常规档 96px 会把标签裁掉（可用宽度只有 64px），这一档单独放宽到
 * 144px（可用 112px ≥ 9 × 12px）。阈值取 4 个字 —— 本页其余筛选项最长 4 字。
 */
.sd-filters :deep(.filter-select--long) {
  width: 144px;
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

/* 字段保护清单：70 列两列铺开、可滚动（v-dialog scrollable 让卡体自己滚） */
.protect-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 16px;
  max-height: 46vh;
  overflow-y: auto;
  padding-right: 4px;
}

.protect-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  font-size: 12px;
  border-radius: 4px;
  cursor: pointer;
  user-select: none;
}

.protect-row:hover {
  background: color-mix(in srgb, var(--ig-surface) 70%, var(--ig-line));
}

.protect-row input {
  accent-color: rgb(var(--v-theme-primary));
  flex: none;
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
  /* 自绘暗灰光标（--ig-cursor-resize）：原生 col-resize 由系统主题绘制，明亮主题下白箭头在白表头上看不清 */
  cursor: var(--ig-cursor-resize);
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
  /* 宽度随内容自适应（选项 20/50/100/200，最多 3 个字 + 下拉箭头），写死 px 会截断 */
  width: fit-content;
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
