<template>
  <!-- ig 网格背景容器（indigo-grid.scss 的 .ig-page）：网格只铺内容区，不穿透左侧导航 -->
  <div class="ig-page d-flex flex-column h-[calc(100vh-32px)]">
    <!-- 设计系统页头（紧凑档）：渐变短线 + 眉标胶囊 + 主标题，高度让给三栏工作区 -->
    <header class="ig-header ig-header--dense">
      <div class="ig-header-main">
        <div class="ig-hero-line" />

        <div class="d-flex gap-3 align-center">
          <h1 class="ig-title ig-title--sm">我的<span class="ig-hl">审批</span></h1>
          <span class="ig-eyebrow"><span class="ig-pulse" />审批中心</span>
        </div>
        <!-- <h1 class="ig-title ig-title--sm">我的<span class="ig-hl">审批单</span></h1> -->
      </div>
      <!-- 右侧元信息：五档计数一览（待办用强调药丸，其余走次级小标签；切档入口仍在左栏分类里） -->
      <div class="ig-meta-row">
        <span class="ig-pill">待办 {{ tabCounts.pending }}</span>
        <span class="ig-tag">已审批 {{ tabCounts.approved }}</span>
        <span class="ig-tag">抄送 {{ tabCounts.cc }}</span>
        <span class="ig-tag">我发起 {{ tabCounts.created }}</span>
        <span class="ig-tag">全部 {{ tabCounts.history }}</span>
      </div>
    </header>

    <div class="mine-body d-flex ga-3 px-4 pb-3">
      <!-- ==================== 左：分类 ==================== -->
      <v-sheet class="mine-rail d-flex flex-column pa-2 pt-4">
        <div class="d-flex align-center justify-space-between px-1 pb-1">
          <span class="text-app-head font-bold">审批中心</span>

          <v-icon-btn size="x-small" title="刷新列表" variant="text" @click="getDatas">
            <v-icon size="16">mdi-refresh</v-icon>
          </v-icon-btn>
        </div>
        <!-- 搜索只作用于卡片列表；表格（所有审批单）用它自己的筛选条（见 ApprovalFilterBar） -->
        <v-text-field
          v-if="tab !== 'history'"
          v-model="keyword"
          class="filter-input my-3 max-h-[30px]"
          density="compact"
          flat
          hide-details
          label="搜索"
          prepend-inner-icon="mdi-magnify"
          single-line
          variant="solo-filled"
        />

        <v-list class="py-0" density="compact" nav>
          <v-list-item
            v-for="item in tabItems"
            :key="item.value"
            :active="tab === item.value"
            class="mine-tab"
            color="primary"
            rounded="lg"
            @click="switchTab(item.value)"
          >
            <template #prepend>
              <v-icon size="17">{{ item.icon }}</v-icon>
            </template>

            <v-list-item-title class="text-[12.5px]">{{ item.text }}</v-list-item-title>

            <template #append>
              <span class="rail-count">{{ item.count }}</span>
            </template>
          </v-list-item>
        </v-list>
      </v-sheet>
      <!-- ==================== 中 + 右 ==================== -->
      <div class="mine-main d-flex ga-3 min-w-0">
        <!-- 所有审批单：保留原来的表格（内部键沿用 history） -->
        <v-sheet v-if="tab === 'history'" class="mine-table-col d-flex flex-column overflow-hidden pt-2 px-2">
          <div class="d-flex align-center justify-space-between px-3 pt-2">
            <span class="text-[14px] font-bold">所有审批单</span>

            <div class="d-flex align-center ga-2">
              <span class="text-app-body text-medium-emphasis">
                全部审批单（含仍在流转的）· 共 {{ tabCounts.history }} 张
              </span>
              <!-- 列设置（对齐任务页/数据页）：开关控制「所有审批单」展示哪些列，改动自动保存 -->
              <v-icon-btn size="small" title="列设置" variant="text" @click="settingsOpen = true">
                <v-icon size="18">mdi-cog-outline</v-icon>
              </v-icon-btn>
            </div>
          </div>

          <!--
            动态筛选：下拉维度由用户勾选（齿轮菜单，见 ApprovalFilterBar 的 configurable），
            默认常用 6 个（SKU / 流转范围按需勾）；偏好存 localStorage，与列设置同一套节奏。
            「最后办理人」是 approver 字段的本表叫法；时效档对已办结单恒为 '—'，选项自然为空、不会误筛。
          -->
          <ApprovalFilterBar
            configurable
            :dirty="historyDirty"
            :filters="historyFilters"
            :options="historyOptions"
            :select-labels="{ approver: '最后办理人' }"
            :visible-keys="historyFilterFieldKeys"
            @apply="applyHistoryFilters"
            @patch="patchHistoryFilters"
            @reset="resetHistoryFilters"
            @update:visible-keys="setHistoryFilterFieldKeys"
          />

          <v-divider />
          <!-- 首屏 / 切档取数：表格上方一条细进度条（表格自带的 loading 在表头下面，行少时不明显） -->
          <!-- <v-progress-linear v-if="tabLoading" class="mt-1" color="primary" height="2" indeterminate /> -->
          <v-data-table
            v-model:page="historyPage"
            border
            class="text-app-body mine-table"
            density="compact"
            fixed-footer
            fixed-header
            :headers="historyHeaders"
            hover
            :items="historyFilteredRows"
            :items-per-page="historyPerPage"
            :loading="tabLoading"
            striped="odd"
          >
            <template #item.order_no="{ item }">
              <span class="d-inline-flex align-center ga-1">
                <span class="font-bold">{{ item.order_no }}</span>
                <!-- 来源标识：内部 / 外部流转（判定口径见 utils/approvalRuntime 的 flowScopeOf） -->
                <FlowScopeChip :scope="item.flowScope" />
              </span>
            </template>

            <!--
              表头钉住：hover 表头出现钉子图标（已钉的列恒显且高亮），点击后该列及**左侧所有列**
              横向滚动时钉住不动（Excel 冻结窗格语义 —— 钉住的必然是一段前缀）。
              覆盖表头内容插槽而不是替整个 th 换皮：sticky 定位 / 列宽 / 点击排序都还是 Vuetify 原生的，
              只有内容自己画 —— 排序箭头用原生类名补上（沿用框架的 hover 显隐 CSS）。
              右缘把手：拖拽调列宽（原始 160，可拖到 56..400，实时生效松手落盘），双击回原始宽。
            -->
            <template
              v-for="col in historyHeaders"
              :key="`h-${col.key}`"
              #[`header.${col.key}`]="{ column, getSortIcon }"
            >
              <div class="mine-th" :class="{ 'mine-th--pinned': isPinned(String(column.key)) }">
                <span class="mine-th__title">{{ column.title }}</span>

                <v-icon
                  v-if="column.sortable"
                  class="v-data-table-header__sort-icon"
                  :icon="getSortIcon(column)"
                  size="16"
                />

                <button
                  v-if="canPin(String(column.key))"
                  class="mine-th__pin"
                  :title="isPinned(String(column.key)) ? '取消钉住' : '钉住：该列及左侧列横向滚动时不动'"
                  type="button"
                  @click.stop="togglePin(String(column.key))"
                >
                  <v-icon :icon="isPinned(String(column.key)) ? 'mdi-pin' : 'mdi-pin-outline'" size="14" />
                </button>
              </div>

              <button
                class="mine-th__resize"
                :class="{ 'mine-th__resize--active': resizingKey === String(column.key) }"
                title="拖拽调整列宽 · 双击恢复默认"
                type="button"
                @click.stop
                @dblclick.stop="resetColumnWidth(String(column.key))"
                @pointerdown.stop="startColumnResize($event, String(column.key))"
              />
            </template>

            <template #item.status="{ item }">
              <v-chip :color="item.statusColor" label size="x-small">{{ item.statusText }}</v-chip>
            </template>
            <!--
              产品数据动态列（数据页关联过来的字段，列集由列设置驱动，见 goodsHeaders）：
              图片列出缩略图（hover 浮大图，与单据判定页同款 HoverImage）；
              其余列出文本（数字走千分位，空值 '—'），悬浮 title 看全值。
            -->
            <template
              v-for="col in goodsHeaders"
              :key="col.key"
              #[`item.${col.key}`]="{ value }"
            >
              <HoverImage
                v-if="col.key === GOODS_IMAGE_COL_KEY"
                :size="36"
                :src="value ? String(value) : null"
              />

              <span v-else class="goods-cell" :title="goodsTextOf(value)">{{ goodsTextOf(value) }}</span>
            </template>
            <!-- 责任划分：本单原因对应的各部门摊责（「运营承担40%，开发承担60%」；没配规则时空） -->
            <template #item.respText="{ item }">
              <span :title="item.respText">{{ item.respText }}</span>
            </template>
            <!-- 最后的审批结论（只有本表有这一列）：悬浮看办理人 / 意见 / 时间 -->
            <template #item.conclusion="{ item }">
              <span :title="item.conclusionDetail">{{ item.conclusion }}</span>
            </template>

            <template #item.created="{ value }">
              {{ formatDate(value) }}
            </template>

            <template #item.actions="{ item }">
              <!--
                审批：未办结的单直达办理弹窗（弹窗里时间线 / 办理栏齐全，见 ApprovalHandleDialog）；
                已办结的单没有"我这一环"可办，置灰。原「点行开右栏」交互已移除 —— 点行只选行，办理走弹窗。
              -->
              <v-btn
                color="success"
                :disabled="item.status !== 0"
                size="small"
                variant="text"
                @click.stop="openHandleDialog(item)"
              >
                审批
              </v-btn>

              <v-btn color="primary" variant="text" @click.stop="goApproval(item)">
                <span class="text-app-head">查看</span>
              </v-btn>
              <!-- 删除审批单：按钮里自带权限判断（只有超级管理员看得见）与确认框 -->
              <DeleteOrderButton :row="item" @deleted="onOrderDeleted" @error="onDeleteFailed" />
            </template>
            <!-- 页脚只留一条紧凑分页 -->
            <template #bottom>
              <div class="d-flex justify-center">
                <v-pagination v-model="historyPage" :length="historyPageCount" size="small" :total-visible="7" />
              </div>
            </template>
          </v-data-table>
        </v-sheet>
        <!-- 待办 / 已审批 / 抄送我的 / 我发起的：卡片列表 -->
        <v-sheet v-else class="mine-card-col d-flex flex-column  overflow-hidden bg-transparent py-2">
          <div class="d-flex align-center justify-space-between px-3 pt-2">
            <span class="text-app-head">{{ activeTabText }}</span>

            <div>
              <span class="text-app-body text-medium-emphasis mr-2">共 {{ cardRows.length }} 张</span>

              <v-icon-btn
                class="sort-btn"
                size="small"
                :title="sortTitle"
                variant="text"
                @click="toggleSort"
              >
                <v-icon size="18">
                  {{ sortOrder === 'desc' ? 'mdi-sort-ascending' : 'mdi-sort-descending' }}
                </v-icon>
              </v-icon-btn>
            </div>
          </div>
          <!-- 取数中：一条细进度条（卡片区没有表格那种遮罩，空了会像"没有单"） -->
          <v-progress-linear
            v-if="tabLoading"
            class="mt-1"
            color="primary"
            height="2"
            indeterminate
          />

          <div class="order-list overflow-y-auto pa-2">
            <!--
            首屏还没有数据时的骨架卡：比"空白 + 空态文案"更能说明正在读，
            也不会出现"先说没有待办、一秒后突然冒出一堆"的跳动。
            已经读到内容时不再显示（刷新时不打断阅读）。
          -->
            <template v-if="tabLoading && cardRows.length === 0">
              <v-skeleton-loader
                v-for="i in 3"
                :key="`sk-${i}`"
                class="mb-2 rounded-lg"
                type="list-item-two-line"
              />
            </template>

            <v-card
              v-for="row in cardRows"
              :key="row.id"
              class="order-card"
              :class="{ 'order-card--active': row.id === selectedNode?.id }"
              role="button"
              tabindex="0"
              variant="flat"
              @click="selectRow(row)"
              @keydown.enter="selectRow(row)"
              @keydown.space.prevent="selectRow(row)"
            >
              <v-card-title class="order-card__head d-flex align-start justify-space-between">
                <span class="order-card__title">{{ row.order_no }}
                  <!-- 来源标识：内部 / 外部流转 -->
                  <FlowScopeChip :scope="row.flowScope" />
                </span>

                <v-chip class="order-card__status" :color="row.statusColor" label size="x-small">
                  {{ row.statusText }}
                </v-chip>
              </v-card-title>

              <v-card-text class="order-card__body">
                <div class="d-flex align-center ga-2">
                  <v-avatar :color="row.statusColor" size="20" variant="tonal">
                    <v-img
                      v-if="avatarOf(row)"
                      alt=""
                      cover
                      :src="avatarOf(row)"
                      @error="onAvatarError(row)"
                    />

                    <span v-else class="text-[10px] font-bold">{{ initialOf(row.approver) }}</span>
                  </v-avatar>

                  <span class="text-app-body">{{ row.approver }}</span>
                  <span class="text-app-xs text-medium-emphasis ellipsis">{{ deptTextOf(row) }}</span>
                </div>

                <div class="mt-1.5 text-app-body d-flex flex-column ga-0.5">
                  <span class="ellipsis">SKU：{{ row.sku }}</span>
                  <span class="ellipsis">主MODEL：{{ row.主MODEL }}</span>
                </div>
              </v-card-text>

              <v-card-actions class="d-flex justify-space-between text-app-xs">
                <v-chip :color="row.processColor" label size="x-small" variant="text">
                  {{ tab === 'pending' ? `已等待 ${row.duration}` : `历时 ${row.duration}` }}
                </v-chip>

                <span class="text-medium-emphasis">{{ formatDate(row.created) }}</span>
              </v-card-actions>
            </v-card>

            <div v-if="!tabLoading && cardRows.length === 0" class="empty-hint d-flex flex-column align-center justify-center">
              <v-icon color="medium-emphasis" size="36">
                {{ cardFilterActive ? 'mdi-filter-off-outline' : 'mdi-inbox-outline' }}
              </v-icon>

              <span class="text-app-body text-medium-emphasis mt-2">{{ cardEmptyText }}</span>

              <v-btn
                v-if="cardFilterActive"
                class="mt-3"
                color="primary"
                prepend-icon="mdi-filter-remove-outline"
                size="small"
                variant="tonal"
                @click="clearCardFilters"
              >清空筛选</v-btn>
            </div>
          </div>
        </v-sheet>
        <!-- ==================== 右：审批流程面板 ==================== -->
        <v-sheet v-if="showDetail" class="mine-detail min-w-0" :class="{ 'mine-detail--fixed': tab === 'history' }">
          <ApprovalDetailView
            :closable="tab === 'history'"
            :has-next="hasNextStep"
            :has-prev="hasPrevStep"
            :index="selectedIndex + 1"
            :order="selectedOrder"
            :readonly="tab === 'history'"
            :total="activeRows.length"
            @close="closeDetail"
            @next="nextStep"
            @prev="backStep"
            @select="handleSelect"
            @submit="onDrawerSubmit"
            @submit-independent="onDrawerIndependentSubmit"
          />
        </v-sheet>
      </div>

    </div>

    <!--
      审批办理（操作列「审批」按钮打开）：直接用 HandleDock 的**弹窗形态**（mode="dialog"，与
      首页抽屉同一份）—— 弹窗壳、标题（办理 + 第 x/y 个动作 + 单号 chip）、责任划分、轮询接收、
      办理表单全是组件原生内容，页面不再自建外壳。宿主条（含「办理」触发按钮 / 抄送转办 / 驳回）
      对本入口多余，用 .mine-dock-host 隐藏；打开走受控 open()（defineExpose）。
    -->
    <div class="mine-dock-host">
      <HandleDock
        ref="handleDialogDock"
        :chain="handleDialogChain"
        :current-step="handleDialogCurrentStep"
        :groups="handleDialogStepGroups"
        mode="dialog"
        :option-items="handleDialogOptionItems"
        :order="handleDialogSourceOrder"
        :receiver-team="handleDialogReceiverTeam"
        :remaining-qty="handleDialogRemainingQty"
        :result-options="handleDialogResultOptions"
        :stock-amount="handleDialogStockAmount"
        :stock-qty="handleDialogStockQty"
        @submit="onHandleDialogSubmit"
      />
    </div>

    <!-- 列设置弹窗（公共组件，显隐开关模式）：控制「所有审批单」表格展示哪些列（含数据页关联的产品字段） -->
    <ColumnSettingsDialog
      v-model:open="settingsOpen"
      :is-forced-hidden="() => false"
      :is-visible="isColumnShown"
      :locked-keys="LOCKED_COLUMN_KEYS"
      :ordered-fields="settingsOrderedFields"
      :reset="resetColumnSettings"
      :toggle-visible="toggleVisible"
      :total-count="settingsOrderedFields.length"
      :visible-count="visibleColumnCount"
    />

    <!-- 「数据修改」写库确认框（requireConfirm 卡片在提交时拉起，见 useNodeSubmit） -->
    <DataUpdateConfirmDialog ref="duConfirm" />

  </div>
</template>

<script setup lang="ts">
  import type { ApprovalOrder, NodeSubmitPayload } from '@/types/approval'
  // 按档取数：判据在服务端（见 utils/… 与 server/mineOrders.ts），这里只负责调度与渲染
  import { type DeleteOrderSummary, fetchMineOrders } from '@/api/api'
  // 右侧「审批详情」：与首页抽屉共用同一个组件（信息 + 流程时间线 + 办理入口）
  import ApprovalDetailView from '@/components/approval/ApprovalDetailView.vue'
  // 「数据修改」写库确认框：requireConfirm 卡片在提交时二次确认（见 useNodeSubmit 的 onDataUpdateConfirm）
  import DataUpdateConfirmDialog from '@/components/approval/DataUpdateConfirmDialog.vue'
  // 订单号旁的「内部 / 外部流转」标识（可见范围与判定口径见组件与 utils/approvalRuntime）
  import FlowScopeChip from '@/components/approval/FlowScopeChip.vue'
  // 办理面板（弹窗内**只放办理**，详情改到「查看」页/审批页）：与右栏详情里的办理栏同一份组件
  import HandleDock from '@/components/approval/HandleDock.vue'
  // 筛选条（搜索 / 下拉 / 日期 / 确认 / 重置）：与首页两张表共用同一个组件
  import ApprovalFilterBar from '@/components/ApprovalFilterBar.vue'
  // 列设置弹窗（公共组件，显隐开关模式）：与任务页/数据页共用同一个
  import ColumnSettingsDialog from '@/components/ColumnSettingsDialog.vue'
  // 操作栏的「删除审批单」：按钮内置权限判断与确认框（与 home.vue 共用同一个组件）
  import DeleteOrderButton from '@/components/DeleteOrderButton.vue'
  // 产品图片列的缩略图（hover 浮大图）：与单据判定页表格同一份实现
  import HoverImage from '@/components/HoverImage.vue'
  import { useApprovalSelect } from '@/composables/useApprovalSelect'
  // 头像地址的逐级降级（代理 → 原地址 → 首字）：与时间线同一份实现
  import { useAvatarSrc } from '@/composables/useAvatarSrc'
  // 环节办理的落库逻辑与审批页共用同一份（原先这里只关弹窗+跳页，用户填的内容被丢弃）
  import { useNodeSubmit } from '@/composables/useNodeSubmit'
  import { useAppStore } from '@/stores/app'
  // 头像目录：单据快照里不存成员头像，展示时按 open_id / email 现查（见该 store 的文件头）
  import { useAvatarDirectory } from '@/stores/avatarDirectory'
  // 责任划分规则的全局缓存（历史表「责任划分」列的句子从这里查；进场拉一次，多页共用）
  import { useResponsibilityStore } from '@/stores/responsibility'
  // 测试视角：模拟激活时「我的审批」按被模拟者算（服务端 as 参数，见 simulatedId / loadTab）
  import { useRoleSimulationStore } from '@/stores/roleSimulation'
  // 登录者（审批链成员的形状）：三档"我的单"都拿它跟链上成员比（见 orderPendingOn / orderCcTo）
  import { useUserStore } from '@/stores/user'
  import {
    APPROVAL_STATUS,
    collectStepOptionItems,
    receivedQuantities,
    // 链上认人（open_id 优先 → email → 姓名）：办理归属闸拿它跟登录人比
    sameApprover,
  } from '@/types/approval'
  /*
   * 展示状态（未审批 / 审批中 / 待定 / 通过 / 驳回）与首页表格共用同一份派生口径；
   * 筛选（选项推导 / 应用条件 / 等价比较）也共用同一份 —— 表格板块的筛选条走的就是这些。
   */
  import {
    applyApprovalFilters,
    applyFilterPatch,
    APPROVAL_STAGE_META,
    type ApprovalStage,
    approvalStageOf,
    createApprovalFilters,
    filterOptions,
    type FilterPatch,
    filtersEqual,
    goodsFilterDefs,
    isoDay,
    resetApprovalFilters,
    SELECT_FILTERS,
    type SelectFilterKey,
    toCellText,
  } from '@/utils/approvalFilters'
  // 条件求值上下文（建单快照优先）：业务字段取快照值，与流程引擎同源
  import { flowContextOfOrder, receiverTeamOf } from '@/utils/approvalFlow'
  /*
   * 「进度」列（正常 / 超时 / 滞留）：判据是"这一环等了几个工作日小时"。
   * 纯函数模块 —— 阈值的来源（提醒设置里的超时阈值）由本页读出来后传进去，见下方 pushRules。
   */
  import {
    APPROVAL_PROGRESS_META,
    type ApprovalProgress,
    approvalProgressDetail,
    approvalProgressOf,
  } from '@/utils/approvalProgress'
  import {
    flowScopeOf,
    groupApproverSteps,
    lastHandledOf,
    mainOf,
    runtimeOf,
    stepStartTimesOf,
  } from '@/utils/approvalRuntime'
  // PB 的 bi_rows 记录（含 data 快照）→ 界面用的中文 key 产品对象
  import { toProductView } from '@/utils/biRowFields'
  // 千分位（产品数字列）：与数据页/单据判定页同一份实现
  import { formatNumber } from '@/utils/number'
  /*
   * 审批人身份与部门归属（「部门审批人可办部门内的单」）：与服务端 mineOrders 的
   * history 收口、审批页队列 loadApproverQueue **同一份**判定（approverIdentity）——
   * 另写一份的结局就是"列表里看得见、点办理却说不归属"。
   */
  import { approverDeptsOf, deptOwnsOrder } from '@/utils/organazation'
  // 权限判定表：管理员及以上不受归属闸限制（见 canManageAllOrders）
  import { canAct } from '@/utils/permissions'
  // 产品字段唯一清单（数据页/单据判定页同源）：「所有审批单」的产品列按它渲染
  import { PRODUCT_FIELDS } from '@/utils/productFields'
  // 推送规则（只为了拿「超时阈值」）：与提醒设置、超时跑批同源，读不到就用默认规则
  import { DEFAULT_PUSH_RULES, type PushRules } from '@/utils/pushRules'
  import { loadPushRules } from '@/utils/pushRulesStore'
  import { formatDate, formatTimeDiff } from '@/utils/utils'
  // 工作日小时（周末不计）：与服务端超时跑批**共用同一份**实现
  import { workingHoursBetween } from '@/utils/workingHours'

  const router = useRouter()
  const userStore = useUserStore()
  const simulation = useRoleSimulationStore()
  const appStore = useAppStore()
  /*
   * 登录者的 open_id / email / name 不在这里比对了 —— 四档归类都在服务端算
   * （server/mineOrders.ts 按调用者 token 问 PB「这是谁」；测试视角激活时带
   * `as=<被模拟者 id>`，服务端核验超管后按被模拟者算，见 simulatedId / loadTab）。
   * 页面只用到 isLoggedIn 决定要不要发请求、以及空态文案。
   */

  /**
   * 测试视角生效时的**被模拟者 PB 用户 id**；未模拟 = undefined（按登录者自己算）。
   * 传的是 PB 记录 id 而不是 open_id / 姓名：服务端只认 id 现查（可伪造字段一律不采信）。
   */
  function simulatedId (): string | undefined {
    return simulation.active ? simulation.person?.id || undefined : undefined
  }

  /*
   * 左栏的五个分类。值即状态，模板里据此决定中栏渲染卡片还是表格。
   * 「所有审批单」保持原来的表格形态（筛选条 / 分页 / 删除都在，内部键沿用 history），
   * 其余四档用卡片列表 —— 「已审批」与「待办」同一套形态（点卡片右栏看流程）。
   */
  type MineTab = 'pending' | 'approved' | 'cc' | 'created' | 'history'
  const tab = ref<MineTab>('pending')

  // 责任划分摊责句子（toRow 里查；规则走全局缓存，进场 ensure 拉一次）
  const respStore = useResponsibilityStore()

  interface ApprovalRow {
    id: string
    order_no: string
    status: number
    /** 展示状态**取值** 0..6（未审批/审批中/待定/通过/驳回/已接收/异常，见 utils/approvalFilters） */
    statusStage: ApprovalStage
    /** 展示状态：文案 + 颜色（同上，取值的文字表达） */
    statusText: string
    statusColor: string
    /** 以下两项来自关联产品；没关联数据（或调用方未登录）时是 '—'（卡片上仍要展示） */
    sku: string
    主MODEL: string
    /**
     * 关联产品快照里的「部门」——**筛选下拉**用（FilterableRow 要求，见 utils/approvalFilters）；
     * 表格列已并入产品动态列（goods.部门），这里只为筛选存在。
     */
    部门: string
    /**
     * 关联产品的快照（建单时的 expand.relation 过 toProductView 归一）。
     * 只收 PRODUCT_FIELDS 里**非空**的字段（没关联 / 没值的不出现，单元格显示 '—'）；
     * 列集 / 显隐由列设置（goodsHeaders）在展示侧判定，行数据不做裁剪。
     */
    goods: Record<string, unknown>
    /** 当前待办环节的审批人；流程已走完则显示最后一个环节的审批人 */
    approver: string
    duration: string
    created: string
    /** 最后的审批结论（**只对走完流程的单**有意义，否则 '—'） */
    conclusion: string
    /** 结论的补充说明（办理人 · 结论 · 意见 · 时间），给单元格做悬浮提示 */
    conclusionDetail: string
    /**
     * 建单快照里的「平台」。
     *
     * **必须有**：表格板块的筛选走的是共享实现
     * （utils/approvalFilters 的 applyApprovalFilters），而它要求行满足 FilterableRow ——
     * 少了这个字段，整行只能在类型上退化，模板里连 item.statusColor 都取不到。
     */
    平台: string
    /**
     * 「进度」列：这一单在**当前环节**已经压了多久 → 正常 / 超时 / 滞留
     * （判据与阈值见 utils/approvalProgress）。
     */
    processStage: ApprovalProgress
    processText: string
    processColor: string
    /** 进度单元格的悬浮说明（等了多久、对着哪个阈值、会不会发提醒） */
    processDetail: string
    /**
     * 本环节时效档文案（正常 / 超时 / 滞留；已办结为 '—'）——「时效档」筛选契约用
     * （FilterableRow.progressText，与 home.vue decorateRow 同口径，见 utils/approvalFilters）。
     */
    progressText: string
    /** 卡片标题：产品名称 → 主MODEL → 单号（卡片上最醒目的那一行） */
    title: string
    /** 卡片上那个人（当前审批人 / 最后办理人）的部门 */
    ownerDept: string
    /**
     * 卡片头像要用的「人」：只留认人用的 open_id / email（老单的成员自带 avatar，一并带上）。
     * 新单快照里**不存头像**（见 types/approval 的 slimFlowMembers），展示时用这两个键去头像目录现查
     * （stores/avatarDirectory 的 avatarOf）—— 与时间线里的成员头像同一口径。
     */
    owner: { open_id?: string, email?: string, avatar?: string, department?: string } | null
    /**
     * 流转范围（订单号旁的「内部 / 外部流转」标识，口径见 utils/approvalRuntime 的 flowScopeOf）：
     * 全程同一部门 = internal；出现过跨部门流转 = external；识别不出团队信息 = null（不显示标识）。
     * 与 utils/approvalRows 的 ApprovalRow 同名字段 —— 两处行对象保持一致。
     */
    flowScope?: 'internal' | 'external' | null
    /**
     * 责任划分摊责文案：「运营承担40%，开发承担60%」（与首页表格同名字段同一口径）。
     * 没选过原因 / 规则表里没配这条原因 → ''（单元格显示空）。
     */
    respText: string
  }

  /** 与审批页同一套口径：有 flow 就按 flow + decisions 重算，旧单（只有 chain、没有 flow）原样沿用 */
  function toRow (order: ApprovalOrder): ApprovalRow {
    const p = toProductView(order.expand?.relation)
    const rt = runtimeOf(order)
    // 业务字段取**建单时的快照**（与首页表格、条件求值同一口径；旧单没有快照就是 '—'）
    const ctx = flowContextOfOrder(order)

    const owner = rt.currentStep >= 0 ? mainOf(rt.chain[rt.currentStep]) : lastHandledOf(rt.chain)
    // 办结时间 = 最后一个有办理时间的环节；还没办结就算到当下
    let finishedAt: string | undefined
    for (const step of rt.chain) {
      const m = mainOf(step)
      if (m?.handled_at) finishedAt = m.handled_at
    }
    /*
     * 展示状态与「审批结论」的口径与首页表格**完全一致**（见 utils/approvalRows 的 toApprovalRow）：
     * 那两处各写一份就会漂 —— 表现是同一个单在两个页面显示不同的状态 / 不同的结论。
     */
    const statusStage = approvalStageOf(order.status, order.chain?.decisions, rt.end?.kind)
    const stageMeta = APPROVAL_STAGE_META[statusStage]
    const finished = Number(order.status ?? APPROVAL_STATUS.PENDING) !== APPROVAL_STATUS.PENDING
    const last = finished ? lastHandledOf(rt.chain) : undefined
    const conclusion = last ? (last.result_label || last.result || '—') : '—'
    const conclusionDetail = last
      ? [
        last.name || '',
        conclusion,
        last.opinion ? `意见：${last.opinion}` : '',
        last.handled_at ? formatDate(last.handled_at) : '',
      ].filter(Boolean).join(' · ')
      : ''
    /*
     * 「进度」：这一单在**我这一环**已经等了几个**工作日小时**（周末不计）→ 正常 / 超时 / 滞留。
     * 计时起点用 stepStartTimesOf（与表格「审批时长」、时间线里每步耗时同一套口径）。
     */
    const starts = stepStartTimesOf(order, rt.chain)
    const startedAt = rt.currentStep >= 0 ? starts[rt.currentStep] : ''
    const startedMs = startedAt ? Date.parse(startedAt) : Number.NaN
    const waitingHours = Number.isFinite(startedMs)
      ? workingHoursBetween(new Date(startedMs), new Date())
      : 0
    const processStage = approvalProgressOf(waitingHours, pushRules.value.overdueHours)
    const processMeta = APPROVAL_PROGRESS_META[processStage]
    const productName = String(p['产品名称'] ?? '').trim()
    const model = String(p['主MODEL'] ?? '—')
    /*
     * 产品数据快照（列设置里可勾选展示的字段来源）：只收 PRODUCT_FIELDS 清单里**非空**的
     * 字段 —— 没关联产品 / 关联行没值的不出现在 goods 里（单元格显示 '—'），
     * 与单据判定页的行对象同一套做法（不在行数据里做列集裁剪，判定都在展示侧）。
     */
    const goods: Record<string, unknown> = {}
    for (const f of PRODUCT_FIELDS) {
      const val = p[f.key]
      if (val !== undefined && val !== null && String(val).trim() !== '') goods[f.key] = val
    }
    return {
      id: order.id,
      order_no: order.order_no ?? order.id,
      status: Number(order.status ?? APPROVAL_STATUS.PENDING),
      statusStage,
      statusText: stageMeta.text,
      statusColor: stageMeta.color,
      sku: String(p.SKU ?? p['库存SKU'] ?? '—'),
      主MODEL: model,
      部门: String(p['部门'] ?? '—'),
      goods,
      approver: owner?.name ?? '—',
      duration: formatTimeDiff(order.created, finishedAt ?? null),
      created: order.created ?? '',
      conclusion,
      conclusionDetail,
      // 本页不显示这一列，但筛选要求行满足 FilterableRow（见接口里的说明）
      平台: toCellText(ctx['平台']),
      // 筛选契约（FilterableRow.progressText，与 home.vue decorateRow 同口径）：
      // 本环节时效档文案（正常 / 超时 / 滞留），**已办结的单是 '—'**（办结单没有"等待"一说）
      progressText: finished ? '—' : processMeta.text,
      processStage,
      processText: processMeta.text,
      processColor: processMeta.color,
      processDetail: approvalProgressDetail(processStage, waitingHours, pushRules.value.overdueHours),
      // 流转范围（内部 / 外部流转）：复用本行已重算的链路，不重复跑 runtimeOf
      flowScope: flowScopeOf(order, rt),
      // 卡片标题：业务上有产品名就用它，其次型号，都没有才退到单号（不至于出现一张没有标题的卡）
      title: productName || (model === '—' ? (order.order_no ?? order.id) : model),
      /*
       * 卡片「人名旁的部门」的**兜底**（数据行「部门」列）：实际显示见模板的 deptTextOf ——
       * 新单快照成员瘦身后不带 department（这里读 owner.department 只对老单有效），
       * 不能拿数据行的业务部门冒充审批人所在部门（表现就是"陈培锋 B2C"这种张冠李戴）。
       */
      ownerDept: String(p['部门'] ?? '') || '—',
      owner: owner
        ? {
          open_id: owner.open_id,
          email: owner.email,
          avatar: owner.avatar,
          department: owner.department,
        }
        : null,
      // 责任划分摊责句子：「运营承担40%，开发承担60%」；没选原因/没配规则 → ''（列显示空）
      respText: respStore.sentenceOf(order),
    }
  }

  /*
   * ==================== 按档懒加载 ====================
   *
   * 进页面只取「待办」，切到哪一档才取哪一档（每档第一次进才请求，之后用缓存）。
   *
   * 为什么不再"一次拉全量再本地筛"：四档的判据都要按 flow + decisions 重算链路，
   * 意味着每次进页面都要把**所有**审批单（每条带完整流程快照）拉进浏览器再跑一遍。
   * 现在判据挪到服务端（server/mineOrders.ts，复用同一套纯函数），浏览器每次只拿当前这一档。
   *
   * 左栏角标要显示五档条数，所以服务端每次把五档数量一起返回（它反正要全部算一遍）。
   */
  const TAB_KEYS: MineTab[] = ['pending', 'approved', 'cc', 'created', 'history']

  /** 每档的整单（服务端返回的原始单据） */
  const tabOrders = reactive<Record<MineTab, ApprovalOrder[]>>({
    pending: [],
    approved: [],
    cc: [],
    created: [],
    history: [],
  })

  /** 每档的条数（服务端算的，与列表同源；不要用 tabOrders[x].length 代替 —— 没加载过的档是 0） */
  const tabCounts = reactive<Record<MineTab, number>>({
    pending: 0,
    approved: 0,
    cc: 0,
    created: 0,
    history: 0,
  })

  /**
   * 这一档**取过没有**。
   * 必须单独记：空数组既可能是"还没请求"，也可能是"请求过、确实没有单" ——
   * 只用 length 判断会让空档每次切回来都重新请求一次。
   */
  const tabLoaded = reactive<Record<MineTab, boolean>>({
    pending: false,
    approved: false,
    cc: false,
    created: false,
    history: false,
  })

  /** 当前档正在取数（表格 / 卡片列表的加载态） */
  const tabLoading = ref(false)

  /**
   * 取一档数据。
   *
   * @param force true = 无视缓存重新取（刷新按钮、办完单、删单之后用）
   *
   * 未登录直接跳过（服务端会 401）：登录态由 watch 兜住，登录后会自动补一次。
   */
  async function loadTab (target: MineTab, force = false) {
    if (!userStore.isLoggedIn) {
      return
    }
    if (!force && tabLoaded[target]) {
      return
    }
    tabLoading.value = true
    try {
      // 模拟激活时按被模拟者算（服务端校验超管后以他的身份重算四档）
      const res = await fetchMineOrders(target, simulatedId())
      tabOrders[target] = res.rows
      Object.assign(tabCounts, res.counts)
      tabLoaded[target] = true
    } catch (error) {
      // 失败必须说出来：静默的话卡片区就是一片空白，看着像"我没有待办"
      console.error('[mine] 读取失败:', error)
      appStore.notify(error instanceof Error ? error.message : '读取失败，请稍后重试', 'error')
    } finally {
      tabLoading.value = false
    }
  }

  /*
   * 测试视角切换人员 / 退出模拟：服务端按被模拟者（或回到自己）重算四档 ——
   * 已加载的缓存全是**旧身份**的，全部作废。前后两张名单没有任何继承关系，
   * 直接清空并重拉当前档；其余档的 tabLoaded 一并归零，切过去时会重新取。
   */
  watch(simulatedId, (next, prev) => {
    if (next === prev) {
      return
    }
    for (const key of TAB_KEYS) {
      tabOrders[key] = []
      tabCounts[key] = 0
      tabLoaded[key] = false
    }
    if (userStore.isLoggedIn) {
      void loadTab(tab.value)
    }
  })

  /**
   * 「超时阈值」的来源：与「提醒设置」的推送规则**同源** —— 那边把阈值改成 24，
   * 进度列的"超时"跟着提前（滞留那档是白板写死的 5 个工作日，不随它变）。
   * 它是 ref，规则到位后各行会自己重算（toRow 读的就是它）。
   */
  const pushRules = ref<PushRules>({ ...DEFAULT_PUSH_RULES })

  /** 拉一次推送规则（只为进度列的超时阈值；loadPushRules 读失败会回落默认规则，不会抛） */
  async function loadProgressRules () {
    pushRules.value = (await loadPushRules()).rules
  }

  /* ==================== 各档的行（由已加载的单据派生） ==================== */

  /**
   * 每档的行。
   *
   * 放 computed 而不是取回数据时就转好：toRow 依赖 `pushRules`（超时阈值），
   * 阈值一改（提醒设置里调过）进度列的"超时"要立刻跟着变，缓存成数组就变不了。
   * 各档的行数本来就小（只有当前页用到的那些单），重算一次可以忽略。
   */
  const rowsByTab = computed<Record<MineTab, ApprovalRow[]>>(() => ({
    pending: tabOrders.pending.map(o => toRow(o)),
    approved: tabOrders.approved.map(o => toRow(o)),
    cc: tabOrders.cc.map(o => toRow(o)),
    created: tabOrders.created.map(o => toRow(o)),
    history: tabOrders.history.map(o => toRow(o)),
  }))

  /**
   * 所有审批单：**服务端按身份收口后的范围**（server/mineOrders 的 history 档）——
   * 管理员及以上是全部单；部门审批人是「我相关 ∪ 部门内」；其余只看与自己相关的单
   * （旧口径是"无条件全部单"，2026-12-16 随审批人权限收口收紧；判定只在服务端做，
   * 见 server/mineOrders 的 history 分支与 utils/approverIdentity 的口径说明）。
   * 命名沿用 history（这一档就是原来那张表，筛选条 / 分页 / 删除都在）。
   */
  const historyRows = computed(() => rowsByTab.value.history)

  /** 左栏的五个分类（文案 / 图标 / 计数）—— 计数来自服务端，没加载过的档也有值 */
  const tabItems = computed(() => [
    { value: 'pending' as const, text: '待办', icon: 'mdi-inbox-arrow-down-outline', count: tabCounts.pending },
    { value: 'approved' as const, text: '已审批', icon: 'mdi-clipboard-check-outline', count: tabCounts.approved },
    { value: 'cc' as const, text: '抄送我的', icon: 'mdi-email-outline', count: tabCounts.cc },
    { value: 'created' as const, text: '我发起的', icon: 'mdi-send-outline', count: tabCounts.created },
    { value: 'history' as const, text: '所有审批单', icon: 'mdi-clipboard-list-outline', count: tabCounts.history },
  ])

  const activeTabText = computed(() => tabItems.value.find(t => t.value === tab.value)?.text ?? '')

  const emptyText = computed(() => {
    if (!userStore.isLoggedIn) {
      return '登录后可以看到你名下的审批单'
    }
    if (tab.value === 'approved') {
      return '还没有你审批过的单（办过的单会出现在这里）'
    }
    if (tab.value === 'cc') {
      return '还没有抄送给你的审批单'
    }
    if (tab.value === 'created') {
      return '还没有你发起的审批单（发起后才会出现在这里）'
    }
    return '当前没有待办，先歇一会儿'
  })

  /* ==================== 卡片列表的搜索 / 时间筛选 / 排序 ==================== */

  const keyword = ref('')

  type SortOrder = 'desc' | 'asc'

  /** 排序方向：图标按钮切换（desc = 最新优先，asc = 最早优先） */
  const sortOrder = ref<SortOrder>('desc')

  /** 排序按钮的悬浮说明：写清楚"现在是哪种、点了会变成哪种" */
  const sortTitle = computed(() =>
    sortOrder.value === 'desc'
      ? '当前：最新优先，点击改为最早优先'
      : '当前：最早优先，点击改为最新优先',
  )

  function toggleSort () {
    sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc'
  }

  /**
   * 建单日期筛选（v-date-input 的 range 模型：Date 或 'YYYY-MM-DD…' 都可能给）。
   * 与历史表格那边的日期筛选（utils/approvalFilters 的 applyApprovalFilters）**同一口径**：
   * 取 created 的**前 10 位**（日期）比字典序 —— 解析成 Date 再比会被时区把"当天"算到前一天；
   * 只选了一个端点时视为"那一天"。
   */
  const dateRange = ref<(Date | string)[]>([])

  const dayRange = computed(() => {
    const first = dateRange.value[0]
    const last = dateRange.value.at(-1)
    const from = first ? isoDay(first) : ''
    const to = last ? isoDay(last) : from
    return { from, to }
  })

  /** 当前卡片列表是否叠了搜索 / 日期条件：空态要区分「筛没了」和「真的没有单」 */
  const cardFilterActive = computed(() => !!keyword.value.trim() || dateRange.value.length > 0)
  const cardEmptyText = computed(() =>
    cardFilterActive.value
      ? '没有符合当前搜索 / 日期条件的审批单，清空筛选后再看看'
      : emptyText.value)
  function clearCardFilters () {
    keyword.value = ''
    dateRange.value = []
  }

  /** 当前 tab 对应的完整行集（还未叠搜索 / 时间条件） */
  const baseRows = computed(() => {
    // 表格（history）不走这里；其余四档就是服务端刚返回的那一档
    return rowsByTab.value[tab.value]
  })

  /**
   * 中栏卡片列表：按当前 tab 取行 → 叠搜索 / 时间条件 → 按创建时间排序。
   * 排序在筛选之后做（先筛后排，`n/m` 与上/下一条才和眼前看到的顺序一致）。
   */
  const cardRows = computed(() => {
    const kw = keyword.value.trim().toLowerCase()
    const { from, to } = dayRange.value

    const list = baseRows.value.filter(r => {
      // created 前 10 位就是日期，直接与区间端点比字典序（见 dayRange 的说明）
      const day = String(r.created).slice(0, 10)
      if (from && day < from) {
        return false
      }
      if (to && day > to) {
        return false
      }
      if (!kw) {
        return true
      }
      return `${r.order_no} ${r.title} ${r.sku} ${r.主MODEL} ${r.部门} ${r.approver}`.toLowerCase().includes(kw)
    })

    // ISO 时间串按字典序即时间序；复制一份再排，别就地改 baseRows 的数组
    // eslint-disable-next-line unicorn/no-array-sort -- TS lib 未到 ES2023（无 toSorted）；这里排的已是副本，原地排序安全
    return [...list].sort((a, b) => (sortOrder.value === 'asc'
      ? String(a.created).localeCompare(String(b.created))
      : String(b.created).localeCompare(String(a.created))))
  })

  /** 当前在看的列表（上/下一条、自动选中都按它算）：卡片模式是卡片行，表格模式是表格行 */
  const activeRows = computed(() =>
    tab.value === 'history' ? historyFilteredRows.value : cardRows.value,
  )

  /* ==================== 选中 / 上一条 / 下一条 ==================== */

  /** 选中的那一行（右栏显示的就是它的流程） */
  const selectedNode = ref<ApprovalRow | null>(null)

  /**
   * 选中行对应的原始单据（时间线要用它重算链路）。
   * 只在**当前档**里找：同一张单可能同时出现在别的档（如「抄送我的」与「所有审批单」），
   * 但右栏显示的必须是眼前这一档的那张。
   */
  const selectedOrder = computed(() => {
    const id = selectedNode.value?.id
    if (!id) {
      return null
    }
    return tabOrders[tab.value].find(o => o.id === id) ?? null
  })

  /** 表格模式（所有审批单）不再开右栏（办理走弹窗）；卡片模式常驻（没有选中时显示空态） */
  const showDetail = computed(() => tab.value !== 'history')

  const selectedIndex = computed(() =>
    selectedNode.value ? activeRows.value.findIndex(r => r.id === selectedNode.value?.id) : -1,
  )
  const hasPrevStep = computed(() => selectedIndex.value > 0)
  const hasNextStep = computed(() =>
    selectedIndex.value >= 0 && selectedIndex.value < activeRows.value.length - 1,
  )

  function switchTab (value: MineTab) {
    if (value !== tab.value) {
      // 搜索词 / 日期跨 tab 生效会让人以为是新档也没单：切档一律清掉，空态只解释当前档
      clearCardFilters()
    }
    tab.value = value
    // 第一次进这一档才请求；已经取过的直接复用缓存
    void loadTab(value)
  }

  function selectRow (row: ApprovalRow) {
    selectedNode.value = row
  }

  function closeDetail () {
    selectedNode.value = null
  }

  function backStep () {
    if (hasPrevStep.value) {
      selectedNode.value = activeRows.value[selectedIndex.value - 1] ?? null
    }
  }

  function nextStep () {
    if (hasNextStep.value) {
      selectedNode.value = activeRows.value[selectedIndex.value + 1] ?? null
    }
  }

  /*
   * 表格（所有审批单）的行点击已移除：办理走操作列的「审批」弹窗，
   * 不再打开右栏 —— 该板块右栏因此不会出现（showDetail 对 history 恒 false）。
   */

  function goApproval (row?: ApprovalRow | null) {
    const no = row?.order_no ?? selectedNode.value?.order_no
    router.push({ path: '/approvalPage', query: no ? { order_no: no } : {} })
  }

  /* ==================== 操作列「审批」→ HandleDock 办理弹窗 ==================== */

  /** 正在办理的单 id（订单据从当前表格行里现查，刷新都拿的是最新快照） */
  const handleDialogId = ref<string | null>(null)

  /** 弹窗里的单据：从「所有审批单」已筛行里按 id 现查（行对象随刷新整体替换，永远最新） */
  const handleDialogOrder = computed(() =>
    handleDialogId.value
      ? historyFilteredRows.value.find(r => r.id === handleDialogId.value) ?? null
      : null,
  )

  /** 弹窗单据对应的原始单据（办理面板的 props 全部由它派生） */
  const handleDialogSourceOrder = computed(() => {
    const row = handleDialogOrder.value
    return row ? tabOrders.history.find(o => o.id === row.id) ?? null : null
  })

  /**
   * 操作列「审批」：按行打开 HandleDock 的办理弹窗（受控 open，见 HandleDock 的 defineExpose）。
   * 单据已办结（status ≠ 0）或链上没有待办环时没有"我这一环"可办 —— 不弹窗，如实提示。
   *
   * 归属闸（**列表可见 ≠ 可办理**）：非管理员只能办 ——
   *   · 流到自己手上的环节：当前待办环节的负责人是登录人（sameApprover 认人，
   *     open_id 优先 —— 与审批页 sameApprover / approverOfOrder 同一口径）；
   *   · 自己任「部门审批人」的部门内的单（approverDeptsOf / deptOwnsOrder，与
   *     审批页队列、服务端 mineOrders 的 history 收口同一份判定）。
   * 链路指派不受影响：被指派的环节负责人本来就是登录人，自然通过。
   */
  const handleDialogDock = ref<{ open: () => void } | null>(null)
  /** 管理员及以上不受归属闸限制（口径同审批页的 canManageAllOrders，走权限判定表） */
  const canManageAllOrders = computed(() => canAct(userStore.appRole, 'approval:manageAll'))
  /** 这张单"该谁办"（口径同审批页 approverOfOrder：在办取当前待办环节负责人，办结取最后已办的人） */
  function approverOfOrder (order: ApprovalOrder) {
    const rt = runtimeOf(order)
    if (rt.chain.length === 0) return undefined
    return rt.currentStep < 0 ? lastHandledOf(rt.chain) : mainOf(rt.chain[rt.currentStep])
  }
  function openHandleDialog (row: ApprovalRow) {
    const source = tabOrders.history.find(o => o.id === row.id)
    const pending = source ? runtimeOf(source).currentStep : -1
    if (row.status !== 0 || pending < 0) {
      appStore.notify('该单没有可办理的环节', 'warning')
      return
    }
    if (!canManageAllOrders.value && source) {
      // 认人按**生效身份**（测试视角 = 被模拟者，见 stores/user 的 effectiveMember）：
      // 模拟一般员工时按他的部门/链上位判归属，才能测出真实的收口效果；
      // 列表数据本身仍按真实登录态拉取（服务端核验真实 token，口径不变）。
      const myDepts = approverDeptsOf(userStore.effectiveMember?.name)
        .map(d => d.replace(/\s+/g, '').toLowerCase())
      const isMine = sameApprover(approverOfOrder(source), userStore.effectiveMember ?? undefined)
      if (!isMine && !deptOwnsOrder(source, myDepts)) {
        appStore.notify('该环节不是你的审批环节，无法办理', 'warning')
        return
      }
    }
    handleDialogId.value = row.id
    void nextTick(() => {
      handleDialogDock.value?.open()
    })
  }

  /*
   * 办理弹窗所需的派生 props：口径与 ApprovalDetailView 完全一致（同一份 runtimeOf /
   * groupApproverSteps / collectStepOptionItems / receivedQuantities / receiverTeamOf）。
   * 数据源是弹窗单据（handleDialogSourceOrder）—— 换单 / 回填后全部自动重算。
   */
  const handleDialogRuntime = computed(() =>
    handleDialogSourceOrder.value ? runtimeOf(handleDialogSourceOrder.value) : null)
  const handleDialogChain = computed(() => handleDialogRuntime.value?.chain ?? [])
  const handleDialogCurrentStep = computed(() => handleDialogRuntime.value?.currentStep ?? -1)

  /** 同一审批人连续办理的相邻环节合并成组（与时间线 / 办理按钮的分组同一口径） */
  const handleDialogStepGroups = computed(() =>
    groupApproverSteps(
      handleDialogChain.value,
      handleDialogRuntime.value?.stepIds ?? [],
      handleDialogSourceOrder.value
        ? stepStartTimesOf(handleDialogSourceOrder.value, handleDialogChain.value)
        : [],
    ))

  /** 各环节可选的办理选项 / 结论（环节在 flow 里查不到时表单自带 通过/驳回 兜底） */
  const handleDialogOptionItems = computed(() => {
    const flow = handleDialogSourceOrder.value?.chain?.flow
    return flow?.length ? collectStepOptionItems(flow) : {}
  })
  const handleDialogResultOptions = computed(() =>
    Object.fromEntries(Object.entries(handleDialogOptionItems.value)
      .map(([id, list]) => [id, list.map(o => o.result)])))

  /** 接收数量的账：总库存数量 / 已接收 / 剩余（与流程引擎共用，见 receivedQuantities） */
  const handleDialogQtyLedger = computed(() =>
    receivedQuantities(
      handleDialogSourceOrder.value?.chain?.decisions ?? [],
      flowContextOfOrder(handleDialogSourceOrder.value),
    ))
  const handleDialogStockQty = computed(() =>
    String(handleDialogQtyLedger.value.total
      ?? toProductView(handleDialogSourceOrder.value?.expand?.relation)['总库存数量'] ?? ''))
  const handleDialogRemainingQty = computed(() =>
    (handleDialogQtyLedger.value.remaining === undefined ? '' : handleDialogQtyLedger.value.remaining))
  const handleDialogStockAmount = computed(() =>
    String(toProductView(handleDialogSourceOrder.value?.expand?.relation)['总库存金额'] ?? ''))
  /** 本单所属团队（按快照里的「组别」反查团队表）：接收组别候选限定在它之内 */
  const handleDialogReceiverTeam = computed(() =>
    handleDialogSourceOrder.value ? receiverTeamOf(handleDialogSourceOrder.value) : '')

  /**
   * 弹窗提交的落库：与右栏同一套 useNodeSubmit，但 order 绑定**弹窗**的单据
   * （handleDialogSourceOrder）—— 两个 useNodeSubmit 实例各跟各的 latest，互不串数据。
   * 弹窗的开关全部由 HandleDock 原生管理（表单 finish → close），页面不插手。
   */
  /** 「数据修改」写库确认框实例（requireConfirm 卡片提交时由 useNodeSubmit 拉起；两个提交入口共用一个） */
  const duConfirm = ref<InstanceType<typeof DataUpdateConfirmDialog> | null>(null)
  const { submitNode: submitDialogNode } = useNodeSubmit({
    order: handleDialogSourceOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: onOrderUpdated,
    onDataUpdateConfirm: info => duConfirm.value?.ask(info) ?? Promise.resolve(true),
  })

  function onHandleDialogSubmit (payload: NodeSubmitPayload) {
    void submitDialogNode(payload)
  }

  /** 姓名首字：卡片头像没有图时用它（中文取第一个字，英文取首字母） */
  function initialOf (name?: string) {
    const n = String(name ?? '').trim()
    return n ? n.slice(0, 1).toUpperCase() : '?'
  }

  /*
   * 卡片上的头像：按 open_id / email 到**头像目录**里现查（快照里不存头像，见 stores/avatarDirectory）。
   * 地址本身与时间线里的成员头像走同一套规则（utils/avatar + useAvatarSrc）：
   *   代理优先 → 原始签名地址兜底 → 都失败才退回首字。
   */
  const avatarDir = useAvatarDirectory()
  const avatarSrc = useAvatarSrc()
  /** 这一行的原始头像地址（老单自带 avatar 直显；新单按 open_id / email 现查） */
  function avatarRawOf (row: ApprovalRow) {
    return row.owner?.avatar || avatarDir.avatarOf(row.owner)
  }
  function avatarOf (row: ApprovalRow) {
    return avatarSrc.srcOf(avatarRawOf(row))
  }
  function onAvatarError (row: ApprovalRow) {
    avatarSrc.onError(avatarRawOf(row))
  }
  /*
   * 卡片上审批人旁的**部门**：到通讯录目录按人现查（与头像同一份数据、同一次请求，
   * stores/avatarDirectory 的 detailOf）——新单快照不存部门，数据行的「部门」列是业务
   * 上下文（这单数据属于哪个部门），不是审批人所在部门，不能拿来冒充。
   * 优先级：老单自带 department → 目录现查 → 数据行「部门」兜底（外部人员/缓存缺失时不至于空着）。
   * 写成渲染期函数而不是行字段：目录异步加载完成后 map 更新，卡片自动重渲染出正确部门。
   */
  function deptTextOf (row: ApprovalRow) {
    return row.owner?.department || avatarDir.detailOf(row.owner).department || row.ownerDept
  }

  /* ==================== 所有审批单（表格 + 筛选） ==================== */

  const historyPage = ref(1)
  const historyPerPage = ref(8)

  const historyFilters = reactive(createApprovalFilters())
  const historyApplied = reactive(createApprovalFilters())

  /** 有条件改了还没确认（界面据此提示"点了才生效"） */
  const historyDirty = computed(() => !filtersEqual(historyFilters, historyApplied))

  /* ==================== 动态筛选字段（勾选哪些字段出哪些下拉） ==================== */

  /** 筛选字段偏好的 localStorage key（存勾选的 SelectFilterKey 列表） */
  const FILTER_FIELDS_PREF_KEY = 'approval.mine.history.filterfields'

  /**
   * 默认勾选的筛选字段：日常最常用的 6 个。SKU / 流转范围默认不摆
   * （字段值稀、用处窄），想要在齿轮菜单里勾上。
   */
  const DEFAULT_FILTER_FIELD_KEYS: readonly SelectFilterKey[] = [
    'statusText',
    'progressText',
    '主MODEL',
    'approver',
    '部门',
    '平台',
  ]

  /** 当前勾选的筛选字段（筛选条按它渲染下拉；持久化，跨会话记住） */
  const historyFilterFieldKeys = ref<SelectFilterKey[]>(loadFilterFieldPrefs())

  function loadFilterFieldPrefs (): SelectFilterKey[] {
    try {
      const raw = localStorage.getItem(FILTER_FIELDS_PREF_KEY)
      if (!raw) return [...DEFAULT_FILTER_FIELD_KEYS]
      const data = JSON.parse(raw) as unknown
      if (!Array.isArray(data)) return [...DEFAULT_FILTER_FIELD_KEYS]
      // 只收合法键：基础维度查固定清单，`goods.` 动态键查产品字段清单（BI 增删字段后废键自然失效）
      const valid = new Set<string>([
        ...SELECT_FILTERS.map(d => d.key),
        ...goodsFilterDefs().map(d => d.key),
      ])
      const keys = data.filter((k): k is SelectFilterKey =>
        typeof k === 'string' && valid.has(k),
      )
      return keys.length > 0 ? keys : [...DEFAULT_FILTER_FIELD_KEYS]
    } catch {
      return [...DEFAULT_FILTER_FIELD_KEYS]
    }
  }

  /**
   * 勾选变化（齿轮菜单回传）：落偏好。**生效条件同步收敛** ——
   * 勾掉的字段若正带着筛选值，把该值清掉再生效，否则"看不见的下拉"仍在悄悄筛。
   */
  function setHistoryFilterFieldKeys (keys: SelectFilterKey[]) {
    historyFilterFieldKeys.value = keys
    try {
      localStorage.setItem(FILTER_FIELDS_PREF_KEY, JSON.stringify(keys))
    } catch (error) {
      console.warn('[mine] 保存筛选字段设置失败:', error)
    }
    const known = new Set<string>([
      ...SELECT_FILTERS.map(d => d.key),
      ...goodsFilterDefs().map(d => d.key),
    ])
    for (const key of known) {
      if (!keys.includes(key)) {
        if (historyFilters.selects[key] !== null) historyFilters.selects[key] = null
        if (historyApplied.selects[key] !== null) historyApplied.selects[key] = null
      }
    }
  }

  /** 下拉选项表：基础维度 + 勾选中的产品字段（选项都从全部行推导，不能筛后的 —— 见 filterOptions 注释） */
  const historyOptions = computed(() => {
    const map = {} as Record<string, string[]>
    for (const def of SELECT_FILTERS) {
      map[def.key] = filterOptions(historyRows.value, def.key)
    }
    for (const key of historyFilterFieldKeys.value) {
      if (key in map) continue
      map[key] = filterOptions(historyRows.value, key)
    }
    return map
  })

  /** 所有审批单板块展示的行 = 全部单 ∩ 生效条件 */
  const historyFilteredRows = computed(() => applyApprovalFilters(historyRows.value, historyApplied))

  /** 控件改动只进草稿，等「确认」（与 useApprovalTable 对下拉的处理刻意不同，见模板说明） */
  function patchHistoryFilters (patch: FilterPatch) {
    applyFilterPatch(historyFilters, patch)
  }

  /** 「确认」：把草稿提交为生效条件，并回到第 1 页（否则会停在筛完不存在的页上） */
  function applyHistoryFilters () {
    applyFilterPatch(historyApplied, historyFilters)
    historyPage.value = 1
  }

  /** 「重置」：草稿与生效**一起**清空，点完立刻看到表格恢复（不用再按确认） */
  function resetHistoryFilters () {
    resetApprovalFilters(historyFilters)
    resetApprovalFilters(historyApplied)
    historyPage.value = 1
  }

  const historyPageCount = computed(() =>
    Math.max(1, Math.ceil(historyFilteredRows.value.length / historyPerPage.value)),
  )

  /*
   * 当前表的列：**不摆「审批结论」**（单还没办结，整列都是 '—'）也**不摆「当前审批人」**
   * （这一页的当前单本就都压在我手上，那一列每行都是同一个名字）。
   * 表格（所有审批单）才摆它们（见 historyHeaders）。
   */
  const headers = ref([
    { title: '审批单号', key: 'order_no', align: 'start' },
    // SKU / 主MODEL / 产品名称 / 部门等**产品数据列**已并入「数据页关联字段」的动态列
    // （见 goodsHeaders：列集由列设置驱动，与数据页同一份 PRODUCT_FIELDS 清单）。
    { title: '状态', key: 'status', align: 'center' },
    { title: '进度', key: 'process', align: 'center' },
    // 责任划分：本单原因对应的各部门摊责（句子形态，没配规则时空）
    { title: '责任划分', key: 'respText' },
    { title: '平台', key: '平台' },
    { title: '创建时间', key: 'created' },
    { title: '审批时长', key: 'duration' },
    { title: '操作', key: 'actions', align: 'center', sortable: false },
  ] as const)

  /*
   * ==================== 列设置（显隐开关，与任务页/数据页同款交互） ====================
   *
   * 只管显隐、不管重排：本页表头是派生的（「最后办理人」「审批结论」按锚点列插入，
   * 「进度」按 tab 剔除），允许拖重排会让插入逻辑失去锚点。
   *
   * 偏好存 localStorage（key 独立于任务页/数据页的 PB columnVisibility）——
   * 两边列集合完全不同，混用同一个偏好会互相覆盖；列扩展时未知 key 自然失效，无需迁移。
   */
  const COLUMN_PREF_KEY = 'approval.mine.history.columns'

  /** 基础列 + 派生列（「最后办理人」「审批结论」）的**全集**，列设置面板按它渲染 */
  const allColumnFields: Array<{ key: string, title: string }> = [
    { key: 'order_no', title: '审批单号' },
    { key: 'approver', title: '最后办理人' },
    { key: 'status', title: '状态' },
    { key: 'conclusion', title: '审批结论' },
    { key: '责任划分', title: '责任划分' },
    { key: '平台', title: '平台' },
    { key: 'created', title: '创建时间' },
    { key: 'duration', title: '审批时长' },
    { key: 'actions', title: '操作' },
  ]

  /** 行标识与操作入口不能让用户关掉（关掉就不知道这是哪张单、也没法「查看」） */
  const LOCKED_COLUMN_KEYS = new Set(['order_no', 'actions'])

  /** 基础列偏好（显隐只存「与默认（全显）不同」的项），改动即存 localStorage */
  const columnPrefs = ref<Record<string, boolean>>(loadColumnPrefs())

  function loadColumnPrefs (): Record<string, boolean> {
    try {
      const raw = localStorage.getItem(COLUMN_PREF_KEY)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  }

  function saveColumnPrefs () {
    try {
      localStorage.setItem(COLUMN_PREF_KEY, JSON.stringify(columnPrefs.value))
    } catch (error) {
      // 隐私模式 / 存储满：偏好存不进去只影响下次进页面的默认显隐，不影响本次会话
      console.warn('[mine] 保存列设置失败:', error)
    }
  }

  /* ==================== 表头钉住（冻结前缀列，Excel 冻结窗格语义） ==================== */

  /* ==================== 列宽（原始宽度固定 160px、超出省略、拖拽可调） ==================== */

  /** 列宽偏好的 localStorage key（用户拖拽后的「key → px」表；没拖过的列走原始宽） */
  const COL_WIDTH_PREF_KEY = 'approval.mine.history.colwidths'

  /**
   * 拖拽下限与上限。**原始宽度固定 160**（所有列同一口径，160 不是上限）——
   * 想看全内容就往右拖（最宽 400），拖窄最多到 56。
   */
  const COL_WIDTH_MIN = 56
  const COL_WIDTH_MAX = 400
  /** 列的原始宽度：所有列统一 160px */
  const DEFAULT_COL_WIDTH = 160
  /** 操作列的原始宽度：审批 / 查看 / 删除三个按钮一排放下（钉右缘后不可滚，省略会把按钮裁掉） */
  const ACTIONS_COL_WIDTH = 190

  /** 用户拖拽过的列宽（colKey → px），拖动实时生效、松手才落盘 */
  const colWidths = ref<Record<string, number>>({})

  function loadColWidthPrefs () {
    try {
      const raw = localStorage.getItem(COL_WIDTH_PREF_KEY)
      if (!raw) return
      const data = JSON.parse(raw) as Record<string, unknown>
      const next: Record<string, number> = {}
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === 'number' && value > 0) next[key] = Math.round(value)
      }
      colWidths.value = next
    } catch {
      // 坏数据当没拖过处理
    }
  }
  loadColWidthPrefs()

  function saveColWidthPrefs () {
    try {
      localStorage.setItem(COL_WIDTH_PREF_KEY, JSON.stringify(colWidths.value))
    } catch (error) {
      console.warn('[mine] 保存列宽设置失败:', error)
    }
  }

  /**
   * 列的生效宽度：**原始宽固定 160**，用户拖拽过的列用拖拽值（夹进 [56, 400]）。
   * 160 只是初始口径 —— 超宽内容靠省略号消化，想看全值拖宽或悬浮 title。
   * 例外：操作列（审批/查看/删除三个按钮）原始宽 190 —— 钉在右缘后没有滚动可借，
   * 默认宽就得一次放得下全部按钮，否则被 td 的省略裁掉（用户看不到「删除」）。
   */
  function resolveColumnWidth (key: string): number {
    if (key === 'actions') {
      const custom = colWidths.value[key]
      const w = typeof custom === 'number' && custom > 0 ? custom : ACTIONS_COL_WIDTH
      return Math.min(Math.max(Math.round(w), COL_WIDTH_MIN), COL_WIDTH_MAX)
    }
    const custom = colWidths.value[key]
    const w = typeof custom === 'number' && custom > 0 ? custom : DEFAULT_COL_WIDTH
    return Math.min(Math.max(Math.round(w), COL_WIDTH_MIN), COL_WIDTH_MAX)
  }

  /** 正在拖拽宽度的列 key（把手高亮用；null = 没在拖） */
  const resizingKey = ref<string | null>(null)

  /**
   * 表头右缘把手按下：进入拖拽调宽。
   * 起点宽从 th 实际布局宽量（各列默认口径不同，量出来的就是当前生效值），move 实时写
   * colWidths（historyHeaders 依赖它，列宽跟手重算），pointerup 才落盘 localStorage。
   * 把手上已 @click.stop 阻断 th 的排序点击；preventDefault 防止拖动时选中文本。
   */
  function startColumnResize (event: PointerEvent, key: string) {
    event.preventDefault()
    const th = (event.currentTarget as HTMLElement).closest('th')
    const startW = th ? Math.round(th.getBoundingClientRect().width) : resolveColumnWidth(key)
    const startX = event.clientX
    resizingKey.value = key

    const onMove = (ev: PointerEvent) => {
      const w = Math.min(COL_WIDTH_MAX, Math.max(COL_WIDTH_MIN, Math.round(startW + ev.clientX - startX)))
      colWidths.value = { ...colWidths.value, [key]: w }
    }
    const onUp = () => {
      resizingKey.value = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      saveColWidthPrefs()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  /** 双击把手：清掉该列的自定义宽，回到原始宽 160 */
  function resetColumnWidth (key: string) {
    if (!(key in colWidths.value)) return
    const next = { ...colWidths.value }
    delete next[key]
    colWidths.value = next
    saveColWidthPrefs()
  }

  /* ==================== 表头钉住（Excel 冻结窗格语义） ==================== */

  /**
   * 钉住偏好的 localStorage key：存「前 N 列钉住」的 N。
   * （旧版还存钉住时各列的实测宽 —— 列宽现在统一由 colWidths 管，
   * 读到旧 widths 就迁移过去，之后只写 count。）
   *
   * 为什么钉住必然是一段**前缀**：Vuetify 的 fixed 列靠 `fixedOffset`（按列宽累加）
   * 算 sticky 偏移，中间挖掉一列，右侧钉住列会叠在被滚走的列上面 —— 所以钉住集合
   * 只能是「从第一列数起连续的若干列」（钉住第 k 列 = 第 0..k 列都钉住）。
   */
  const PIN_PREF_KEY = 'approval.mine.history.pin'

  /** 钉住的列数（按当前可见表头顺序取前 N 列；0 = 没钉） */
  const pinCount = ref(0)

  function loadPinPrefs () {
    try {
      const raw = localStorage.getItem(PIN_PREF_KEY)
      if (!raw) return
      const data = JSON.parse(raw) as { count?: unknown, widths?: unknown }
      if (typeof data.count === 'number' && data.count >= 0) pinCount.value = Math.floor(data.count)
      if (data.widths && typeof data.widths === 'object') {
        const migrated = { ...colWidths.value }
        for (const [key, value] of Object.entries(data.widths as Record<string, unknown>)) {
          if (typeof value === 'number' && value > 0) migrated[key] = Math.round(value)
        }
        colWidths.value = migrated
        saveColWidthPrefs()
      }
    } catch {
      // 坏数据当没钉过处理
    }
  }
  loadPinPrefs()

  function savePinPrefs () {
    try {
      localStorage.setItem(PIN_PREF_KEY, JSON.stringify({ count: pinCount.value }))
    } catch (error) {
      console.warn('[mine] 保存钉住设置失败:', error)
    }
  }

  /* ==================== 产品数据列（数据页关联字段，独立偏好） ==================== */

  /** 产品动态列的 key 前缀：避免与行上其它字段撞名（v-data-table 按 key 取单元格值） */
  const GOODS_KEY_PREFIX = 'goods.'
  /** 图片字段（该列渲染缩略图而非文本） */
  const GOODS_IMAGE_KEY = '图片链接'
  /** 图片列的完整列 key（模板插槽判断用） */
  const GOODS_IMAGE_COL_KEY = GOODS_KEY_PREFIX + GOODS_IMAGE_KEY
  /** 产品列偏好的 localStorage key（与基础列偏好分开，集合语义不同） */
  const GOODS_PREF_KEY = 'approval.mine.history.goods'

  /**
   * 产品列默认可见集：即改造前表格固定摆的那几列（SKU / 产品名称 / 主MODEL / 部门），
   * 默认视图与改造前一致；其余 60+ 字段默认关，想要就在列设置里勾。
   * 注意「平台」不在这里 —— 基础列已有「平台」（建单快照口径），默认不重复摆数据页那份。
   */
  const GOODS_DEFAULT_VISIBLE: ReadonlySet<string> = new Set(['SKU', '产品名称', '主MODEL', '部门'])

  const goodsPrefs = ref<Record<string, boolean>>(loadGoodsPrefs())

  function loadGoodsPrefs (): Record<string, boolean> {
    try {
      const raw = localStorage.getItem(GOODS_PREF_KEY)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  }

  /** 产品字段该列是否显示：偏好里存过用存过的，没存过回落默认集 */
  function isGoodsVisible (key: string): boolean {
    return goodsPrefs.value[key] ?? GOODS_DEFAULT_VISIBLE.has(key)
  }

  /**
   * 产品单元格文本：数字走千分位，其余字符串化；空值 '—'
   * （行没关联产品 / 该字段没值 —— goods 里只收非空值，取不到即空）。
   */
  function goodsTextOf (value: unknown): string {
    if (value === undefined || value === null || String(value).trim() === '') return '—'
    return typeof value === 'number' ? formatNumber(value) : String(value)
  }

  /** 基础列该列是否显示（无偏好时默认全显） */
  function isVisible (key: string): boolean {
    return columnPrefs.value[key] ?? true
  }

  /** 面板开关的统一分发：产品列查产品偏好，基础列查列偏好 */
  function isColumnShown (key: string): boolean {
    return key.startsWith(GOODS_KEY_PREFIX)
      ? isGoodsVisible(key.slice(GOODS_KEY_PREFIX.length))
      : isVisible(key)
  }

  /** 面板开关的统一分发：产品列写产品偏好，基础列写列偏好（固定列直接忽略） */
  function toggleVisible (key: string) {
    if (LOCKED_COLUMN_KEYS.has(key)) return
    if (key.startsWith(GOODS_KEY_PREFIX)) {
      const field = key.slice(GOODS_KEY_PREFIX.length)
      goodsPrefs.value = { ...goodsPrefs.value, [field]: !isGoodsVisible(field) }
      saveGoodsPrefs()
      return
    }
    columnPrefs.value = { ...columnPrefs.value, [key]: !isVisible(key) }
    saveColumnPrefs()
  }

  function saveGoodsPrefs () {
    try {
      localStorage.setItem(GOODS_PREF_KEY, JSON.stringify(goodsPrefs.value))
    } catch (error) {
      console.warn('[mine] 保存产品列设置失败:', error)
    }
  }

  /** 恢复全部默认（基础列全显 + 产品列回默认集） */
  function resetColumnSettings () {
    columnPrefs.value = {}
    goodsPrefs.value = {}
    saveColumnPrefs()
    saveGoodsPrefs()
  }

  const settingsOpen = ref(false)

  /**
   * 面板里的列列表：**基础列全集 + 产品字段全集**（从**全集**派生而不是从已过滤的表头派生
   * —— 上一版从 historyHeaders 派生，隐藏列会从面板消失导致无法再打开）。
   * 基础列保持面板清单序；产品字段按 PRODUCT_FIELDS 定义序缀在基础列之后（与表格一致）。
   */
  const settingsOrderedFields = computed(() => {
    const goodsFields = PRODUCT_FIELDS.map(f => ({ key: GOODS_KEY_PREFIX + f.key, title: f.title }))
    return [...allColumnFields, ...goodsFields]
  })

  /** 面板角标「显示 N / M」：固定列（单号 / 操作）恒显，也计入 */
  const visibleColumnCount = computed(() =>
    settingsOrderedFields.value.filter(f => isColumnShown(f.key)).length,
  )

  /**
   * 「所有审批单」的产品动态列：按 PRODUCT_FIELDS 清单（数据页同源）过滤出用户勾选的。
   * 列宽走 resolveColumnWidth（原始宽 160，用户拖拽优先，超出省略）。
   */
  const goodsHeaders = computed(() => PRODUCT_FIELDS
    .filter(f => isGoodsVisible(f.key))
    .map(f => {
      const key = GOODS_KEY_PREFIX + f.key
      return {
        title: f.title,
        key,
        sortable: false,
        nowrap: true,
        width: resolveColumnWidth(key),
      }
    }))

  /**
   * 表格板块的表头：由当前表的列**派生**（列顺序只写一处），比它多两列 ——
   *   · 「最后办理人」（插在「主MODEL」之后）；
   *   · 「审批结论」（插在「状态」之后）。
   * 最后叠用户偏好：关掉的列不渲染（固定列永不隐藏）。
   */
  const historyHeaders = computed(() => {
    // 「进度」讲的是"这一环压在我手上多久" —— 已办结的单没有这一说，先剔掉再补历史表自己的两列
    const list = headers.value.filter(h => h.key !== 'process').map(h => ({ ...h }))
    // 产品数据动态列（数据页关联的字段全集，勾选了哪些就出哪些），插在单号之后
    const atOrder = list.findIndex(h => h.key === 'order_no')
    const withGoods = atOrder === -1
      ? [...goodsHeaders.value, ...list]
      : [...list.slice(0, atOrder + 1), ...goodsHeaders.value, ...list.slice(atOrder + 1)]
    // 「最后办理人」插在「状态」之前（= 产品列之后）；旧锚点「主MODEL」已在产品列里（goods.前缀），不再可用
    const atStatus = withGoods.findIndex(h => h.key === 'status')
    const withApprover = atStatus === -1
      ? [...withGoods, { title: '最后办理人', key: 'approver' }]
      : [...withGoods.slice(0, atStatus), { title: '最后办理人', key: 'approver' }, ...withGoods.slice(atStatus)]
    // 「审批结论」插在「状态」之后
    const atStatusAfter = withApprover.findIndex(h => h.key === 'status')
    const derived = atStatusAfter === -1
      ? [...withApprover, { title: '审批结论', key: 'conclusion' }]
      : [
        ...withApprover.slice(0, atStatusAfter + 1),
        { title: '审批结论', key: 'conclusion' },
        ...withApprover.slice(atStatusAfter + 1),
      ]
    // 用户列设置：产品动态列直接放行（goodsHeaders 内部已按产品偏好过滤），
    // 关掉的基础列不进表头（单号 / 操作固定列永远保留）。
    // 全列出静态宽（resolveColumnWidth：原始宽 160、拖拽可调）——
    // 超宽内容靠 td 的单行省略消化，列宽也因此可参与 Vuetify 的 fixed 偏移累加。
    const shown = derived.filter(h =>
      String(h.key).startsWith(GOODS_KEY_PREFIX)
      || LOCKED_COLUMN_KEYS.has(String(h.key))
      || isVisible(String(h.key)),
    ).map(h => ({ ...h, width: resolveColumnWidth(String(h.key)) }))
    /*
     * 操作列钉右缘：Vuetify 原生 `fixed: 'end'`（sticky right，偏移按静态列宽累加 ——
     * 本表所有列都有静态宽，满足多枚 fixed 列的要求）。横向滚动时「审批 / 查看 / 删除」
     * 永远可见；首枚 fixed-end 列自带 --first-fixed-end 左缘分界线。
     */
    const withEndPin = shown.map(h => (String(h.key) === 'actions' ? { ...h, fixed: 'end' as const } : h))
    /*
     * 表头钉住：前 pinCount 列标 `fixed: 'start'`（Vuetify 原生 sticky，
     * fixedOffset 按静态宽度累加）。列宽统一由 resolveColumnWidth 出，
     * 这里只需贴 fixed 标记即可，不再需要钉住瞬间量宽。
     */
    if (pinCount.value <= 0) {
      return withEndPin
    }
    const limit = Math.min(pinCount.value, withEndPin.length - 1) // 操作列（最后一列）不参与钉住
    if (limit <= 0) {
      return withEndPin
    }
    return withEndPin.map((h, i) => {
      if (i >= limit) return h
      return { ...h, fixed: 'start' as const }
    })
  })

  /** 该列能不能钉：产品/基础列都行，但最后一列（操作）永远不钉 —— 钉住右缘应该贴着可滚区 */
  function canPin (key: string): boolean {
    return !LOCKED_COLUMN_KEYS.has(key)
  }

  /** 该列当前是否被钉住（按它在当前表头里的下标 < pinCount 判定，列隐藏后序号自动收紧） */
  function isPinned (key: string): boolean {
    const idx = historyHeaders.value.findIndex(h => String(h.key) === key)
    if (idx === -1) return false
    const limit = Math.min(pinCount.value, historyHeaders.value.length - 1)
    return idx < limit
  }

  /**
   * 点表头钉子：钉到该列（含左侧全部列）或解除。
   * 列宽全由 resolveColumnWidth 统一出（fixed 偏移累加要求静态宽已满足），
   * 钉住只改 pinCount，不再涉及量宽。
   */
  function togglePin (key: string) {
    const idx = historyHeaders.value.findIndex(h => String(h.key) === key)
    if (idx === -1) return
    const limit = Math.min(pinCount.value, historyHeaders.value.length - 1)
    // 已钉（点的是已钉列的钉子）就整体解除，否则钉到该列 —— 前缀语义只有一档
    pinCount.value = idx < limit ? 0 : idx + 1
    savePinPrefs()
  }

  /**
   * 卡片模式下自动选中第一张 —— 进页面（或切 tab）时右栏就有内容，不用先点一下。
   *
   * 数据刷新后也走这里：选中行还在就换成**新的行对象**（否则右栏读的仍是旧快照），
   * 不在了（被筛掉 / 被删）才退回第一张。
   */
  watch(activeRows, list => {
    if (tab.value === 'history') {
      return
    }
    const current = selectedNode.value
    const next = current ? list.find(r => r.id === current.id) : undefined
    if (next) {
      if (next !== current) {
        selectedNode.value = next
      }
      return
    }
    selectedNode.value = list[0] ?? null
  }, { immediate: true })

  /** 切 tab：所有审批单默认不选中（保持全宽表格）；其它四档选中第一张 */
  watch(tab, value => {
    if (value === 'history') {
      selectedNode.value = null
      return
    }
    selectedNode.value = activeRows.value[0] ?? null
  })

  /* ==================== 提交 / 抄送转办 / 删除 ==================== */

  /**
   * 提交 / 抄送后的回填。
   *
   * 两件事都要做：
   *   ① 已加载的每一档里，把这条单换成新快照（右栏时间线读的是它）；
   *   ② **重取当前档**：办完之后它的归属可能变了（待办 → 已审批），
   *      只改本地数组的话，它会赖在「待办」里直到手动刷新，左栏角标也是旧的。
   */
  function onOrderUpdated (updated: ApprovalOrder) {
    for (const key of TAB_KEYS) {
      const i = tabOrders[key].findIndex(o => o.id === updated.id)
      if (i !== -1) {
        tabOrders[key][i] = { ...tabOrders[key][i], ...updated }
      }
    }
    void loadTab(tab.value, true)
  }

  const { submitNode } = useNodeSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: onOrderUpdated,
    onDataUpdateConfirm: info => duConfirm.value?.ask(info) ?? Promise.resolve(true),
  })

  /**
   * 抄送 / 转办：落库逻辑在 composables/useApprovalSelect.ts（与审批页同一份）。
   * 回填口径与提交一致 —— 必须更新**列表里那条**，右栏的时间线才会跟着变。
   */
  const { handleSelect } = useApprovalSelect({
    order: selectedOrder,
    chain: computed(() => (selectedOrder.value ? runtimeOf(selectedOrder.value).chain : [])),
    stepIds: computed(() => (selectedOrder.value ? runtimeOf(selectedOrder.value).stepIds : [])),
    currentStep: computed(() => (selectedOrder.value ? runtimeOf(selectedOrder.value).currentStep : -1)),
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: onOrderUpdated,
  })

  function onDrawerSubmit (payload: NodeSubmitPayload) {
    void submitNode(payload)
  }

  /*
   * 独立审批的提交：与主链分开走 useIndependentSubmit（不推进流程、不改主单 status）。
   * onOrderUpdated 与主链同一份回写（更新列表里那条，右栏时间线才会跟着变）。
   */
  const { submitIndependent } = useIndependentSubmit({
    order: selectedOrder,
    onMessage: (text, color) => appStore.notify(text, color),
    onUpdated: onOrderUpdated,
  })

  function onDrawerIndependentSubmit (payload: IndependentSubmitPayload) {
    void submitIndependent(payload)
  }

  async function onOrderDeleted (summary: DeleteOrderSummary) {
    if (selectedNode.value?.id === summary.id) {
      selectedNode.value = null
    }
    await getDatas()
    // deleted = false 表示它之前就已经不在了（服务端按幂等处理）——提示如实说
    appStore.notify(summary.deleted ? '审批单已删除' : '该审批单已经不在了，列表已刷新', summary.deleted ? 'success' : 'warning')
  }

  /** 删除失败（多为权限或网络）：把服务端给的原因原样弹出来 */
  function onDeleteFailed (message: string) {
    appStore.notify(message, 'error')
  }

  /** 刷新当前档（右上角的刷新按钮；各档缓存在切 tab 时自然复用） */
  async function getDatas () {
    await loadTab(tab.value, true)
  }

  /*
   * 登录态到位后再补一次：首屏挂载时 userStore 可能还没 init 完（isLoggedIn 为 false），
   * loadTab 会直接跳过 —— 不兜这一下，页面就停在"空列表"上，除非手动点刷新。
   */
  watch(() => userStore.isLoggedIn, ok => {
    if (ok && !tabLoaded[tab.value]) {
      void loadTab(tab.value)
    }
  })

  onMounted(() => {
    // 进页面只取「待办」，其余四档等切过去再取
    void loadTab(tab.value)
    // 进度列的「超时阈值」来自提醒设置：拉一次（失败回落默认规则，不影响列表）
    void loadProgressRules()
    // 责任划分规则（「责任划分」列的句子）：全局缓存拉一次，与首页/审批页同源
    void respStore.ensure()
    // 卡片头像：拉一次通讯录缓存（幂等；失败只告警，头像退回首字，不影响列表）
    void avatarDir.ensure()
  })
</script>

<style lang="scss" scoped>
/* 内容行：吃掉页头剩下的高度，三栏在里面各自滚（整页高度锁死、页面本身不滚） */
.mine-body {
  flex: 1 1 auto;
  min-height: 0;
}

/*
 * 三块面板共用 ig 卡片表面（indigo-grid 设计系统）：表面色 / 描边 / 圆角 / 投影全走 --ig-* 令牌，
 * 暗色主题自动适配。scoped 的属性选择器会抬一级特异性，稳压 v-sheet 自带的主题底色。
 */
.mine-rail,
.mine-table-col,
.mine-detail {
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
}

.mine-rail {
  flex: 0 0 300px;
  min-width: 0;
  overflow-y: auto;
}

.mine-main {
  flex: 1 1 auto;
  min-width: 0;
}

/* 卡片模式：中栏定宽，右栏吃掉剩下空间 */
.mine-card-col {
  flex: 0 0 380px;
  min-width: 0;
}

/* 表格模式（所有审批单）：表格吃掉剩下空间；右栏出现时单独定宽，不去挤表格的可读宽度 */
.mine-table-col {
  flex: 1 1 auto;
  min-width: 0;
}

/*
 * 卡片模式（待办 / 已审批 / 抄送 / 我发起的）的右栏：吃掉中栏之外剩下的全部宽度。
 *
 * min-width 较宽（480px）：时间线一行里要并排放姓名 + 结论 + 意见 + 时间，
 * 再窄就会折成两三行（见 ApprovalDetailView 的 .detail-body）。它只是**下限**，
 * 窗口宽时右栏还会继续变宽，不会停在这里。
 */
.mine-detail {
  flex: 1 1 0;
  min-width: 480px;
  /* 圆角裁切 + 内容滚动交给内部（见 ApprovalDetailView 的 .detail-body） */
  overflow: hidden;
}

/*
 * 表格板块点开的详情：表格与右栏要分宽度，所以这里给一档**固定基准**（不是吃剩余空间）。
 *
 * 数值的取法：clamp 的下限 520px 是"不折行"的底线，上限 760px 是"再宽时间线也不会更好读"；
 * 中间按 42% 随窗口平滑过渡 —— 宽屏（≥1810）拿到 760px，窄屏（≤1240）保底 520px，
 * 既让详情看得清，也不会把左边的表格压得只剩几列。
 */
.mine-detail--fixed {
  flex: 0 0 clamp(520px, 42%, 760px);
}

/* 窄一点的窗口（笔记本外接小屏）把中间那一栏收一点，别把右栏挤没 */
@media (max-width: 1500px) {
  .mine-card-col {
    flex-basis: 340px;
  }
}

.mine-tab {
  min-height: 34px;
}

/*
 * HandleDock（mode="dialog"）的宿主条：办理弹窗由操作列「审批」按钮直接受控打开，
 * 宿主条上的「办理」按钮 / 抄送转办 / 驳回对这个入口是多余的 —— 整条隐藏，只留弹窗本体。
 * display:none 不影响 v-dialog 挂载与传送门显示（弹窗内容挂在 overlay 容器，不在宿主条内）。
 */
.mine-dock-host {
  display: none;
}

.rail-count {
  font-size: 11px;
  color: var(--ig-text-faint);
}

/*
 * 卡片列表：吃掉「中栏高度 − 页头」剩下的部分自己滚。
 * flex 必须写在 CSS 里 —— 模板上的 flex-1-1-auto 不是有效的 UnoCSS 类名（只认 flex-1 / flex-auto），
 * 之前等于没设，列表不滚，超出部分直接被外层的 overflow-hidden 裁掉。
 */
.order-list {
  flex: 1 1 auto;
  min-height: 0;
}

/*
 * 圆角交给全局 v-card 覆盖族（indigo-grid.scss §10 的 --ig-radius）；内边距统一放在卡片上，
 * 标题 / 正文 / 页脚三块都清零（v-card-title 默认 .5rem 1rem、v-card-text 默认 1rem），
 * 这样三段的左右边界一定对齐 —— 靠工具类覆盖会跟 UnoCSS 的优先级打架。
 */
.order-card {
  /*
   * ig 卡片表面（indigo-grid 设计系统）：常驻 1px ig 描边 + ig 表面色，
   * hover 时只换描边颜色，卡片不会因为"凭空多出一条边框"而抖动；
   * 底色压住 v-card（variant="flat"）的主题色，与三块面板保持同一表面。
   */
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.order-card+.order-card {
  margin-top: 8px;
}

/*
 * hover 的品牌色边缘：1px 描边 + 一圈同色外发光。
 * 只改 border-color 在浅底上太细，看不出"边缘蓝"；外发光把轮廓加粗到 2px 的观感，
 * 又不会像真加粗边框那样挤压内容。颜色取 ig 主色令牌，深色模式下自动跟着变。
 */
.order-card:hover {
  border-color: color-mix(in srgb, var(--ig-primary) 5%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ig-primary) 50%, transparent), 0 2px 10px var(--ig-primary-soft);
}

/*
 * 选中态：左侧一条 ig 主色 + 同色描边，与右栏"正在看哪一张"对上。
 * 同时写上 :hover 版本 —— 否则选中卡片被 hover 时的规则覆盖，蓝边会闪回默认色。
 */
.order-card--active,
.order-card--active:hover {
  border-color: color-mix(in srgb, var(--ig-primary) 80%, transparent);
  box-shadow: inset 3px 0 0 var(--ig-primary), 0 0 0 1px color-mix(in srgb, var(--ig-primary) 80%, transparent);
}

/*
 * v-card-title 默认是 white-space: nowrap + text-overflow: ellipsis（只能单行，且会被裁掉），
 * 而这里要「标题最多两行、右侧状态始终正常显示」，三条缺一不可：
 *   ① 容器复位 white-space / overflow —— 否则 nowrap 被标题继承，永远只有一行；
 *   ② 标题 flex: 1 + min-width: 0 —— flex 子项默认 min-width:auto，不归零就压不窄，line-clamp 不生效；
 *   ③ 状态 flex: 0 0 auto —— 不参与压缩，标题换行时仍贴住右上角。
 */
.order-card__head {
  /* 复位 v-card-title 自带的标题字号 / 行高 / 内边距：这里只当布局容器用 */
  font-size: inherit;
  font-weight: inherit;
  line-height: inherit;
  letter-spacing: inherit;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}

/* v-card-text 默认 padding: 1rem —— 清掉，卡片自己的内边距已经够了 */
.order-card__body {
  /* 默认 0.875rem 字号会被下面各行的 app 字号类（text-app-body 等）覆盖，这里只保证不额外缩进 */
  font-size: inherit;
  padding-bottom: 0;
}

.order-card__title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.35;
  /* 两行以内：标题过长时截断，卡片高度才整齐 */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  /* 长型号 / 无空格英文也能断行，否则截不出第二行 */
  overflow-wrap: anywhere;
}

.order-card__status {
  flex: 0 0 auto;
  /* 标题两行时状态仍与第一行对齐 */
  margin-top: 1px;
}

.ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-hint {
  height: 100%;
  min-height: 180px;
}

/* 日历区间选择器吃掉整行，排序按钮固定宽 */
.date-filter {
  flex: 1 1 auto;
  min-width: 0;
}

.sort-btn {
  flex: 0 0 auto;
}

.mine-table {
  flex: 1 1 auto;
  min-height: 0;
}

/* —— 产品数据动态列单元格：单行省略，悬浮 title 看全值（与单据判定页 .sj-goods-cell 同款） —— */
.goods-cell {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

/*
 * 列宽体系：各列静态宽（默认 ≤160、把手拖拽可调）+ 单行省略。
 * table-layout:fixed 让 th 的 width 变成硬约束（拖拽跟手、列宽互不挤压）；
 * td 直接做省略容器（white-space 会继承给内部 span），超宽内容一律省略号，
 * 悬浮 title 看全值（产品 / 责任划分 / 审批结论等插槽已带 title）。
 */
.mine-table :deep(table) {
  table-layout: fixed;
}

.mine-table :deep(thead th),
.mine-table :deep(tbody td) {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/*
 * 操作列（fixed:'end' 钉右缘）**豁免单行省略**：其它列超宽还能靠横向滚动看全值，
 * 钉在右缘的列没有滚动可借 —— 「审批 / 查看 / 删除」被 ellipsis 裁掉就真的摸不到了。
 * 只放开裁切、不放开折行：三个按钮恒在一行（列宽不够时靠 overflow:visible 溢出显示，不换行）。
 */
.mine-table :deep(thead th.v-data-table-column--fixed-end),
.mine-table :deep(tbody td.v-data-table-column--fixed-end) {
  overflow: visible;
}

/*
 * 列宽拖拽把手：贴每枚 th 右缘的 8px 热区（视觉是一条细竖线），
 * hover 表头浮现、拖拽中常亮。th 是 position:sticky（自带包含块），
 * 把手 absolute 定位即可；模板已 @click.stop / @pointerdown.stop，不会触发排序。
 */
.mine-table :deep(.mine-th__resize) {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  width: 8px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: col-resize;
  opacity: 0;
  transition: opacity 0.15s, background-color 0.15s;
}

.mine-table :deep(thead th:hover .mine-th__resize) {
  opacity: 1;
  background: rgba(var(--v-theme-primary), 0.28);
}

.mine-table :deep(.mine-th__resize--active) {
  opacity: 1;
  background: rgb(var(--v-theme-primary));
}

/* ==================== 表头钉住 ==================== */
/*
 * 覆盖了 header.xxx 内容插槽后，th 内部的内容排版自己负责：
 * 标题吃剩余宽度（超长省略），排序图标 / 钉子靠右不挤标题。
 */
.mine-table :deep(thead th .mine-th) {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.mine-table :deep(.mine-th__title) {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/*
 * 钉子按钮：默认透明不可见，hover 表头（或已钉住）才浮现 ——
 * 与排序图标的 hover 显隐同一套节奏，不打扰平时扫读。
 */
.mine-table :deep(.mine-th__pin) {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, background-color 0.15s, color 0.15s;
}

.mine-table :deep(thead th:hover .mine-th__pin),
.mine-table :deep(.mine-th--pinned .mine-th__pin) {
  opacity: 1;
}

.mine-table :deep(.mine-th__pin:hover) {
  background: rgba(var(--v-border-color), var(--v-hover-opacity));
  color: rgb(var(--v-theme-primary));
}

/* 已钉列的钉子常亮高亮，让「哪些列被钉住」一眼可辨 */
.mine-table :deep(.mine-th--pinned .mine-th__pin) {
  color: rgb(var(--v-theme-primary));
}

/*
 * 钉住列与可滚区的分界线：Vuetify 会给最后一枚 fixed 列挂
 * .v-data-table-column--last-fixed（自带 border-right），这里只把它加深一点，
 * 让「钉住到哪里」在密集表头里也看得清。
 */
/*
 * 钉住列与可滚区的分界：阴影投影形式（无边框颜色）——
 * Vuetify 给最后一枚 fixed 列挂 .v-data-table-column--last-fixed（自带 border-right），
 * 这里把它的边框去掉，改用右缘外投阴影表达「钉住到哪里」：
 * 单层浅影贴边 + 一层柔和扩散，明亮/暗黑主题都成立（用 on-surface 而非固定色）。
 */
.mine-table :deep(thead th.v-data-table-column--last-fixed),
.mine-table :deep(tbody td.v-data-table-column--last-fixed) {
  border-right: 1px#F6F6F6 solid;
  // box-shadow:
  //   6px 0 6px -4px rgba(var(--v-theme-on-surface), 0.12),
  //   12px 0 16px -6px rgba(var(--v-theme-on-surface), 0.08);
}

.mine-table :deep(.v-data-table-footer) {
  padding-block: 2px;
}
.a-list{
  border-radius: 10px;
}
</style>
