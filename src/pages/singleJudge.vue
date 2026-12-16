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
       * 产品数据**平铺成行内列**（主页审批单表格同款版式：一行 = 一条任务的全貌，
       * 扫读不用逐行展开）。列集/顺序/高亮由本页**独立**的字段设置驱动（见 goodsHeaders
       * 与「产品列设置」弹窗），偏好存 sjGoods* 键，与审批抽屉「产品详情」的 goodsField* 互不影响。
       * 斑马纹恢复 striped="odd"（行内没有展开行插队，nth-child 条纹不会错位）。
      -->
        <!-- 设置入口：右上角齿轮（版式照 GoodsInfo 的字段设置入口），打开本页「产品列设置」弹窗 -->
        <div class="d-flex justify-end mb-2">
          <v-icon-btn
            color="info"
            icon="mdi-cog-outline"
            size="small"
            title="产品列设置"
            variant="text"
            @click="goodsSettingsOpen = true"
          />
        </div>

        <v-data-table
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
          striped="odd"
        >
          <!--
         * 产品行内列（动态）：列集来自本页独立的字段设置（goodsHeaders）。
         * 图片列出缩略图（hover 右侧浮大图，与 workStream 表格同款 HoverImage）；
         * 其余列出文本（数字走 formatNumber 千分位，空值 '—'），高亮列加粗 + 主色。
        -->
          <template
            v-for="col in goodsHeaders"
            :key="col.key"
            #[`item.${col.key}`]="{ value }"
          >
            <HoverImage
              v-if="col.key === GOODS_KEY_PREFIX + GOODS_IMAGE_KEY"
              :size="36"
              :src="value ? String(value) : null"
            />

            <div
              v-else
              class="sj-goods-cell"
              :class="{ 'sj-goods-hl': isGoodsHighlighted(col.key.slice(GOODS_KEY_PREFIX.length)) }"
            >
              {{ goodsTextOf(value) }}
            </div>
          </template>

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

          <!-- 当前审批人列：本环还没提交结论的成员（即现在该谁办）；我自己的名字高亮，全员提交后显示 '—' -->
          <template #item.approvers="{ item }">
            <span v-if="item.pendingMembers.length === 0" class="text-medium-emphasis">—</span>

            <span v-else>
              <template v-for="(name, i) in item.pendingMembers" :key="`${name}-${i}`">
                <span v-if="i > 0" class="text-medium-emphasis">、</span>

                <span :class="{ 'sj-approvers-me': isMyName(name) }">{{ name }}</span>
              </template>
            </span>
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

    <!--
     * 产品列设置弹窗（本页独立）：显隐 / 高亮 / 拖拽排序，版式照 GoodsInfo 的字段设置面板。
     * 偏好存 sjGoods* 键，与审批抽屉「产品详情」的 goodsField* 相互独立、互不影响。
    -->
    <v-dialog v-model="goodsSettingsOpen" max-width="520" scrollable>
      <v-card>
        <v-card-title class="d-flex align-center ga-3 text-[14px]">
          <span class="font-bold">产品列设置</span>

          <v-chip color="success" label size="x-small" variant="tonal">
            当前显示 {{ goodsVisibleCount }} 列
          </v-chip>

          <span
            v-if="deptHidden.size > 0"
            class="text-[12px] text-medium-emphasis"
          >另有 {{ deptHidden.size }} 个字段由「数据字段显示」（部门规则）隐藏</span>

          <v-spacer />
          <v-btn size="small" variant="text" @click="resetGoodsSettings">恢复默认</v-btn>
        </v-card-title>

        <v-divider />

        <v-card-text class="pa-2">
          <div class="sj-col-head text-medium-emphasis">
            <span />
            <span class="sj-col-head__name">字段</span>
            <span>显示</span>
            <span>高亮</span>
          </div>

          <!-- 拖动排序用原生 HTML5 拖拽（与 GoodsInfo 的字段设置同一套做法，不引新依赖） -->
          <div
            v-for="(item, index) in goodsPanelFields"
            :key="item.key"
            class="sj-col-item"
            :class="{ 'sj-col-item--drag': goodsDragIndex === index, 'sj-col-item--over': goodsOverIndex === index }"
            draggable="true"
            @dragend="onGoodsDragEnd"
            @dragover.prevent="onGoodsDragOver(index)"
            @dragstart="onGoodsDragStart(index)"
            @drop.prevent="onGoodsDrop(index)"
          >
            <v-icon class="sj-col-item__handle" icon="mdi-drag-vertical" size="16" />

            <span class="sj-col-item__title" :title="item.title">{{ item.title }}</span>

            <v-switch
              class="sj-col-item__switch"
              color="primary"
              density="compact"
              false-icon="mdi-close"
              hide-details
              :model-value="isGoodsVisible(item.key)"
              true-icon="mdi-check"
              @update:model-value="toggleGoodsVisible(item.key)"
            />

            <v-switch
              class="sj-col-item__switch"
              color="#FF9800"
              hide-details
              :model-value="isGoodsHighlighted(item.key)"
              @update:model-value="toggleGoodsHighlight(item.key)"
            />
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-4">
          <span class="text-caption text-medium-emphasis text-[13px]">拖动左侧手柄调整顺序；这里的设置只作用于本页表格，与审批单详情里的产品字段设置相互独立。改动自动保存</span>

          <v-spacer />
          <v-btn color="#0052D9" size="small" variant="flat" @click="goodsSettingsOpen = false">完成</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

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

          <!-- <div v-else class="text-[12px] text-medium-emphasis mb-3">{{ activeRow.prevEmptyText }}</div> -->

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
  import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
  // 已提交结论列表（环名分组 + 色点 + 意见）：办理弹窗与详情弹窗共用同一份版式
  import SjHistoryList, { type HistoryEntry } from '@/components/approval/ApprovalHistoryList.vue'
  // 图片列缩略图（hover 右侧浮大图）：与 workStream / GoodsInfo 表格同款组件
  import HoverImage from '@/components/HoverImage.vue'
  import { useIndependentSubmit } from '@/composables/useNodeSubmit'
  import { useAppStore } from '@/stores/app'
  import { useFieldVisibilityStore } from '@/stores/fieldVisibility'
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
  // 产品行内列：视图归一（PB 记录/BI 行 → 中文 key 对象）、千分位、字段清单（与主页表格同一份）
  import { toProductView } from '@/utils/biRowFields'
  import { getApprovalOrder } from '@/utils/collection'
  // 侧边栏「责任审批」角标的计数（与页面 todo 档同口径的只数版）
  import { countIndependentTodo } from '@/utils/independentTodo'
  import { formatNumber } from '@/utils/number'
  // 动作权限：管理员以上（approval:manageAll）看所有独立审批环
  import { canAct } from '@/utils/permissions'
  import { PRODUCT_FIELDS, type ProductField } from '@/utils/productFields'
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
    /**
     * 产品数据（行内列用）：按 PRODUCT_FIELDS 清单收非空值后的「中文 key → 值」对象。
     * 来源 order.expand.relation 过 toProductView 归一；没关联或无任何值时为空对象
     * （列仍渲染，值为 '—'，空态语义见 goodsTextOf）。
     */
    goods: Record<string, unknown>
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

  /**
   * 部门级「数据字段显示」（规则设置 → 数据字段显示）关掉的字段（含继承）：
   * 管理员没勾的字段本页产品列一律不显示，**个人列设置开不回来** ——
   * 与两张 BI 表格、产品卡/产品详情同一份规则。
   */
  const fieldVisibility = useFieldVisibilityStore()
  void fieldVisibility.ensure()
  const deptHidden = computed(() => fieldVisibility.hiddenForUser)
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

  /* ==================== 产品行内列（本页独立的字段设置） ==================== */
  /*
   * 产品数据不再走「行内展开块」，而是平铺成行内列（主页审批单表格同款版式）。
   * 列集 / 顺序 / 高亮由**本页独立**的偏好驱动，存 sjGoods* 三个键 —— 与审批抽屉
   * GoodsInfo 的 goodsField* 完全互不影响（两边口径不同：那边是「详情里看哪些」，
   * 这边是「列表里扫哪些」）。偏好机制照搬 GoodsInfo 的面板：
   *   · 显隐只存「与默认不同」的项（默认可见的存关掉的、默认隐藏的存开起来的）；
   *   · 高亮只存勾上的（默认不高亮）；顺序只有真的重排过才写全量；
   *   · BI 增删字段后没存过的键自动回落默认值，不会被旧快照锁死。
   */

  /** 列 key 前缀：表格列 key = `goods.${字段 key}`，避免与行上其它字段撞名（v-data-table 按 key 取单元格值） */
  const GOODS_KEY_PREFIX = 'goods.'
  /** 图片字段在 PRODUCT_FIELDS 清单里的 key（该列渲染缩略图而非文本） */
  const GOODS_IMAGE_KEY = '图片链接'

  /**
   * 默认可见列 = 主页审批单表格的产品列（SKU / 主MODEL / 部门 / 平台）。
   * PRODUCT_FIELDS 的 visualable 是「产品详情」口径，这里不共用，避免一处调整把两处列表一起带偏。
   */
  const SJ_DEFAULT_GOODS_KEYS: ReadonlySet<string> = new Set(['SKU', '主MODEL', '部门', '平台'])

  const sjColVisible = ref<Record<string, boolean>>({})
  const sjColHighlight = ref<Record<string, boolean>>({})
  /** 面板拖出来的顺序（字段 key 数组）。空数组 = 没重排过，走字段清单的默认顺序 */
  const sjColOrder = ref<string[]>([])

  /** 默认顺序 = 字段清单定义序：判定「有没有被重排过」，也是没存过顺序时的兜底 */
  const SJ_DEFAULT_ORDER = PRODUCT_FIELDS.map(f => f.key)

  /** 只收布尔值：偏好来自服务端，可能被手改成别的类型（照搬 GoodsInfo 同名助手） */
  function booleanMapOf (saved: unknown): Record<string, boolean> {
    const next: Record<string, boolean> = {}
    if (!saved || typeof saved !== 'object') return next
    for (const [key, value] of Object.entries(saved)) {
      if (typeof value === 'boolean') next[key] = value
    }
    return next
  }

  /** 只收字符串数组：偏好来自服务端，可能被手改成别的类型 */
  function stringListOf (saved: unknown): string[] {
    return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : []
  }

  /** 用服务端偏好覆盖默认值；数据异常（非对象 / 非布尔 / 非字符串数组）时忽略 */
  function applyGoodsPreferences () {
    sjColVisible.value = booleanMapOf(userStore.preferences.sjGoodsVisibility)
    sjColHighlight.value = booleanMapOf(userStore.preferences.sjGoodsHighlight)
    sjColOrder.value = stringListOf(userStore.preferences.sjGoodsOrder)
  }
  // 偏好是异步读回来的（loadPreferences），到位后再覆盖一次；immediate 兼顾首帧
  watch(
    () => [
      userStore.preferences.sjGoodsVisibility,
      userStore.preferences.sjGoodsHighlight,
      userStore.preferences.sjGoodsOrder,
    ],
    applyGoodsPreferences,
    { deep: true, immediate: true },
  )

  /**
   * 该字段本页是否显示。偏好里存过用存过的；没存过回落**本页默认**（主页同款 4 列）。
   * 部门级「数据字段显示」关掉的优先级最高（个人设置开不回来，与表格/产品卡同一份规则）。
   * 注意与 PRODUCT_FIELDS.visualable 无关 —— 那是产品详情的默认口径。
   */
  function isGoodsVisible (key: string): boolean {
    if (deptHidden.value.has(key)) return false
    const saved = sjColVisible.value[key]
    return typeof saved === 'boolean' ? saved : SJ_DEFAULT_GOODS_KEYS.has(key)
  }

  /** 默认不高亮；偏好里只存被**勾上**的 */
  function isGoodsHighlighted (key: string): boolean {
    return sjColHighlight.value[key] === true
  }

  /**
   * 面板列出的**全部字段**（含被关掉的），顺序即表格列顺序。
   * 三件事：按偏好排序、丢掉清单里已不存在的键（BI 删了字段）、
   * 把偏好里还没登记的（BI 新增）按清单序收尾，保证老用户看得到新字段。
   */
  const goodsOrderedFields = computed<ProductField[]>(() => {
    const byKey = new Map(PRODUCT_FIELDS.map(f => [f.key, f]))
    const out: ProductField[] = []
    for (const key of sjColOrder.value) {
      const f = byKey.get(key)
      if (f) {
        out.push(f)
        byKey.delete(key)
      }
    }
    out.push(...byKey.values())
    return out
  })

  /** 设置面板列出的字段：再滤掉部门规则关掉的（个人设置开不回来，不进面板 —— 与其它产品面同一口径） */
  const goodsPanelFields = computed(() =>
    goodsOrderedFields.value.filter(f => !deptHidden.value.has(f.key)))

  /**
   * 表头里的产品列（插在单号之后）。列 key 带 goods. 前缀（模板插槽 #[`item.goods.${key}`]）。
   * width = 内容宽 + 16px 内边距下限 72（PRODUCT_FIELDS.width 不含内边距，见其注释）；
   * 图片列 fixed: 'start' 横向滚动时钉左（v-data-table 原生能力，会自动算 fixedOffset）。
   */
  const goodsHeaders = computed(() => goodsOrderedFields.value
    .filter(f => isGoodsVisible(f.key))
    .map(f => ({
      title: f.title,
      key: GOODS_KEY_PREFIX + f.key,
      sortable: false,
      nowrap: true,
      width: Math.max(f.width + 16, 72),
      ...(f.fixed ? { fixed: 'start' as const } : {}),
    })))

  /** 单元格文本：数字走千分位，其余字符串化；空值 '—'（行没关联产品 / 该字段没值） */
  function goodsTextOf (value: unknown): string {
    if (value === undefined || value === null || String(value).trim() === '') return '—'
    return typeof value === 'number' ? formatNumber(value) : String(value)
  }

  function persistGoodsPreferences () {
    // 显隐：与**本页默认**不同的项才存（默认可见的存关掉的、默认隐藏的存开起来的）——
    // BI 增删字段 / 改默认后，没存过的键自然回落新默认，老用户不会被旧快照锁死
    const visibleDiff: Record<string, boolean> = {}
    const highlightDiff: Record<string, boolean> = {}
    for (const f of PRODUCT_FIELDS) {
      const visible = sjColVisible.value[f.key]
      if (typeof visible === 'boolean' && visible !== SJ_DEFAULT_GOODS_KEYS.has(f.key)) {
        visibleDiff[f.key] = visible
      }
      if (isGoodsHighlighted(f.key)) highlightDiff[f.key] = true
    }
    // 顺序：**只有真的重排过才写**（PB 登录 cookie 有 4096 字节上限，见 stores/user.ts；
    // 全量字段名没重排就写是白占体积）。没重排写空数组、读取侧回落默认顺序。
    const order = goodsOrderedFields.value.map(f => f.key)
    const reordered
      = order.length !== SJ_DEFAULT_ORDER.length || order.some((key, i) => key !== SJ_DEFAULT_ORDER[i])

    userStore.savePreferences({
      sjGoodsVisibility: visibleDiff,
      sjGoodsHighlight: highlightDiff,
      sjGoodsOrder: reordered ? order : [],
    }).catch(error => {
      console.error('[singleJudge] 保存产品列设置失败:', error)
    })
  }

  /** 连点开关会高频触发，防抖后落库一次（口径与 GoodsInfo 一致） */
  let goodsSaveTimer: ReturnType<typeof setTimeout> | undefined
  function scheduleGoodsSave () {
    clearTimeout(goodsSaveTimer)
    goodsSaveTimer = setTimeout(() => {
      goodsSaveTimer = undefined
      persistGoodsPreferences()
    }, 400)
  }
  onBeforeUnmount(() => {
    /*
     * ⚠️ 还在防抖窗口里就卸载（改完设置立刻切页）时**必须立刻落库**：
     * 只 clearTimeout 等于把这次改动直接丢掉，而用户以为"改完就存上了"。
     */
    if (goodsSaveTimer !== undefined) {
      clearTimeout(goodsSaveTimer)
      goodsSaveTimer = undefined
      persistGoodsPreferences()
    }
  })

  function toggleGoodsVisible (key: string) {
    sjColVisible.value = { ...sjColVisible.value, [key]: !isGoodsVisible(key) }
    scheduleGoodsSave()
  }

  /** 高亮 = 这一列在表格里加粗 + 主色（只影响观感，不影响取值） */
  function toggleGoodsHighlight (key: string) {
    sjColHighlight.value = { ...sjColHighlight.value, [key]: !isGoodsHighlighted(key) }
    scheduleGoodsSave()
  }

  /** 恢复默认 = 回到本页默认列集、全部不高亮、顺序回字段清单（清空偏好） */
  function resetGoodsSettings () {
    sjColVisible.value = {}
    sjColHighlight.value = {}
    sjColOrder.value = []
    scheduleGoodsSave()
  }

  /** 面板里正在拖的项 / 拖到哪一项上面（只用于显示落点提示） */
  const goodsDragIndex = ref(-1)
  const goodsOverIndex = ref(-1)

  function onGoodsDragStart (index: number) {
    goodsDragIndex.value = index
  }

  function onGoodsDragOver (index: number) {
    goodsOverIndex.value = index
  }

  function onGoodsDragEnd () {
    goodsDragIndex.value = -1
    goodsOverIndex.value = -1
  }

  /**
   * 拖动排序。面板列的是**全部字段**（含被关掉的），下标与 goodsOrderedFields 一一对应，
   * 所以能直接挪 —— 不能拿表格实际渲染的列下标来算，那会把关掉的字段漏掉、插错位置。
   */
  function onGoodsDrop (index: number) {
    const from = goodsDragIndex.value
    onGoodsDragEnd()
    if (from < 0 || from === index) return
    /*
     * 面板下标只对应「面板字段」（部门规则可能藏掉中间若干列），落库存的是全量顺序 ——
     * 先按字段 key 换算出全量里的位置再 splice，直接拿面板下标动全量数组会错位（同 GoodsInfo）。
     */
    const panel = goodsPanelFields.value
    const fromKey = panel[from]?.key
    const toKey = panel[index]?.key
    if (!fromKey || !toKey || fromKey === toKey) return
    const order = goodsOrderedFields.value.map(f => f.key)
    const fromFull = order.indexOf(fromKey)
    const toFull = order.indexOf(toKey)
    if (fromFull === -1 || toFull === -1) return
    const [moved] = order.splice(fromFull, 1)
    order.splice(toFull, 0, moved)
    sjColOrder.value = order
    scheduleGoodsSave()
  }

  /** 设置弹窗（显隐 / 高亮 / 拖拽排序，版式照 GoodsInfo 的字段设置面板） */
  const goodsSettingsOpen = ref(false)

  /** 当前显示的产品列数（弹窗标题里的计数 chip） */
  const goodsVisibleCount = computed(() => goodsOrderedFields.value.filter(f => isGoodsVisible(f.key)).length)

  const headers = computed(() => [
    { title: '单号', key: 'orderNo', sortable: false, width: 150, nowrap: true, fixed: 'start' as const },
    // 产品行内列：列集/顺序由本页字段设置驱动（见 goodsHeaders）
    ...goodsHeaders.value,
    { title: '独立审批', key: 'title', sortable: false, nowrap: true },
    // 当前审批人 = 本环还没提交结论的成员（pendingMembers，即现在该谁办）；全员提交后显示 '—'
    { title: '当前审批人', key: 'approvers', sortable: false, nowrap: true, width: 110 },
    { title: '审批结论', key: 'history', sortable: false, nowrap: true, width: 220 },
    // 责任划分：本单最新原因决策对应的各部门摊责（与办理弹窗开头那块同一份实现）
    { title: '责任划分', key: 'respText', sortable: false, nowrap: true, width: 180 },
    { title: '进度', key: 'progress', sortable: false, align: 'center' as const, nowrap: true, width: 90 },
    { title: '状态', key: 'statusChip', sortable: false, nowrap: true, width: 100 },
    { title: '操作', key: 'action', sortable: false, align: 'center' as const, nowrap: true, width: 110, fixed: 'end' as const },
  ])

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
   * 当前审批人列的名字是否是我自己（按姓名匹配，与 pendingMembers 的姓名口径一致）：
   * 我的名字高亮显示，多人在办时一眼认出「该谁办」里有没有我。
   */
  function isMyName (name: string): boolean {
    const meName = String(userStore.member?.name ?? '').trim()
    return meName !== '' && name === meName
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
     * 产品数据（行内列）：order.expand.relation 过 toProductView 归一成中文 key 对象后，
     * 按 PRODUCT_FIELDS 清单收**非空值** —— 行上只带「这行真有值」的键，
     * 没关联产品 / 关联行没值的字段不出现在 goods 里（单元格显示 '—'）。
     * 偏好里的未知键兜底、列集判定都在展示侧（goodsHeaders），不在行数据里做。
     */
    const productView = toProductView(order.expand?.relation)
    const orderGoods: Record<string, unknown> = {}
    for (const f of PRODUCT_FIELDS) {
      const val = productView[f.key]
      if (val !== undefined && val !== null && String(val).trim() !== '') orderGoods[f.key] = val
    }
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

      /*
       * 行粒度 = **一个环节 × 一个成员一条**（2026-12-11 用户口径
       * 「同一环节的每个人员应该是一条，而不是所有人放在一起」）：
       * 多人环不再挤在一行里（当前审批人列一串名字、代批一次代整环），
       * 而是每个成员各占一行 —— 进度、状态、操作都按人独立。
       * 行 key 带成员名保证跨单唯一；提交仍按环的 stepId + by 对号落库。
       */
      /*
       * 已提交结论：渲染**全部**已到达环节（按环分组，只摆已提交的成员）——
       *   · 子流程模式 = 前面每一环全员结论（逐环带环名）+ 当前环已提交成员；
       *   · 单环节模式 = 同环全员已提交的（含我自己的，进度视图里本人结论同样算信息）。
       * 结构化成 history 数组，表格与弹窗各自组版式。抽出来降低 buildRow 复杂度。
       */
      const toEntry = (h: { name?: string, result?: string, resultLabel?: string, opinion?: string, at?: string }): HistoryEntry => ({
        name: h.name ?? '—',
        result: h.result ?? '',
        label: h.resultLabel || (h.result ? approvalResultLabel(h.result) : '—'),
        opinion: h.opinion?.trim() ?? '',
        // handled 派生数据把办理时间放在 at（见 types/approval 的 SubApprovalState），传给历史列表展示
        handled_at: h.at ?? '',
      })
      /** 组装行的「已提交结论」历史：前面各环（子流程）+ 当前环，只收已提交的 */
      const historyOf = (
        step?: NonNullable<SubApprovalState['steps']>[number],
        handled: Array<{ name?: string, result?: string, resultLabel?: string, opinion?: string, at?: string }> = [],
      ) => {
        const history: Array<{ step: string, entries: HistoryEntry[] }> = []
        // 这一环在环序列里的位置（前面环节的全员结论要进 history；空结论占位文案也按它分叉）
        const stepIdx = step ? (state.steps?.findIndex(st => st.id === step.id) ?? -1) : -1

        if (step) {
          // 前面每一环的已提交结论（串行游标下前面环节必然已全员收齐，历史按环分组展示）
          for (const st of state.steps?.slice(0, stepIdx) ?? []) {
            const entries = st.handled.filter(h => h.result).map(h => toEntry(h))
            if (entries.length > 0) history.push({ step: st.name, entries })
          }
        }

        // 当前环已提交的（单环节模式这里就是同环全员；子流程是本环已交的成员）
        const currentEntries = handled.filter(h => h.result).map(h => toEntry(h))
        if (currentEntries.length > 0) history.push({ step: step?.name ?? state.name, entries: currentEntries })
        return history
      }

      /** 行状态文案/颜色（utils/approvalFilters 的 APPROVAL_STAGE_META 同源口径） */
      const statusOf = (args: { isMine: boolean, myDone: boolean, stepDone: boolean, memberName: string }) => {
        let statusText = args.isMine ? '待我办理' : `待 ${args.memberName || '成员'} 提交`
        let statusColor = args.isMine ? 'warning' : 'info'
        if (args.myDone) {
          statusText = '我已提交'
          statusColor = 'success'
        } else if (args.stepDone) {
          statusText = '已完成'
          statusColor = 'teal'
        }
        return { statusText, statusColor }
      }

      /** 组装一行（子流程传 step + 成员，简单模式 step 缺省） */
      const buildRow = (
        member: ApprovalChainItem,
        step?: NonNullable<SubApprovalState['steps']>[number],
      ) => {
        const members = step?.members ?? state.members
        // 只摆「分配给我」的行；管理员以上看全部成员的行
        const isMine = myMemberOf([member]) !== undefined
        if (!isMine && !canSeeAll.value) return

        const handled = step?.handled ?? state.handled
        // 本行成员的办理情况（handled 与 members 同序、按姓名对号）
        const memberName = String(member.name ?? '').trim()
        const myEntry = meName && memberName === meName
          ? handled.find(h => h.name === meName && h.result)
          : undefined
        const doneCount = step?.doneCount ?? state.doneCount
        const total = members.length
        const stepDone = step?.done ?? state.done
        const stepUnlocked = step?.unlocked ?? true

        const history = historyOf(step, handled)

        let prevEmptyText = ''
        if (history.length === 0) {
          if (step) {
            const stepIdx = state.steps?.findIndex(st => st.id === step.id) ?? -1
            prevEmptyText = stepIdx > 0 ? '前面的环节还没有人提交' : '这是第一环，还没有结论'
          } else {
            prevEmptyText = '还没有成员提交结论'
          }
        }

        const myDone = !!myEntry
        // 只有环内成员能办：结论落库认的是环里的成员位；环要走完游标/并行解锁才可办
        const canHandle = isMine && !myDone && !stepDone && stepUnlocked
        /*
         * 超管代批（按行成员一人一条，2026-12-11 用户口径「每个人员应该是一条」）：
         * 环没办完、已解锁、这一行的成员还没提交时，可以代他一人提交结论
         * （onBehalfOf 只带他一个人，不再一次代整环）。
         * pendingMembers 现在是「本行成员的办理位」：没提交 = 该行成员名（当前审批人列显示他），
         * 提交过 = 空数组（该列显示 '—'）。
         */
        const memberSubmitted = handled.some(h => h.name === memberName && h.result)
        const pendingMembers = !memberSubmitted && memberName !== '' ? [memberName] : []
        const rowOverride = adminCanOverride.value && !stepDone && stepUnlocked
          && pendingMembers.length > 0
        const { statusText, statusColor } = statusOf({ isMine, myDone, stepDone, memberName })

        const myLabel = myEntry ? conclusionText(myEntry).replace(`${meName}：`, '') : ''
        // 结论选项：环节级优先、容器级兜底（没配则回落内置 通过/驳回）
        const stepOptions = step?.options ?? state.options

        next.push({
          // 行 key：单号 + 环 + 成员名（一环多人各一条，key 不再撞）
          key: `${order.id}::${step?.id ?? state.nodeId}::${memberName}`,
          orderId: order.id,
          orderNo: order.order_no ?? '',
          createdText: formatDate(order.created),
          goods: orderGoods,
          title: state.name,
          // 环名后面缀成员名：一行是谁的一眼可见（环内多人时不再挤成一格）
          stepLabel: step ? `${state.name} · ${step.name} · ${memberName}` : `${state.name} · ${memberName}`,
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
          // 代批按行成员一人代：不再把整环未提交名单塞进来
          pendingMembers: rowOverride ? [memberName] : [],
          finished: stepDone || myDone,
        })
      }

      if (state.steps?.length) {
        // 子流程模式：每一环 × 每个成员各一行（普通成员只见自己的行，管理员全部可见）
        for (const step of state.steps) {
          for (const member of step.members) {
            buildRow(member, step)
          }
        }
      } else {
        // 单环节模式：每个成员一行
        for (const member of state.members) {
          buildRow(member)
        }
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

/*
 * 当前审批人列：我自己名字的高亮（主色加粗）——多人未提交时一眼认出「这里也有我」。
 * 走主题 primary 令牌，深浅色主题自动适配。
 */
.sj-approvers-me {
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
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
 * 产品行内列单元格：nowrap（与列定义一致，超宽由表格滚动区横向滚动），
 * 高亮列加粗 + 主色（扫读时一眼抓住，只改观感不影响取值）。
 */
.sj-goods-cell {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sj-goods-hl {
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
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

/* —— 产品列设置弹窗 —— */
/*
 * 表头（.sj-col-head）与每一行（.sj-col-item）共用同一套网格：
 * 四列「手柄 / 字段 / 显示 / 高亮」上下对齐，后两列定宽（开关就那么宽），
 * 字段列吃掉剩余空间并允许省略号。数值照抄 GoodsInfo 的字段设置面板（$col-handle-width 等）。
 */
$sj-col-handle-width: 16px;
$sj-col-opt-width: 56px;

.sj-col-head,
.sj-col-item {
  display: grid;
  /* 手柄 / 字段 / 显示 / 高亮：字段列吃掉剩余空间 */
  grid-template-columns: $sj-col-handle-width minmax(0, 1fr) $sj-col-opt-width $sj-col-opt-width;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  /* 后两列的开关居中：grid 项一旦居中就按内容宽度算，v-input 上的 flex 属性在这里不起作用 */
  justify-items: center;
}

.sj-col-head {
  height: 28px;
  font-size: 12px;
  font-weight: 600;
}

/* 字段列占满整格、左对齐，否则标题会被一起"居中"成歪的 */
.sj-col-head__name,
.sj-col-item__title {
  justify-self: stretch;
  text-align: left;
}

.sj-col-item {
  height: 35px;
  border-radius: 6px;
  cursor: grab;
}

.sj-col-item:hover {
  background: rgba(var(--v-border-color), calc(var(--v-hover-opacity) * 0.5));
}

/* 拖动中：原位置变淡、落点画一条上边线 —— 不然完全看不出会插到哪 */
.sj-col-item--drag {
  opacity: 0.4;
}

.sj-col-item--over {
  box-shadow: inset 0 2px 0 rgb(var(--v-theme-primary));
}

/* 手柄只是示意「这一行可以拖」，真正的拖拽目标是整行（draggable 在 .sj-col-item 上） */
.sj-col-item__handle {
  justify-self: center;
  color: rgba(var(--v-theme-on-surface), 0.35);
}

/* min-width: 0 必须有：grid 子项默认 min-width:auto，长标题会把右边的开关挤出容器 */
.sj-col-item__title {
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sj-col-item__switch {
  justify-self: center;
}
</style>
