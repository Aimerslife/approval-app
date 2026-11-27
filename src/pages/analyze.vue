<template>
  <!-- 损耗分析看板（docs/损耗数据分析文档.md §5 看板区块；演示数据 mockDiscardRows）
       图表组件按 main.ts 约定页面局部引入（不挂全局），apexcharts v4+ 样式独立 CSS 也要单独 import -->
  <div class="ig-page an-page">
    <!-- 设计系统页头（紧凑档） -->
    <header class="ig-header ig-header--dense">
      <div class="ig-header-main">
        <div class="ig-hero-line" />
        <div class="d-flex gap-3">
          <h1 class="ig-title ig-title--sm">损耗<span class="ig-hl">数据分析</span></h1>
          <span class="ig-eyebrow"><span class="ig-pulse" />数据分析</span>
        </div> 
        <div class="ig-meta-row">
          <span class="ig-tag">演示数据 · mockDiscardRows（种子 20261126）</span>
          <span class="ig-tag">口径层 discardAnalytics · 纯函数</span>
        </div>
      </div>
    </header>

    <div class="an-body">
      <div class="an-inner">
        <!-- ① 汇总卡（文档 §5.1）：SKU 数 / 量 / 金额 / 金额占比 -->
        <div class="an-kpis">
          <div v-for="k in kpiCards" :key="k.label" class="ig-card kpi">
            <span class="kpi-label">{{ k.label }}</span>
            <span class="kpi-value" :class="k.toneClass">{{ k.value }}</span>
            <span class="kpi-dim">{{ k.dim }}</span>
          </div>
        </div>

        <!-- 口径守卫（文档 §3.1 一致性校验）+ 风险概览 -->
        <div class="an-guard">
          <span class="ig-pill" :class="consistencyOk ? 'ig-pill--ok' : 'ig-pill--bad'">
            <span class="guard-dot" />
            {{ consistencyText }}
          </span>

          <span class="ig-tag">深库龄金额占比 {{ pct(risk.deepAmountShare) }}（&gt;30% 为高危线）</span>
          <span class="ig-tag">1 年以上金额占比 {{ pct(risk.yearPlusAmountShare) }}</span>
          <span class="ig-tag">预估弃置损耗 <b class="est-inline">{{ money(lossTotal) }}</b><i class="est-badge">估</i></span>
          <span class="ig-tag">高危 SKU <b>{{ risk.highCount }}</b> 个</span>
        </div>

        <!-- ② 库龄结构（数量柱 + 金额线双轴） / ③ 去化月数分布 -->
        <div class="an-2col">
          <div class="ig-card an-panel">
            <div class="an-panel-head">
              <span class="an-panel-title">库龄结构</span>
              <span class="an-panel-sub">5 档数量 × 金额 · 金额右移 = 仓租费加速</span>
            </div>

            <VueApexCharts
              height="300"
              :options="ageChartOptions"
              :series="ageChartSeries"
              type="bar"
            />
          </div>

          <div class="ig-card an-panel">
            <div class="an-panel-head">
              <span class="an-panel-title">去化月数分布</span>
              <span class="an-panel-sub">按当前动销速度卖完库存的月数 · 分档计数</span>
            </div>

            <VueApexCharts
              height="300"
              :options="sellThroughOptions"
              :series="sellThroughSeries"
              type="bar"
            />
          </div>
        </div>

        <!-- ④ 品类/团队/店铺排行（可切维度 TopN） / ⑤ 处置漏斗 -->
        <div class="an-2col">
          <div class="ig-card an-panel">
            <div class="an-panel-head an-panel-head--split">
              <div>
                <span class="an-panel-title">排行 · 待评估金额 Top8</span>
                <span class="an-panel-sub">Top3 集中度 &gt;50% = 结构性问题</span>
              </div>

              <div class="ig-seg an-seg">
                <button
                  v-for="(label, dim) in RANK_DIM_LABELS"
                  :key="dim"
                  class="ig-seg-btn"
                  :class="{ 'ig-seg-btn--on': rankDim === dim }"
                  type="button"
                  @click="rankDim = dim"
                >
                  {{ label }}
                </button>
              </div>
            </div>

            <VueApexCharts
              height="320"
              :options="rankOptions"
              :series="rankSeries"
              type="bar"
            />
          </div>

          <div class="ig-card an-panel">
            <div class="an-panel-head">
              <span class="an-panel-title">处置漏斗</span>
              <span class="an-panel-sub">待评估 → 已评估 → 结论分布 · SKU 级</span>
            </div>

            <VueApexCharts
              height="320"
              :options="funnelOptions"
              :series="funnelSeries"
              type="bar"
            />

            <div class="an-funnel-foot">
              <span class="ig-tag">评估完成率 {{ pct(funnelRate) }}</span>
              <span class="ig-tag">弃置+回收占比 {{ pct(disposalShare) }}（异常高 = 前端选品失误）</span>
            </div>
          </div>
        </div>

        <!-- ⑥ 风险明细表：按预估损耗（估）降序 -->
        <div class="ig-card an-panel">
          <div class="an-panel-head">
            <span class="an-panel-title">风险明细 · Top10</span>

            <span class="an-panel-sub">
              按预估损耗金额降序 · 回款连降 + 去化≥24 月 + 深库龄三命中者优先处置
              <i class="est-badge">估</i>
            </span>
          </div>

          <v-data-table
            class="an-table"
            density="compact"
            :headers="riskHeaders"
            hide-default-footer
            :items="riskTop"
            :items-per-page="-1"
          >
            <template #item.sku="{ item }">
              <div class="an-sku">
                <span class="an-sku-code">{{ item.row.sku }}</span>
                <span class="an-sku-name">{{ item.row.product_name }}</span>
              </div>
            </template>

            <template #item.category1="{ item }">
              <span class="an-cat">{{ item.category1 }}</span>
            </template>

            <template #item.qty="{ item }">
              <span class="an-num">{{ fmtWan(item.qty, 0) }}</span>
            </template>

            <template #item.amount="{ item }">
              <span class="an-num">{{ money(item.amount) }}</span>
            </template>

            <template #item.months="{ item }">
              <span :class="{ 'an-warn-num': item.months !== null && item.months >= 24 }">
                {{ item.months !== null ? monthsText(item.months) : '无销量' }}
              </span>
            </template>

            <template #item.yearPlusShare="{ item }">
              <div class="an-share">
                <div class="an-share-bar">
                  <div
                    class="an-share-fill"
                    :style="{ width: pct(item.yearPlusShare), background: shareColor(item.yearPlusShare) }"
                  />
                </div>

                <span>{{ pct(item.yearPlusShare) }}</span>
              </div>
            </template>

            <template #item.lossEstimate="{ item }">
              <span class="an-loss">{{ money(item.lossEstimate) }}</span>
              <i class="est-badge">估</i>
            </template>

            <template #item.level="{ item }">
              <span class="an-level" :class="`an-level--${item.level}`">{{ levelLabel(item.level) }}</span>
            </template>

            <template #item.refundTrend="{ item }">
              <span class="an-trend" :class="{ 'an-trend--down': isDeclining(item.row) }">
                {{ isDeclining(item.row) ? '连降 3 月' : '波动' }}
              </span>
            </template>
          </v-data-table>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import type { ApexOptions } from 'apexcharts'
  import { computed, ref } from 'vue'
  // 页面局部引入（main.ts 约定：不挂全局）；v4+ 样式为独立 CSS
  import VueApexCharts from 'vue3-apexcharts'
  import { useTheme } from 'vuetify'
  import {
    AGE_BUCKETS,
    CONSISTENCY_WARN,
    type DiscardRow,
    disposalFunnel,
    RANK_DIM_LABELS,
    rankBy,
    type RankDim,
    type RiskItem,
    type RiskLevel,
    riskMetrics,
    sellThroughBuckets,
    stockSummary,
  } from '../utils/discardAnalytics'
  import { mockDiscardRows, mockDisposalEvaluations } from '../utils/mockDiscardRows'
  import 'apexcharts/dist/apexcharts.css'

  /* ---------------------------------------------------------------- */
  /* 数据层：mock 生成（种子固定 → 图表形态可复现）；接真实数据时只换这里  */
  /* ---------------------------------------------------------------- */
  const rows: DiscardRow[] = mockDiscardRows()
  const evals = mockDisposalEvaluations(rows)

  const summary = stockSummary(rows)
  const buckets = sellThroughBuckets(rows)
  const risk = riskMetrics(rows)
  const funnel = disposalFunnel(rows, evals)

  const rankDim = ref<RankDim>('category1')
  const rankItems = computed(() => rankBy(rows, rankDim.value).slice(0, 8))
  const lossTotal = risk.items.reduce((s, i) => s + i.lossEstimate, 0)

  /* 一致性守卫（文档 §3.1：偏差 <2% 视为通过） */
  const worstDeviation = Math.max(summary.qtyDeviation, summary.amountDeviation)
  const consistencyOk = worstDeviation < CONSISTENCY_WARN
  const consistencyText = consistencyOk
    ? `数据一致性 PASS（数量 ${pctOf(worstDeviation)} / 金额 ${pctOf(summary.amountDeviation)}）`
    : `数据一致性告警（偏差 ${pctOf(worstDeviation)} ≥ 2%）· 该批次打标降权`

  const funnelRate = funnel.length > 0 ? funnel[1]!.count / funnel[0]!.count : 0
  const disposalShare = (() => {
    const evaluated = funnel[1]!.count || 1
    const out = (funnel.find(s => s.label === '弃置')?.count ?? 0) + (funnel.find(s => s.label === '回收')?.count ?? 0)
    return out / evaluated
  })()

  /* ---------------------------------------------------------------- */
  /* 展示格式化                                                        */
  /* ---------------------------------------------------------------- */
  function pctOf (v: number) {
    return `${(v * 100).toFixed(1)}%`
  }
  function pct (v: number) {
    return pctOf(v)
  }
  function fmtWan (v: number, digits = 1) {
    if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(2)} 亿`
    if (Math.abs(v) >= 1e4) return `${(v / 1e4).toFixed(digits)} 万`
    return v.toLocaleString('zh-CN')
  }
  function money (v: number) {
    return `¥${fmtWan(v)}`
  }

  const kpiCards = computed(() => [
    { label: '待评估 SKU 数', value: String(summary.skuCount), dim: `全部 ${summary.rowCount} 行`, toneClass: '' },
    { label: '待评估库存量', value: fmtWan(summary.qtyTotal), dim: '件', toneClass: '' },
    { label: '待评估库存金额', value: money(summary.amountTotal), dim: `全库存 ${money(summary.amountAll)}`, toneClass: '' },
    { label: '待评估金额占比', value: pct(summary.amountShare), dim: '环比 +5pct 触发管理层预警', toneClass: summary.amountShare > 0.5 ? 'kpi-value--hot' : '' },
  ])

  /* ---------------------------------------------------------------- */
  /* 主题感知：图表颜色跟随 Vuetify 明暗主题                            */
  /* ---------------------------------------------------------------- */
  const theme = useTheme()
  const isDark = computed(() => theme.current.value.dark)
  const css = (name: string) => `var(--ig-${name})`

  const baseOptions = computed<Partial<ApexOptions>>(() => ({
    chart: {
      fontFamily: 'inherit',
      foreColor: 'var(--ig-text-dim)',
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { speed: 450 },
    },
    dataLabels: { enabled: false },
    grid: {
      borderColor: 'var(--ig-grid-line)',
      strokeDashArray: 4,
      xaxis: { lines: { show: false } },
    },
    tooltip: { theme: isDark.value ? 'dark' : 'light' },
    legend: { fontSize: '12px', markers: { size: 6 } },
  }))

  /* ---------------- 库龄结构：数量柱 + 金额线（双轴） ---------------- */
  const ageChartSeries = [
    { name: '数量（件）', type: 'column' as const, data: summary.ageQty },
    { name: '金额（万元）', type: 'line' as const, data: summary.ageAmount.map(v => +(v / 1e4).toFixed(1)) },
  ]
  const ageChartOptions = computed<Partial<ApexOptions>>(() => ({
    ...baseOptions.value,
    chart: { ...baseOptions.value.chart!, stacked: false },
    colors: [css('series-1'), css('series-3')],
    stroke: { width: [0, 3], curve: 'smooth' },
    markers: { size: 4, strokeWidth: 0 },
    xaxis: { categories: AGE_BUCKETS.map(b => b.label), axisBorder: { color: 'var(--ig-line)' }, axisTicks: { color: 'var(--ig-line)' } },
    yaxis: [
      { title: { text: '件' }, labels: { formatter: v => fmtWan(v, 0) } },
      { title: { text: '万元' }, opposite: true, labels: { formatter: v => `${v.toFixed(0)} 万` } },
    ],
    tooltip: { ...baseOptions.value.tooltip!, y: { formatter: (v: number, o?: { seriesIndex?: number }) => o?.seriesIndex === 1 ? money(v * 1e4) : `${fmtWan(v, 0)} 件` } },
  }))

  /* ---------------- 去化月数分布（6 档柱状） ---------------- */
  const sellThroughSeries = [{ name: 'SKU 数', data: buckets.map(b => b.count) }]
  const sellThroughOptions = computed<Partial<ApexOptions>>(() => ({
    ...baseOptions.value,
    colors: [css('series-2')],
    plotOptions: { bar: { borderRadius: 6, columnWidth: '56%', distributed: true } },
    xaxis: { categories: buckets.map(b => b.label), axisBorder: { color: 'var(--ig-line)' }, axisTicks: { color: 'var(--ig-line)' } },
    yaxis: { labels: { formatter: (v: number) => String(Math.round(v)) } },
    tooltip: { ...baseOptions.value.tooltip!, y: { formatter: (v: number, o?: { dataPointIndex?: number }) => `${v} 个 SKU · ${money(buckets[o?.dataPointIndex ?? 0]?.amount ?? 0)}` } },
  }))

  /* ---------------- 排行（横向 bar，维度切换） ---------------- */
  const rankSeries = computed(() => [{ name: '待评估金额（万元）', data: rankItems.value.map(i => +(i.amount / 1e4).toFixed(1)) }])
  const rankOptions = computed<Partial<ApexOptions>>(() => ({
    ...baseOptions.value,
    colors: [css('series-1')],
    plotOptions: { bar: { borderRadius: 6, horizontal: true, barHeight: '58%' } },
    xaxis: { categories: rankItems.value.map(i => i.key), labels: { formatter: (v: string | number) => `${v} 万` } },
    tooltip: { ...baseOptions.value.tooltip!, y: { formatter: (v: number, o?: { dataPointIndex?: number }) => {
      const it = rankItems.value[o?.dataPointIndex ?? 0]; return it ? `${money(it.amount)} · ${it.skuCount} SKU · ${fmtWan(it.qty, 0)} 件` : ''
    } } },
  }))

  /* ---------------- 处置漏斗（横向 bar，倒序让「待评估」在顶） ---------------- */
  const funnelReversed = [...funnel].reverse()
  const funnelSeries = [{ name: 'SKU 数', data: funnelReversed.map(s => s.count) }]
  const funnelOptions = computed<Partial<ApexOptions>>(() => ({
    ...baseOptions.value,
    colors: [(v: { dataPointIndex: number }) => (v.dataPointIndex >= 2 ? css('series-5') : (v.dataPointIndex === 1 ? css('series-2') : css('series-1')))],
    plotOptions: { bar: { borderRadius: 6, horizontal: true, barHeight: '62%' } },
    xaxis: { categories: funnelReversed.map(s => s.label), labels: { formatter: (v: number) => String(Math.round(v)) } },
    tooltip: { ...baseOptions.value.tooltip!, y: { formatter: (v: number, o?: { dataPointIndex?: number }) => {
      const st = funnelReversed[o?.dataPointIndex ?? 0]; return st ? `${v} SKU · ${fmtWan(st.qty, 0)} 件 · ${money(st.amount)}` : ''
    } } },
  }))

  /* ---------------- 风险明细表 ---------------- */
  /* TopN 行展开平字段：RiskItem 的业务值都在 row 子对象上，
     平铺出来既让 headers key 保持简单（避免嵌套 slot 名），也方便列内格式化 */
  const riskTop = computed(() => risk.items.slice(0, 10).map(i => ({
    ...i,
    qty: i.row.qty_total,
    amount: i.row.amount_total,
    category1: i.row.category1,
  })))

  const riskHeaders = [
    { title: 'SKU / 品名', key: 'sku', sortable: false },
    { title: '品类', key: 'category1', sortable: false },
    { title: '库存量', key: 'qty', sortable: false },
    { title: '库存金额', key: 'amount', sortable: false },
    { title: '去化月数', key: 'months', sortable: false },
    { title: '回款趋势', key: 'refundTrend', sortable: false },
    { title: '1 年以上金额占比', key: 'yearPlusShare', sortable: false },
    { title: '预估损耗', key: 'lossEstimate', sortable: false },
    { title: '预警', key: 'level', sortable: false },
  ] as const

  function levelLabel (l: RiskLevel) {
    return l === 'high' ? '高' : (l === 'medium' ? '中' : '低')
  }
  /** 呆滞库存动销极慢时月数会到几千，精确到 1 位既难读也无意义：≥100 封顶显示 */
  function monthsText (m: number) {
    if (m >= 100) return '≥ 100 月'
    if (m >= 24) return `${Math.round(m)} 月`
    return `${m.toFixed(1)} 月`
  }
  function isDeclining (r: DiscardRow) {
    return r.sku_refund_m1 < r.sku_refund_m2 && r.sku_refund_m2 < r.sku_refund_m3
  }
  function shareColor (v: number) {
    if (v > 0.6) return 'var(--ig-danger)'
    if (v > 0.3) return 'var(--ig-warning)'
    return 'var(--ig-series-2)'
  }
</script>

<style scoped>
  /* 页面骨架：原占位页锁定 100vh 的空态布局改为「页头固定 + 内容区滚动」 */
  .an-page {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 32px);
  }

  .an-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 20px 28px;
  }

  .an-inner {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  /* ---- 汇总卡行 ---- */
  .an-kpis {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .kpi {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px 16px;
    position: relative;
    overflow: hidden;
  }

  /* 卡片左上角的装饰渐变角标（呼应页头 hero-line） */
  .kpi::before {
    content: '';
    position: absolute;
    inset: 0 auto auto 0;
    width: 44px;
    height: 3px;
    background: linear-gradient(90deg, var(--ig-primary), var(--ig-accent));
    border-radius: 0 0 999px 0;
    opacity: 0.85;
  }

  .kpi-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ig-text-faint);
  }

  .kpi-value {
    font-size: 26px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: var(--ig-text);
    font-variant-numeric: tabular-nums;
  }

  .kpi-value--hot {
    color: var(--ig-danger);
  }

  .kpi-dim {
    font-size: 11px;
    color: var(--ig-text-faint);
  }

  /* ---- 守卫行 ---- */
  .an-guard {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .ig-pill--ok {
    background: color-mix(in srgb, var(--ig-success) 12%, transparent);
    color: var(--ig-success);
  }

  .ig-pill--bad {
    background: var(--ig-danger-soft);
    color: var(--ig-danger);
  }

  .guard-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentcolor;
  }

  .an-guard .ig-tag b {
    color: var(--ig-text);
  }

  /* 「估」徽章：口径层约定（文档 §3.3：估类指标必须带标识，防止被读成决算数） */
  .est-badge {
    display: inline-grid;
    place-items: center;
    width: 15px;
    height: 15px;
    margin-left: 4px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--ig-warning) 16%, transparent);
    color: var(--ig-warning);
    font-size: 10px;
    font-style: normal;
    font-weight: 800;
    vertical-align: 2px;
  }

  .est-inline {
    font-weight: 700;
  }

  /* ---- 图表两列布局 ---- */
  .an-2col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }

  .an-panel {
    padding: 16px 16px 8px;
    min-width: 0;
  }

  .an-panel-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 6px;
  }

  .an-panel-head--split {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .an-panel-title {
    font-size: 15px;
    font-weight: 800;
    color: var(--ig-text);
  }

  .an-panel-sub {
    font-size: 12px;
    color: var(--ig-text-faint);
  }

  .an-seg {
    margin-top: 0;
    transform: scale(0.92);
    transform-origin: right top;
  }

  .an-funnel-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 4px 4px 10px;
  }

  /* ---- 风险明细表 ---- */
  .an-table {
    background: transparent;
    color: var(--ig-text-dim);
    font-size: 12.5px;
  }

  .an-sku {
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .an-sku-code {
    font-weight: 700;
    color: var(--ig-text);
    font-variant-numeric: tabular-nums;
  }

  .an-sku-name {
    font-size: 11.5px;
    color: var(--ig-text-faint);
  }

  .an-warn-num {
    color: var(--ig-danger);
    font-weight: 700;
  }

  .an-cat {
    color: var(--ig-text-dim);
  }

  .an-num {
    font-variant-numeric: tabular-nums;
  }

  .an-loss {
    font-weight: 700;
    color: var(--ig-text);
    font-variant-numeric: tabular-nums;
  }

  .an-share {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 120px;
  }

  .an-share-bar {
    flex: 1;
    height: 6px;
    border-radius: 999px;
    background: var(--ig-grid-line);
    overflow: hidden;
  }

  .an-share-fill {
    height: 100%;
    border-radius: 999px;
  }

  .an-trend--down {
    color: var(--ig-danger);
    font-weight: 600;
  }

  .an-level {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
  }

  .an-level--high {
    background: var(--ig-danger-soft);
    color: var(--ig-danger);
  }

  .an-level--medium {
    background: color-mix(in srgb, var(--ig-warning) 12%, transparent);
    color: var(--ig-warning);
  }

  .an-level--low {
    background: color-mix(in srgb, var(--ig-success) 10%, transparent);
    color: var(--ig-success);
  }

  /* v-data-table 与 ig 表面融合：去默认底色与分隔线风格 */
  .an-table :deep(.v-data-table__wrapper) {
    background: transparent;
  }

  .an-table :deep(table) {
    background: transparent;
  }

  .an-table :deep(th) {
    color: var(--ig-text-faint) !important;
    font-size: 11.5px;
    font-weight: 700;
    text-transform: none;
  }

  .an-table :deep(td) {
    border-bottom: 1px solid var(--ig-grid-line) !important;
    color: var(--ig-text-dim);
  }

  .an-table :deep(tr:hover td) {
    background: var(--ig-surface-2) !important;
  }

  /* ---- 响应式 ---- */
  @media (max-width: 900px) {
    .an-kpis {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .an-2col {
      grid-template-columns: 1fr;
    }
  }
</style>
