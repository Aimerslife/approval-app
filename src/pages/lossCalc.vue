<template>
  <v-container class="ig-page py-6" fluid>
    <div class="calc-toolbar mb-2">
      <BackNode title="返回任务列表" />

      <div class="d-flex align-center ga-2 ml-auto">
        <span v-if="writeBackMsg" class="wb-msg" :class="{ 'wb-msg--warn': writeBackWarn }">{{ writeBackMsg }}</span>

        <v-btn
          color="primary"
          :disabled="writingBack"
          :loading="writingBack"
          prepend-icon="mdi-cloud-upload-outline"
          size="small"
          variant="tonal"
          @click="writeBackToOrders"
        >
          回写审批单
        </v-btn>
      </div>
    </div>

    <!-- 批量回写结束后列失败单号与原因；进度文案本身在上面那条 wb-msg 里实时更新 -->
    <div v-if="writeBackFailures.length > 0" class="wb-failures mx-3 mb-2">
      <div class="wb-failures-title">回写失败明细（{{ writeBackFailures.length }} 张）：</div>

      <div v-for="(f, i) in writeBackFailures" :key="`${f.id}-${i}`" class="wb-failures-line">
        订单 {{ f.id }}：{{ f.reason }}
      </div>
    </div>

    <div v-if="loading" class="calc-state">
      <v-progress-circular color="primary" indeterminate />
      <span>正在加载产品数据…</span>
    </div>

    <v-card v-else-if="!row" class="calc-state calc-error" flat>
      <v-icon icon="mdi-alert-circle-outline" size="32" />
      <p>{{ errorMsg }}</p>
      <v-btn color="primary" variant="tonal" @click="goBack">回到任务列表选一行</v-btn>
    </v-card>

    <v-row v-else class="calc-row">
      <v-col cols="8">
        <div class="calc-main">
          <!-- 全部区块用公共组件 AppSection（竖条标题 + hint + 右侧操作 + 内容体）：
             方案卡主题色左条走 accent，页面卡片样式不再各写一份 -->
          <AppSection flush icon="mdi-package-variant-closed" title="产品与库存">
            <template #actions>
              <v-chip v-if="deadText" :color="deadText === '待评估' ? 'warning' : 'default'" size="small" variant="tonal">
                {{ deadText }}
              </v-chip>
            </template>

            <div class="prod-body">
              <div class="prod-img">
                <v-img
                  v-if="imgUrl"
                  cover
                  max-height="80"
                  max-width="80"
                  rounded="lg"
                  :src="imgUrl"
                />

                <div v-else class="prod-img-empty">
                  <v-icon icon="mdi-image-off-outline" size="24" />
                </div>
              </div>

              <div class="prod-stock">
                <div class="prod-fields">
                  <div class="prod-field prod-field--wide">
                    <span class="f-label">产品名称</span>
                    <span class="f-value" :title="nameText">{{ nameText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">SKU</span>
                    <span class="f-value">{{ skuText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">站点</span>

                    <span class="f-value">
                      <span v-if="siteText" class="site-chip" :data-site="siteText">{{ siteText }}</span>
                      <span v-else class="f-dim">—（店铺名未含 US/CA/UK/EU）</span>
                    </span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">当前售价 (USD)</span>
                    <span class="f-value f-strong">{{ usd(price) }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">团队</span>
                    <span class="f-value">{{ teamText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">仓位</span>

                    <span class="f-value">{{ warehouseText || '—' }}<span v-if="stockRows.length > 1" class="f-dim">（入口行
                      ·
                      共 {{ stockRows.length }} 条）</span></span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">店铺</span>
                    <span class="f-value">{{ shopText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">平台</span>
                    <span class="f-value">{{ platformText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">包装尺寸</span>
                    <span class="f-value">{{ sizeText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">单品毛重</span>
                    <span class="f-value">{{ weightText || '—' }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">库存数量</span>
                    <span class="f-value">{{ totalQty.toLocaleString('en-US') }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">单件成本 (USD)</span>
                    <span class="f-value">{{ usd(costUnit) }}</span>
                  </div>

                  <div class="prod-field">
                    <span class="f-label">单件头程 (USD)</span>
                    <span class="f-value">{{ usd(headFreight) }}</span>
                  </div>
                </div>
              </div>
            </div>
          </AppSection>

          <!-- 处置分布 + 分布结论：并排一行，结论卡实时反映当前分布 -->
          <div class="dist-conclusion-row">
            <AppSection class="dist-cell" icon="mdi-chart-sankey" title="处置分布">
              <template #hint>
                三方案各自分配件数，合计恒等于 SKU 全部库存，右侧测算实时更新
              </template>

              <template #actions>
                <v-chip color="primary" size="x-small" variant="tonal">CNY</v-chip>
              </template>

              <div class="dist-rows">
                <div v-for="row in distRows" :key="row.key" class="dist-block">
                  <div class="dist-row">
                    <span class="dist-name">
                      <v-icon :icon="row.icon" size="16" /> {{ row.label }}
                    </span>

                    <v-slider
                      class="dist-slider"
                      color="primary"
                      hide-details
                      :max="totalQty"
                      :min="0"
                      :model-value="row.qty"
                      :step="1"
                      @update:model-value="(v: unknown) => setQty(row.key, Number(v))"
                    />

                    <v-text-field
                      class="filter-input dist-qty-input"
                      density="compact"
                      hide-details
                      :max="totalQty"
                      :min="0"
                      :model-value="row.qty"
                      suffix="件"
                      type="number"
                      variant="outlined"
                      @update:model-value="(v: unknown) => setQty(row.key, Number(v))"
                    />

                    <span
                      class="dist-row-total"
                      :class="row.total !== null ? pnlClass(row.total) : ''"
                      title="该方案当前件数的合计损益"
                    >
                      {{ row.total !== null ? cnySigned(row.total) : '待补参' }}
                    </span>

                    <v-btn
                      v-if="row.total !== null"
                      class="bp-apply"
                      color="primary"
                      size="x-small"
                      variant="tonal"
                      @click="applyBestPlan(row.key)"
                    >全部走此</v-btn>
                  </div>

                  <div class="dist-unit-line" :class="row.ready ? pnlClass(row.unit) : ''">
                    单件 {{ row.ready ? `${cnySigned(row.unit)}/件` : '待补参（缺计费重量等参数）' }}
                  </div>
                </div>
              </div>
            </AppSection>

            <AppSection icon="mdi-calculator-variant-outline" title="当前分布总净损益">
              <template #actions>
                <v-chip color="primary" size="x-small" variant="tonal">CNY</v-chip>
              </template>

              <div class="conclusion-body">
                <div class="conclusion-hero" :class="pnlClass(totalPnl)">
                  <span class="ch-value">{{ cnySigned(totalPnl) }}</span>
                  <span class="ch-qty">合计 {{ totalQty.toLocaleString('en-US') }} 件</span>
                </div>

                <div v-if="bestPlan" class="best-banner" :class="bestPlan.total >= 0 ? 'bb-pos' : 'bb-neg'">
                  <div class="bb-head">
                    <v-icon icon="mdi-trophy-outline" size="16" />
                    <span>最佳收益方案</span>
                  </div>

                  <div class="bb-plan">{{ bestPlan.tied.length > 1
                    ? `${bestPlan.tied.map((t) => t.label.split(' · ')[0]).join(' ≈ ')}（并列，任意组合等价）`
                    : bestPlan.winner.label }}</div>

                  <div class="bb-value" :class="pnlClass(bestPlan.total)">{{ cnySigned(bestPlan.total) }}</div>
                  <div class="bb-note">分配全部 {{ totalQty }} 件的预期损益（ASP 固定当前售价）</div>
                </div>

                <div v-else class="bb-empty">补全计费重量等参数后，此处显示最佳收益方案</div>
              </div>
            </AppSection>
          </div>
          <!-- 测算参数 -->
          <AppSection icon="mdi-tune-vertical-variant" title="测算参数">
            <template #hint>
              输入金额均为 USD，可按实际报价调整；右侧结果卡按汇率折算为 CNY（¥{{ fxRate.toFixed(2) }}/$1），费用明细为 USD
            </template>

            <template #actions>
              <v-btn prepend-icon="mdi-restore" size="small" variant="text" @click="resetParams">
                恢复默认
              </v-btn>
            </template>

            <v-container class="p-1 param-grid">
              <v-row density="compact">
                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>佣金率</label>

                    <v-text-field
                      v-model.number="commission"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :max="100"
                      :min="0"
                      suffix="%"
                      type="number"
                      variant="outlined"
                    />
                  </div>
                </v-col>

                <v-col class="p-0" cols="6">
                  <div class="param-item">
                    <label>FBA 配送费 / 件（美国站查表）</label>

                    <div class="fee-lookup">
                      <v-select
                        v-model="fbaTier"
                        class="filter-select"
                        density="compact"
                        hide-details
                        item-title="title"
                        item-value="value"
                        :items="tierOptions"
                        variant="outlined"
                      />

                      <v-text-field
                        v-model.number="billWeightG"
                        class="filter-input"
                        density="compact"
                        hide-details
                        :min="0"
                        suffix="g"
                        type="number"
                        variant="outlined"
                      />
                    </div>

                    <div class="param-tip-row">
                      <span class="param-tip" :class="{ 'fee-tip--warn': !shipFeeSell }">{{ shipFeeTip }}</span>

                      <v-icon
                        class="fee-adjust-icon"
                        icon="mdi-tune"
                        size="14"
                        title="去费用设置调整"
                        @click="goFeeSetting('ship')"
                      />
                    </div>
                  </div>
                </v-col>

                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>弃置费 / 件（官方表）</label>
                    <div class="param-readonly fee-mono">{{ removalFee ? `$${removalFee.fee.toFixed(2)}` : '—' }}</div>

                    <div class="param-tip-row">
                      <span class="param-tip" :class="{ 'fee-tip--warn': !removalFee }">{{ removalFeeTip }}</span>

                      <v-icon
                        class="fee-adjust-icon"
                        icon="mdi-tune"
                        size="14"
                        title="去费用设置调整"
                        @click="goFeeSetting('removal')"
                      />
                    </div>
                  </div>
                </v-col>
              </v-row>

              <v-row density="compact">
                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>成本单价 / 件</label>

                    <v-text-field
                      v-model.number="costUnit"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :min="0"
                      prefix="$"
                      type="number"
                      variant="outlined"
                    />

                    <span v-if="autoCostText" class="param-tip">
                      推算值 {{ autoCostText }}（总库存金额 ÷ 数量 ÷ 汇率）
                      <a class="param-adopt" @click.prevent="adoptAutoCost">采用</a>
                    </span>
                  </div>
                </v-col>

                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>头程运费 / 件</label>

                    <v-text-field
                      v-model.number="headFreight"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :min="0"
                      prefix="$"
                      type="number"
                      variant="outlined"
                    />
                  </div>
                </v-col>

                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>汇率 (USD→CNY)</label>

                    <v-text-field
                      v-model.number="fxRate"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :min="0"
                      step="0.01"
                      type="number"
                      variant="outlined"
                    />

                    <span v-if="fxRateLoading" class="param-tip">获取实时汇率…</span>
                    <span v-else-if="fxRateError" class="param-tip">实时获取失败 · 手动填写</span>

                    <span v-else-if="fxRateFetchedAt" class="param-tip">
                      实时 {{ fxRateFetchedAt }} <a class="param-adopt" @click.prevent="fetchFxRate">刷新</a>
                    </span>
                  </div>
                </v-col>

                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>ASP 平均售价</label>

                    <v-text-field
                      v-model.number="aspPrice"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :min="0"
                      placeholder="未填写"
                      prefix="$"
                      step="0.01"
                      type="number"
                      variant="outlined"
                    />

                    <span class="param-tip">后台 60 天实际成交均价</span>
                  </div>
                </v-col>
              </v-row>

              <v-row density="compact">
                <v-col class="p-0" cols="3">
                  <div class="param-item">
                    <label>合同回收率</label>

                    <v-text-field
                      v-model.number="recoverRate"
                      class="filter-input"
                      density="compact"
                      hide-details
                      :max="100"
                      :min="0"
                      suffix="%"
                      type="number"
                      variant="outlined"
                    />

                    <span class="param-tip">官方区间 5~10%</span>
                  </div>
                </v-col>
              </v-row>
            </v-container>
          </AppSection>
        </div>
      </v-col>

      <v-col class="calc-col-grid" cols="4">
        <AppSection accent icon="mdi-cart-outline" title="方案 A · 售卖">
          <template #hint>
            {{ discountText }}售卖
          </template>

          <template #actions>
            <!-- 折扣可手改：输入「折」数（5 = 5 折、5.5 = 5.5 折，默认 5），
                 实时驱动方案 A 的成交价 / 佣金 / 配送费与费用明细；
                 高度走全局 .filter-input 紧凑档（28px），与右侧单位 chip 对齐 -->
            <div class="lc-discount">
              <span class="lc-discount-label">折扣</span>

              <v-text-field
                v-model.number="discountZhe"
                class="filter-input lc-discount-input"
                density="compact"
                hide-details
                :max="10"
                :min="0.1"
                step="0.5"
                suffix="折"
                type="number"
                variant="outlined"
              />
            </div>

            <v-chip color="primary" size="x-small" variant="tonal">CNY</v-chip>
          </template>

          <div class="result-body">
            <!-- 单件链条：折扣后单价 → 佣金 → 配送费 → 单件净回款 -->
            <div class="result-lines">
              <div class="result-line">
                <span class="rl-label">折扣后单价</span>
                <span class="rl-value">{{ cny(priceAfterDiscount) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">佣金（{{ commission }}%）</span>
                <span class="rl-value">{{ cnySigned(-commissionAmt) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">FBA配送费</span>
                <span class="rl-value">{{ cnySigned(-(shipFeeSell?.fee ?? 0)) }}</span>
              </div>
            </div>

            <div class="result-line result-line--hero">
              <span class="rl-label">单件净回款</span>
              <span class="rl-value" :class="pnlClass(perSellNet)">{{ cnySigned(perSellNet) }}</span>
            </div>

            <div class="result-lines">
              <div class="result-line">
                <span class="rl-label">售卖数量</span>
                <span class="rl-value">{{ sellQty }} 件</span>
              </div>

              <div class="result-line">
                <span class="rl-label">总净回款</span>
                <span class="rl-value">{{ cny(sellRevenue) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">已投入成本 (含头程)</span>
                <span class="rl-value">{{ cny(sellCost) }}</span>
              </div>

              <div class="result-line result-line--total">
                <span class="rl-label">售卖净损益</span>
                <span class="rl-value" :class="pnlClass(sellPnl)">{{ cnySigned(sellPnl) }}</span>
              </div>
            </div>
          </div>

          <!-- 测算公式折叠：符号公式 + 当前参数取值（USD，与费用明细同口径） -->
          <button class="formula-toggle" type="button" @click="toggleFormula('sell')">
            <v-icon size="14">{{ formulaOpen.sell ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
            测算公式
          </button>

          <v-expand-transition>
            <div v-if="formulaOpen.sell" class="formula-box">
              <div class="formula-line">单件净回款 = 成交价 ×（1 − 佣金率%）− FBA配送费 −（单件成本 + 单件头程）</div>

              <div class="formula-line">
                其中 成交价 = 售价 × 折扣 = {{ usd(price) }} × {{ discountText }} = {{ usd(priceAfterDiscount) }}
              </div>

              <div class="formula-line">
                FBA配送费 按成交价判价格列 + 计费重量查费率表（{{ shipFeeSell ? shipFeeSell.source : '未出：需计费重量' }}）
              </div>

              <div class="formula-line formula-line--value">
                = {{ usd(priceAfterDiscount) }} ×（1 − {{ commission }}%）− {{ usd(shipFeeSell?.fee ?? 0) }} −（{{ usd(costUnit) }} + {{ usd(headFreight) }}）= {{ usdSigned(perSellNet) }}
              </div>

              <div class="formula-line">总净损益 = 单件净回款 × 售卖件数 −（单件成本 + 头程）× 售卖件数</div>
            </div>
          </v-expand-transition>
        </AppSection>

        <!-- 方案 B：清算回收——同一批售卖数量按清算口径处置 -->
        <AppSection accent="warning" icon="mdi-chart-line" title="方案 B · 清算回收">
          <template #hint>
            ASP × 合同回收率口径
          </template>

          <template #actions>
            <v-chip color="primary" size="x-small" variant="tonal">CNY</v-chip>
          </template>

          <div v-if="!hasAsp" class="result-body">
            <v-alert class="text-[11px]" density="compact" type="info" variant="tonal">
              在左侧「测算参数」填写 ASP（后台 60 天实际成交均价）后出结果。
            </v-alert>
          </div>

          <div v-else class="result-body">
            <!-- 单件链条：总回款 → 清算佣金 → 清算处理费 → 单件净回款 -->
            <div class="result-lines">
              <div class="result-line">
                <span class="rl-label">单件总回款（ASP {{ usd(aspVal) }} × {{ recoverRate }}%）</span>
                <span class="rl-value">{{ cny(liquidGross) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">清算佣金（{{ commission }}%）</span>
                <span class="rl-value">{{ cnySigned(-liquidCommission) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">清算处理费（查表）</span>
                <span class="rl-value">{{ cnySigned(-(liquidFee?.fee ?? 0)) }}</span>
                <span class="rl-sub">{{ liquidFeeTip }}</span>

                <v-icon
                  class="fee-adjust-icon"
                  icon="mdi-tune"
                  size="14"
                  title="去费用设置调整"
                  @click="goFeeSetting('liquid')"
                />
              </div>
            </div>

            <div class="result-line result-line--hero">
              <span class="rl-label">单件净回款</span>
              <span class="rl-value" :class="pnlClass(perLiquidNet)">{{ cnySigned(perLiquidNet) }}</span>
            </div>

            <div class="result-lines">
              <div class="result-line">
                <span class="rl-label">清算数量</span>
                <span class="rl-value">{{ liquidQty }} 件</span>
              </div>

              <div class="result-line">
                <span class="rl-label">总净回款</span>
                <span class="rl-value">{{ cny(liquidRevenue) }}</span>
              </div>

              <div class="result-line">
                <span class="rl-label">已投入成本（含头程）</span>
                <span class="rl-value">{{ cny(liquidCost) }}</span>
              </div>

              <div class="result-line result-line--total">
                <span class="rl-label">清算净损益</span>
                <span class="rl-value" :class="pnlClass(liquidPnl)">{{ cnySigned(liquidPnl) }}</span>
              </div>
            </div>

            <div class="result-note">
              对比方案 A（{{ discountText }}）：每件{{ liquidVsSell >= 0 ? '多' : '少' }}收 {{ cny(Math.abs(liquidVsSell)) }}
            </div>
          </div>

          <!-- 测算公式折叠：符号公式 + 当前参数取值（USD，与费用明细同口径） -->
          <button class="formula-toggle" type="button" @click="toggleFormula('liquid')">
            <v-icon size="14">{{ formulaOpen.liquid ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
            测算公式
          </button>

          <v-expand-transition>
            <div v-if="formulaOpen.liquid" class="formula-box">
              <div class="formula-line">单件净回款 = ASP × 回收率% ×（1 − 佣金率%）− 清算处理费 −（单件成本 + 单件头程）</div>

              <div class="formula-line">
                其中 总回款 = ASP × 回收率 = {{ usd(aspVal) }} × {{ recoverRate }}% = {{ usd(liquidGross) }}
              </div>

              <div class="formula-line">
                清算处理费 按计费重量查批量清货费表（{{ liquidFee ? liquidFee.source : '未出：需计费重量' }}）
              </div>

              <div class="formula-line formula-line--value">
                = {{ usd(liquidGross) }} ×（1 − {{ commission }}%）− {{ usd(liquidFee?.fee ?? 0) }} −（{{ usd(costUnit) }} + {{ usd(headFreight) }}）= {{ usdSigned(perLiquidNet) }}
              </div>

              <div class="formula-line">总净损益 = 单件净回款 × 清算件数 −（单件成本 + 头程）× 清算件数</div>
            </div>
          </v-expand-transition>
        </AppSection>

        <!-- 方案 C：弃置 -->
        <AppSection accent icon="mdi-delete-outline" title="方案 C · 弃置">
          <template #actions>
            <v-chip color="primary" size="x-small" variant="tonal">CNY</v-chip>
          </template>

          <div class="result-body">
            <div class="result-line result-line--hero">
              <span class="rl-label">单件弃置亏损</span>
              <span class="rl-value text-error">{{ cnySigned(-perDisposeLoss) }}</span>

              <span class="rl-sub">= 成本 + 头程 + 弃置费{{ removalFee ? `（$${removalFee.fee.toFixed(2)}，查表）` : '（弃置费待补：填计费重量）'
              }}</span>
            </div>

            <div class="result-lines">
              <div class="result-line">
                <span class="rl-label">弃置数量</span>
                <span class="rl-value">{{ disposeQty }} 件</span>
              </div>

              <div class="result-line result-line--total">
                <span class="rl-label">弃置总亏损</span>
                <span class="rl-value text-error">{{ cnySigned(-disposeLoss) }}</span>
              </div>
            </div>
          </div>

          <!-- 测算公式折叠：符号公式 + 当前参数取值（USD，与费用明细同口径） -->
          <button class="formula-toggle" type="button" @click="toggleFormula('dispose')">
            <v-icon size="14">{{ formulaOpen.dispose ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
            测算公式
          </button>

          <v-expand-transition>
            <div v-if="formulaOpen.dispose" class="formula-box">
              <div class="formula-line">单件弃置亏损 = 单件成本 + 单件头程 + 弃置费（查表）</div>

              <div class="formula-line">
                弃置费 按计费重量查移除/弃置费表（{{ removalFee ? removalFee.source : '未出：需计费重量' }}）
              </div>

              <div class="formula-line formula-line--value">
                = {{ usd(costUnit) }} + {{ usd(headFreight) }} + {{ usd(removalFee?.fee ?? 0) }} = −{{ usd(perDisposeLoss) }}
              </div>

              <div class="formula-line">弃置总亏损 = 单件弃置亏损 × 弃置件数</div>
            </div>
          </v-expand-transition>
        </AppSection>
      </v-col>
    </v-row>

    <!-- 费用明细：整页宽区块，置于两栏行下方=页面最底部；方案 A 按当前折扣一档 + B/C 分项
         （公式单源 lossCalcCore），跟随参数/分布实时更新，可导出 Excel；
         列多 → 容器横向滚动、不撑破整页布局 -->
    <div class="mt-3">
      <AppSection class="lc-detail" icon="mdi-clipboard-text-outline" title="费用明细">
        <template #hint>
          方案 A 按当前折扣（{{ discountText }}）核算，件数随左侧处置分布联动；金额列均为 USD；
          回款 = 未扣采购与头程前的值（单件损益 + 采购 + 头程）
        </template>

        <template #actions>
          <v-chip class="mr-2" color="primary" size="x-small" variant="tonal">USD</v-chip>

          <v-btn prepend-icon="mdi-microsoft-excel" size="small" variant="text" @click="exportDetail">
            导出 Excel
          </v-btn>
        </template>

        <div class="lc-detail-scroll">
          <table class="lc-detail-table">
            <thead>
              <tr>
                <th class="lc-dtext" rowspan="2">SKU</th>
                <th rowspan="2">尺寸</th>
                <th rowspan="2">重量(g)</th>
                <th rowspan="2">数量</th>
                <th rowspan="2">售价 (USD)</th>
                <th rowspan="2">采购/单 (USD)</th>
                <th rowspan="2">头程/单 (USD)</th>

                <th v-for="d in detailRows" :key="d.key" class="lc-dgroup" :colspan="d.items.length + 5">
                  {{ d.label }}
                </th>
              </tr>

              <tr>
                <template v-for="d in detailRows" :key="d.key">
                  <th v-for="(it, i) in d.items" :key="it.label" :class="{ 'lc-dfirst': i === 0 }">{{ it.label }}</th>
                  <th>回款/单 (USD)</th>
                  <th>利润/单 (USD)</th>
                  <th>件数</th>
                  <th>合计损益 (USD)</th>
                  <th>合计回款 (USD)</th>
                </template>
              </tr>
            </thead>

            <tbody>
              <tr>
                <td class="lc-dtext">{{ skuText }}</td>
                <td class="lc-dnum">{{ tierLabel }}</td>
                <td class="lc-dnum">{{ billWeightG }}</td>
                <td class="lc-dnum">{{ totalQty }}</td>
                <td class="lc-dnum">{{ usd(price) }}</td>
                <td class="lc-dnum">{{ usd(costUnit) }}</td>
                <td class="lc-dnum">{{ usd(headFreight) }}</td>

                <template v-for="d in detailRows" :key="d.key">
                  <td
                    v-for="(it, i) in d.items"
                    :key="it.label"
                    class="lc-dnum"
                    :class="[it.value == null ? '' : pnlClass(it.value), i === 0 ? 'lc-dfirst' : '']"
                  >
                    {{ it.value == null ? '—' : usd(it.value) }}
                  </td>

                  <td class="lc-dnum">{{ d.recvUnit == null ? '—' : usd(d.recvUnit) }}</td>

                  <td class="lc-dnum" :class="d.unit == null ? '' : pnlClass(d.unit)">
                    {{ d.unit == null ? '—' : usd(d.unit) }}
                  </td>

                  <td class="lc-dnum">{{ d.qty }}</td>

                  <td class="lc-dnum" :class="d.total == null ? '' : pnlClass(d.total)">
                    {{ d.total == null ? '—' : usd(d.total) }}
                  </td>

                  <td class="lc-dnum">{{ d.recvTotal == null ? '—' : usd(d.recvTotal) }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </AppSection>
    </div>
  </v-container>
</template>

<script setup lang="ts">
  import type { LossCalcSnapshot } from '@/types/approval'
  import type { FbaTier } from '@/utils/fbaFees'
  import type { LossCalcParams, PlanFeeItem } from '@/utils/lossCalcCore'
  import { fetchAllBiRows, fetchBiRowById } from '@/api/api'
  import AppSection from '@/components/AppSection.vue'
  import BackNode from '@/components/BackNode.vue'
  import { getOrdersByRow, updateApprovalOrder } from '@/utils/collection'
  import { errorMessage } from '@/utils/errorMessage'
  import { bandOfPrice, FBA_TIER_LABEL, FBA_TIER_OPTIONS, inferTier, lookupFbaFee, lookupLiquidationFee, lookupRemovalFee } from '@/utils/fbaFees'
  import { fetchWithTimeout } from '@/utils/fetchTimeout'
  // 单件损益/最优解公式单源：与审批详情「打开即测」共用同一份实现（utils/lossCalcCore）；
  // planFeeDetails=方案费用分项（费用明细表用）、sellPlanLabel/discountTextOf=方案 A 折扣档文案
  import { discountTextOf, pickBestPlan, planFeeDetails, planUnitPnls, sellPlanLabel } from '@/utils/lossCalcCore'
  // 费用明细导出 Excel（动态 import xlsx 的封装）
  import { exportExcel } from '@/utils/utils'

  const route = useRoute()
  const router = useRouter()

  const loading = ref(false)
  const errorMsg = ref('')
  const row = ref<Record<string, unknown> | null>(null)

  function numOf (v: unknown): number {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0
    const n = Number(String(v ?? '').replace(/,/g, ''))
    return Number.isFinite(n) ? n : 0
  }
  function strOf (v: unknown): string {
    return v == null ? '' : String(v).trim()
  }

  // ---------- 产品信息 ----------
  const nameText = computed(() => strOf(row.value?.['产品名称']))
  const skuText = computed(() => strOf(row.value?.['SKU']))
  const imgUrl = computed(() => {
    const u = strOf(row.value?.['图片链接'])
    return /^https?:\/\//.test(u) ? u : ''
  })
  const teamText = computed(() => strOf(row.value?.['团队']))
  const warehouseText = computed(() => strOf(row.value?.['仓位']))
  const shopText = computed(() => strOf(row.value?.['店铺']))
  const platformText = computed(() => strOf(row.value?.['平台']))
  const deadText = computed(() => strOf(row.value?.['是否属于待评估库存']))
  const price = computed(() => numOf(row.value?.['售价']))

  // 站点：bi_rows 没有独立站点列，从店铺/平台名里提取 US/CA/UK/EU（如「xxx-US店」）；
  // 提取不到就显示「—」，由用户看店铺字段自行判断，不在展示层臆造
  const SITE_RE = /(?:^|[^A-Z])(US|CA|UK|EU)(?=[^A-Z]|$)/i
  const siteText = computed(() => {
    const m = `${shopText.value} ${platformText.value}`.match(SITE_RE)
    return m ? m[1].toUpperCase() : ''
  })

  // ---------- 库存资料（同一 SKU 可能跨仓位/店铺多条记录） ----------
  interface StockRow {
    id: unknown
    warehouse: string
    shop: string
    qty: number
    amount: number
    ages: { label: string, qty: number }[]
  }
  const AGE_BUCKETS = [
    { label: '0-90天', key: '3个月内[0-90]' },
    { label: '91-180天', key: '3-6个月内[91-180]' },
    { label: '181-270天', key: '6-9个月内[181-270]' },
    { label: '271-365天', key: '9-12个月内[271-365]' },
    { label: '365天+', key: '1年以上[365+]' },
  ] as const

  const stockRows = ref<StockRow[]>([])
  const stockLoading = ref(false)

  function ageBucketsOf (r: Record<string, unknown>): { label: string, qty: number }[] {
    return AGE_BUCKETS
      .map(b => ({ label: b.label, qty: Math.max(0, Math.round(numOf(r[b.key]))) }))
      .filter(b => b.qty > 0)
  }

  function rowQtyOf (r: Record<string, unknown> | null): number {
    return Math.max(0, Math.round(numOf(r?.['总库存数量'])))
  }

  /** 按 SKU 拉同一产品的全部库存行（component_id 过滤兜底），失败不拦测算 */
  async function loadStock (componentId: string, sku: string) {
    stockRows.value = []
    if (!componentId || !sku) return
    stockLoading.value = true
    try {
      const rows = await fetchAllBiRows({ componentId, equals: { sku } })
      stockRows.value = rows.map(r => ({
        id: r.id,
        warehouse: strOf(r['仓位']),
        shop: strOf(r['店铺']),
        qty: rowQtyOf(r),
        amount: numOf(r['总库存金额']),
        ages: ageBucketsOf(r),
      }))
      // 合计口径就绪后跟随重置初始分布（默认「全部售卖」）与推算成本
      setQty('sell', totalQty.value)
      costUnit.value = autoCost.value
    } catch {
      stockRows.value = []
    } finally {
      stockLoading.value = false
    }
  }

  // 测算基数 = SKU 全部库存记录合计；查不到记录时回落入口行
  const totalQty = computed(() =>
    stockRows.value.length > 0
      ? stockRows.value.reduce((s, r) => s + r.qty, 0)
      : rowQtyOf(row.value),
  )
  const amountTotal = computed(() =>
    stockRows.value.length > 0
      ? stockRows.value.reduce((s, r) => s + r.amount, 0)
      : numOf(row.value?.['总库存金额']),
  )

  const amountText = computed(() =>
    amountTotal.value
      ? `¥ ${amountTotal.value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
      : '—',
  )
  const sizeText = computed(() => {
    const l = numOf(row.value?.['包装尺寸-长(CM)'])
    const w = numOf(row.value?.['包装尺寸-宽(CM)'])
    const h = numOf(row.value?.['包装尺寸-高(CM)'])
    if (!l && !w && !h) return ''
    return `${l} × ${w} × ${h} CM`
  })
  const weightText = computed(() => {
    const g = numOf(row.value?.['单品毛重(g)'])
    return g ? `${g} g` : ''
  })

  // ---------- 参数 ----------
  // ---------- 处置分布：三方案独立件数（A 售卖 / B 清算 / C 弃置），恒等 Σ = SKU 全部库存 ----------
  type PlanKey = 'sell' | 'liquid' | 'dispose'
  const PLAN_ORDER: PlanKey[] = ['sell', 'liquid', 'dispose']
  const planQty = ref<Record<PlanKey, number>>({ sell: 0, liquid: 0, dispose: 0 })

  /**
   * 设置某方案件数：请求值 clamp 后，剩余量按其余两方案当前比例重新分配
   * （其余均为 0 时全部给排序中的下一个方案），保证三方案之和恒等于总库存。
   */
  function setQty (key: PlanKey, v: number) {
    const t = totalQty.value
    const req = clampQty(v)
    const rest = Math.max(0, t - req)
    const others = PLAN_ORDER.filter(k => k !== key)
    const cur = planQty.value
    const otherSum = cur[others[0]] + cur[others[1]]
    const next = { ...cur, [key]: req }
    if (otherSum > 0) {
      next[others[0]] = Math.round((rest * cur[others[0]]) / otherSum)
      next[others[1]] = rest - next[others[0]]
    } else {
      next[others[0]] = rest
      next[others[1]] = 0
    }
    planQty.value = next
  }

  // 库存变化（切换 SKU / 行载入）时：三方案件数按比例缩放到新总数，维持恒等
  watch(totalQty, t => {
    const q = planQty.value
    const sum = q.sell + q.liquid + q.dispose
    if (sum <= 0) {
      planQty.value = { sell: 0, liquid: 0, dispose: t }
      return
    }
    const k = t / sum
    const s = Math.round(q.sell * k)
    const l = Math.round(q.liquid * k)
    planQty.value = { sell: s, liquid: l, dispose: Math.max(0, t - s - l) }
  })

  /** 分布卡三行数据：行内显示方案总损益（件数×单件）、行下显示单件损益；total 仅在查表费就绪时有值 */
  const distRows = computed(() => {
    const unitOf = (k: PlanKey) => planUnits.value.find(p => p.key === k)!
    const mk = (k: PlanKey, label: string, icon: string, color: string) => {
      const u = unitOf(k)
      const qty = planQty.value[k]
      return { ...u, key: k, label, icon, color, qty, total: u.ready ? u.unit * qty : null }
    }
    return [
      mk('sell', `方案 A · ${discountTextOf(discount.value)}售卖`, 'mdi-cart-outline', 'primary'),
      mk('liquid', '方案 B · 清算', 'mdi-chart-line', 'success'),
      mk('dispose', '方案 C · 弃置', 'mdi-delete-outline', 'error'),
    ]
  })

  /** 方案 A 折扣率（0~1 小数）：默认 5 折，页面输入框按「折」数可手改 */
  const discount = ref(0.5)
  const commission = ref(15)
  // FBA 配送费不再手填：按尺寸分段 + 计费重量查 utils/fbaFees 费率表
  // （美国站 2026 非旺季基准价；计费重量预填 BI「单品毛重(g)」，可手改）
  const billWeightG = ref(0)
  const fbaTier = ref<FbaTier>('smallStd')
  const tierOptions = FBA_TIER_OPTIONS
  /** 表格/导出展示用的分段中文文案（fbaTier 本体是查表键，直接渲染会显示 smallStd） */
  const tierLabel = computed(() => FBA_TIER_LABEL[fbaTier.value])
  // 合同回收率（%）：FBA 清算回收可收回售价的比例，官方区间 5~10，可按实际合同调整
  const recoverRate = ref(8)
  const costUnit = ref(0)
  const headFreight = ref(2)
  const fxRate = ref(7.2)

  // ===== 实时汇率（USD→CNY）：页面加载自动拉取，成功覆盖 fxRate，失败保留手填默认值 =====
  const fxRateLoading = ref(false)
  const fxRateError = ref(false)
  const fxRateFetchedAt = ref('')

  /** 主源：exchangerate-api 免费端点（每日更新，无需 key，CORS 开放） */
  async function fetchUsdCny (): Promise<number> {
    const r = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD')
    if (!r.ok) throw new Error(`er-api http ${r.status}`)
    const j = (await r.json()) as { rates?: Record<string, number> }
    const v = Number(j?.rates?.CNY)
    if (!Number.isFinite(v) || v <= 0) throw new Error('er-api bad payload')
    return v
  }

  /** 备源：frankfurter（欧洲央行数据，无需 key） */
  async function fetchUsdCnyBackup (): Promise<number> {
    const r = await fetchWithTimeout('https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY')
    if (!r.ok) throw new Error(`frankfurter http ${r.status}`)
    const j = (await r.json()) as { rates?: Record<string, number> }
    const v = Number(j?.rates?.CNY)
    if (!Number.isFinite(v) || v <= 0) throw new Error('frankfurter bad payload')
    return v
  }

  /** 拉取实时汇率：主源失败自动切备源；拉到的值覆盖 fxRate 并记录更新时间 */
  async function fetchFxRate (): Promise<void> {
    fxRateLoading.value = true
    fxRateError.value = false
    try {
      const v = await fetchUsdCny().catch(fetchUsdCnyBackup)
      fxRate.value = Math.round(v * 10_000) / 10_000
      fxRateFetchedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    } catch {
      fxRateError.value = true
    } finally {
      fxRateLoading.value = false
    }
  }

  onMounted(fetchFxRate)

  // ASP（平均售价）：BI 暂未同步后台 60 天实际成交均价，按页面口径预填当前售价（可手改）
  const aspPrice = ref<number | null>(null)

  // 成本推算值（总库存金额 ÷ 数量 ÷ 汇率，元 → 美元）
  const autoCost = computed(() => {
    if (!fxRate.value) return 0
    return Math.round((amountTotal.value / totalQty.value / fxRate.value) * 100) / 100
  })
  const autoCostText = computed(() =>
    totalQty.value > 0 && amountTotal.value > 0 ? `$ ${autoCost.value.toFixed(2)}` : '',
  )
  function adoptAutoCost () {
    costUnit.value = autoCost.value
  }

  // 折扣输入框口径：「折」数（5 = 5 折、5.5 = 5.5 折），与 discount（0~1 小数）双向换算；
  // 清空/非法值不写回（等用户继续输入），范围收敛到 0.1~10 折
  const discountZhe = computed({
    get: () => Math.round(discount.value * 100) / 10,
    set: (v: number | string) => {
      if (v === '' || v == null) return
      const n = Number(v)
      if (!Number.isFinite(n) || n <= 0) return
      discount.value = Math.min(10, Math.max(0.1, Math.round(n * 10) / 10)) / 10
    },
  })
  /** 当前折扣档文案（如「5折」「5.5折」），结果卡 / 费用明细 / 提示共用 */
  const discountText = computed(() => discountTextOf(discount.value))

  // ---------- 方案卡片「测算公式」折叠 ----------
  // 每张方案卡底部一个切换行，点击展开公式与当前参数取值（USD，与费用明细同口径）。
  // 三张卡各自独立开合；默认全部收起，不占结果区空间。
  const formulaOpen = ref({ sell: false, liquid: false, dispose: false })
  function toggleFormula (key: keyof typeof formulaOpen.value) {
    formulaOpen.value[key] = !formulaOpen.value[key]
  }

  // ---------- 分布联动 ----------
  const sellQty = computed(() => planQty.value.sell)
  const liquidQty = computed(() => planQty.value.liquid)
  const disposeQty = computed(() => planQty.value.dispose)
  function clampQty (v: number): number {
    if (!Number.isFinite(v)) return 0
    return Math.min(totalQty.value, Math.max(0, Math.round(v)))
  }

  // ---------- 测算 ----------
  // FBA 配送费查表（utils/fbaFees.ts 单源费率表）：标准件按成交价判价格列
  // <$10 / $10–50 / >$50 —— 方案 A 用 售价×折扣，方案 B 用 ASP。
  // 查不到（没填计费重量 / 超分段上限）按 0 计，并在参数区 tip 提示补参。
  function feeOf (tier: FbaTier, weightG: number, dealPrice: number) {
    return lookupFbaFee({ tier, weightG, band: bandOfPrice(dealPrice) })
  }
  const shipFeeSell = computed(() => feeOf(fbaTier.value, billWeightG.value, price.value * discount.value))
  const shipFeeTip = computed(() =>
    shipFeeSell.value
      ? `查表 $ ${shipFeeSell.value.fee.toFixed(2)}（${shipFeeSell.value.source}）`
      : '请填写计费重量或调整分段（重量预填自 BI 单品毛重）',
  )

  // 方案 A 链条分解项：折扣后单价、佣金额（供明细逐项展示，口径与 perSellNet 一致）
  const priceAfterDiscount = computed(() => price.value * discount.value)
  const commissionAmt = computed(() => (priceAfterDiscount.value * commission.value) / 100)

  const perSellNet = computed(() =>
    price.value * discount.value * (1 - commission.value / 100) - (shipFeeSell.value?.fee ?? 0),
  )
  const sellRevenue = computed(() => perSellNet.value * sellQty.value)
  const sellCost = computed(() => (costUnit.value + headFreight.value) * sellQty.value)
  const sellPnl = computed(() => sellRevenue.value - sellCost.value)

  // ---------- 方案 B：清算回收——ASP × 合同回收率，扣清算佣金与清算处理费 ----------
  const aspVal = computed(() => Math.max(0, aspPrice.value ?? 0))
  const hasAsp = computed(() => aspVal.value > 0)
  // 单件总回款 = ASP × 合同回收率（默认 8%，官方区间 5~10%，测算参数可调）
  const liquidGross = computed(() => aspVal.value * (recoverRate.value / 100))
  // 清算佣金 = 总回款 × 佣金率（默认 15%，与平台佣金共用同一可调参数）
  const liquidCommission = computed(() => liquidGross.value * (commission.value / 100))
  // 清算处理费：官方批量清货处理费表（标准件/大件两档，按计费重量查表，无价格档）
  const liquidFee = computed(() => lookupLiquidationFee({ tier: fbaTier.value, weightG: billWeightG.value }))
  // 查表来源提示：与「费用设置」页展示的批量清货费表同一份数据（美国站口径）
  const liquidFeeTip = computed(() =>
    liquidFee.value
      ? `${liquidFee.value.source}`
      : '请填写计费重量或调整分段（重量预填自 BI 单品毛重）',
  )
  // 单件净回款 = 总回款 − 清算佣金 − 清算处理费
  const perLiquidNet = computed(() => liquidGross.value - liquidCommission.value - (liquidFee.value?.fee ?? 0))
  const liquidRevenue = computed(() => perLiquidNet.value * liquidQty.value)
  // 已投入成本（含头程）与净损益按方案 B 自己的件数计（不再与方案 A 同批）
  const liquidCost = computed(() => (costUnit.value + headFreight.value) * liquidQty.value)
  const liquidPnl = computed(() => liquidRevenue.value - liquidCost.value)
  const liquidVsSell = computed(() => perLiquidNet.value - perSellNet.value)
  // 弃置费：官方移除/弃置费表（按尺寸分段 + 计费重量查表，与「费用设置」页同一单源数据）
  const removalFee = computed(() => lookupRemovalFee({ tier: fbaTier.value, weightG: billWeightG.value }))
  const removalFeeTip = computed(() =>
    removalFee.value ? `${removalFee.value.source}` : '请填写计费重量或调整分段（重量预填自 BI 单品毛重）',
  )

  /**
   * 查表费用跳「费用设置」对应区块：anchor 对应页内 fee-anchor-{ship|liquid|removal}。
   * 带上当前分段 / 计费重量，费用设置页可据此切 Tab 并高亮落在哪一行。
   */
  function goFeeSetting (anchor: 'ship' | 'liquid' | 'removal') {
    router.push({
      path: '/feeSettings',
      query: {
        anchor,
        tier: fbaTier.value,
        weightG: String(Math.round(billWeightG.value)),
      },
    })
  }
  // FBA 弃置亏损 = 单件成本 + 单件头程 + 弃置费（查表）
  const perDisposeLoss = computed(() => costUnit.value + headFreight.value + (removalFee.value?.fee ?? 0))
  const disposeLoss = computed(() => perDisposeLoss.value * disposeQty.value)

  const totalPnl = computed(() => sellPnl.value + liquidPnl.value - disposeLoss.value)

  // ---------- 三方案最优组合求解（ASP 固定为当前售价，不做调价优化） ----------
  // 单件损益三方案走核心实现（utils/lossCalcCore，与审批详情「打开即测」同一份公式）：
  // ready 标记该方案的查表费是否已取到（计费重量未填时费表查不出，该方案不参与求解）。
  // 方案 A 的展示名带当前折扣档（方案 A · 5折售卖）——最优解横幅、回写快照、对比表文案一致。
  const planUnits = computed(() =>
    planUnitPnls({
      price: price.value,
      discount: discount.value,
      commission: commission.value,
      costUnit: costUnit.value,
      headFreight: headFreight.value,
      billWeightG: billWeightG.value,
      fbaTier: fbaTier.value,
      recoverRate: recoverRate.value,
      fxRate: fxRate.value,
      aspPrice: aspPrice.value,
    }).map(u => (u.key === 'sell' ? { ...u, label: sellPlanLabel(discount.value) } : u)),
  )

  /**
   * 最优解：ASP 固定时各方案单件损益恒定、且无数量上限约束，
   * 线性规划的角点解 = 全部库存给单件损益最高的方案；
   * 多方案并列（±0.5 分容差）时任意组合等价——这就是「几个方案一起」的混合情形。
   * 求解口径（price/库存 guard、并列容差）同样在核心里，与审批详情一致。
   */
  const bestPlan = computed(() => pickBestPlan(planUnits.value, totalQty.value, price.value))

  /** 一键应用：把全部库存切到指定方案 */
  function applyBestPlan (key: PlanKey) {
    planQty.value = { sell: 0, liquid: 0, dispose: 0 }
    planQty.value[key] = totalQty.value
  }

  // ---------- 费用明细表（方案 A 当前折扣一档 + B/C 分项，可导出 Excel） ----------
  // 公式单源 lossCalcCore：planFeeDetails 一次给出 A/B/C（A 用当前折扣档），
  // 件数随左侧处置分布联动；合计 = 单件 × 件数（费表缺失的分项显示「—」）。
  // 与审批详情页（打开即测）同一份公式，改口径只动 lossCalcCore。

  /** 当前页面参数 → 核心公式入参（明细表实时口径，跟随上方参数区与左侧分布） */
  const lcBase = computed<LossCalcParams>(() => ({
    price: price.value,
    discount: discount.value,
    commission: commission.value,
    costUnit: costUnit.value,
    headFreight: headFreight.value,
    billWeightG: billWeightG.value,
    fbaTier: fbaTier.value,
    recoverRate: recoverRate.value,
    fxRate: fxRate.value,
    aspPrice: aspPrice.value,
  }))

  interface LcDetailGroup {
    key: string
    label: string
    /** Excel 列前缀：A·5折 / B / C */
    tag: string
    ready: boolean
    unit: number | null
    items: PlanFeeItem[]
    qty: number
    total: number | null
    /** 单件回款（USD）：未扣采购与头程前的值 = 单件损益 +（单件成本 + 头程）；费表未就绪为 null */
    recvUnit: number | null
    /** 合计回款（USD）= 单件回款 × 件数；费表未就绪为 null */
    recvTotal: number | null
  }

  const detailRows = computed<LcDetailGroup[]>(() => {
    const base = lcBase.value
    const [sell, ...others] = planFeeDetails(base)
    const groups: LcDetailGroup[] = []
    // 方案 A 只摆当前折扣一档（不再 5 折 / 8 折两档对比），件数取左侧「方案 A」分布
    if (sell) {
      groups.push({
        key: 'sell',
        label: sellPlanLabel(discount.value),
        tag: `A·${discountTextOf(discount.value)}`,
        ready: sell.ready,
        unit: sell.ready ? sell.unit : null,
        items: sell.items,
        qty: planQty.value.sell,
        total: null,
        recvUnit: null,
        recvTotal: null,
      })
    }
    for (const d of others) {
      groups.push({
        key: d.key,
        label: d.label,
        tag: d.key === 'liquid' ? 'B' : 'C',
        ready: d.ready,
        unit: d.ready ? d.unit : null,
        items: d.items,
        qty: d.key === 'liquid' ? planQty.value.liquid : planQty.value.dispose,
        total: null,
        recvUnit: null,
        recvTotal: null,
      })
    }
    // 合计 = 单件 × 件数；费表缺失（unit=null）保持「—」。
    // 回款口径（未扣采购与头程前的值）= 单件损益 +（单件成本 + 头程）：
    //   A = 成交价×(1−佣金) − FBA配送费；B = ASP×回收率×(1−佣金) − 清算处理费；
    //   C 按同一公式 = −弃置费（弃置无回款，未扣成本前仍净流出弃置费）。
    const baseCost = costUnit.value + headFreight.value
    return groups.map(g => {
      const recvUnit = g.ready && g.unit != null ? round2(g.unit + baseCost) : null
      return {
        ...g,
        total: g.ready && g.unit != null ? round2(g.unit * g.qty) : null,
        recvUnit,
        recvTotal: recvUnit == null ? null : round2(recvUnit * g.qty),
      }
    })
  })

  /** 导出费用明细 Excel（列结构与页面表格一致，金额保留两位小数、不带货币符，便于再计算） */
  function exportDetail () {
    const row: Record<string, unknown> = {
      sku: skuText.value,
      tier: FBA_TIER_LABEL[fbaTier.value],
      weightG: billWeightG.value,
      qty: totalQty.value,
      price: round2(price.value),
      costUnit: round2(costUnit.value),
      headFreight: round2(headFreight.value),
    }
    const cols: { title: string, key: string, width?: number }[] = [
      { title: 'SKU', key: 'sku', width: 130 },
      { title: '尺寸', key: 'tier', width: 60 },
      { title: '重量(g)', key: 'weightG', width: 70 },
      { title: '数量', key: 'qty', width: 60 },
      { title: '售价', key: 'price', width: 80 },
      { title: '采购/单', key: 'costUnit', width: 80 },
      { title: '头程/单', key: 'headFreight', width: 80 },
    ]
    for (const d of detailRows.value) {
      const tag = d.tag
      for (const it of d.items) {
        const k = `${d.key}_${it.label}`
        row[k] = it.value == null ? '' : round2(it.value)
        cols.push({ title: `${tag}·${it.label}`, key: k, width: 90 })
      }
      row[`${d.key}_recv_unit`] = d.recvUnit == null ? '' : round2(d.recvUnit)
      cols.push({ title: `${tag}·回款/单`, key: `${d.key}_recv_unit`, width: 90 })
      row[`${d.key}_unit`] = d.unit == null ? '' : round2(d.unit)
      cols.push({ title: `${tag}·利润/单`, key: `${d.key}_unit`, width: 90 })
      row[`${d.key}_qty`] = d.qty
      cols.push({ title: `${tag}·件数`, key: `${d.key}_qty`, width: 70 })
      row[`${d.key}_total`] = d.total == null ? '' : round2(d.total)
      cols.push({ title: `${tag}·合计损益`, key: `${d.key}_total`, width: 100 })
      row[`${d.key}_recv_total`] = d.recvTotal == null ? '' : round2(d.recvTotal)
      cols.push({ title: `${tag}·合计回款`, key: `${d.key}_recv_total`, width: 100 })
    }
    void exportExcel([row], `损耗测算明细-${skuText.value || '测算'}`, cols)
  }

  // ---------- 格式化 ----------
  function fmt (n: number): string {
    return (Math.round(n * 100) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }
  /** USD 金额：保留显式正负号，颜色只作辅助 */
  function usd (n: number): string {
    return `$ ${fmt(n)}`
  }
  function usdSigned (n: number): string {
    if (n === 0) return '$ 0.00'
    const sign = n > 0 ? '+' : '−'
    return `${sign} $ ${fmt(Math.abs(n))}`
  }
  /** 人民币展示：按当前汇率把 USD 折算成 ¥，同样保留显式正负号 */
  function cny (n: number): string {
    return `¥ ${fmt(n * fxRate.value)}`
  }
  function cnySigned (n: number): string {
    const v = n * fxRate.value
    if (v === 0) return '¥ 0.00'
    const sign = v > 0 ? '+' : '−'
    return `${sign} ¥ ${fmt(Math.abs(v))}`
  }
  function pnlClass (n: number): string {
    if (n > 0) return 'text-success'
    if (n < 0) return 'text-error'
    return ''
  }

  function resetParams () {
    commission.value = 15
    // 配送费查表入参回到 BI 毛重 + 按重量推断的分段（不再有手填的固定 $6）
    billWeightG.value = Math.max(0, Math.round(numOf(row.value?.['单品毛重(g)'])))
    fbaTier.value = inferTier(billWeightG.value)
    recoverRate.value = 8
    headFreight.value = 2
    fxRate.value = 7.2
    discount.value = 0.5
    costUnit.value = autoCost.value
    // ASP 默认口径 = 当前售价
    aspPrice.value = price.value > 0 ? price.value : null
  }

  // ---------- 取数 ----------
  async function load () {
    const id = String(route.query.id ?? '').trim()
    if (!id) {
      errorMsg.value = '缺少产品行参数（请从任务列表的「测算」按钮进入）'
      return
    }
    loading.value = true
    errorMsg.value = ''
    try {
      row.value = await fetchBiRowById(id)
      if (!row.value) errorMsg.value = '未找到该产品行（可能已被删除或数据已同步更新）'
    } catch {
      row.value = null
      errorMsg.value = '加载产品数据失败，请稍后重试'
    } finally {
      loading.value = false
    }
    if (row.value) {
      setQty('sell', totalQty.value)
      costUnit.value = autoCost.value
      // 配送费查表入参预填：计费重量取 BI「单品毛重(g)」（单件毛重 ≈ 计费重，可手改），
      // 分段按重量推断（≤453.6g 小标准件 / ≤9071.8g 大标准件 / 其余小号大件，可手选）
      const g = numOf(row.value['单品毛重(g)'])
      if (g > 0) billWeightG.value = Math.round(g)
      fbaTier.value = inferTier(billWeightG.value)
      // ASP 预填当前售价（方案 B 口径即当前售价，可手改）
      if (price.value > 0) aspPrice.value = price.value
      // 同 SKU 全部库存记录异步加载（不拦主视图；完成后再按合计口径重置分布与推算成本）
      void loadStock(String(row.value.component_id ?? ''), skuText.value)
    }
  }
  watch(() => route.query.id, () => {
    void load()
  }, { immediate: true })

  // ---------- 回写审批单 ----------
  // 把当前测算结论按 relation（bi_rows id）写回关联审批单的 loss_calc 字段，
  // 详情页（ApprovalDetailView）在单据信息下面、审批内容之前展示。
  const writingBack = ref(false)
  const writeBackMsg = ref('')
  const writeBackWarn = ref(false)
  /** 每张失败单的订单号与原因，结束后在工具栏下方列出 */
  const writeBackFailures = ref<{ id: string, reason: string }[]>([])

  function round2 (n: number): number {
    return Math.round(n * 100) / 100
  }

  /** 当前测算结论的落库形态（可反复覆盖，审批单只保留最新一次） */
  const lossCalcSnapshot = computed<LossCalcSnapshot>(() => ({
    version: 1,
    at: new Date().toISOString(),
    sku: skuText.value,
    name: nameText.value,
    totalQty: totalQty.value,
    totalPnl: round2(totalPnl.value),
    best: bestPlan.value
      ? { label: bestPlan.value.winner.label, total: round2(bestPlan.value.total) }
      : null,
    plans: distRows.value.map(r => ({
      key: r.key,
      label: r.label,
      qty: r.qty,
      unit: r.ready ? round2(r.unit) : null,
      total: r.total == null ? null : round2(r.total),
    })),
    params: {
      price: round2(price.value),
      discount: discount.value,
      // 方案 A 实际采用的折扣档（本页按手填折扣单档口径求解，与 discount 同值；
      // 留键兼容历史快照，详情页展示以 plans[].label 为准）
      sellDiscount: discount.value,
      commission: commission.value,
      costUnit: round2(costUnit.value),
      headFreight: round2(headFreight.value),
      billWeightG: billWeightG.value,
      fbaTier: fbaTier.value,
      recoverRate: recoverRate.value,
      fxRate: fxRate.value,
      aspPrice: aspVal.value,
    },
  }))

  async function writeBackToOrders () {
    const rowId = String(route.query.id ?? '').trim()
    if (!rowId || writingBack.value) return
    writingBack.value = true
    writeBackMsg.value = ''
    writeBackFailures.value = []
    try {
      const orders = await getOrdersByRow(rowId)
      if (orders.length === 0) {
        writeBackWarn.value = true
        writeBackMsg.value = '该产品没有关联的审批单，无法回写'
        return
      }
      const snap = lossCalcSnapshot.value
      let processed = 0
      const results = await Promise.allSettled(
        orders.map(o => updateApprovalOrder(o.id, { loss_calc: snap }).finally(() => {
          processed++
          // 并发回写也要看得到进度：每完成一张就报一次「已处理 n/总 m」
          writeBackMsg.value = `回写中：已处理 ${processed}/${orders.length}`
        })),
      )
      for (const [i, r] of results.entries()) {
        if (r.status === 'rejected') {
          writeBackFailures.value.push({
            id: String(orders[i]!.id),
            reason: errorMessage(r.reason),
          })
        }
      }
      const ok = results.filter(r => r.status === 'fulfilled').length
      const fail = results.length - ok
      writeBackWarn.value = fail > 0
      writeBackMsg.value = fail > 0
        ? `回写完成：成功 ${ok} 张，失败 ${fail} 张（失败明细见下方）`
        : `已回写 ${ok} 张审批单`
    } catch (error) {
      writeBackWarn.value = true
      writeBackMsg.value = `回写失败：${errorMessage(error)}`
    } finally {
      writingBack.value = false
    }
  }

  function goBack () {
    if (window.history.length > 1) router.back()
    else router.push('/workStream')
  }
</script>

<style scoped lang="scss">
.calc-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px 24px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.calc-state p {
  margin: 0;
  font-size: 14px;
}

/* 工具栏：标题居左，回写按钮 + 消息提示靠右（ml-auto 推到行尾） */
.calc-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.wb-msg {
  font-size: 13px;
  color: rgba(var(--v-theme-success), 1);
}

.wb-msg--warn {
  color: rgba(var(--v-theme-warning), 1);
}

/* 回写失败清单：单号 + 原因逐条列出，颜色只做辅助 */
.wb-failures {
  padding: 8px 12px;
  font-size: 12px;
  color: rgba(var(--v-theme-error), 1);
  border: 1px solid rgba(var(--v-theme-error), 0.35);
  border-radius: 6px;
  background: rgba(var(--v-theme-error), 0.06);
}

.wb-failures-title {
  font-weight: 700;
  margin-bottom: 2px;
}

.wb-failures-line {
  line-height: 1.5;
}

/* Vuetify4 栅格间距走 gap 变量（默认 24px，列宽公式自带 gap 补偿、改值不破坏 cols），
 * 这里钉为 12px 与整页间距节奏一致 */
.calc-row {
  /* 必须带单位：v-col 的 flex-basis 是 calc(100% + var(--v-col-gap-x))，
   * 无单位 0 会让百分比+数字运算非法、整条声明失效，cols 栅格宽度全部塌陷 */
  --v-col-gap-x: 10px;
  --v-col-gap-y: 12px;
}

/* Vuetify 4.1.7 的 .v-col-8/.v-col-4 列宽类实际不生效（列宽公式依赖 CSS 变量
 * 且样式包在 @layer vuetify-components 内，真机探针实测两栏被 .v-col 默认
 * flex:1 1 0 平分成 50/50）。scoped 规则是 unlayered 样式、优先级高于 @layer，
 * 直接钉死 8:4：宽度按「行宽 - 一个列间距」后 2/3 与 1/3 分（flex gap 不占列宽） */
.calc-row>.v-col:first-child {
  flex: 0 0 calc((100% - var(--v-col-gap-x, 12px)) * 8 / 12);
  max-width: calc((100% - var(--v-col-gap-x, 12px)) * 8 / 12);
}

.calc-row>.calc-col-grid {
  flex: 0 0 calc((100% - var(--v-col-gap-x, 12px)) * 4 / 12);
  max-width: calc((100% - var(--v-col-gap-x, 12px)) * 4 / 12);
}

.calc-main,
.calc-col-grid {
  display: grid;
  /* 显式单列 minmax(0,1fr)：默认 auto 轨道的最小尺寸=内容 min-content，
   * nowrap 宽表格会把轨道撑到自然宽、横向溢出整页（费用明细表踩过：轨道被撑到 1999px），
   * minmax(0,1fr) 让轨道可收缩，溢出交给内部 overflow 容器消化 */
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-content: start;
  align-items: start;
}

/* 右侧方案/结论卡固定展示：左栏（库存+参数）长于视口时页面下滚，
 * 右栏钉在距顶 16px 处不再跟随滚走（右栏高度=内容高，sticky 有滚动余量） */
.calc-col-grid {
  position: sticky;
  top: 16px;
}

/* 必须排在 sticky 之后：同优先级按源码顺序覆盖，窄屏单列时
 * 右栏排在左栏下方流式展示，不再钉顶 */
@media (max-width: 1100px) {
  .calc-col-grid {
    position: static;
  }
}

/* 产品与库存（合卡紧凑版）。
 * 外壳换成 AppSection（flush 模式：内容体无内边距）——
 * 左右下内边距由这里补，标题行的间距由 AppSection 头部自带 padding 提供 */
.prod-body {
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr);
  gap: 12px;
  padding: 0 14px 14px;
}

.prod-img-empty {
  height: 80px;
  width: 80px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.05);
  color: rgba(var(--v-theme-on-surface), 0.35);
}

.prod-stock {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.stock-seg {
  min-width: 0;
}

/* 产品数据两列展示，缩短产品卡高度；产品名称跨全宽 */
.prod-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 12px;
}

.prod-field {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
  padding: 4px 0;
}

.prod-field+.prod-field {
  border-top: 1px dashed rgba(var(--v-theme-on-surface), 0.08);
}

.prod-field--wide {
  grid-column: 1 / -1;
}

.f-label {
  flex: none;
  width: 72px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.f-value {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 产品名称最多两行，超出省略号收尾（模板已有 :title 悬浮看全名） */
.prod-field--wide .f-value {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  white-space: normal;
  word-break: break-all;
}

.f-strong {
  font-size: 13px;
  font-weight: 700;
}

/* 处置分布 + 分布结论并排一行：两卡弹性等分，窄屏自动换行堆叠 */
.dist-conclusion-row {
  display: flex;
  align-items: stretch;
  gap: 12px;
  flex-wrap: wrap;
}

/* 两卡并排：grow 按 3:2 分配（分布卡行内件多需偏宽），
 * basis 400+300+gap ≈ 712px，低于 8 列栏在 1280px 视口的典型宽度，不再触发换行 */
.dist-conclusion-row>.dist-cell {
  flex: 3 1 400px;
  min-width: 0;
}

/* 处置分布：三方案滑杆行（名称固定宽防滑杆抖动，行距由容器 gap 提供） */
.dist-rows {
  display: grid;
  gap: 8px;
}

.dist-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dist-name {
  flex: none;
  width: 108px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.dist-name--sell {
  color: rgb(var(--v-theme-primary));
}

.dist-name--liquid {
  color: rgb(var(--v-theme-success));
}

.dist-name--dispose {
  color: rgb(var(--v-theme-error));
}

.dist-slider {
  flex: 1;
}

.dist-qty-input {
  flex: none;
  width: 80px;
}

.dist-total {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  margin-bottom: 5px;
}

/* 字段行间距：v-row density=compact 档是 --v-col-gap-x: 8px（Vuetify 最小标准档），
 * 再缩小直接钉变量（scoped unlayered 优先于 @layer 的密度档）；带单位，
 * v-col 宽度公式 calc(% + var(--v-col-gap-x)) 自动跟随、cols 栅格不受影响 */
.param-grid .v-row {
  --v-col-gap-x: 4px;
}

/* 测算参数 */
.param-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.param-item label {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.param-tip {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.5);
  line-height: 1.3;
}

/* 查表 tip + 调整图标行：图标点击跳「费用设置」对应区块 */
.param-tip-row {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

/* 调整小图标：低调常驻，hover 高亮 */
.fee-adjust-icon {
  flex: none;
  cursor: pointer;
  opacity: 0.45;
  transition: opacity 0.15s ease;
}

.fee-adjust-icon:hover {
  opacity: 1;
  color: rgb(var(--v-theme-primary));
}

/* 只读查表值展示格：模拟输入框外观但不可编辑 */
.param-readonly {
  height: 28px;
  display: flex;
  align-items: center;
  padding: 0 12px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 6px;
  background: rgba(var(--v-theme-surface), 0.4);
  font-size: 13px;
}

.param-adopt {
  color: rgb(var(--v-theme-primary));
  cursor: pointer;
  margin-left: 4px;
}

/* FBA 配送费查表控件组：尺寸分段 + 计费重量并排 */
.fee-lookup {
  display: flex;
  gap: 8px;
}

.fee-lookup :deep(.v-select) {
  flex: 1.5 1 0;
  min-width: 0;
}

.fee-lookup :deep(.v-text-field) {
  flex: 1 1 0;
  min-width: 0;
}

.fee-tip--warn {
  color: rgb(var(--v-theme-warning));
}

/* 方案 A 折扣输入：标题栏里「折扣 [5] 折」紧凑组合，宽度只放得下 2 位数字 + 单位 */
.lc-discount {
  display: flex;
  align-items: center;
  gap: 4px;
}

.lc-discount-label {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.lc-discount-input {
  width: 82px;
}

.result-body {
  display: grid;
  gap: 6px;
}

.result-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.rl-label {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.rl-value {
  font-size: 13px;
  font-weight: 600;
  margin-left: auto;
}

.result-line--hero {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.result-line--hero .rl-value {
  font-size: 17px;
  font-weight: 700;
  margin-left: 0;
}

.rl-sub {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.5);
}

.result-lines {
  display: grid;
  gap: 3px;
  padding: 0 10px;
}

.result-line--total {
  border-top: 1px dashed rgba(var(--v-theme-on-surface), 0.15);
  padding-top: 5px;
}

.result-line--total .rl-value {
  font-size: 14px;
  font-weight: 700;
}

.result-note {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  padding: 0 10px;
}

/* 测算公式折叠：卡片底部的切换行 + 展开后的公式盒（USD，与费用明细同口径） */
.formula-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 6px 10px 0;
  border: none;
  background: none;
  cursor: pointer;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  transition: color 0.15s;
}

.formula-toggle:hover {
  color: rgb(var(--v-theme-primary));
}

.formula-box {
  margin: 6px 10px 0;
  padding: 8px 10px;
  border: 1px dashed rgba(var(--v-theme-on-surface), 0.25);
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.03);
  display: grid;
  gap: 4px;
}

.formula-line {
  font-size: 11px;
  line-height: 1.5;
  color: rgba(var(--v-theme-on-surface), 0.75);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  word-break: break-all;
}

.formula-line--value {
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
}

.conclusion-body {
  display: grid;
  gap: 8px;
}

.conclusion-hero {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
}

.ch-value {
  font-size: 20px;
  font-weight: 700;
}

/* 总件数：hero 行右侧小字，不被正负着色覆盖 */
.conclusion-hero .ch-qty {
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* 分布行块：行内（名称/滑杆/件数/方案总损益/一键应用）+ 行下单件损益，虚线分隔 */
.dist-block {
  padding-bottom: 6px;
  border-bottom: 1px dashed rgba(var(--v-theme-on-surface), 0.1);
}

.dist-block:last-child {
  padding-bottom: 0;
  border-bottom: none;
}

/* 方案总损益：件数输入框后右对齐，随正负变色 */
.dist-row-total {
  flex: none;
  min-width: 96px;
  text-align: right;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* 单件损益：行下小字，与滑杆起点对齐 */
.dist-unit-line {
  padding-left: 120px;
  margin-top: 2px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.bp-apply {
  flex: none;
}

/* 最佳收益重点提示：正负着色块 */
.best-banner {
  padding: 10px 12px;
  border-radius: 10px;
  display: grid;
  gap: 4px;
  border: 1px solid;
}

.bb-pos {
  background: rgba(var(--v-theme-success), 0.1);
  border-color: rgba(var(--v-theme-success), 0.35);
}

.bb-neg {
  background: rgba(var(--v-theme-error), 0.1);
  border-color: rgba(var(--v-theme-error), 0.35);
}

.bb-head {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
}

.bb-pos .bb-head {
  color: rgb(var(--v-theme-success));
}

.bb-neg .bb-head {
  color: rgb(var(--v-theme-error));
}

.bb-plan {
  font-size: 13px;
  font-weight: 600;
}

.bb-value {
  font-size: 22px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.bb-note {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.bb-empty {
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  background: rgba(var(--v-theme-on-surface), 0.04);
}

/* 最优结论行：跟随损益正负变色 */
.bp-result {
  margin-top: 2px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* 站点 chip（US/CA/UK/EU） */
.f-dim {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.45);
  font-weight: 400;
}

.site-chip {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.5px;
  background: rgba(var(--v-theme-primary), 0.12);
  color: rgb(var(--v-theme-primary));
}

.site-chip[data-site='CA'] {
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}

.site-chip[data-site='UK'] {
  background: rgba(var(--v-theme-success), 0.12);
  color: rgb(var(--v-theme-success));
}

.site-chip[data-site='EU'] {
  background: rgba(var(--v-theme-secondary), 0.15);
  color: rgb(var(--v-theme-secondary));
}

/* 库存资料（同 SKU 多条记录表） */
.stock-state {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  padding: 4px 2px;
}

.stock-state--empty {
  font-size: 12px;
}

.stock-scroll {
  max-height: 220px;
  overflow: auto;
}

.stock-list {
  display: grid;
}

.stock-item {
  padding: 4px 0;
  min-width: 0;
}

.stock-item+.stock-item {
  border-top: 1px dashed rgba(var(--v-theme-on-surface), 0.08);
}

.stock-item__top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.stock-item__wh {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stock-item__sub {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.stock-item__shop {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stock-item__sub .stock-ages {
  flex: 1;
}

.stock-item--total {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  border-top: 1px dashed rgba(var(--v-theme-on-surface), 0.18);
  font-size: 12px;
  font-weight: 700;
}

.stock-item__sum {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stock-num {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.stock-ages {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.age-chip {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 8px;
  font-size: 11px;
  background: rgba(var(--v-theme-on-surface), 0.07);
  color: rgba(var(--v-theme-on-surface), 0.75);
  white-space: nowrap;
}

.age-self {
  font-size: 11px;
  color: rgba(var(--v-theme-primary), 0.8);
}

/* 费用明细表：独立整页宽区块，置于两栏行（v-row.calc-row）下方=页面最底部；
 * 分组表头两行（基础列 rowspan / 方案列组 colspan），
 * 列多放不下 → 容器横向滚动（不撑破整页布局）；细边框紧凑网格 */
.lc-detail {
  min-width: 0;
}

.lc-detail-scroll {
  overflow-x: auto;
}

.lc-detail-table {
  border-collapse: collapse;
  font-size: 12px;
  white-space: nowrap;
  min-width: 100%;
}

/*
 * 明细表视觉口径与全站数据表（indigo-grid.scss 的 .v-data-table）对齐：
 * 无竖向格网、只留行底线（--ig-line 半透明，浅/暗主题同源同色系）；
 * 表头 surface-2 浅底 + text-dim 字色 + 600 字重。
 */
.lc-detail-table th,
.lc-detail-table td {
  padding: 6px 10px;
  text-align: right;
  border-bottom: 1px solid rgba(var(--ig-line-rgb), 0.55);
}

.lc-detail-table thead th {
  background: var(--ig-surface-2);
  color: var(--ig-text-dim);
  font-weight: 600;
}

/* 双层表头的分组行与子列行之间：稍深一条整线（var(--ig-line) 不透明） */
.lc-detail-table thead tr:first-child th {
  border-bottom: 1px solid var(--ig-line);
}

/*
 * 方案组左侧的功能分隔线：A/B/C 方案几十列横向并排，完全无竖线会糊成
 * 一片，仅在每组首列（组表头 .lc-dgroup 与子表头/数据行的 .lc-dfirst）
 * 左侧补一条与行线同色的浅竖线 —— 是分组标识，不是竖格网。
 */
.lc-detail-table .lc-dgroup,
.lc-detail-table .lc-dfirst {
  border-left: 1px solid rgba(var(--ig-line-rgb), 0.55);
}

.lc-detail-table .lc-dgroup {
  /* 方案列组表头：浅主色底块，与基础列区分 */
  background: rgba(var(--v-theme-primary), 0.06);
  color: rgb(var(--v-theme-primary));
}

/* 与数据表 hover 口径一致的淡主色底 */
.lc-detail-table tbody tr:hover td {
  background: rgba(var(--ig-primary-rgb), 0.04);
}

.lc-detail-table td.lc-dtext,
.lc-detail-table th.lc-dtext {
  text-align: left;
}

.lc-detail-table td.lc-dnum {
  font-variant-numeric: tabular-nums;
}
</style>
