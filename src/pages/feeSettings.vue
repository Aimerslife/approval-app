<template>
  <v-container class="ig-page h-[calc(100vh-32px)] bg-app d-flex" fluid>
    <v-sheet class="fee-sheet card-border d-flex flex-column">
      <!-- 页头：PageHeader 统一三段式（图标/标题/描述） -->
      <PageHeader
        class="mt-1"
        description="亚马逊美国站 FBA 配送费率 + 批量清货 / 移除弃置处理费 · 单位：USD"
        icon="mdi-currency-usd"
        title="费用设置"
      />

      <div class="fee-scroll mt-3">
        <!-- 计价基准说明 -->
        <v-sheet class="fee-card">
          <div class="d-flex align-center ga-2">
            <v-icon color="primary" icon="mdi-information-outline" size="18" />
            <span class="text-[13px] font-weight-bold">计价基准</span>
          </div>

          <div class="d-flex flex-column ga-1 mt-2">
            <div v-for="note in baseNotes" :key="note.text" class="d-flex align-center ga-2">
              <v-icon :color="note.color" :icon="note.icon" size="15" />
              <span class="text-[12px] text-medium-emphasis" v-text="note.text" />
            </div>
          </div>
        </v-sheet>

        <!-- 费率表：三档商品类型 Tab 切换，单卡单表展示 -->
        <v-sheet id="fee-anchor-ship" class="fee-card mt-3">
          <div class="d-flex align-center ga-2 flex-wrap">
            <v-icon color="primary" icon="mdi-truck-fast" size="18" />
            <span class="text-[13px] font-weight-bold">FBA 配送费率</span>
            <span class="text-[12px] text-medium-emphasis">按件收取 · USD · 非旺季基准价 · 按商品类型切 Tab 查看</span>

            <v-chip v-if="targetTier" color="primary" size="x-small" variant="tonal">
              定位：{{ FBA_TIER_LABEL[targetTier] }}<template v-if="targetWeightG"> · {{ targetWeightG }} g</template>
            </v-chip>
          </div>

          <v-tabs v-model="activeTab" class="fee-tabs mt-3" color="primary" density="compact">
            <v-tab v-for="t in feeTabs" :key="t.key" :value="t.key">
              <v-icon :icon="t.icon" size="16" start />
              {{ t.title }}
            </v-tab>
          </v-tabs>

          <v-divider />

          <div class="pa-4">
            <div v-if="activeTabMeta.hint" class="mb-3">
              <span class="text-[12px] text-medium-emphasis" v-text="activeTabMeta.hint" />
            </div>

            <!-- 小标准件 / 大标准件：同构表格，按 Tab 切换数据 -->
            <v-table v-if="activeTab !== 'oversized'" class="fee-table" density="compact">
              <thead>
                <tr>
                  <th v-for="h in stdHeaders" :key="h" :class="h === stdHeaders[0] ? 'text-start' : 'text-end'">
                    {{ h }}
                  </th>
                </tr>
              </thead>

              <tbody>
                <tr v-for="row in activeStdRows" :key="row.label" :class="{ 'fee-target-row': isTargetStd(row) }">
                  <td class="fee-mono">{{ row.label }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.low.toFixed(2) }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.mid.toFixed(2) }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.high.toFixed(2) }}</td>
                </tr>
              </tbody>
            </v-table>

            <div v-if="activeTab === 'large'" class="d-flex align-center ga-2 mt-2">
              <v-icon color="warning" icon="mdi-plus-circle-outline" size="14" />
              <span class="text-[12px] text-medium-emphasis">1360.8 g 以上：按上档首重计，续重每 113.4 g（4 oz）加 $0.08</span>
            </div>

            <!-- 大件 / 超大件 -->
            <v-table v-if="activeTab === 'oversized'" class="fee-table" density="compact">
              <thead>
                <tr>
                  <th class="text-start">档位</th>
                  <th class="text-start">重量范围（克）</th>
                  <th class="text-end">&lt;$10</th>
                  <th class="text-end">$10 – $50</th>
                  <th class="text-end">&gt;$50</th>
                  <th class="text-start">续重规则</th>
                </tr>
              </thead>

              <tbody>
                <tr v-for="row in OVERSIZE_ROWS" :key="row.tier + row.range" :class="{ 'fee-target-row': row.tier + row.range === targetOversizeKey }">
                  <td>{{ row.tier }}</td>
                  <td class="fee-mono">{{ row.range }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.low }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.mid }}</td>
                  <td class="text-end fee-mono fee-amount">{{ row.high }}</td>
                  <td class="text-medium-emphasis">{{ row.extra }}</td>
                </tr>
              </tbody>
            </v-table>
          </div>
        </v-sheet>

        <!-- 批量清货（Liquidation）处理费：独立区块展示（损耗测算页方案 B 查表同源） -->
        <v-sheet id="fee-anchor-liquid" class="fee-card mt-3">
          <div class="d-flex align-center ga-2 flex-wrap">
            <v-icon color="primary" icon="mdi-recycle" size="18" />
            <span class="text-[13px] font-weight-bold">批量清货处理费</span>
            <span class="text-[12px] text-medium-emphasis">按件收取 · USD · 回收款另扣清算佣金（佣金率在「损耗测算」页可调）</span>
          </div>

          <div class="d-flex ga-6 mt-3 flex-wrap">
            <div class="liq-table-wrap">
              <div class="text-[12px] font-weight-bold mb-2">标准尺寸商品</div>

              <v-table class="fee-table" density="compact">
                <thead>
                  <tr>
                    <th class="text-start">发货重量</th>
                    <th class="text-end">按件收取的处理费</th>
                  </tr>
                </thead>

                <tbody>
                  <tr v-for="row in LIQ_STD_ROWS" :key="row.label">
                    <td>{{ row.label }}</td>
                    <td class="text-end fee-mono fee-amount">{{ tieredFeeText(row) }}</td>
                  </tr>
                </tbody>
              </v-table>
            </div>

            <div class="liq-table-wrap">
              <div class="text-[12px] font-weight-bold mb-2">大号大件 / 超大件 / 需特殊处理的商品</div>

              <v-table class="fee-table" density="compact">
                <thead>
                  <tr>
                    <th class="text-start">发货重量</th>
                    <th class="text-end">按件收取的处理费</th>
                  </tr>
                </thead>

                <tbody>
                  <tr v-for="row in LIQ_BULKY_ROWS" :key="row.label">
                    <td>{{ row.label }}</td>
                    <td class="text-end fee-mono fee-amount">{{ tieredFeeText(row) }}</td>
                  </tr>
                </tbody>
              </v-table>
            </div>
          </div>

          <div class="d-flex align-center ga-2 mt-2">
            <v-icon color="warning" icon="mdi-plus-circle-outline" size="14" />

            <span class="text-[12px] text-medium-emphasis">
              超重档续重不满 1 磅按 1 磅计（如大件 11.5 磅 = $1.90 + 2 × $0.20 = $2.30）
            </span>
          </div>
        </v-sheet>

        <!-- 移除 / 弃置处理费：独立区块展示（损耗测算页方案 C 的参考口径） -->
        <v-sheet id="fee-anchor-removal" class="fee-card mt-3">
          <div class="d-flex align-center ga-2 flex-wrap">
            <v-icon color="primary" icon="mdi-delete-outline" size="18" />
            <span class="text-[13px] font-weight-bold">移除 / 弃置处理费</span>
            <span class="text-[12px] text-medium-emphasis">按件收取 · USD · 每件商品的移除或弃置费用</span>
          </div>

          <div class="d-flex ga-6 mt-3 flex-wrap">
            <div class="liq-table-wrap">
              <div class="text-[12px] font-weight-bold mb-2">标准尺寸商品</div>

              <v-table class="fee-table" density="compact">
                <thead>
                  <tr>
                    <th class="text-start">发货重量</th>
                    <th class="text-end">每件移除/弃置费用</th>
                  </tr>
                </thead>

                <tbody>
                  <tr v-for="row in REMOVAL_STD_ROWS" :key="row.label">
                    <td>{{ row.label }}</td>
                    <td class="text-end fee-mono fee-amount">{{ tieredFeeText(row) }}</td>
                  </tr>
                </tbody>
              </v-table>
            </div>

            <div class="liq-table-wrap">
              <div class="text-[12px] font-weight-bold mb-2">大号大件 / 超大件 / 需特殊处理的商品</div>

              <v-table class="fee-table" density="compact">
                <thead>
                  <tr>
                    <th class="text-start">发货重量</th>
                    <th class="text-end">每件移除/弃置费用</th>
                  </tr>
                </thead>

                <tbody>
                  <tr v-for="row in REMOVAL_BULKY_ROWS" :key="row.label">
                    <td>{{ row.label }}</td>
                    <td class="text-end fee-mono fee-amount">{{ tieredFeeText(row) }}</td>
                  </tr>
                </tbody>
              </v-table>
            </div>
          </div>

          <div class="d-flex align-center ga-2 mt-2">
            <v-icon color="warning" icon="mdi-plus-circle-outline" size="14" />

            <span class="text-[12px] text-medium-emphasis">
              超重档续重不满 1 磅按 1 磅计（如大件 11.5 磅 = $14.32 + 2 × $1.06 = $16.44）
            </span>
          </div>
        </v-sheet>
      </div>
    </v-sheet>
  </v-container>
</template>

<script lang="ts" setup>
  import type { FbaTier, StdFeeRow, TieredFeeRow } from '@/utils/fbaFees'
  import { computed, ref, watch } from 'vue'
  import PageHeader from '@/components/PageHeader.vue'
  import { FBA_TIER_LABEL, inferTier, LARGE_STD_ROWS, LIQ_BULKY_ROWS, LIQ_STD_ROWS, OVERSIZE_ROWS, REMOVAL_BULKY_ROWS, REMOVAL_STD_ROWS, SMALL_STD_ROWS } from '@/utils/fbaFees'

  /**
   * 费用设置：维护亚马逊美国站 FBA 配送费率表（静态参考数据）。
   *
   * 数据口径（2026）：
   * · 重量档已按 1 oz = 28.35 g、1 lb = 453.6 g 换算成克；
   * · 金额为非旺季基准价（USD/件），旺季在此之上约 +$0.32/件，
   *   实收还要再叠加 3.5% 燃油附加费 —— 见页首「计价基准」。
   * 费率数字**只此一份**：存在 utils/fbaFees.ts，「测算」页（lossCalc）的
   * 方案 A/B 配送费查表共用同一份 —— 本页只负责展示。
   */

  /** 标准件表（小/大）共用的表头 */
  const stdHeaders = ['计费重量（克）', '<$10', '$10 – $50', '>$50']

  /** 页首「计价基准」说明行 */
  const baseNotes = [
    { icon: 'mdi-scale', color: 'primary', text: '重量档已按 1 oz = 28.35 g、1 lb = 453.6 g 换算为克' },
    { icon: 'mdi-calendar-range', color: 'primary', text: '金额为 2026 非旺季基准价（USD / 件）' },
    { icon: 'mdi-trending-up', color: 'warning', text: '旺季（约 10 – 12 月）在基准价上叠加约 +$0.32 / 件' },
    { icon: 'mdi-gas-station', color: 'warning', text: '实收另叠加 3.5% 燃油附加费' },
  ] as const

  /** 费率表 Tab：三档商品类型共用一个卡片切换展示 */
  type FeeTabKey = 'small' | 'large' | 'oversized'

  const activeTab = ref<FeeTabKey>('small')

  const feeTabs: { key: FeeTabKey, title: string, icon: string, hint?: string }[] = [
    { key: 'small', title: '小标准件', icon: 'mdi-package-variant-closed', hint: '≤ 38.1 × 30.5 × 1.9 cm 且 ≤ 453.6 g · 非服装类' },
    { key: 'large', title: '大标准件', icon: 'mdi-package-variant', hint: '计费重量上限 9071.8 g（20 lb）' },
    { key: 'oversized', title: '大件 / 超大件', icon: 'mdi-truck-delivery-outline' },
  ]

  const activeTabMeta = computed(() => feeTabs.find(t => t.key === activeTab.value) ?? feeTabs[0])

  const route = useRoute()

  /**
   * 测算页跳过来时除 anchor 外还会带 tier / weightG（见 lossCalc 的 goFeeSetting）：
   * · tier 用 fbaFees 的 FbaTier 口径，映射到本页三个 Tab；
   * · weightG 用来定位落在哪一行重量档，标准件按上限匹配、大件按区间匹配。
   * 没带 tier 时按 weightG 推断，都没有就不切 Tab、不高亮（保持原行为）。
   */
  const FEE_TAB_OF_TIER: Record<FbaTier, FeeTabKey> = {
    smallStd: 'small',
    largeStd: 'large',
    oversizeSmall: 'oversized',
    oversizeLarge: 'oversized',
    oversizeXL: 'oversized',
  }
  const targetTier = ref<FbaTier | null>(null)
  const targetWeightG = ref<number | null>(null)

  function isFbaTier (value: string): value is FbaTier {
    return value in FEE_TAB_OF_TIER
  }

  function applyTierQuery () {
    const rawTier = String(route.query.tier ?? '').trim()
    const rawWeight = Number(route.query.weightG)
    const weightG = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : null
    const tier = isFbaTier(rawTier) ? rawTier : (weightG ? inferTier(weightG) : null)
    targetTier.value = tier
    targetWeightG.value = tier ? weightG : null
    if (tier) {
      activeTab.value = FEE_TAB_OF_TIER[tier]
    }
  }

  watch(() => [route.query.tier, route.query.weightG], applyTierQuery, { immediate: true })

  const targetStdLabel = computed(() => {
    const tier = targetTier.value
    const weightG = targetWeightG.value
    if (!tier || weightG == null) return ''
    const tab = FEE_TAB_OF_TIER[tier]
    if (tab !== activeTab.value || (tab !== 'small' && tab !== 'large')) return ''
    const rows = tab === 'small' ? SMALL_STD_ROWS : LARGE_STD_ROWS
    return rows.find(r => weightG <= r.max)?.label ?? ''
  })

  function isTargetStd (row: StdFeeRow): boolean {
    return !!targetStdLabel.value && row.label === targetStdLabel.value
  }

  function weightInRange (weightG: number, range: string): boolean {
    const nums = range.match(/[\d,]+(?:\.\d+)?/g)?.map(s => Number(s.replace(/,/g, ''))) ?? []
    if (range.startsWith('>') && nums.length === 1) {
      return weightG > nums[0]!
    }
    if (nums.length >= 2) {
      return weightG > nums[0]! && weightG <= nums[1]!
    }
    if (nums.length === 1) {
      return weightG <= nums[0]!
    }
    return true
  }

  const targetOversizeKey = computed(() => {
    const tier = targetTier.value
    if (!tier || FEE_TAB_OF_TIER[tier] !== 'oversized' || activeTab.value !== 'oversized') return ''
    const candidates = OVERSIZE_ROWS.filter(r => r.tier === FBA_TIER_LABEL[tier])
    if (candidates.length === 0) return ''
    const weightG = targetWeightG.value
    const row = weightG == null
      ? candidates[0]!
      : (candidates.find(r => weightInRange(weightG, r.range)) ?? candidates[0]!)
    return row.tier + row.range
  })

  /**
   * 锚点直达：损耗测算页查表值旁的「调整」图标跳进来时带 ?anchor=ship|liquid|removal，
   * 滚动定位到对应费率区块（id 见模板三个 v-sheet 的 fee-anchor-*）。
   */
  onMounted(() => {
    const anchor = String(route.query.anchor ?? '').trim()
    if (!anchor) return
    void nextTick(() => {
      document.getElementById(`fee-anchor-${anchor}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  })

  /** 小/大标准件为同构表格，按 Tab 取对应行数据（费率单源：utils/fbaFees.ts） */
  const activeStdRows = computed(() => (activeTab.value === 'large' ? LARGE_STD_ROWS : SMALL_STD_ROWS))

  /** 清算/弃置处理费单元格文案：固定档显示单价，超重档显示「基价 + 续重/磅」 */
  function tieredFeeText (row: TieredFeeRow): string {
    return row.perLb > 0 ? `$${row.base.toFixed(2)} + $${row.perLb.toFixed(2)}/磅` : `$${row.base.toFixed(2)}`
  }
</script>

<style lang="scss" scoped>
/*
 * 风格走 Indigo Grid (ig) 体系：ig-page 网格底 + card-border 卡片 + ig-header 标题，
 * 颜色走 ig 令牌 / Vuetify 主题变量，深浅色自动切换。
 */

.fee-sheet {
  flex: 1 1 auto;
  margin: 0 auto;
  padding: 22px 24px;
  overflow: hidden;
}

/* 页头固定，表卡区域内部滚动 */
.fee-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.fee-card {
  padding: 16px 18px;
  border: 1px solid var(--ig-line);
  border-radius: var(--ig-radius);
  background: var(--ig-surface);
}

/* Tab 栏：字号与卡内表格协调 */
.fee-tabs :deep(.v-tab) {
  font-size: 13px;
  letter-spacing: normal;
}

/* 批量清货两张表并排：窄屏自动换行堆叠 */
.liq-table-wrap {
  flex: 1 1 300px;
  min-width: 260px;
}

/* 费率表：紧凑 + 等宽数字列 */
.fee-table :deep(th) {
  color: var(--ig-text-dim);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.fee-table :deep(td) {
  font-size: 12.5px;
}

.fee-mono {
  font-family: ui-monospace, 'SF Mono', 'Cascadia Mono', Consolas, monospace;
  white-space: nowrap;
}

/* 金额列弱强调：加粗但不抢色 */
.fee-amount {
  font-weight: 600;
}

/* 从损耗测算跳转过来时高亮目标重量档 */
.fee-target-row > td {
  background: rgba(var(--v-theme-primary), 0.08);
}

.fee-target-row > td:first-child {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
}
</style>
