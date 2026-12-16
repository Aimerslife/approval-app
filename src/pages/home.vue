<template>
  <!-- ig 网格背景容器（indigo-grid.scss）：网格与光晕只铺内容区，不穿透左侧导航 -->
  <div ref="pageEl" class="ig-page">
    <!-- 设计系统页头：渐变短线 + 眉标胶囊 + 主标题（规范见 indigo-grid-design-system.md §7） -->
    <header class="ig-header">
      <div class="ig-header-main">
        <div class="ig-hero-line" />
        <span class="ig-eyebrow"><span class="ig-pulse" />审批管理台</span>
        <h1 class="ig-title">审批<span class="ig-hl">时效管理</span></h1>
        <p class="ig-sub">按「本环节等待」排优先级，超时单一键催到当前审批人；点击行查看链路详情。</p>

        <div class="ig-meta-row">
          <span class="ig-pill">在办 {{ pendingRows.length }}</span>
          <span class="ig-pill" :class="{ 'kpi-pill--alert': overdueBase.length > 0 }">超时 {{ overdueBase.length }}</span>
          <span class="ig-pill">已办结 {{ historyRows.length }}</span>
          <span class="ig-pill">催办冷却 {{ pushRules.nudgeCooldownHours }}h</span>
        </div>
      </div>

      <!--
        圆弧按钮组页签（原 v-tabs 改造，样式 ig-seg 见 indigo-grid.scss）：置于页面最顶部。
        页签定义收拢成 segTabs，与下方吸顶横条（ig-seg-dock）共用——加页签只改一处。
      -->
      <nav ref="segNav" aria-label="审批单切换" class="ig-seg" role="tablist">
        <button
          v-for="t in segTabs"
          :key="t.value"
          :aria-selected="tab === t.value"
          class="ig-seg-btn"
          :class="{ 'ig-seg-btn--on': tab === t.value }"
          role="tab"
          type="button"
          @click="setSegTab(t.value)"
        >
          <v-icon :icon="t.icon" size="16" />
          {{ t.label }}
        </button>
      </nav>
    </header>

    <!--
      吸顶横条：「划到表格顶部」（页头胶囊被固定系统栏盖住）时出现的全宽切换条。
      本体 fixed 定位，left/width/top 由 syncSegDock 按内容列精确写入（避开左侧固定导航）；
      出现/收起由 IntersectionObserver 盯页头胶囊决定（不挂 scroll 监听）。
      外壳负责裁剪（滑入滑出动画不越过系统栏），真正的横条样式在 .ig-seg-dock-bar。
    -->
    <div
      ref="segBar"
      class="ig-seg-dock"
      :class="{ 'ig-seg-dock--show': segDocked }"
    >
      <div class="ig-seg-dock-bar">
        <nav aria-label="审批单切换（吸顶横条）" class="ig-seg" role="tablist">
          <button
            v-for="t in segTabs"
            :key="t.value"
            :aria-selected="tab === t.value"
            class="ig-seg-btn"
            :class="{ 'ig-seg-btn--on': tab === t.value }"
            role="tab"
            type="button"
            @click="setSegTab(t.value)"
          >
            <v-icon :icon="t.icon" size="16" />
            {{ t.label }}
          </button>
        </nav>
      </div>
    </div>

    <v-tabs-window v-model="tab">
      <v-tabs-window-item value="overview">
        <v-container class="ig-page" fluid>
          <!-- KPI 卡片：点一下就把「在办 / 超时 / 滞留 / 今日新增」筛出来，省得再开筛选条 -->
          <div class="d-flex flex-wrap ga-3 mt-3">
            <v-sheet
              v-for="card in kpiCards"
              :key="card.key"
              class="ig-card kpi-card pa-4"
              @click="onKpiClick(card.key)"
            >
              <div class="kpi-label">{{ card.label }}</div>

              <div class="kpi-value">
                {{ card.value }}<span class="kpi-unit">{{ card.unit }}</span>
              </div>

              <div class="kpi-hint">{{ card.hint }}</div>
            </v-sheet>
          </div>

          <v-row class="mt-4">
            <v-col cols="12" md="6">
              <v-sheet class="ig-card pa-4 h-100">
                <div class="d-flex align-center justify-space-between mb-3">
                  <div class="text-app-head font-bold">堵点 · 按环节</div>
                  <span class="text-app-xs text-medium-emphasis">超时单数 → 最长等待</span>
                </div>

                <div v-if="bottlenecks.steps.length === 0" class="text-app-sm text-medium-emphasis py-6 text-center">
                  当前没有在办的审批单
                </div>

                <div v-for="b in bottlenecks.steps" :key="b.name" class="bottleneck-row">
                  <span class="bottleneck-name">{{ b.name }}</span>
                  <span class="bottleneck-bar"><span :style="{ width: `${b.barPct}%` }" /></span>
                  <span class="bottleneck-meta">{{ b.count }} 单 · 超时 {{ b.overdue }} · 最长 {{ b.maxWait }}h</span>
                </div>
              </v-sheet>
            </v-col>

            <v-col cols="12" md="6">
              <v-sheet class="ig-card pa-4 h-100">
                <div class="d-flex align-center justify-space-between mb-3">
                  <div class="text-app-head font-bold">堵点 · 按部门</div>
                  <span class="text-app-xs text-medium-emphasis">超时单数 → 最长等待</span>
                </div>

                <div v-if="bottlenecks.depts.length === 0" class="text-app-sm text-medium-emphasis py-6 text-center">
                  当前没有在办的审批单
                </div>

                <div v-for="b in bottlenecks.depts" :key="b.name" class="bottleneck-row">
                  <span class="bottleneck-name">{{ b.name }}</span>
                  <span class="bottleneck-bar"><span :style="{ width: `${b.barPct}%` }" /></span>
                  <span class="bottleneck-meta">{{ b.count }} 单 · 超时 {{ b.overdue }} · 最长 {{ b.maxWait }}h</span>
                </div>
              </v-sheet>
            </v-col>
          </v-row>

          <v-sheet class="ig-card pa-4 mt-4">
            <div class="d-flex flex-wrap align-center justify-space-between ga-2">
              <div>
                <div class="text-app-head font-bold">需要马上处理</div>
                <div class="text-app-xs text-medium-emphasis">按本环节等待从久到近，最多列 8 张</div>
              </div>

              <v-btn
                color="primary"
                :disabled="overdueBase.length === 0"
                :loading="nudgeBusy"
                prepend-icon="mdi-bell-ring-outline"
                size="small"
                variant="flat"
                @click="nudgeAllOverdue"
              >
                一键催全部超时（{{ overdueBase.length }}）
              </v-btn>
            </div>

            <v-table class="mt-2" density="compact">
              <thead>
                <tr>
                  <th>审批单号</th>
                  <th>环节</th>
                  <th>当前审批人</th>
                  <th>本环节等待</th>
                  <th>时效档</th>
                  <th class="text-right">操作</th>
                </tr>
              </thead>

              <tbody>
                <tr v-for="row in urgentRows" :key="row.id">
                  <td class="font-bold">
                    {{ row.order_no }}
                  </td>

                  <td>{{ row.progress }}</td>
                  <td>{{ row.approver }}</td>
                  <td :title="row.waitDetail">{{ row.waitHours }}h</td>

                  <td>
                    <v-chip :color="waitColorOf(row)" label size="x-small">{{ row.waitText }}</v-chip>
                  </td>

                  <td class="text-right">
                    <v-btn
                      color="primary"
                      :loading="nudgingIds.includes(row.id)"
                      size="x-small"
                      variant="text"
                      @click.stop="doNudge([row.id])"
                    >
                      催办
                    </v-btn>
                  </td>
                </tr>

                <tr v-if="urgentRows.length === 0">
                  <td class="text-app-sm text-medium-emphasis py-6 text-center" colspan="6">
                    没有超时单 —— 当前在办单都在时效阈值内
                  </td>
                </tr>
              </tbody>
            </v-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>

      <v-tabs-window-item value="pending">
        <v-container class="ig-page h-[calc(100vh-80px)]" fluid>
          <v-sheet class="overflow-hidden mt-3 p-4 ig-card">
            <div class="d-flex flex-wrap align-center justify-space-between ga-2">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">01</div>
                <div><h2>在办单</h2></div>
              </div>

              <div class="d-flex flex-wrap align-center ga-2">
                <v-switch
                  v-model="showGoodsColumns"
                  color="primary"
                  density="compact"
                  hide-details
                  :label="showGoodsColumns ? '商品列已显示' : '显示商品列'"
                />

                <v-btn
                  :disabled="selectedPending.length === 0"
                  :loading="nudgeBusy"
                  prepend-icon="mdi-bell-ring-outline"
                  size="small"
                  variant="tonal"
                  @click="doNudge(selectedPending)"
                >
                  催办选中（{{ selectedPending.length }}）
                </v-btn>
                <!-- 清空**进行中**的单：确认框里要先输入「删除」，权限由服务端校验 -->
                <v-btn
                  v-if="canDelete"
                  color="error"
                  prepend-icon="mdi-delete-sweep-outline"
                  size="small"
                  variant="text"
                  @click="pendingClearDialog?.open()"
                >
                  清空
                </v-btn>
              </div>
            </div>
            <!-- 同一个 `approver` 字段在在办单里是「当前审批人」（表格列与筛选同口径） -->
            <ApprovalFilterBar
              :dirty="pendingDirty"
              :filters="pendingDraft"
              :options="filterOptionsMap"
              :select-keys="pendingFilterKeys"
              :select-labels="{ approver: '当前审批人' }"
              @apply="applyPendingFilters"
              @patch="patchPendingFilters"
              @reset="resetPendingFilters"
            />
            <!-- 表头上的生效筛选：草稿改了没按「搜索」不会出现在这里（口径与表格筛选一致） -->
            <div v-if="pendingChips.length > 0" class="d-flex flex-wrap align-center ga-1 mt-2">
              <span class="text-app-xs text-medium-emphasis">生效筛选</span>

              <v-chip
                v-for="chip in pendingChips"
                :key="chip.key"
                closable
                label
                size="x-small"
                variant="tonal"
                @click:close="removePendingFilter(chip.patch)"
              >
                {{ chip.label }}：{{ chip.text }}
              </v-chip>
            </div>

            <v-divider class="mt-3" />
            <!-- 首屏 / 刷新时：一条细进度条（表格自带的 loading 遮罩只盖住表体，顶部这条更显眼） -->
            <!-- <v-progress-linear v-if="loading" class="mt-2" color="primary" height="2" indeterminate /> -->
            <v-data-table
              v-model="selectedPending"
              v-model:page="pendingPage"
              border
              class="text-app-body"
              density="compact"
              fixed-footer
              fixed-header
              :headers="pendingHeaders"
              hover
              item-value="id"
              :items="pendingListWithResp"
              :items-per-page="itemsPerPage"
              items-per-page-text="每页条数"
              :loading="loading"
              show-select
              :sort-by="[{ key: 'waitHours', order: 'desc' }]"
              striped="odd"
              @click:row="handleRowClick"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState
                  :error="error"
                  :filter-count="pendingChips.length"
                  hint="当前没有在办的审批单"
                  @clear-filters="resetPendingFilters"
                  @retry="load"
                />
              </template>

              <template #item.order_no="{ item }">
                <span class="d-inline-flex align-center ga-1">
                  <span class="font-bold">{{ item.order_no }}</span>
                  <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
                  <FlowScopeChip :scope="item.flowScope" />
                </span>
              </template>

              <template #bottom>
                <div class="text-center pt-2">
                  <v-pagination v-model="pendingPage" :length="pendingPageCount" />
                </div>
              </template>

              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" label size="x-small">{{ item.statusText }}</v-chip>
              </template>
              <!-- 本环节等待：数值来自 approvalRows 的 waitHours，悬浮说明给出判据（多久 / 对着哪个阈值） -->
              <template #item.waitHours="{ item }">
                <span :title="item.waitDetail">{{ item.waitHours }}h</span>
              </template>
              <!-- 时效档：阈值取「提醒设置」里的超时阈值（本页拉到规则后在 decorateRow 里重算） -->
              <template #item.waitText="{ item }">
                <v-chip :color="waitColorOf(item)" label size="x-small">{{ item.waitText }}</v-chip>
              </template>
              <!-- 最近催办：服务端催办日志里这张单上次被成功催办的时刻 -->
              <template #item.nudgeAt="{ item }">
                <span v-if="item.nudgeAt" :title="formatDate(item.nudgeAt)">
                  {{ formatTimeDiff(item.nudgeAt) }}前
                </span>

                <span v-else class="text-medium-emphasis">未催办</span>
              </template>
              <!-- 责任划分：本单原因对应的各部门摊责（「运营承担40%，开发承担60%」；没配规则时空） -->
              <template #item.respText="{ item }">
                <span :title="item.respText">{{ item.respText }}</span>
              </template>

              <template #item.created="{ value }">
                {{ formatDate(value) }}
              </template>

              <template #item.actions="{ item }">
                <v-btn
                  color="primary"
                  :loading="nudgingIds.includes(item.id)"
                  size="small"
                  variant="text"
                  @click.stop="doNudge([item.id])"
                >
                  催办
                </v-btn>

                <v-btn color="primary" variant="text" @click.stop="goApproval(item)">
                  <span class="text-app-head">审批</span>
                </v-btn>

                <!-- 删除审批单：按钮里自带权限判断（只有超级管理员看得见）与确认框 -->
                <DeleteOrderButton :row="item" @deleted="onOrderDeleted" @error="onDeleteFailed" />
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>

      <v-tabs-window-item value="overdue">
        <v-container class="ig-page h-[calc(100vh-80px)]" fluid>
          <v-sheet class="overflow-hidden mt-3 p-4 ig-card">
            <div class="d-flex flex-wrap align-center justify-space-between ga-2">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">02</div>
                <div><h2>超时单</h2></div>
              </div>

              <div class="d-flex flex-wrap align-center ga-2">
                <v-btn
                  :disabled="selectedOverdue.length === 0"
                  :loading="nudgeBusy"
                  prepend-icon="mdi-bell-ring-outline"
                  size="small"
                  variant="tonal"
                  @click="doNudge(selectedOverdue)"
                >
                  催办选中（{{ selectedOverdue.length }}）
                </v-btn>

                <v-btn
                  color="primary"
                  :disabled="overdueBase.length === 0"
                  :loading="nudgeBusy"
                  prepend-icon="mdi-bell-alert-outline"
                  size="small"
                  variant="flat"
                  @click="nudgeAllOverdue"
                >
                  一键催全部超时（{{ overdueBase.length }}）
                </v-btn>
              </div>
            </div>

            <p class="text-app-xs text-medium-emphasis mt-1">
              超时阈值取「提醒设置」里的 {{ pushRules.overdueHours }} 个工作日小时；5 个工作日以上算滞留。
              催办按审批人合并成一人一条，同一审批人 {{ pushRules.nudgeCooldownHours }} 小时内不会重复收到。
            </p>

            <v-divider class="mt-3" />

            <v-data-table
              v-model="selectedOverdue"
              v-model:page="overduePage"
              border
              class="text-app-body"
              density="compact"
              fixed-footer
              fixed-header
              :headers="overdueHeaders"
              hover
              item-value="id"
              :items="overdueListWithResp"
              :items-per-page="itemsPerPage"
              items-per-page-text="每页条数"
              :loading="loading"
              show-select
              :sort-by="[{ key: 'waitHours', order: 'desc' }]"
              striped="odd"
              @click:row="handleRowClick"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState
                  :error="error"
                  hint="当前没有超时的在办单"
                  @retry="load"
                />
              </template>

              <template #bottom>
                <div class="text-center pt-2">
                  <v-pagination v-model="overduePage" :length="overduePageCount" />
                </div>
              </template>

              <template #item.order_no="{ item }">
                <span class="d-inline-flex align-center ga-1">
                  <span class="font-bold">{{ item.order_no }}</span>
                  <FlowScopeChip :scope="item.flowScope" />
                </span>
              </template>

              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" label size="x-small">{{ item.statusText }}</v-chip>
              </template>

              <template #item.waitHours="{ item }">
                <span :title="item.waitDetail">{{ item.waitHours }}h</span>
              </template>

              <template #item.waitText="{ item }">
                <v-chip :color="waitColorOf(item)" label size="x-small">{{ item.waitText }}</v-chip>
              </template>

              <template #item.nudgeAt="{ item }">
                <span v-if="item.nudgeAt" :title="formatDate(item.nudgeAt)">
                  {{ formatTimeDiff(item.nudgeAt) }}前
                </span>

                <span v-else class="text-medium-emphasis">未催办</span>
              </template>

              <template #item.actions="{ item }">
                <v-btn
                  color="primary"
                  :loading="nudgingIds.includes(item.id)"
                  size="small"
                  variant="text"
                  @click.stop="doNudge([item.id])"
                >
                  催办
                </v-btn>

                <v-btn color="primary" variant="text" @click.stop="goApproval(item)">
                  审批
                </v-btn>
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>

      <v-tabs-window-item value="nudge">
        <v-container class="ig-page" fluid>
          <v-sheet class="overflow-hidden mt-3 p-4 ig-card">
            <div class="d-flex align-center justify-space-between">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">03</div>
                <div><h2>催办记录</h2></div>
              </div>

              <v-btn
                :loading="nudgeLogLoading"
                prepend-icon="mdi-refresh"
                size="small"
                variant="text"
                @click="loadNudgeLog"
              >
                刷新
              </v-btn>
            </div>

            <p class="text-app-xs text-medium-emphasis mt-1">
              只保留本次 app server 启动以来的手动催办（重启即清空）；失败与冷却跳过也会记一条，便于核对。
            </p>

            <v-alert
              v-if="nudgeError"
              class="mt-2"
              density="compact"
              type="warning"
              variant="tonal"
            >
              {{ nudgeError }}
            </v-alert>

            <v-divider class="mt-3" />

            <v-data-table
              border
              class="text-app-body"
              density="compact"
              fixed-header
              :headers="nudgeHeaders"
              hover
              :items="nudgeLogRows"
              :items-per-page="50"
              items-per-page-text="每页条数"
              :loading="nudgeLogLoading"
              striped="odd"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState hint="本次服务启动以来还没有手动催办" />
              </template>

              <template #item.at="{ value }">
                {{ formatDate(value) }}
              </template>

              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" label size="x-small">{{ item.status }}</v-chip>
              </template>

              <template #item.note="{ item }">
                <span class="text-app-xs" :title="item.note">{{ item.note || '—' }}</span>
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>

      <v-tabs-window-item value="history">
        <v-container class="ig-page h-[calc(100vh-80px)]" fluid>
          <v-sheet class="p-3 mt-3 ig-card">
            <div class="d-flex align-center justify-space-between">
              <div class="ig-sec-head ig-sec-head--card">
                <div class="ig-sec-num">04</div>
                <div><h2>历史审批单</h2></div>
              </div>
              <!-- 清空**已办结**的单（通过 / 驳回）；进行中的单不在此列，见服务端的 HISTORY_FILTER -->
              <v-btn
                v-if="canDelete"
                color="error"
                prepend-icon="mdi-delete-sweep-outline"
                size="small"
                variant="text"
                @click="historyClearDialog?.open()"
              >
                清空
              </v-btn>
            </div>

            <ApprovalFilterBar
              :dirty="historyDirty"
              :filters="historyDraft"
              :options="filterOptionsMap"
              :select-keys="historyFilterKeys"
              :select-labels="{ approver: '最后办理人' }"
              @apply="applyHistoryFilters"
              @patch="patchHistoryFilters"
              @reset="resetHistoryFilters"
            />

            <div v-if="historyChips.length > 0" class="d-flex flex-wrap align-center ga-1 mt-2">
              <span class="text-app-xs text-medium-emphasis">生效筛选</span>

              <v-chip
                v-for="chip in historyChips"
                :key="chip.key"
                closable
                label
                size="x-small"
                variant="tonal"
                @click:close="removeHistoryFilter(chip.patch)"
              >
                {{ chip.label }}：{{ chip.text }}
              </v-chip>
            </div>

            <v-divider class="mt-3" />

            <v-data-table
              v-model:page="historyPage"
              border
              class="text-app-body"
              density="compact"
              fixed-footer
              fixed-header
              :headers="historyHeaders"
              hover
              :items="historyListWithResp"
              :items-per-page="itemsPerPage"
              :items-per-page-options="[20, 50, 100, 200]"
              items-per-page-text="每页条数"
              :loading="loading"
              striped="odd"
              @click:row="handleRowClick"
            >
              <template #loading><TableEmptyState skeleton /></template>

              <template #no-data>
                <TableEmptyState
                  :error="error"
                  :filter-count="historyChips.length"
                  hint="当前没有已办结的审批单"
                  @clear-filters="resetHistoryFilters"
                  @retry="load"
                />
              </template>

              <template #bottom>
                <div class="text-center pt-2">
                  <v-pagination v-model="historyPage" :length="historyPageCount" />
                </div>
              </template>

              <template #item.order_no="{ item }">
                <span class="d-inline-flex align-center ga-1">
                  <span class="font-bold">{{ item.order_no }}</span>
                  <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
                  <FlowScopeChip :scope="item.flowScope" />
                </span>
              </template>
              <!-- 与当前审批单 tab 用同一套状态映射（原来两个 tab 的驳回一个 warning 一个 error） -->
              <template #item.status="{ item }">
                <v-chip :color="item.statusColor" size="small">{{ item.statusText }}</v-chip>
              </template>
              <!-- 责任划分：本单原因对应的各部门摊责（「运营承担40%，开发承担60%」；没配规则时空） -->
              <template #item.respText="{ item }">
                <span :title="item.respText">{{ item.respText }}</span>
              </template>

              <template #item.created="{ value }">
                {{ formatDate(value) }}
              </template>
              <!-- 最后的审批结论：只有走完流程的单有内容；悬浮看办理人 / 意见 / 时间 -->
              <template #item.conclusion="{ item }">
                <span :title="item.conclusionDetail">{{ item.conclusion }}</span>
              </template>

              <template #item.actions="{ item }">
                <DeleteOrderButton :row="item" @deleted="onOrderDeleted" @error="onDeleteFailed" />
              </template>
            </v-data-table>
          </v-sheet>
        </v-container>
      </v-tabs-window-item>
    </v-tabs-window>
  </div>

  <v-navigation-drawer
    v-model="setOpen"
    location="right"
    permanent
    temporary
    width="1200"
  >
    <!--
      抽屉内容 = 与「我的审批单」右栏**共用同一个组件**（头部 / 单据信息 / 时间线 / 办理栏）。
      原来这块是手写的一份，和 my 的右栏各写一套口径，改一处就漂。
      外层只负责给宽高与关闭行为，内部自己排「头部固定 + 内容滚 + 办理栏贴底」。
    -->
    <ApprovalDetailView
      :closable="true"
      :has-next="hasNextStep"
      :has-prev="hasPrevStep"
      :index="selectedIndex + 1"
      :order="selectedOrder"
      :total="visibleRows.length"
      @close="setClose"
      @next="nextStep"
      @prev="backStep"
      @select="handleSelect"
      @submit="onDrawerSubmit"
      @submit-independent="onDrawerIndependentSubmit"
    />
  </v-navigation-drawer>

  <!--
    两个「清空」确认框：同一个组件、只换 scope（清的是哪一类由服务端按 status 精确筛）。
    实例分开挂（而不是一个实例切 scope）：一起打开时状态不会互相串。
  -->
  <DeleteAllOrdersDialog
    ref="pendingClearDialog"
    scope="pending"
    @deleted="onOrdersCleared"
    @error="onDeleteFailed"
  />

  <DeleteAllOrdersDialog
    ref="historyClearDialog"
    scope="history"
    @deleted="onOrdersCleared"
    @error="onDeleteFailed"
  />

  <!-- 「数据修改」写库确认框（requireConfirm 卡片在提交时拉起，见 useNodeSubmit） -->
  <DataUpdateConfirmDialog ref="duConfirm" />
</template>

<script setup lang="ts">
  import type { IndependentSubmitPayload } from '@/composables/useNodeSubmit'
  import type { ApprovalChainItem, NodeSubmitPayload } from '@/types/approval'
  // 手动催办（真的发飞书）与催办记录：打的是 app server（3002），不是 PocketBase
  import {
    type DeleteHistorySummary,
    type DeleteOrderSummary,
    fetchNudgeLog,
    type NudgeDeliveryResult,
    type NudgeLogPayload,
    nudgeOrders,
    type NudgeResult,
  } from '@/api/api'
  // 与「我的审批单」右栏**共用同一个组件**：头部 / 单据信息 / 时间线 / 办理栏都在里面
  import ApprovalDetailView from '@/components/approval/ApprovalDetailView.vue'
  // 「数据修改」写库确认框：requireConfirm 卡片在提交时二次确认（见 useNodeSubmit 的 onDataUpdateConfirm）
  import DataUpdateConfirmDialog from '@/components/approval/DataUpdateConfirmDialog.vue'
  // 订单号旁的「内部 / 外部流转」标识（可见范围与判定口径见组件与 utils/approvalRuntime）
  import FlowScopeChip from '@/components/approval/FlowScopeChip.vue'
  import ApprovalFilterBar from '@/components/ApprovalFilterBar.vue'
  // 批量清空确认框（同一个组件按 scope 清「进行中」或「历史」，见其文件头）
  import DeleteAllOrdersDialog from '@/components/DeleteAllOrdersDialog.vue'
  // 操作栏的「删除审批单」：按钮内置权限判断与确认框（两个页面共用同一个组件）
  import DeleteOrderButton from '@/components/DeleteOrderButton.vue'
  // 表格空态/骨架：区分读取失败 / 筛选无结果 / 真没数据，并提供重试与清空筛选
  import TableEmptyState from '@/components/TableEmptyState.vue'
  // 抄送 / 转办的落库逻辑，与审批页共用同一份
  import { useApprovalSelect } from '@/composables/useApprovalSelect'
  // 取数 / 组装行 / 筛选：与 mine.vue 共用（原先两页各写一份，加一列要改两处）
  import { useApprovalTable } from '@/composables/useApprovalTable'
  import { drawerSet } from '@/composables/useEditorFullscreen'
  // 环节办理的落库逻辑与审批页共用同一份（原先这里只关弹窗+跳页，用户填的内容被丢弃）
  import { useIndependentSubmit, useNodeSubmit } from '@/composables/useNodeSubmit'
  import { useAppStore } from '@/stores/app'
  // 责任划分规则的全局缓存（表格「责任划分」列的句子从这里查；进场拉一次，多页共用）
  import { useResponsibilityStore } from '@/stores/responsibility'
  // 权限判定（清空按钮只给能删的角色看；真正拦住人的是服务端）
  import { useUserStore } from '@/stores/user'
  import {
    applyApprovalFilters,
    applyFilterPatch,
    type ApprovalFilters,
    createApprovalFilters,
    type FilterPatch,
    filtersEqual,
    isoDay,
    resetApprovalFilters,
    SELECT_FILTERS,
    type SelectFilterKey,
  } from '@/utils/approvalFilters'
  import {
    APPROVAL_PROGRESS_META,
    type ApprovalProgress,
    approvalProgressDetail,
    approvalProgressOf,
  } from '@/utils/approvalProgress'
  import { APPROVAL_TABLE_HEADERS, type ApprovalRow, toApprovalRow } from '@/utils/approvalRows'
  // 重算链路：只为了把 chain / stepIds / currentStep 交给 useApprovalSelect（详情视图内部自己算展示）
  import { runtimeOf } from '@/utils/approvalRuntime'
  import { errorMessage } from '@/utils/errorMessage'
  import { canAct } from '@/utils/permissions'
  // 推送规则：超时阈值决定「时效档」的档位；手动催办冷却决定造成了多久内不再重复发
  import { DEFAULT_PUSH_RULES, type PushRules } from '@/utils/pushRules'
  import { loadPushRules } from '@/utils/pushRulesStore'
  import { formatDate, formatTimeDiff } from '@/utils/utils'

  // 五个页签 = 同一批数据的五种看法：总览看时效、在办/超时看单、催办记录看动作、历史看归档。
  // 切换入口是页头右上角的圆弧按钮组（ig-seg），v-tabs-window 仍由这个 ref 驱动。
  type HomeTab = 'overview' | 'pending' | 'overdue' | 'nudge' | 'history'
  const tab = ref<HomeTab>('overview')

  /*
   * 页签入口统一（页头胶囊 + 吸顶横条共用）：定义收拢成 segTabs，切换走 setSegTab。
   */
  const segTabs = [
    { icon: 'mdi-view-dashboard-outline', label: '总览', value: 'overview' },
    { icon: 'mdi-clipboard-text-clock-outline', label: '在办单', value: 'pending' },
    { icon: 'mdi-alert-decagram-outline', label: '超时单', value: 'overdue' },
    { icon: 'mdi-bell-ring-outline', label: '催办记录', value: 'nudge' },
    { icon: 'mdi-history', label: '历史审批单', value: 'history' },
  ] as const

  function setSegTab (value: HomeTab) {
    tab.value = value
    // 各页签的页码各自保存；切页签一律从第 1 页看起（避免切回来停在筛选后才存在的页）
    pendingPage.value = 1
    overduePage.value = 1
    historyPage.value = 1
  }

  /*
   * 吸顶横条（「划到表格顶部时变换为横条切换」）：
   * 页头里的胶囊滚出视口顶（被固定系统栏盖住）时，页顶滑入一条全宽横条接管切换；
   * 滚回顶部后横条滑出，交互回到页头胶囊。出现时机用 IntersectionObserver 盯着
   * 页头胶囊本身（rootMargin 把视口顶收进系统栏高度），不挂 scroll 监听；
   * 横条的 left/width/top 用 ResizeObserver 盯页面根元素校准——左侧导航开合、
   * 窗口尺寸变化都会反映成 .ig-page 的矩形变化，横条跟着对齐内容列。
   */
  const segDocked = ref(false)
  const pageEl = ref<HTMLElement | null>(null)
  const segNav = ref<HTMLElement | null>(null)
  const segBar = ref<HTMLElement | null>(null)
  let segIO: IntersectionObserver | null = null
  let segRO: ResizeObserver | null = null

  /** 横条对齐内容列（.ig-page 的可视矩形），top 压在固定系统栏的下缘 */
  function syncSegDock () {
    const page = pageEl.value
    const bar = segBar.value
    if (!page || !bar)
      return
    const rect = page.getBoundingClientRect()
    bar.style.left = `${rect.left}px`
    bar.style.width = `${rect.width}px`
    const titlebar = document.querySelector('.app-titlebar') as HTMLElement | null
    bar.style.top = `${Math.max(0, Math.round(titlebar?.getBoundingClientRect().bottom ?? 0))}px`
  }

  function bindSegDock () {
    // 顶部收 44px（系统栏 36px + 余量）：胶囊底边越过这条线就算「滚到表格顶部」
    segIO = new IntersectionObserver(
      entries => {
        segDocked.value = !(entries[0]?.isIntersecting ?? true)
      },
      { rootMargin: '-44px 0px 0px 0px' },
    )
    if (segNav.value)
      segIO.observe(segNav.value)

    segRO = new ResizeObserver(syncSegDock)
    if (pageEl.value)
      segRO.observe(pageEl.value)
    syncSegDock()
  }

  function unbindSegDock () {
    segIO?.disconnect()
    segIO = null
    segRO?.disconnect()
    segRO = null
  }
  const open = shallowRef(false)
  const router = useRouter()
  const appStore = useAppStore()
  /*
   * 抽屉的显隐。
   *
   * 原来这里还 `&& tab.value === 'home'` —— 于是**历史审批单里点行也不会打开抽屉**，
   * 看不到它走过哪几环、为什么停。两个 tab 共用同一个抽屉，且抽屉内容对已办结的单
   * 天然是只读的（见模板里 `can-handle` 的说明），所以不再按 tab 区分。
   * ⚠️ 折叠式侧边栏（drawerSet）由 handleRowClick / setClose 管，不在这里做。
   */
  const setOpen = computed(() => open.value)
  /** 两个 tab 各自的分页：切换 / 应用筛选时回第 1 页，互不串页 */
  const pendingPage = ref(1)
  const overduePage = ref(1)
  const historyPage = ref(1)
  const itemsPerPage = ref(15)
  /** 是否显示商品列（SKU / 主MODEL / 平台）：管理视图默认只看时效，商品字段按需展开 */
  const showGoodsColumns = ref(false)

  /**
   * 表格列：与 mine.vue 共用一份定义（加一列只改 utils/approvalRows）。
   *
   * 「审批结论」只对**走完流程**的单有内容（见 toApprovalRow），所以在**当前审批单**那张表里
   * 不摆它 —— 摆着会是一整列 '—'；历史那张表用完整列。
   */
  /**
   * 管理视图的表格列：**围绕"压了多久、该催谁"**排，而不是商品明细。
   *
   * 与历史表（归档视角，用 APPROVAL_TABLE_HEADERS）刻意分开：
   *   · 「本环节等待」是这一页的主排序键（默认倒序，最久的在最上面）；
   *   · 「时效档」把等待折算成 正常 / 超时 / 滞留，扫一眼就知道哪几张要动手；
   *   · 「最近催办」来自服务端催办日志，避免同一张单刚催过又被催一遍；
   *   · 商品字段（SKU / 主MODEL / 平台）默认收起，需要核对货号时再打开。
   */
  interface AdminHeader {
    title: string
    key: string
    align?: 'start' | 'center' | 'end'
    width?: number
    nowrap?: boolean
    fixed?: 'start' | 'end'
    sortable?: boolean
  }

  const adminHeaders = computed<AdminHeader[]>(() => {
    const goods: AdminHeader[] = showGoodsColumns.value
      ? [
        { title: 'SKU', key: 'sku', width: 160, nowrap: true },
        { title: '主MODEL', key: '主MODEL', width: 130, nowrap: true },
        { title: '平台', key: '平台', width: 80, nowrap: true },
      ]
      : []
    return [
      { title: '审批单号', key: 'order_no', width: 150, nowrap: true, fixed: 'start' },
      ...goods,
      { title: '部门', key: '部门', width: 84, nowrap: true },
      { title: '发起人', key: 'creatorName', width: 84, nowrap: true },
      { title: '环节进度', key: 'progress', width: 84, nowrap: true },
      { title: '当前审批人', key: 'approver', width: 100, nowrap: true },
      { title: '状态', key: 'status', align: 'center', width: 84, nowrap: true },
      { title: '本环节等待', key: 'waitHours', width: 110, nowrap: true, sortable: true },
      { title: '时效档', key: 'waitText', width: 84, nowrap: true },
      { title: '最近催办', key: 'nudgeAt', width: 130, nowrap: true },
      { title: '整单时长', key: 'duration', width: 100, nowrap: true },
      { title: '操作', key: 'actions', align: 'center', sortable: false, width: 190, nowrap: true, fixed: 'end' },
    ]
  })
  /** 在办单与超时单共用同一套列（数据是同一批，只是超时单多一道阈值过滤） */
  const pendingHeaders = adminHeaders
  const overdueHeaders = adminHeaders

  /**
   * 历史审批单那张表的列：用完整列定义，只把「当前审批人」改叫**最后办理人** ——
   * 已办结的单没有"当前审批人"，那一列显示的是最后办理的人（见 toApprovalRow）。
   * 筛选条上的同一个字段也按这个叫法显示（见模板里的 select-labels）。
   */
  const historyHeaders = computed(() =>
    APPROVAL_TABLE_HEADERS.map(h => (h.key === 'approver' ? { ...h, title: '最后办理人' } : h)),
  )

  /*
   * 取数 / 组装行：与 mine.vue 共用同一份实现（见 composables/useApprovalTable）。
   * 两个 tab 是同一批数据的两个切面（当前 = 未结束，历史 = 已结束）。
   * 筛选状态放在本页、每个 tab 各一份 —— 原来共用一份 filters，
   * 在当前 tab 输的搜索词会跑到历史 tab 上继续生效。
   */
  const {
    orders,
    loading,
    error,
    pendingRows,
    historyRows,
    filterOptionsMap,
    load,
    applyUpdated,
  } = useApprovalTable()

  interface FilterChip {
    key: string
    label: string
    text: string
    patch: FilterPatch
  }

  /** 生效条件摊成 chips（表头下方展示；点 × 单独撤掉一项，不用清空全部） */
  function filterChipsOf (f: ApprovalFilters): FilterChip[] {
    const chips: FilterChip[] = []
    const kw = f.search.trim()
    if (kw) {
      chips.push({ key: 'search', label: '搜索', text: kw, patch: { search: '' } })
    }
    for (const def of SELECT_FILTERS) {
      const value = f.selects[def.key]
      if (value) {
        chips.push({
          key: def.key,
          label: def.label,
          text: value,
          patch: { selects: { [def.key]: null } as FilterPatch['selects'] },
        })
      }
    }
    if (f.dateRange.length > 0) {
      const first = f.dateRange[0]
      const last = f.dateRange.at(-1) ?? first
      chips.push({
        key: 'dateRange',
        label: '日期',
        text: `${isoDay(first)} ~ ${isoDay(last)}`,
        patch: { dateRange: [] },
      })
    }
    return chips
  }

  const pendingDraft = reactive(createApprovalFilters())
  const pendingApplied = reactive(createApprovalFilters())
  const historyDraft = reactive(createApprovalFilters())
  const historyApplied = reactive(createApprovalFilters())

  const pendingDirty = computed(() => !filtersEqual(pendingDraft, pendingApplied))
  const historyDirty = computed(() => !filtersEqual(historyDraft, historyApplied))
  const pendingList = computed(() => applyApprovalFilters(pendingRows.value, pendingApplied))
  const historyList = computed(() => applyApprovalFilters(historyRows.value, historyApplied))
  const pendingChips = computed(() => filterChipsOf(pendingApplied))
  const historyChips = computed(() => filterChipsOf(historyApplied))
  /**
   * 首页两个表的筛选都跑在**装饰前**（useApprovalTable 的 rows，respText 在 decorateRows
   * 才回填），「责任划分」「审批结论」筛了也无效，不摆 —— 只在「我的审批单」页有（行自带）。
   * 历史表再排除「时效档」：已办结的单没有"还在等多久"，选项会永远是空的。
   * （行上的 progressText 是 '—'，会被 filterOptions 排除。）
   */
  const HOME_EXCLUDED_FILTER_KEYS: ReadonlySet<SelectFilterKey> = new Set(['respText', 'conclusion'])
  const pendingFilterKeys = SELECT_FILTERS.map(d => d.key).filter(k => !HOME_EXCLUDED_FILTER_KEYS.has(k))
  const historyFilterKeys = pendingFilterKeys.filter(k => k !== 'progressText')

  /* ==================== 时效口径与手动催办 ==================== */

  /**
   * 推送规则（超时阈值 + 手动催办冷却）。
   * 读失败由 loadPushRules 自己回落默认值 —— 管理视图不能因为规则表没建就打不开。
   */
  const pushRules = ref<PushRules>({ ...DEFAULT_PUSH_RULES })

  const nudgeLog = ref<NudgeLogPayload | null>(null)
  const nudgeLogLoading = ref(false)
  const nudgeError = ref('')
  /** 有一批催办正在发（按钮统一 loading，避免连点发出两批） */
  const nudgeBusy = ref(false)
  /** 正在催的单号：行内按钮各自转圈，不用整表禁用 */
  const nudgingIds = ref<string[]>([])

  async function loadRulesAndNudgeLog () {
    const res = await loadPushRules()
    pushRules.value = res.rules
    await loadNudgeLog()
  }

  async function loadNudgeLog () {
    nudgeLogLoading.value = true
    nudgeError.value = ''
    try {
      nudgeLog.value = await fetchNudgeLog()
    } catch (error) {
      // 记录读不到不影响催办本身（冷却判定在服务端），但要让用户知道"列表是空的，不是没催过"
      nudgeError.value = errorMessage(error, '读取催办记录失败')
    } finally {
      nudgeLogLoading.value = false
    }
  }

  /** 催办结果的 toast 文案：把"发了多少、跳过了多少、失败多少"逐类说清楚 */
  function nudgeSummaryText (r: NudgeResult): string {
    const parts = [`已催 ${r.sent} 人（${r.pending} 张在办单）`]
    if (r.cooling > 0) {
      parts.push(`冷却跳过 ${r.cooling} 人`)
    }
    if (r.noContact > 0) {
      parts.push(`${r.noContact} 人无联系方式`)
    }
    if (r.whitelist > 0) {
      parts.push(`白名单 ${r.whitelist} 人`)
    }
    if (r.failed > 0) {
      parts.push(`失败 ${r.failed} 人`)
    }
    if (r.skippedOrders.length > 0) {
      parts.push(`${r.skippedOrders.length} 张单已不在审批中`)
    }
    return parts.join('；')
  }

  /**
   * 催办一批单（单条 / 选中 / 全部超时都走这里）。
   *
   * 只传单号：当前审批人由服务端从链上重算 —— 页面开着旧列表时单子可能已经被办掉，
   * 按前端行数据发消息会催错人。冷却去重也在服务端（按审批人合并，一人一条）。
   */
  async function doNudge (ids: string[]) {
    const list = [...new Set(ids.filter(Boolean))]
    if (list.length === 0 || nudgeBusy.value) {
      return
    }
    nudgeBusy.value = true
    nudgingIds.value = list
    try {
      const result = await nudgeOrders(list)
      appStore.notify(nudgeSummaryText(result), result.failed > 0 ? 'warning' : 'success')
      // 等多久、催过谁都会变：记录与行数据各刷一次（load 会重算 waitHours）
      await Promise.all([loadNudgeLog(), load()])
    } catch (error) {
      appStore.notify(errorMessage(error, '催办失败'), 'error')
    } finally {
      nudgeBusy.value = false
      nudgingIds.value = []
    }
  }

  function nudgeAllOverdue () {
    void doNudge(overdueBase.value.map(r => r.id))
  }

  /* ==================== 行装饰：时效档 / 摊责 / 最近催办 ==================== */

  /*
   * 责任划分摊责句子：「责任划分」列的文案（「运营承担40%，开发承担60%」）。
   * 规则走全局缓存（respStore.ensure 进场拉一次，详情抽屉 / 审批页同源）；
   * 查句子用**原始单据**（ordersById 语义），行对象只带展示字段。
   * 放 computed：respStore.rows 拉到后自动重算，表格列立即出文案。
   */
  const respStore = useResponsibilityStore()
  const ordersById = computed(() => new Map(orders.value.map(o => [o.id, o])))
  function decorateRow (row: ApprovalRow): ApprovalRow {
    const pending = row.status === 0
    const progress: ApprovalProgress = pending
      ? approvalProgressOf(row.waitHours, pushRules.value.overdueHours)
      : 'normal'
    const text = pending ? APPROVAL_PROGRESS_META[progress].text : '—'
    return {
      ...row,
      respText: respStore.sentenceOf(ordersById.value.get(row.id)),
      waitProgress: progress,
      waitText: text,
      progressText: text,
      waitDetail: pending
        ? approvalProgressDetail(progress, row.waitHours, pushRules.value.overdueHours)
        : '已办结',
      // 双层可选链：日志接口payload 形状不对（老版 app server / 读失败）时只是这列空着，
      // 不能让整张表在渲染期抛错（一旦抛错整个 VTable 都渲染不出来）
      nudgeAt: nudgeLog.value?.lastByOrder?.[row.id] ?? '',
    }
  }
  function decorateRows (rows: ApprovalRow[]): ApprovalRow[] {
    return rows.map(decorateRow)
  }

  /** 在办单：默认按本环节等待从久到近（与表头默认排序一致，抽屉上/下一条也按这个顺序翻） */
  const pendingListWithResp = computed(() =>
    decorateRows(pendingList.value).sort((a, b) => b.waitHours - a.waitHours))

  /** 超时单 = 在办单里时效档不是「正常」的那些（阈值取提醒设置，不另算一套） */
  const overdueBase = computed(() =>
    pendingRows.value
      .filter(r => approvalProgressOf(r.waitHours, pushRules.value.overdueHours) !== 'normal')
      .sort((a, b) => b.waitHours - a.waitHours))
  const overdueListWithResp = computed(() => decorateRows(overdueBase.value))
  /** 总览「需要马上处理」只列最久的 8 张 */
  const urgentRows = computed(() => overdueListWithResp.value.slice(0, 8))

  const historyListWithResp = computed(() => decorateRows(historyList.value))

  /* ==================== KPI 与堵点榜 ==================== */

  function waitColorOf (row: ApprovalRow): string {
    return APPROVAL_PROGRESS_META[row.waitProgress]?.color ?? 'secondary'
  }

  const todayNewCount = computed(() => {
    const today = isoDay(new Date())
    return orders.value.filter(o => (o.created ?? '').slice(0, 10) === today).length
  })

  const kpiCards = computed(() => {
    const pending = pendingRows.value
    const overdue = overdueBase.value
    const stagnant = overdue.filter(r => r.waitProgress === 'stagnant')
    const avg = pending.length > 0
      ? Math.round((pending.reduce((sum, r) => sum + r.waitHours, 0) / pending.length) * 10) / 10
      : 0
    const max = pending.reduce((m, r) => Math.max(m, r.waitHours), 0)
    return [
      { key: 'pending', label: '在办单', value: pending.length, unit: '张', hint: '点击查看全部在办单' },
      { key: 'today', label: '今日新增', value: todayNewCount.value, unit: '张', hint: '按建单日期（本地时区）' },
      {
        key: 'overdue',
        label: '超时',
        value: overdue.length,
        unit: '张',
        hint: `超过 ${pushRules.value.overdueHours} 个工作日小时`,
      },
      { key: 'stagnant', label: '滞留', value: stagnant.length, unit: '张', hint: '超过 5 个工作日' },
      { key: 'avg', label: '平均本环节等待', value: avg, unit: 'h', hint: '只统计在办单' },
      { key: 'max', label: '最长等待', value: max, unit: 'h', hint: '最该先处理的那张' },
    ]
  })

  /** 卡片点击 = 切到对应列表（滞留 / 今日新增顺带把筛选带上，省得再点两次） */
  function onKpiClick (key: string) {
    if (key === 'overdue') {
      setSegTab('overdue')
      return
    }
    setSegTab('pending')
    if (key === 'stagnant') {
      patchPendingFilters({ selects: { progressText: APPROVAL_PROGRESS_META.stagnant.text } })
    } else if (key === 'today') {
      const today = isoDay(new Date())
      patchPendingFilters({ dateRange: [today, today] })
    }
  }

  /**
   * 堵点榜：按某个维度（环节 / 部门）聚合在办单，排序键是**超时单数**，其次最长等待。
   * 用"超时单数"而不是"平均等待"：平均会被大量刚建的单拉平，看不出来哪里真堵。
   */
  interface Bottleneck {
    name: string
    count: number
    overdue: number
    maxWait: number
    barPct: number
  }

  function topBottlenecks (rows: ApprovalRow[], keyOf: (row: ApprovalRow) => string): Bottleneck[] {
    const map = new Map<string, { name: string, count: number, overdue: number, maxWait: number }>()
    const limit = pushRules.value.overdueHours
    for (const row of rows) {
      const name = keyOf(row) || '—'
      const item = map.get(name) ?? { name, count: 0, overdue: 0, maxWait: 0 }
      item.count++
      item.maxWait = Math.max(item.maxWait, row.waitHours)
      if (approvalProgressOf(row.waitHours, limit) !== 'normal') {
        item.overdue++
      }
      map.set(name, item)
    }
    const list = [...map.values()]
      .sort((a, b) => b.overdue - a.overdue || b.maxWait - a.maxWait || b.count - a.count)
      .slice(0, 5)
    const peak = Math.max(...list.map(x => x.maxWait), 1)
    return list.map(x => ({ ...x, barPct: Math.round((x.maxWait / peak) * 100) }))
  }

  const bottlenecks = computed(() => ({
    steps: topBottlenecks(pendingRows.value, r => r.progress),
    depts: topBottlenecks(pendingRows.value, r => r.部门),
  }))

  /* ==================== 催办记录表 ==================== */

  const NUDGE_STATUS_META: Record<NudgeDeliveryResult['status'], { text: string, color: string }> = {
    'sent': { text: '已发送', color: 'success' },
    'cooling': { text: '冷却跳过', color: 'info' },
    'no-contact': { text: '无联系方式', color: 'warning' },
    'whitelist': { text: '白名单', color: 'secondary' },
    'failed': { text: '失败', color: 'error' },
  }

  /**
   * 「整批都没催到」那一行（请求的单全已办结 / 不存在）用的文案。
   * 单独一类状态：它不是"跳过某个审批人"，而是这批单压根没产生投递 ——
   * 不记这一行的话，点完催办再看记录会是空表，像是"没点上"。
   */
  const NUDGE_SKIPPED_META = { text: '无在办单', color: 'secondary' }

  const nudgeHeaders = [
    { title: '时间', key: 'at', width: 170, nowrap: true },
    { title: '操作人', key: 'by', width: 100, nowrap: true },
    { title: '审批人', key: 'name', width: 110, nowrap: true },
    { title: '单号', key: 'orders', nowrap: true },
    { title: '结果', key: 'status', width: 100, nowrap: true },
    { title: '备注', key: 'note', nowrap: true },
  ]

  interface NudgeLogRow {
    key: string
    at: string
    by: string
    name: string
    orders: string
    status: string
    statusColor: string
    note: string
  }

  /** 一条投递一行：同一次点击里发给 3 个人就是 3 行，方便核对"谁收到了、谁被冷却挡了" */
  const nudgeLogRows = computed<NudgeLogRow[]>(() => {
    const out: NudgeLogRow[] = []
    for (const entry of nudgeLog.value?.items ?? []) {
      for (const [i, d] of entry.deliveries.entries()) {
        const meta = NUDGE_STATUS_META[d.status]
        out.push({
          key: `${entry.id}_${i}`,
          at: d.at || entry.at,
          by: entry.by,
          name: d.name,
          orders: d.orders.map(o => o.orderNo).join('、'),
          status: meta.text,
          statusColor: meta.color,
          note: d.error ?? '',
        })
      }
      /*
       * 投递为空的批次也要有一行：点「催办」时那些单可能刚被办结/已删除，
       * 服务端只回 skippedOrders、不产生投递 —— 只渲染 deliveries 的话，
       * 记录页会是空表，管理员会以为按钮没生效（实际是"催了但没单可催"）。
       */
      if (entry.deliveries.length === 0) {
        const skipped = entry.skippedOrders ?? []
        out.push({
          key: `${entry.id}_skipped`,
          at: entry.at,
          by: entry.by,
          name: '—',
          orders: skipped.map(o => o.orderNo).join('、') || '—',
          status: NUDGE_SKIPPED_META.text,
          statusColor: NUDGE_SKIPPED_META.color,
          note: skipped.length > 0
            ? [...new Set(skipped.map(o => o.reason))].join('；')
            : (entry.errors[0] ?? '没有可催的在办单'),
        })
      }
    }
    return out
  })

  /**
   * 选中行：v-data-table 的 `show-select` + `item-value="id"` 时，v-model 里存的是
   * **item-value（也就是单据 id 字符串）**，不是行对象 —— 取 `r.id` 会得到 undefined，
   * 催办列表被过滤成空数组，按钮点了没反应（实测踩到）。
   * 默认空数组；切换页签 / 重新取数不主动清空（管理员可能跨页挑单再一起催）。
   */
  const selectedPending = ref<string[]>([])
  const selectedOverdue = ref<string[]>([])

  function applyPendingFilters () {
    applyFilterPatch(pendingApplied, pendingDraft)
    pendingPage.value = 1
  }
  function applyHistoryFilters () {
    applyFilterPatch(historyApplied, historyDraft)
    historyPage.value = 1
  }
  function resetPendingFilters () {
    resetApprovalFilters(pendingDraft)
    resetApprovalFilters(pendingApplied)
    pendingPage.value = 1
  }
  function resetHistoryFilters () {
    resetApprovalFilters(historyDraft)
    resetApprovalFilters(historyApplied)
    historyPage.value = 1
  }
  /** 下拉 / 日期即点即生效；搜索仍等「搜索」按钮（与 composable 原口径一致） */
  function patchPendingFilters (patch: FilterPatch) {
    applyFilterPatch(pendingDraft, patch)
    if (!('search' in patch)) {
      applyFilterPatch(pendingApplied, patch)
      pendingPage.value = 1
    }
  }
  function patchHistoryFilters (patch: FilterPatch) {
    applyFilterPatch(historyDraft, patch)
    if (!('search' in patch)) {
      applyFilterPatch(historyApplied, patch)
      historyPage.value = 1
    }
  }
  /** chip 上的 × ：草稿与生效一起撤，避免界面上还留着已取消的条件 */
  function removePendingFilter (patch: FilterPatch) {
    applyFilterPatch(pendingDraft, patch)
    applyFilterPatch(pendingApplied, patch)
    pendingPage.value = 1
  }
  function removeHistoryFilter (patch: FilterPatch) {
    applyFilterPatch(historyDraft, patch)
    applyFilterPatch(historyApplied, patch)
    historyPage.value = 1
  }

  /**
   * 当前页签实际渲染的行 = **筛过之后**的行（再叠摊责 / 时效档 / 最近催办）。
   * 分页器按它算页数；抽屉的上/下一条也按它在筛选结果里翻 —— 与表格所见一致。
   */
  const visibleRows = computed(() => {
    if (tab.value === 'history') {
      return historyListWithResp.value
    }
    if (tab.value === 'overdue') {
      return overdueListWithResp.value
    }
    return pendingListWithResp.value
  })
  const pendingPageCount = computed(() =>
    Math.max(1, Math.ceil(pendingListWithResp.value.length / itemsPerPage.value)))
  const overduePageCount = computed(() =>
    Math.max(1, Math.ceil(overdueListWithResp.value.length / itemsPerPage.value)))
  const historyPageCount = computed(() =>
    Math.max(1, Math.ceil(historyListWithResp.value.length / itemsPerPage.value)))

  /** 右侧抽屉里展开的那一单 */
  const selectedNode = ref<ApprovalRow | null>(null)
  const selectedOrder = computed(() => orders.value.find(o => o.id === selectedNode.value?.id) ?? null)
  /**
   * 详情视图要用的三样东西 —— **只为「抄送 / 转办」的落库**准备：
   * useApprovalSelect 需要知道挂到哪一环、当前经办人是谁。
   * 展示用的链路 / 节点合并 / 弃置段标注 / 接收数量等全部收在 ApprovalDetailView 内部，
   * 本页不再重复算一份（以前两处各算一次，口径一改就漂）。
   */
  const selectedChain = computed<ApprovalChainItem[][]>(() => {
    const order = selectedOrder.value
    return order ? runtimeOf(order).chain : []
  })
  const selectedStepIds = computed(() => {
    const order = selectedOrder.value
    return order ? runtimeOf(order).stepIds : []
  })
  /** 当前待办环节的下标（-1 = 流程已走完） */
  const selectedCurrentStep = computed(() =>
    selectedOrder.value ? runtimeOf(selectedOrder.value).currentStep : -1,
  )

  const selectedIndex = computed(() =>
    selectedNode.value ? visibleRows.value.findIndex(r => r.id === selectedNode.value?.id) : -1,
  )
  const hasPrevStep = computed(() => selectedIndex.value > 0)
  const hasNextStep = computed(() =>
    selectedIndex.value >= 0 && selectedIndex.value < visibleRows.value.length - 1,
  )

  /** 选中第 index 条；顺带把表格翻到它所在的页，否则选中行可能落在别的页上看不到 */
  function selectStep (index: number) {
    const row = visibleRows.value[index]
    if (!row) return
    selectedNode.value = row
    open.value = true
    // 与 handleRowClick 一致：收起主侧边栏，给右侧抽屉让位
    drawerSet.value = false
    const p = Math.floor(index / itemsPerPage.value) + 1
    if (tab.value === 'history') {
      if (p !== historyPage.value) historyPage.value = p
    } else if (tab.value === 'overdue') {
      if (p !== overduePage.value) overduePage.value = p
    } else if (p !== pendingPage.value) {
      pendingPage.value = p
    }
  }

  function backStep () {
    if (hasPrevStep.value) selectStep(selectedIndex.value - 1)
  }

  function nextStep () {
    if (hasNextStep.value) selectStep(selectedIndex.value + 1)
  }
  function handleRowClick (_event: Event, { item }: { item: ApprovalRow }) {
    if (!selectedNode.value?.id) drawerSet.value = false
    selectedNode.value = item
    open.value = true
  }
  function setClose () {
    selectedNode.value = null
    open.value = false
    drawerSet.value = true
  }
  function goApproval (row?: ApprovalRow | null) {
    const no = row?.order_no ?? selectedNode.value?.order_no
    router.push({ path: '/approvalPage', query: no ? { order_no: no } : {} })
  }

  /**
   * 删掉一条单之后：重新**全量**取数 —— 列表、筛选下拉的选项、两个 tab 都由 orders 派生，
   * 少刷一处就会出现"单子没了、筛选里还留着它的部门"这种残留。
   *
   * 抽屉正开着这一条时一并关掉：留着一个指向"已删除记录"的抽屉最迷惑人
   * （时间线还在、点办理会写到不存在的单上）。
   */
  async function onOrderDeleted (summary: DeleteOrderSummary) {
    if (selectedNode.value?.id === summary.id) {
      selectedNode.value = null
      open.value = false
    }
    await load()
    // deleted = false 表示它之前就已经不在了（服务端按幂等处理）——提示如实说，别谎报"删除成功"
    appStore.notify(summary.deleted ? '审批单已删除' : '该审批单已经不在了，列表已刷新', summary.deleted ? 'success' : 'warning')
  }

  /** 删除失败（多为权限或网络）：把服务端给的原因原样弹出来 */
  function onDeleteFailed (message: string) {
    appStore.notify(message, 'error')
  }

  /* ==================== 批量清空（当前 / 历史） ==================== */

  /** 两个「清空」确认框的实例：点区块标题右侧的按钮时调它们的 open() */
  const pendingClearDialog = ref<{ open: () => void } | null>(null)
  const historyClearDialog = ref<{ open: () => void } | null>(null)

  const userStore = useUserStore()
  /** 清空按钮只给能删的角色看（界面礼貌；真正拦住人的是服务端的 assertSuperAdmin） */
  const canDelete = computed(() => canAct(userStore.appRole, 'approval:delete'))

  /**
   * 批量清空之后：**整批**重新取数，并关掉抽屉。
   *
   * 为什么连抽屉一起关：正在看的那一单很可能就在被清掉的那一类里 ——
   * 留下一个指向"已删除记录"的抽屉最迷惑人（时间线还在、点办理会写到不存在的单上）。
   * 与单条删除 onOrderDeleted 的口径一致，只是这里无法逐条判断，整批关更稳。
   */
  async function onOrdersCleared (summary: DeleteHistorySummary) {
    selectedNode.value = null
    open.value = false
    await load()
    const label = summary.scope === 'pending' ? '进行中的审批单' : '历史审批单'
    if (summary.deletedOrders < summary.targeted) {
      appStore.notify(
        `${label}清空了 ${summary.deletedOrders}/${summary.targeted} 张（部分已被删除或被拒绝），列表已刷新`,
        'warning',
      )
      return
    }
    const files = summary.filesDeleted > 0 ? `（附件 ${summary.filesDeleted} 个）` : ''
    appStore.notify(`已清空 ${summary.deletedOrders} 张${label}${files}`, 'success')
  }

  /** 「数据修改」写库确认框实例（requireConfirm 卡片提交时由 useNodeSubmit 拉起） */
  const duConfirm = ref<InstanceType<typeof DataUpdateConfirmDialog> | null>(null)
  const { submitNode } = useNodeSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onDataUpdateConfirm: info => duConfirm.value?.ask(info) ?? Promise.resolve(true),
    onUpdated: updated => {
      // 抽屉的时间线由 selectedOrder 派生、而它来自 orders ——
      // 必须更新**列表里那条**（applyUpdated 就是干这件事）；只改 selectedNode 的话时间线不会动。
      applyUpdated(updated)
      // 表头的「审批状态 / 当前审批人 / 耗时」读的是行快照，一并刷新
      const row = orders.value.find(o => o.id === updated.id)
      if (row) selectedNode.value = toApprovalRow(row)
    },
  })

  /**
   * 抄送 / 转办：落库逻辑在 composables/useApprovalSelect.ts（与审批页同一份）。
   * 回填口径与提交一致 —— 必须更新**列表里那条**，抽屉的时间线才会跟着变。
   */
  const { handleSelect } = useApprovalSelect({
    order: selectedOrder,
    chain: selectedChain,
    stepIds: selectedStepIds,
    currentStep: selectedCurrentStep,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: updated => {
      applyUpdated(updated)
      const row = orders.value.find(o => o.id === updated.id)
      if (row) selectedNode.value = toApprovalRow(row)
    },
  })

  function onDrawerSubmit (payload: NodeSubmitPayload) {
    void submitNode(payload)
  }

  /*
   * 独立审批的提交：与主链 onDrawerSubmit 分开走 useIndependentSubmit ——
   * 它不推进流程、不改主单 status，只把结论按办理人回填到时间线那一环。
   * onUpdated 回写口径与主链一致：必须更新**列表里那条**，抽屉的时间线才会跟着变。
   */
  const { submitIndependent } = useIndependentSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: updated => applyUpdated(updated),
  })

  function onDrawerIndependentSubmit (payload: IndependentSubmitPayload) {
    void submitIndependent(payload)
  }

  onMounted(() => {
    // 一次全量拉取、本地分页与筛选（与 v-data-table 的客户端模式配套），见 useApprovalTable.load
    void load()
    // 责任划分规则（「责任划分」列的句子）：全局缓存拉一次，详情抽屉同源共用
    void respStore.ensure()
    // 推送规则（超时阈值 / 催办冷却）与催办记录（「最近催办」列）
    void loadRulesAndNudgeLog()
    // 吸顶横条：观察器与定位校准都在挂载后绑定（元素 ref 已就绪）
    bindSegDock()
  })

  onUnmounted(unbindSegDock)
</script>

<style lang="scss" scoped>
/*
 * 抽屉内容区：交给 ApprovalDetailView 自己排版（头部固定 / 内容滚 / 办理栏贴底），
 * 所以这里只让它吃满高度，并且**关掉抽屉自身的滚动** —— 否则会出现两条滚动条，
 * 且办理栏会跟着内容一起被滚走（不再是"钉在底部"）。
 */
:deep(.v-navigation-drawer__content) {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

/* ==================== 管理视图（总览） ==================== */

/* KPI 卡片：沿用 ig-card 的描边体系（设计系统约定不加阴影），hover 只提亮边框 */
.kpi-card {
  width: 196px;
  cursor: pointer;
  transition: border-color .18s ease;
}

.kpi-card:hover {
  border-color: rgb(var(--v-theme-primary));
}

.kpi-label {
  font-size: 12px;
  opacity: .72;
}

.kpi-value {
  margin: 2px 0 4px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
}

.kpi-unit {
  margin-left: 4px;
  font-size: 13px;
  font-weight: 500;
  opacity: .7;
}

.kpi-hint {
  font-size: 11px;
  opacity: .6;
}

.kpi-pill--alert {
  color: rgb(var(--v-theme-error));
}

/* 堵点榜：名称 / 条 / 数字三列对齐，条长按最长等待归一 */
.bottleneck-row {
  display: grid;
  grid-template-columns: 120px 1fr 200px;
  gap: 12px;
  align-items: center;
  padding: 6px 0;
  font-size: 13px;
}

.bottleneck-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bottleneck-bar {
  height: 8px;
  overflow: hidden;
  background: rgba(var(--v-theme-on-surface), .08);
  border-radius: 999px;
}

.bottleneck-bar > span {
  display: block;
  height: 100%;
  background: rgb(var(--v-theme-error));
  border-radius: 999px;
  opacity: .72;
}

.bottleneck-meta {
  font-size: 12px;
  text-align: right;
  opacity: .7;
}
</style>
