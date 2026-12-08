<template>
  <!-- ig 网格背景容器（indigo-grid.scss 的 .ig-page）：网格只铺内容区，不穿透左侧导航 -->
  <div class="ig-page d-flex flex-column h-[calc(100vh-32px)]">
    <!-- 设计系统页头（紧凑档）：渐变短线 + 眉标胶囊 + 主标题；右侧 = 计数元信息 + 三档筛选胶囊页签 -->
    <header class="ig-header ig-header--dense">
      <div class="ig-header-main">
        <div class="ig-hero-line" />

        <div class="d-flex gap-3 align-center">
          <h1 class="ig-title ig-title--sm">责任<span class="ig-hl">审批</span></h1>
          <span class="ig-eyebrow"><span class="ig-pulse" />独立审批</span>
        </div>
      </div>

      <div class="d-flex align-center flex-wrap ga-3">
        <!-- 元信息：侧边栏同源的待办数（强调药丸）+ 当前列表条数；刷新就近放（loading 自动换 spinner） -->
        <div class="ig-meta-row">
          <span class="ig-pill">待办 {{ pending.sjCount }}</span>
          <span class="ig-tag">共 {{ filteredRows.length }} 条</span>

          <!-- loading 态自动换 spinner：点了有反应（icon-btn 没有 loading 能力） -->
          <v-btn
            icon="mdi-refresh"
            :loading="loading"
            size="x-small"
            title="刷新列表"
            variant="text"
            @click="load"
          />
        </div>

        <!-- 状态筛选（原 v-tabs 升级为设计系统胶囊页签）：待我办理（默认）/ 已审批 / 全部 -->
        <nav class="ig-seg" role="tablist">
          <button
            v-for="f in filterTabs"
            :key="f.value"
            :aria-selected="filter === f.value"
            class="ig-seg-btn"
            :class="{ 'ig-seg-btn--on': filter === f.value }"
            role="tab"
            type="button"
            @click="filter = f.value"
          >
            {{ f.label }}
          </button>
        </nav>
      </div>
    </header>

    <!--
     * 责任划分摊责面板（表格前面）：角色设置页维护的那份《呆滞库存管理制度 · 责任归属与标准》
     * （数据同弹窗开头那块与表格列，共用全局缓存 store；读失败静默不显示）。
     * 默认收起只留一行摘要，展开看全部规则的各部门摊责比率（按类别分节，比率降序）。
    -->
    <div class="sj-resp px-4 pt-3 mb-2">
      <v-sheet class="sj-panel pa-4">
        <button
          class="sj-resp-head"
          type="button"
          @click="respOpen = !respOpen"
        >
          <v-icon color="primary" size="16">mdi-chart-donut</v-icon>

          <span class="text-[13px] font-bold">责任划分 · 呆滞库存摊责比率</span>

          <span class="text-[12px] text-medium-emphasis">
            {{ respRows.length }} 条规则 · 数据来源：角色设置 → 责任划分
          </span>

          <v-spacer />

          <span class="text-[11px] text-medium-emphasis">{{ respOpen ? '收起' : '展开' }}</span>
          <v-icon size="16">{{ respOpen ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
        </button>

        <v-expand-transition>
          <div v-if="respOpen" class="pt-3">
            <!-- 没拉到规则时给一句话（读失败 / 库里没数据），别让展开后一片空白 -->
            <div v-if="respRows.length === 0" class="text-[12px] text-medium-emphasis">
              暂无责任划分规则；请在「角色设置 → 责任划分」里维护
            </div>

            <div v-for="(cat, ci) in respGrouped" :key="cat.category" :class="{ 'mt-4': ci > 0 }">
              <div class="d-flex align-center ga-2 mb-2">
                <v-chip color="info" label size="x-small" variant="tonal">{{ cat.category || '未分类' }}</v-chip>
                <v-divider />
              </div>

              <div v-for="r in cat.rows" :key="`${r.reason}-${r.idx}`" class="sj-resp-row d-flex align-center ga-2 py-1">
                <div class="sj-resp-reason text-[12px]">{{ r.reason }}</div>

                <div class="d-flex flex-wrap ga-1">
                  <v-chip
                    v-for="[dept, ratio] in r.entries"
                    :key="dept"
                    color="primary"
                    label
                    size="x-small"
                    variant="tonal"
                  >
                    {{ dept }} {{ formatRatio(ratio) }}
                  </v-chip>
                </div>
                <!-- 「按归属部门各担 100%」（合计 > 100%）给个标记：读表时一眼分清两种口径 -->
                <v-chip
                  v-if="r.multi"
                  color="warning"
                  label
                  size="x-small"
                  variant="tonal"
                >各担 100%</v-chip>
              </div>
            </div>
          </div>
        </v-expand-transition>
      </v-sheet>
    </div>

    <!-- 表格面板：ig 卡片表面（表面色/描边/圆角/投影走 --ig-* 令牌，暗色自适应） -->
    <div class="sj-body px-4 pb-3">
      <v-sheet class="sj-panel p-4">

        <!--
       * 行展开（折叠）：v-model:expanded + item-key，展开按钮由 data-table-expand 列自动渲染；
       * 展开行内容见 #expanded-row 插槽（主审批单关联的产品数据，默认全部展开）。
       * striped 移除 → 斑马纹改由 row-props 按 index 加 class（见 rowStripeProps）：
       * striped 是 CSS nth-child 实现，展开行插在数据行之间会平移奇偶、全表条纹错乱。
      -->
        <v-data-table
          v-model:expanded="expanded"
          v-model:page="page"
          border
          class="sj-table text-[12px]"
          density="compact"
          fixed-footer
          fixed-header
          :headers="headers"
          hover
          item-key="key"
          :items="filteredRows"
          :items-per-page="perPage"
          :loading="loading"
          :page-count="pageCount"
          :row-props="rowStripeProps"
        >
          <!-- 单号列：可点击跳到主审批单办理页（approvalPage 按 ?order_no 深链）+ 建单时间 -->
          <template #item.orderNo="{ item }">
            <div
              class="sj-order-link font-bold"
              role="button"
              tabindex="0"
              @click="goOrder(item)"
              @keydown.enter="goOrder(item)"
            >
              {{ item.orderNo }}
            </div>

            <div class="text-[11px] text-medium-emphasis">{{ item.createdText }}</div>
          </template>

          <!-- 独立审批列：卡片名；子流程模式附当前环名 -->
          <template #item.title="{ item }">
            <div>{{ item.title }}</div>
            <div v-if="item.stepLabel" class="text-[11px] text-medium-emphasis">{{ item.stepLabel }}</div>
          </template>

          <!--
         * 审批结论列：只摆**最后一环**的结论摘要（环名 + 逐人紧凑一行，不含意见），
         * 完整历史（全部环节 + 意见）点一下弹详情看 —— 行高稳定，不被多环结论撑爆。
        -->
          <template #item.history="{ item }">
            <div
              v-if="item.history.length > 0"
              class="sj-conclusion"
              role="button"
              tabindex="0"
              @click="openHistory(item)"
              @keydown.enter="openHistory(item)"
              @keydown.space.prevent="openHistory(item)"
            >
              <!-- v-tooltip 替代原生 title：与全站气泡样式/延迟统一 -->
              <v-tooltip activator="parent" location="bottom">点击查看全部结论</v-tooltip>

              <div class="text-[11px] font-weight-medium text-medium-emphasis mb-0.5">{{ item.lastGroup.step }}</div>

              <div class="sj-conclusion-main">
                <template v-for="(e, i) in item.lastGroup.entries" :key="`${e.name}-${i}`">
                  <span v-if="i > 0" class="text-medium-emphasis">、</span>

                  <span class="d-inline-flex align-center ga-1">
                    <span class="result-dot" :style="{ background: `rgb(var(--v-theme-${approvalResultColor(e.result)}))` }" />
                    <span>{{ e.name }} <span class="font-weight-medium">{{ e.label }}</span></span>
                  </span>
                </template>
              </div>

              <div class="sj-conclusion-hint text-[11px]">
                <v-icon size="12">mdi-eye-outline</v-icon>
                <span>全部结论</span>
              </div>
            </div>

            <span v-else class="text-[11px] text-medium-emphasis">{{ item.prevEmptyText }}</span>
          </template>

          <!-- 责任划分列：本单最新原因决策对应的摊责句子（悬浮看全句；没配规则/没选原因 → '—'） -->
          <template #item.respText="{ item }">
            <span v-if="item.respText" :title="item.respText">{{ item.respText }}</span>
            <span v-else class="text-medium-emphasis">—</span>
          </template>

          <template #item.progress="{ item }">
            <div class="d-flex flex-column align-center ga-1">
              <!-- 4px 细进度条：会签进度扫一眼见深浅（model-value 0~100） -->
              <v-progress-linear
                color="primary"
                :height="4"
                :model-value="item.progressRatio"
                rounded
                style="width: 56px"
              />

              <span class="text-[11px] text-medium-emphasis">已提交 {{ item.progress }}</span>
            </div>
          </template>

          <!-- 状态：chip（管理员看所有环时同样成立）+ 我提交过的结论小字 -->
          <template #item.statusChip="{ item }">
            <v-chip :color="item.statusColor" label size="x-small">
              {{ item.statusText }}
            </v-chip>

            <div v-if="item.myResultText" class="text-[11px] text-medium-emphasis mt-1">{{ item.myResultText }}</div>
          </template>

          <template #item.action="{ item }">
            <!-- 主行动 tonal + 图标：这页的核心动作就是办理，text 变体在表格里太弱、扫读易漏 -->
            <v-btn
              v-if="item.canHandle"
              color="primary"
              size="small"
              variant="tonal"
              @click="openDialog(item)"
            >
              <v-icon class="mr-1" size="14">mdi-pencil-outline</v-icon>
              <span class="text-[11px]">填写结论</span>
            </v-btn>

            <!-- 超管代批：不是成员（或已提交过）但环里还有人没交，可以代他们提交整环结论 -->
            <!-- warning 与「待我办理」状态色同源（statusColor），替代孤立的 orange -->
            <v-btn
              v-else-if="item.canOverride"
              color="warning"
              size="small"
              variant="tonal"
              @click="openDialog(item)"
            >
              <!-- 代批不是「替人填表」：悬停说清语义（替谁、怎么留痕），防误点 -->
              <v-tooltip activator="parent" location="bottom">代未提交成员提交整环结论（意见留痕标注代批人）</v-tooltip>
              <span class="text-[11px]">代批</span>
            </v-btn>

            <span v-else class="text-[11px] text-medium-emphasis">—</span>
          </template>

          <!--
         * 展开行：主审批单关联的产品数据（order.expand.relation —— getApprovalOrder 带 expand:'relation'）。
         * 复用审批抽屉同款 GoodsInfo（同一份字段设置/高亮偏好），layout="multi" 每字段一行纵排
         * （展开单元格窄，横排几十列要来回横向滚）；没关联到产品时走它的空态文案。
        -->
          <template #expanded-row="{ columns, item }">
            <tr class="sj-expand-row">
              <td :colspan="columns.length">
                <GoodsInfo class="sj-expand-goods" layout="multi" :product="item.product" />
              </td>
            </tr>
          </template>

          <!-- 空状态：加载失败（可重试）与「确实没有任务」分开摆，别把故障伪装成无事可做 -->
          <template #no-data>
            <div v-if="loadError" class="d-flex flex-column align-center py-8 text-medium-emphasis">
              <v-icon class="mb-2" size="36">mdi-alert-circle-outline</v-icon>
              <div class="text-[13px] mb-2">加载失败，请检查网络后重试</div>
              <v-btn color="primary" size="small" variant="tonal" @click="load">重试</v-btn>
            </div>

            <div v-else class="d-flex flex-column align-center py-8 text-medium-emphasis">
              <v-icon class="mb-2" size="36">mdi-check-all</v-icon>
              <div class="text-[13px]">当前筛选下没有独立审批任务</div>
            </div>
          </template>

          <!-- 页脚只留一条紧凑分页（与 mine 表格同款） -->
          <template #bottom>
            <div class="d-flex justify-center">
              <v-pagination v-model="page" :length="pageCount" size="small" :total-visible="7" />
            </div>
          </template>
        </v-data-table>
      </v-sheet>
    </div>

    <!-- 办理弹窗 / 结论详情弹窗：挂在 ig-page 根下，不参与表格滚动区的 flex 高度分配 -->
    <v-dialog v-model="dialog" max-width="440" :persistent="submitting">
      <!-- scrollable：与详情弹窗同款骨架 —— 责任划分 + 历史 + 表单叠起来，小屏会顶出视口 -->
      <v-card v-if="activeRow" scrollable>
        <v-card-title class="d-flex align-center ga-2 text-[15px] py-3">
          <v-icon color="primary" size="18">mdi-check-decagram</v-icon>
          <span>办理</span>

          <v-chip color="primary" label size="x-small" variant="tonal">
            {{ activeRow.stepLabel || activeRow.title }}
          </v-chip>

          <!-- 单号推到右侧，点击直达主审批单办理页（多单并行时对回表格行/查全链路都靠它） -->
          <v-chip
            class="ml-auto"
            color="primary"
            label
            link
            size="x-small"
            variant="tonal"
            @click="goOrder(activeRow)"
          >
            {{ activeRow.orderNo }}
          </v-chip>
        </v-card-title>

        <v-divider />

        <v-card-text class="px-4 py-3 text-[13px]">
          <!-- 责任划分：本单原因对应的各部门承担比率（开始审批即显示在开头；查不到规则/还没选原因时整块隐藏） -->
          <div v-if="activeResp" class="resp-block mb-3">
            <div class="text-[12px] text-medium-emphasis mb-1">责任划分（{{ activeResp.reason }}）</div>

            <div class="d-flex flex-wrap ga-1">
              <v-chip
                v-for="[dept, ratio] in sortedRespEntries"
                :key="dept"
                color="primary"
                label
                size="x-small"
                variant="tonal"
              >
                {{ dept }} {{ formatRatio(ratio) }}
              </v-chip>
            </div>
          </div>
          <!-- 已提交结论：引用块，渲染全部环节（版式收编在 ApprovalHistoryList）；无结论时给占位说明 -->
          <div v-if="activeRow.history.length > 0" class="prev-block mb-3">
            <div class="text-[12px] text-medium-emphasis mb-1">已提交的审批结论</div>

            <SjHistoryList :history="activeRow.history" />
          </div>

          <div v-else class="text-[12px] text-medium-emphasis mb-3">{{ activeRow.prevEmptyText }}</div>

          <div class="d-flex align-start ga-3 my-2">
            <div class="field-label mt-1">审批结论</div>

            <v-radio-group
              v-model="form.result"
              class="flex-1-1 text-[14px]"
              density="compact"
              hide-details
              inline
            >
              <v-radio
                v-for="opt in activeRow.options"
                :key="opt"
                class="text-[14px]"
                :color="approvalResultColor(opt)"
                :label="approvalResultLabel(opt)"
                :value="opt"
              >
                <template #label="{ label }">
                  <span class="text-[13px] pr-2">{{ label }}</span>
                </template>
              </v-radio>
            </v-radio-group>
          </div>

          <div class="d-flex align-start ga-3 mt-1">
            <div class="field-label mt-3">办理意见</div>

            <v-textarea
              v-model="form.opinion"
              auto-grow
              class="flex-1-1 sj-opinion-area"
              density="compact"
              hide-details
              placeholder="选填"
              rows="2"
              variant="outlined"
            />
          </div>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn :disabled="submitting" size="small" variant="text" @click="dialog = false">取消</v-btn>

          <v-btn
            color="primary"
            :disabled="!form.result"
            :loading="submitting"
            size="small"
            variant="flat"
            @click="submit"
          >
            提交
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!--
     * 结论详情弹窗：表格「审批结论」列点开的只读视图 ——
     * 完整摆出该环全部环节的已提交结论（环名分组 + 结论色点 + 意见），
     * 与办理弹窗的「已提交的审批结论」块同一版式；多环时最新一环带（最新）标记。
    -->
    <v-dialog v-model="historyDialog" max-width="440">
      <!-- scrollable：多环 + 长意见时内容区自己滚（标题条与关闭按钮固定），卡片不会被撑出视口 -->
      <v-card v-if="historyRow" scrollable>
        <v-card-title class="d-flex align-center ga-2 text-[15px] py-3">
          <v-icon color="primary" size="18">mdi-check-decagram</v-icon>
          <span>审批结论详情</span>

          <!-- 点击直达主审批单办理页：独立审批只摆上一环结论，全链路去主单看 -->
          <v-chip
            color="primary"
            label
            link
            size="x-small"
            variant="tonal"
            @click="goOrder(historyRow)"
          >
            {{ historyRow.orderNo }}
          </v-chip>

          <!-- 只读弹窗：右上角关闭（惯例位置），底部不再摆关闭按钮 -->
          <v-spacer />

          <v-icon-btn size="x-small" title="关闭" @click="historyDialog = false">
            <v-icon size="16">mdi-close</v-icon>
          </v-icon-btn>
        </v-card-title>

        <v-divider />

        <v-card-text class="px-4 py-3 text-[13px]">
          <div class="text-[12px] text-medium-emphasis mb-2">
            {{ historyRow.title }}<template v-if="historyRow.stepLabel"> · {{ historyRow.stepLabel }}</template>
          </div>

          <!-- 完整历史（版式收编在 ApprovalHistoryList；多环时最后一组带（最新）标记） -->
          <SjHistoryList :history="historyRow.history" show-latest />
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  // 已提交结论列表（环名分组 + 色点 + 意见）：办理弹窗与详情弹窗共用同一份版式
  import SjHistoryList, { type HistoryEntry } from '@/components/approval/ApprovalHistoryList.vue'
  // 展开行复用审批抽屉同款产品数据表格（同一份字段设置/高亮偏好，用户在两处看到的字段口径一致）
  import GoodsInfo from '@/components/GoodsInfo.vue'
  import { useIndependentSubmit } from '@/composables/useNodeSubmit'
  import { useAppStore } from '@/stores/app'
  import { usePendingStore } from '@/stores/pending'
  // 责任划分规则的全局缓存（表格「责任划分」列与办理弹窗共用同一份规则；进场拉一次）
  import { useResponsibilityStore } from '@/stores/responsibility'
  import { useUserStore } from '@/stores/user'
  import {
    type ApprovalChainItem,
    type ApprovalOrder,
    approvalResultLabel,
    branchTerminalMapOf,
    INDEPENDENT_DEFAULT_OPTIONS,
    rebuildChain,
    sameApprover,
    type SubApprovalState,
    subApprovalStateOf,
  } from '@/types/approval'
  // 订单业务上下文：子链分支要承接主链前面卡片的结论，必须与展示/提交侧完全一致
  import { flowContextOfOrder } from '@/utils/approvalFlow'
  // 审批结论语义色：全站唯一实现在 utils/approvalResultColor（与办理表单、时间线同口径）
  import { approvalResultColor } from '@/utils/approvalResultColor'
  import { getApprovalOrder } from '@/utils/collection'
  // 侧边栏「责任审批」角标的计数（与页面 todo 档同口径的只数版）
  import { countIndependentTodo } from '@/utils/independentTodo'
  // 动作权限：管理员以上（approval:manageAll）看所有独立审批环
  import { canAct } from '@/utils/permissions'
  // 责任划分：办理弹窗开头按本单原因显示各部门承担比率（规则维护入口在角色设置页）
  import { formatRatio, type ResponsibilityRow, responsibilityRowOf, responsibilitySum } from '@/utils/responsibility'
  // 日期格式化：与 mine / home 表格同一份实现，别各写各的
  import { formatDate } from '@/utils/utils'

  /**
   * 「独立审批」专属办理页（表格视图，/singleJudge）。
   *
   * 为什么单独一页：主审批页（/approvalPage、首页抽屉）的时间线按**链路**摆环，
   * 独立审批混在里面既不好找、也看不清"只需要我看上一审批人结论"的轻量语义。
   * 这一页把独立审批从链路里抽出来：
   *   · 一行 = 「我参与的」一个独立审批环（简单模式一个环 / 子流程模式当前到我的一环）；
   *   · 只显示**上一审批人的结论**（子流程取前一环全员结论；单环节取同环其他成员已提交的），
   *     不渲染整条链路；
   *   · 提交走 `useIndependentSubmit`：结论回写主审批单的 decisions（主单 status 不动）。
   *
   * 数据零存储（与独立审批整体同一设计）：所有状态由
   * `subApprovalStateOf(flow, decisions, reachedIds, context)` 现算 ——
   * flow / decisions 全在主单快照里，这里只读不写（写只发生在提交那一刻）。
   */

  /** 表格行：一个"我参与且已发起"的独立审批环 */
  interface JudgeRow {
    /** 行 key：单号 + 环 stepId（跨单唯一） */
    key: string
    orderId: string
    orderNo: string
    createdText: string
    /** 主审批单关联的产品数据（order.expand.relation，BI 行快照）；没关联为 null（展开行走空态） */
    product: Record<string, unknown> | null
    /** 独立审批名（画布卡片标题） */
    title: string
    /** 子流程模式的环名（简单模式为空） */
    stepLabel: string
    /** decisions.stepId —— 提交时的 nodeId */
    stepId: string
    /** 结论选项（空配置兜底 通过/驳回） */
    options: string[]
    /** 全部已提交结论（按环节分组）：子流程=前面每一环+当前环；单环节=同环一个组 */
    history: Array<{ step: string, entries: HistoryEntry[] }>
    /** history 最后一组（摘要列直读，省去模板里对同一行的重复求值）；空 history 时 entries 为空数组 */
    lastGroup: { step: string, entries: HistoryEntry[] }
    /** 没有任何已提交结论时的占位文案 */
    prevEmptyText: string
    /** 责任划分：本单最新原因决策对应的摊责句子（没选原因 / 规则表没配 → ''，显示 '—'） */
    respText: string
    /** 进度文案（已提交人数） */
    progress: string
    /** 已提交占比 0~100（进度条用；成员为空时兜底 0 防除零） */
    progressRatio: number
    statusText: string
    statusColor: string
    /** 我提交过的结论（小字，空 = 还没提交） */
    myResultText: string
    /** 出「填写结论」按钮 */
    canHandle: boolean
    /** 超管代批入口（'approval:independent'）：环没办完、已解锁、还有成员没提交时出「代批」按钮 */
    canOverride: boolean
    /** 还没提交结论的成员姓名（代批时逐人写流水，见 useIndependentSubmit 的 onBehalfOf） */
    pendingMembers: string[]
    /** 这一环已办完（整环全员提交）或我已提交过 —— 「已审批」档的行 */
    finished: boolean
  }

  const userStore = useUserStore()
  const appStore = useAppStore()
  // 侧边栏「责任审批」角标：load() 后回写最新的待办数（登录时 App.vue 已算过一次）
  const pending = usePendingStore()
  /** 跳主审批单办理页：?order_no= 与 home/mine、飞书深链同一 query 口径 */
  const router = useRouter()
  function goOrder (row: JudgeRow | null | undefined) {
    if (!row?.orderNo) return
    router.push({ path: '/approvalPage', query: { order_no: row.orderNo } })
  }
  const loading = ref(false)
  /** 加载失败标记：空态据此区分「加载失败可重试」与「确实没有任务」，别把故障伪装成无事可做 */
  const loadError = ref(false)
  const rows = ref<JudgeRow[]>([])
  /** 单号 → 整单（提交时喂给 useIndependentSubmit 的 order ref） */
  const ordersById = new Map<string, ApprovalOrder>()

  /**
   * 状态筛选：待我办理（默认）/ 已审批 / 全部。
   * 「已审批」只摆办完的环（整环全员提交或我已提交过）——
   * 之前这一档返回全部行，未审批的混在里面，用户分不清哪些还没办。
   */
  const filter = ref<'todo' | 'done' | 'all'>('todo')

  /** 页签清单：与 filter 三态一一对应，页头的设计系统胶囊页签按它循环渲染（as const 锁字面量给 filter 赋值用） */
  const filterTabs = [
    { value: 'todo', label: '待我办理' },
    { value: 'done', label: '已审批' },
    { value: 'all', label: '全部' },
  ] as const

  const filteredRows = computed(() => {
    const list = rows.value
    // 「待我办理」= 我自己的活 + 超管可代批的环（不然超管在待办档里永远一条都翻不到）
    if (filter.value === 'todo') return list.filter(r => r.canHandle || r.canOverride)
    // 「已审批」= 办完的（整环完成 / 我已提交）；「全部」= 所有行（管理员看所有人的环用）
    if (filter.value === 'done') return list.filter(r => r.finished)
    return list
  })

  /**
   * 管理员以上权限（superAdmin / approval，走既有动作 'approval:manageAll'）：
   * 展示**所有**独立审批环，不按「分配给我」过滤；普通成员维持原口径。
   */
  const canSeeAll = computed(() => canAct(userStore.appRole, 'approval:manageAll'))

  /**
   * 超级管理员「代批」（'approval:independent'，只给 superAdmin）：环没办完时代
   * 未提交成员提交整环结论（按成员姓名记到他们名下，意见标注代批人留痕）。
   * 比 canSeeAll（看得到）高一档：代批是替人做决定，不给「管理员」。
   */
  const adminCanOverride = computed(() => canAct(userStore.appRole, 'approval:independent'))

  // 客户端分页（与 mine 表格同款：一次全量拉取、前端分页）
  const page = ref(1)
  const perPage = 10
  const pageCount = computed(() => Math.max(1, Math.ceil(filteredRows.value.length / perPage)))

  // 切档回到第一页：各档行数不同，沿用旧页码会落在越界的空页上（表格一片空白）
  watch(filter, () => {
    page.value = 1
  })

  /*
   * 行展开（产品数据）：默认全部展开 —— rows 每次重建（进页 / 提交后 reload）都重置全开，
   * 数据没变时用户手动收起的行保持原状（watch 只在 rows 引用变化时触发）。
   */
  const expanded = ref<string[]>([])
  watch(rows, list => {
    expanded.value = list.map(r => r.key)
  })

  /*
   * 斑马纹接管（原 striped="odd" 是 CSS nth-child 实现，展开行插在数据行之间会平移奇偶、
   * 全表条纹错乱）—— 改为按行 index 加 class：index 是页内数据行序，不受展开行影响。
   * class 色值与 Vuetify $table-stripe-color 一致（见样式区 .sj-stripe）。
   */
  function rowStripeProps ({ index }: { index: number }): { class?: string } {
    return { class: index % 2 === 0 ? 'sj-stripe' : undefined }
  }

  const headers = [
    // 展开按钮列（Vuetify 认 data-table-expand 这个 key，自动渲染展开/收起按钮；放首列便于扫读）
    { title: '', key: 'data-table-expand', sortable: false },
    { title: '单号', key: 'orderNo', sortable: false },
    { title: '独立审批', key: 'title', sortable: false },
    { title: '审批结论', key: 'history', sortable: false },
    // 责任划分：本单最新原因决策对应的各部门摊责（与办理弹窗开头那块同一份实现）
    { title: '责任划分', key: 'respText', sortable: false },
    { title: '进度', key: 'progress', sortable: false, align: 'center' as const },
    { title: '状态', key: 'statusChip', sortable: false },
    { title: '操作', key: 'action', sortable: false, align: 'center' as const },
  ]

  /** 一条已提交结论的展示文案：「张三：通过（同意）」 */
  function conclusionText (h: { name?: string, result?: string, resultLabel?: string, opinion?: string }): string {
    const label = h.resultLabel || (h.result ? approvalResultLabel(h.result) : '')
    const head = `${h.name ?? '—'}：${label || '—'}`
    return h.opinion?.trim() ? `${head}（${h.opinion.trim()}）` : head
  }

  /** 我在这个环里对应的成员位（open_id 优先，与全站认人同一口径） */
  function myMemberOf (members: ApprovalChainItem[]): ApprovalChainItem | undefined {
    const me = userStore.member
    return members.find(m => m?.type === 'manager' && sameApprover(m, me))
  }
  /**
   * 把一张单派生成「我的独立审批」行（写入 next）。
   *
   * 为什么单独一个函数：load 的循环要**逐单容错** —— 一张单的数据脏（坏快照 /
   * 未展开结构 / 拍平后一环不剩的容器等）只跳过它自己，不能把整页炸成「加载失败」。
   */
  function deriveOrderRows (order: ApprovalOrder, next: JudgeRow[]): void {
    const me = userStore.member
    const meName = String(me?.name ?? '').trim()
    const snapshot = order.chain
    const flow = snapshot?.flow
    // 旧单（无 flow 流水结构）没有独立审批语义，跳过
    if (!order?.id || !flow?.length || !snapshot) return
    if (!me) return
    ordersById.set(order.id, order)

    const decisions = snapshot.decisions ?? []
    const context = flowContextOfOrder(order)
    /*
     * reachedIds：主链已到达的环节集合（独立审批"发起"就是主线推进到它的那一刻）。
     * 与时间线组件同一份算法（rebuildChain）；简单模式环靠它判发起，
     * 子流程模式的游标重放（flattenIndependentChain）自带到达判定，这里只兜容器级。
     */
    const reachedIds = new Set(
      rebuildChain(flow, decisions, branchTerminalMapOf(snapshot), context).stepIds,
    )
    const states = subApprovalStateOf(flow, decisions, reachedIds, context)

    for (const state of states) {
      // 主链还没推进到这个独立审批：成员不该看到它（"发起"前没有办理一说）
      if (!state.reached) continue

      /** 组装一行（子流程传 step，简单模式 step 缺省） */
      const buildRow = (step?: NonNullable<SubApprovalState['steps']>[number]) => {
        const members = step?.members ?? state.members
        const mine = myMemberOf(members)
        // 管理员以上：所有环都摆出来；普通成员只摆「分配给我」的（多人环里别人同样在他们的页里看到）
        if (!mine && !canSeeAll.value) return

        const handled = step?.handled ?? state.handled
        const myEntry = meName ? handled.find(h => h.name === meName && h.result) : undefined
        const doneCount = step?.doneCount ?? state.doneCount
        const total = members.length
        const stepDone = step?.done ?? state.done

        /*
         * 已提交结论：渲染**全部**环节（用户要求，不再只取上一环）——
         *   · 子流程模式 = 前面每一环全员结论（逐环带环名）+ 当前环已提交成员；
         *   · 单环节模式 = 同环全员已提交的（含我自己的，进度视图里本人结论同样算信息）。
         * 结构化成 history 数组，表格与弹窗各自组版式（着色用 radioColorOf）。
         */
        const toEntry = (h: { name?: string, result?: string, resultLabel?: string, opinion?: string, at?: string }): HistoryEntry => ({
          name: h.name ?? '—',
          result: h.result ?? '',
          label: h.resultLabel || (h.result ? approvalResultLabel(h.result) : '—'),
          opinion: h.opinion?.trim() ?? '',
          // handled 派生数据把办理时间放在 at（见 types/approval 的 SubApprovalState），传给历史列表展示
          handled_at: h.at ?? '',
        })
        const history: Array<{ step: string, entries: HistoryEntry[] }> = []
        // 这一环在环序列里的位置（前面环节的全员结论要进 history；空结论占位文案也按它分叉）
        const stepIdx = step ? (state.steps?.findIndex(st => st.id === step.id) ?? -1) : -1

        if (step) {
          // 前面每一环的全员结论（会签口径，unlocked 就是按它判的）
          for (const st of state.steps?.slice(0, stepIdx) ?? []) {
            const entries = st.handled.filter(h => h.result).map(h => toEntry(h))
            if (entries.length > 0) history.push({ step: st.name, entries })
          }
        }

        // 当前环已提交的（单环节模式这里就是同环全员；子流程是本环已交的成员）
        const currentEntries = handled.filter(h => h.result).map(h => toEntry(h))
        if (currentEntries.length > 0) history.push({ step: step?.name ?? state.name, entries: currentEntries })

        let prevEmptyText = ''
        if (history.length === 0) {
          if (step) {
            prevEmptyText = stepIdx > 0 ? '前面的环节还没有人提交' : '这是第一环，还没有结论'
          } else {
            prevEmptyText = '还没有成员提交结论'
          }
        }

        const myDone = !!myEntry
        // 只有环内成员能办：结论落库认的是环里的成员位
        const canHandle = !!mine && !myDone && !stepDone
        /*
         * 超管代批：环没办完、这一环已解锁（子流程会签顺序，与提交侧 useIndependentSubmit
         * 的解锁检查同一口径）、还有成员没提交时，可以代他们一次提交整环结论。
         * handled 与 members 同序（见 SubApprovalState），没提交的名字直接从 handled 里取。
         */
        const pendingMembers = handled.filter(h => !h.result).map(h => h.name).filter(Boolean)
        const rowOverride = adminCanOverride.value && !stepDone
          && (!step || step.unlocked) && pendingMembers.length > 0
        /*
         * 状态色沿用全站口径（utils/approvalFilters 的 APPROVAL_STAGE_META）：
         * 待办=warning（待定同款）、等待=secondary（未审批同款）、
         * 我已提交=success（通过同款）、整环完成=teal（已接收同款）。
         */
        let statusText = mine ? '待我办理' : '待成员提交'
        let statusColor = mine ? 'warning' : 'info'
        if (myDone) {
          statusText = '我已提交'
          statusColor = 'success'
        } else if (stepDone) {
          statusText = '已完成'
          statusColor = 'teal'
        } else if (step && !step.unlocked) {
          statusText = '等待上一环提交'
          statusColor = 'secondary'
        }

        const myLabel = myEntry ? conclusionText(myEntry).replace(`${meName}：`, '') : ''
        // 结论选项：环节级优先、容器级兜底（没配则回落内置 通过/驳回）
        const stepOptions = step?.options ?? state.options

        next.push({
          key: `${order.id}::${step?.id ?? state.nodeId}`,
          orderId: order.id,
          orderNo: order.order_no ?? '',
          createdText: formatDate(order.created),
          product: order.expand?.relation ?? null,
          title: state.name,
          stepLabel: step ? `${state.name} · ${step.name}` : '',
          stepId: step?.id ?? state.nodeId,
          options: stepOptions?.length ? stepOptions : [...INDEPENDENT_DEFAULT_OPTIONS],
          prevEmptyText,
          // 责任划分：本单最新原因决策 → 摊责句子（与办理弹窗开头那块同一份实现；空 = 表格显示 '—'）
          respText: respStore.sentenceOf(order),
          history,
          lastGroup: history.at(-1) ?? { step: '', entries: [] },
          progress: `${doneCount}/${total}`,
          progressRatio: total > 0 ? Math.round((doneCount / total) * 100) : 0,
          statusText,
          statusColor,
          myResultText: myLabel,
          canHandle,
          canOverride: rowOverride,
          pendingMembers,
          finished: stepDone || myDone,
        })
      }

      if (state.steps?.length) {
        // 子流程模式：每一环单独一行（普通成员的「可办」只落在自己的那环，管理员全部可见）
        for (const step of state.steps) {
          buildRow(step)
        }
      } else {
        buildRow()
      }
    }
  }

  /**
   * 拉全部审批单 → 派生「我的独立审批」行。
   *
   * 为什么全量拉再前端筛：与首页/我的审批单同一口径（集合里是审批单全量），
   * 单量级小（前端分页），后端没有"按成员+环节"的组合查询，派生逻辑必须在前端跑
   * （subApprovalStateOf 是纯函数，天然在展示侧算）。
   */
  async function load () {
    loading.value = true
    try {
      const orders = await getApprovalOrder()
      loadError.value = false
      ordersById.clear()
      const next: JudgeRow[] = []

      for (const order of orders) {
        // 每单独立容错：一张单的数据脏只跳过它自己，不炸整页（外层 catch 只兜真正的意外）
        try {
          deriveOrderRows(order, next)
        } catch (error) {
          console.error(`[singleJudge] 单 ${order.order_no ?? order.id} 派生失败，已跳过:`, error)
        }
      }

      /*
       * 待办的排前面，其余保持 PB 返回序（getApprovalOrder 已按 -created 排好，新的在前，
       * 与原先的 createdText 降序比较器语义一致）。
       * 不用 Array#sort：项目 TS lib 未到 ES2023（无 toSorted）、unicorn/no-array-sort
       * 又禁原地排序 —— 按 utils/warehouse.ts 同款思路「先归档再取回」，比较器自然消失。
       */
      rows.value = [
        ...next.filter(r => r.canHandle || r.canOverride),
        ...next.filter(r => !r.canHandle && !r.canOverride),
      ]

      /*
       * 侧边栏「责任审批」角标跟随本次真实待办数：与表格 todo 档同一口径
       * （countIndependentTodo 就是 canHandle||canOverride 判定的只数版），
       * 顺手用本次已拉到的 orders，不额外发请求。提交结论后 reload 也会走到这里。
       */
      pending.sjCount = countIndependentTodo(orders, {
        me: userStore.member,
        canSeeAll: canSeeAll.value,
        adminCanOverride: adminCanOverride.value,
      })
    } catch (error) {
      console.error('[singleJudge] 加载独立审批失败:', error)
      loadError.value = true
      appStore.notify('加载失败，请稍后重试', 'error')
    } finally {
      loading.value = false
    }
  }

  /* ---------------- 办理弹窗 ---------------- */

  const dialog = ref(false)
  const activeRow = ref<JudgeRow | null>(null)
  /** 提交用的审批单 ref：openDialog 时指向该行的整单 */
  const activeOrder = ref<ApprovalOrder | null>(null)
  const form = reactive({ result: '', opinion: '' })

  /* ---------------- 责任划分（表格列 / 弹窗开头 / 摊责面板共用） ---------------- */

  /**
   * 责任划分规则：走全局缓存 store（谁先进场谁拉一次，多页共用同一份）。
   * 本地 ref 保留为 store.rows 的引用 —— 表格列 / 弹窗 / 摊责面板三处消费方零改动。
   */
  const respStore = useResponsibilityStore()
  void respStore.ensure()
  const respRows = computed<ResponsibilityRow[]>(() => respStore.rows)

  /**
   * 本单最新一次原因决策对应的责任划分规则（办理弹窗开头显示）。
   * 走 utils 的 responsibilityRowOf：决策倒序取最近一次原因（老表单 extra.reason /
   * 选项树 extra.option_text 双形态，见 decisionReasonOf）+ 归一化匹配（findRowByReason）。
   * 没选过原因 / 规则表里没配 → 返回 null，弹窗就不显示这块。
   */
  const activeResp = computed<ResponsibilityRow | null>(() =>
    responsibilityRowOf(activeOrder.value, respRows.value),
  )

  /**
   * 责任划分 chips 的展示顺序：按承担比率降序摆（ratios 值 0~1），
   * 「谁承担大头」不用逐个读数字。
   */
  const sortedRespEntries = computed(() =>
    // eslint-disable-next-line unicorn/no-array-sort -- TS lib 未到 ES2023（无 toSorted）；Object.entries 每次返回新数组，原地排序不碰外部状态
    Object.entries(activeResp.value?.ratios ?? {}).sort((a, b) => b[1] - a[1]),
  )

  /* ---------------- 责任划分摊责面板（表格前面） ---------------- */

  /** 面板展开开关：默认收起，只留一行摘要（表格仍是页面主角） */
  const respOpen = ref(false)

  /**
   * 全部规则按「原因类别」分节，供摊责面板逐条展示：
   *   · 每条规则的部门比率按降序摆（与弹窗开头那块同一口径，谁承担大头一眼见）；
   *   · 同名规则合法共存（制度表外观专利侵权就有两行），key 带原始行索引保唯一；
   *   · 合计 > 1 的行标「各担 100%」（responsibilitySum 口径，与角色设置页的说明一致）。
   */
  const respGrouped = computed(() => {
    const groups = new Map<string, Array<{ reason: string, idx: number, entries: Array<[string, number]>, multi: boolean }>>()
    for (const [idx, r] of respRows.value.entries()) {
      // eslint-disable-next-line unicorn/no-array-sort -- TS lib 未到 ES2023（无 toSorted）；Object.entries 每次返回新数组，原地排序不碰外部状态
      const entries = Object.entries(r.ratios ?? {}).sort((a: [string, number], b: [string, number]) => b[1] - a[1]) as Array<[string, number]>
      const item = { reason: r.reason, idx, entries, multi: responsibilitySum(r) > 1 }
      const key = r.category || ''
      const bucket = groups.get(key)
      if (bucket) bucket.push(item)
      else groups.set(key, [item])
    }
    return [...groups.entries()].map(([category, rows]) => ({ category, rows }))
  })

  const { submitIndependent, submitting } = useIndependentSubmit({
    order: activeOrder,
    onUpdated: () => {
      void load()
    },
    onMessage: (text, color) => appStore.notify(text, color),
  })

  function openDialog (row: JudgeRow) {
    activeRow.value = row
    activeOrder.value = ordersById.get(row.orderId) ?? null
    // 结论默认选中第一个选项（打开即可直接提交；办理人仍可改选）
    form.result = row.options[0] ?? ''
    form.opinion = ''
    dialog.value = true
  }

  /* ---------------- 结论详情弹窗 ---------------- */

  /** 表格「审批结论」列点开的只读详情：完整摆出该环全部环节的已提交结论 */
  const historyDialog = ref(false)
  const historyRow = ref<JudgeRow | null>(null)

  function openHistory (row: JudgeRow) {
    historyRow.value = row
    historyDialog.value = true
  }

  async function submit () {
    const row = activeRow.value
    if (!row) return
    // 没选结论就不发请求；提交按钮平时已禁用，这里兜住其它触发路径并给出可见提示
    if (!form.result) {
      appStore.notify('请选择审批结论后再提交', 'warning')
      return
    }
    await submitIndependent({
      // nodeId = decisions.stepId（简单模式是节点 id、子流程是组合 id，派生时已对齐）
      nodeId: row.stepId,
      result: form.result,
      resultLabel: approvalResultLabel(form.result),
      opinion: form.opinion,
      // 超管代批（走的不是成员入口）：结论逐人记到未提交成员名下；成员本人提交不带这个字段
      ...((row.canOverride && !row.canHandle) ? { onBehalfOf: row.pendingMembers } : {}),
      done: ok => {
        if (ok) {
          dialog.value = false
          // 回到默认"待我办理"筛选，刚办完的行自然消失
          filter.value = 'todo'
          page.value = 1
        }
      },
    })
  }

  onMounted(() => {
    void load()
  })
</script>

<!--
 * 弹窗专用样式（数值与 ApprovalHandleForm 的栅格逐值一致）：
 *   · field-label = 88px 定宽 label 列（12px / medium-emphasis）；
 *   · prev-block  = 上一审批人结论引用块（on-surface 低透明度底 + 主题色左竖条，随深浅色主题走）。
-->
<style scoped lang="scss">
/*
 * 内容行：吃掉页头剩下的高度，表格在里面滚（整页高度锁死、页面本身不滚）。
 */
.sj-body {
  flex: 1 1 auto;
  min-height: 0;
}

/*
 * ig 卡片表面（indigo-grid 设计系统）：表面色 / 描边 / 圆角 / 投影全走 --ig-* 令牌，
 * 暗色主题自动适配。scoped 的属性选择器抬一级特异性，稳压 v-sheet 自带的主题底色。
 */
.sj-panel {
  background: var(--ig-surface);
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius-lg);
  box-shadow: var(--ig-shadow);
}

/*
 * 表格高度约束：fixed-header / fixed-footer 需要滚动区有界才生效 ——
 * 不限高时表头照样随行滚走、分页沉到整页底部。预留量 = ig 页头 + 面板内边距 +
 * 表头行 + 分页条的合计高度（原筛选 tabs 升级进页头，高度与页头大致相抵，预留量不变）。
 */
.sj-table {
  /* ig 描边：border 属性默认走 --v-border-color，外框统一压到设计系统线色 */
  border-color: var(--ig-line);

  :deep(> .v-table__wrapper) {
    max-height: calc(100vh - 300px);
  }
}

/*
 * 单号链接（表格列）：主题色 + hover 下划线，宽随内容（不让整格变点击区，避免误触）。
 * 键盘可达：role=button + tabindex，Enter 触发（与结论块 role=button 先例一致）。
 */
.sj-order-link {
  width: fit-content;
  color: rgb(var(--v-theme-primary));
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

/* 办理意见 placeholder 字号：Vuetify 默认继承输入字号，缩到 13px 与提示性文字拉开层级 */
.sj-opinion-area {
  :deep(textarea::placeholder) {
    font-size: 13px;
  }
}

.field-label {
  flex: none;
  min-width: 88px;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.prev-block {
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  border-left: 3px solid rgba(var(--v-theme-primary), 0.45);
}

/* 结论语义色点：通过=success / 驳回=error / 其它=primary（颜色值走 approvalResultColor 内联 style；
   弹窗内的分组竖线版式收编在 ApprovalHistoryList 组件里，这里只留表格摘要用的色点） */
.result-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* 结论列摘要块：整块可点击（hover 高亮 + 键盘可达），点开只读详情弹窗 */
.sj-conclusion {
  cursor: pointer;
  border-radius: 6px;
  transition: background-color 0.15s;

  &:hover {
    background: rgba(var(--v-theme-on-surface), 0.04);
  }

  &:focus-visible {
    outline: 2px solid rgba(var(--v-theme-primary), 0.5);
    outline-offset: 1px;
  }
}

/* 摘要主体：多人会签时逐人「、」拼接；超过 3 行截断（完整内容在详情弹窗里看，行高不被撑爆） */
.sj-conclusion-main {
  line-height: 1.6;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  /* 标准属性（兼容性提示）：现代 Chromium/Firefox 支持，webkit 前缀保旧内核 */
  line-clamp: 3;
  overflow: hidden;
}

/* 「全部结论」小字提示：默认降透明度保持安静，悬停整块时提到全主色强化反馈 */
.sj-conclusion-hint {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-top: 2px;
  color: rgba(var(--v-theme-primary), 0.5);
  transition: color 0.15s;
}

.sj-conclusion:hover .sj-conclusion-hint {
  color: rgba(var(--v-theme-primary), 0.9);
}

/*
 * 斑马纹（接管 striped="odd"，色值 = Vuetify $table-stripe-color）：
 * 用 background-image 而非 background-color —— 行 hover 的底色（background-color）不被盖掉，
 * 与原生 striped 行为一致。
 */
.sj-stripe > td {
  background-image: linear-gradient(0deg, rgba(var(--v-border-color), var(--v-hover-opacity)), rgba(var(--v-border-color), var(--v-hover-opacity)));
}

/*
 * 展开行（产品数据）：左侧缩进避开展开按钮列、浅底弱化为「从属行」；
 * GoodsInfo 传 layout="multi" 渲染成多行表格（每字段一行），宽度 100% 占满单元格。
 */
.sj-expand-row > td {
  padding: 0 12px 12px 48px;
  background: rgba(var(--v-theme-on-surface), 0.02);
  border-bottom: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}

/* 压掉 GoodsInfo 根的 mb-8（弹窗场景的底部留白）——行内展开已有 td 的 padding-bottom */
.sj-expand-goods {
  margin-bottom: 0;
}

/*
 * 责任划分摊责面板（表格前面）：
 *   · 头部整行可点（button 重置样式），hover 出浅底反馈；
 *   · 原因列定宽折行，比率 chips 紧随其后，行与行之间用主题描边色分隔。
 */
.sj-resp-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.15s;
}

.sj-resp-head:hover {
  background-color: rgba(var(--v-theme-primary), 0.04);
}

.sj-resp-row + .sj-resp-row {
  border-top: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.sj-resp-reason {
  flex: 0 0 240px;
  color: rgba(var(--v-theme-on-surface), 0.85);
}
</style>
