<template>
  <div class="lc-wrap">
    <div v-if="card">
      <!-- 一行简略：最佳方案（自然语句描述结论）+ 右侧两个动作 -->
      <div class="d-flex align-center ga-2">
        <div class="lc-best" :class="calcBest.cls" :title="calcBest.title">
          <div class="text-[13px] font-weight-medium text-truncate">
            <span class="text-grey-darken-1 text-[12px]">{{ calcBest.label }}：</span>
            <template v-if="calcBest.qty != null">{{ calcBest.value }}全部 {{ calcBest.qty }} 件，单件损益 {{ calcBest.unitText }}，合计 {{ calcBest.total }}</template>
            <template v-else>{{ calcBest.value }}</template>
          </div>
        </div>

        <v-spacer />

        <v-btn color="primary" size="x-small" variant="text" @click="expanded = !expanded">
          {{ expanded ? '收起对比' : '方案对比' }}
          <v-icon end size="14">{{ expanded ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
        </v-btn>

        <v-btn
          color="primary"
          :disabled="!relation"
          size="x-small"
          variant="text"
          @click="goCalcPage"
        >
          去测算
          <v-icon end size="14">mdi-open-in-new</v-icon>
        </v-btn>
      </div>

      <!-- 展开：方案对比表（方案 A/B/C，最佳方案行标星高亮；正绿负红） -->
      <v-table v-if="expanded" class="calc-table mt-2" density="compact">
        <thead>
          <tr>
            <th class="text-left">方案</th>
            <th class="text-right">件数</th>
            <th class="text-right">回款/单</th>
            <th class="text-right">单件损益</th>
            <th class="text-right">合计损益</th>
            <th class="text-right">合计回款</th>
          </tr>
        </thead>

        <tbody>
          <tr v-for="row in calcRows" :key="row.key" :class="[row.cls, { 'calc-row--best': row.best }]">
            <td>
              {{ row.label }}
              <v-icon v-if="row.best" class="ml-1" color="success" size="12">mdi-star</v-icon>
            </td>

            <td class="text-right">{{ row.qty }} 件</td>
            <!-- 回款不是损益，不染正绿负红（与测算页明细表同口径） -->
            <td class="text-right">{{ row.recvUnit == null ? '—' : lcUsd(row.recvUnit) }}</td>
            <td class="text-right">{{ row.unit == null ? '—' : lcUsd(row.unit) }}</td>
            <td class="text-right">{{ row.total == null ? '— / 费表缺失' : lcUsd(row.total) }}</td>
            <td class="text-right">{{ row.recvTotal == null ? '—' : lcUsd(row.recvTotal) }}</td>
          </tr>
        </tbody>
      </v-table>
    </div>

    <div v-else-if="loading" class="text-[12px] text-medium-emphasis">
      损耗测算加载中…
    </div>
  </div>
</template>

<script setup lang="ts">
  import type { LossCalcSnapshot } from '@/types/approval'
  import { useRouter } from 'vue-router'
  // 暗色判定：对比表最佳行的高亮底色按主题切换（与宿主卡片同口径）
  import { useTheme } from 'vuetify'
  // 金额格式 / 小数位与测算页共用同一份（lossCalcCore）
  import { lcUsd, round2 } from '@/utils/lossCalcCore'

  const props = defineProps<{
    /** 要展示的测算快照（回写快照或实时测算结果） */
    card: LossCalcSnapshot | null
    /** 实时测算进行中（card 为空时显示加载文案） */
    loading?: boolean
    /** 单据 relation（BI 行 id）：「去测算」按钮按 /lossCalc?id= 跳转用；为空时按钮禁用 */
    relation?: string
  }>()

  const router = useRouter()
  const theme = useTheme()
  const isDark = computed(() => theme.global.name.value === 'dark')

  /** 方案对比区展开态（默认收起：一行最佳方案 + 右侧两按钮） */
  const expanded = ref(true)

  /** 损益配色：正=绿 / 负=红 / 零或缺失不染色（Vuetify 文本色类） */
  function pnlCls (n: number | null | undefined) {
    if (n == null || n === 0) return ''
    return n > 0 ? 'text-success' : 'text-error'
  }

  /**
   * 一行简略：最佳方案（快照没有可用方案时给费表缺失提示）。
   * best 快照只存「方案名 + 合计」，件数与单件损益按方案名回 plans 里取同名行：
   * 用自然语句摆出结论（动作全部 N 件，单件损益 x，合计 y），不展开对比表也能读到完整构成。
   */
  const calcBest = computed(() => {
    const c = props.card
    // card 为空时整块不渲染（外层 v-if），返回占位让类型恒为对象（模板里免判空）
    if (!c) return { key: 'lc-best', label: '最佳方案', value: '', qty: null, unitText: '', total: '', title: '', cls: '' }
    if (c.best) {
      const best = c.best
      const plan = c.plans.find(p => p.label === best.label) ?? null
      const qty = plan?.qty ?? null
      const unit = plan?.unit ?? null
      const unitText = unit == null ? '—' : lcUsd(unit)
      const totalText = lcUsd(best.total)
      /*
       * 一行里展示**具体动作**（折扣售卖 / 清算回收 / FBA 弃置），不带「方案 A/B/C」编号：
       * 标签形如「方案 A · 8折售卖」，动作取「·」后的部分（方案 A 的折扣档会带在动作里，
       * 如「8折售卖」→「8折售卖全部 500 件，单件损益 +$1.2，合计 +$600」）。
       */
      const action = best.label.split('·').pop()?.trim() || best.label
      return {
        key: 'lc-best',
        label: '最佳方案',
        value: action,
        qty,
        /** 单件损益文本（费表缺失显示 —） */
        unitText,
        total: totalText,
        /** 悬停完整内容（行被截断时看这里） */
        title: qty == null ? action : `${action}全部 ${qty} 件，单件损益 ${unitText}，合计 ${totalText}`,
        cls: pnlCls(best.total),
      }
    }
    return { key: 'lc-best', label: '最佳方案', value: '— / 费表缺失', qty: null, unitText: '—', total: '—', title: '费表缺失', cls: '' }
  })

  /** 方案对比表行（LossCalcPlanRow；best 标记与快照最佳方案同名的行） */
  interface CalcRow {
    key: string
    label: string
    qty: number
    unit: number | null
    total: number | null
    /** 单件回款（USD）：未扣采购与头程前的值 = 单件损益 +（单件成本 + 头程）；费表未就绪 / 快照无 params 为 null */
    recvUnit: number | null
    /** 合计回款（USD）= 单件回款 × 对比件数；同上为 null */
    recvTotal: number | null
    cls: string
    best: boolean
  }

  /**
   * 方案对比表数据（方案 A/B/C，全部按**方案对比口径**展示）：
   * 快照 plans 的 qty/total 是「当前分布」语义 —— 全部库存只分给最优方案，
   * 其余方案 qty=0 → total=单件×0=$0，摆在对比表里等于「其他方案没有总损益」。
   * 对比要回答的是「全部库存给这个方案会怎样」：件数统一取 totalQty、
   * 合计 = 单件 × totalQty（费表缺失显示 — / 费表缺失）；最优方案行与 best.total 天然相等。
   * 与快照 best.label 同名的方案行标星（即一行简略里展示的最佳方案）。
   *
   * 回款列（未扣采购与头程前的值）在渲染端现算：baseCost 取快照 params 留存的
   * 单件成本 + 头程（回写与实时兜底两条链路都带 params，历史快照同样可算），
   * 无需改快照结构；params 缺失（极端历史数据）时显示 —。
   */
  const calcRows = computed<CalcRow[]>(() => {
    const c = props.card
    if (!c) return []
    const baseCost = c.params ? (c.params.costUnit ?? 0) + (c.params.headFreight ?? 0) : null
    return [
      ...c.plans.map(p => {
        const total = p.unit == null ? null : round2(p.unit * c.totalQty)
        const recvUnit = baseCost == null || p.unit == null ? null : round2(p.unit + baseCost)
        return {
          key: `lc-${p.key}`,
          label: p.label,
          qty: c.totalQty,
          unit: p.unit,
          total,
          recvUnit,
          recvTotal: recvUnit == null ? null : round2(recvUnit * c.totalQty),
          cls: pnlCls(total),
          best: c.best?.label === p.label,
        }
      }),
    ]
  })

  /** 跳测算页：带上 relation（BI 行 id），测算页按 query.id 取数；没带参数时按钮已禁用 */
  function goCalcPage () {
    const id = (props.relation ?? '').trim()
    if (id) router.push({ path: '/lossCalc', query: { id } })
  }
</script>

<style scoped lang="scss">
/* 内核根：min-width 0 让一行简略的 text-truncate 在 flex 行里生效 */
.lc-wrap {
  min-width: 0;
}

/* 一行简略容器 */
.lc-best {
  min-width: 0;
}

/* ==================== 方案对比表 ==================== */
/* 背景透明：融入调用方的外壳底色，不另起一层白底 */
.calc-table {
  background: transparent;
  font-size: 12px;
}

.calc-table :deep(th) {
  font-size: 11px;
  font-weight: 500;
  color: rgb(var(--v-theme-on-surface) / 60%);
}

/* 最佳方案行：按主题给一层淡高亮，与一行简略里的「最佳方案」对上 */
.calc-row--best td {
  background: v-bind("isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.045)'");
}
</style>
