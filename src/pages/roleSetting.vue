<template>
  <v-container class="ig-page page-bg px-30 pb-6" fluid>
    <!-- 页头：PageHeader 统一三段式 -->
    <PageHeader class="my-3" description="管理成员所属角色与权限" icon="mdi-account-group-outline" title="角色设置" />
    <!-- 成员表格卡片 -->
    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <!-- 卡片工具栏：成员数 + 搜索 -->
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <div class="flex-grow-1">
          <span class="text-[13px] text-medium-emphasis">
            <b class="text-primary">{{ data.length }}</b> 位成员</span>
        </div>

        <v-text-field
          v-model="search"
          class="filter-input"
          clearable
          density="compact"
          hide-details
          label="搜索成员"
          prepend-inner-icon="mdi-magnify"
          single-line
          style="max-width: 300px"
          variant="outlined"
        />
      </div>

      <v-divider />

      <v-data-table
        v-model:page="page"
        class="text-[12px]"
        density="compact"
        :headers="headers"
        hover
        :items="data"
        :items-per-page="itemsPerPage"
        :loading="memberLoading"
        :search="search"
      >
        <template #item.avatar_url="{ value }">
          <v-avatar color="primary" size="30" variant="tonal">
            <v-img v-if="value" :src="value" />
            <v-icon v-else icon="mdi-account" size="20" />
          </v-avatar>
        </template>

        <template #item.name="{ value }">
          <span class="text-[13px] font-semibold">{{ value }}</span>
        </template>

        <template #item.role="{ value }">
          <v-chip color="primary" label size="small" variant="tonal">{{ roleName(value) }}</v-chip>
        </template>

        <template #item.permission="{ item }">
          <div class="d-flex flex-wrap justify-center ga-1">
            <span v-for="p in permissionsOf(item)" :key="p.key" class="text-[12px] text-medium-emphasis">
              {{ p.title }}</span>
          </div>
        </template>

        <template #item.department="{ value }">
          <span class="text-[13px]">{{ value }}</span>
        </template>

        <template #item.status="{ value }">
          <v-chip :color="value === 1 ? 'success' : value === 2 ? 'warning' : 'error'" size="small" variant="tonal">
            {{ value == 1 ? '通过' : value == 2 ? '驳回' : '待审批' }}
          </v-chip>
        </template>

        <template #item.action="{ item }">
          <div class="d-flex justify-center ga-1">
            <v-icon-btn
              color="primary"
              icon="mdi-clipboard-edit-outline"
              size="30"
              title="权限变更"
              variant="tonal"
              @click="goEdit(item)"
            >
              <v-icon size="16" />
            </v-icon-btn>

            <!-- 删除成员（仅超管可用；自己 / 最后一个超管在点下时就被拦下，与服务端同一口径） -->
            <v-icon-btn
              :color="removeBlockedReason(item) ? undefined : 'error'"
              :disabled="!!removeBlockedReason(item)"
              icon="mdi-account-remove-outline"
              size="30"
              :title="removeBlockedReason(item) || '删除成员'"
              variant="tonal"
              @click="askRemoveUser(item)"
            >
              <v-icon size="16" />
            </v-icon-btn>
          </div>
        </template>

        <template #bottom>
          <div class="d-flex justify-center py-2">
            <!-- total-visible 必须固定：不传时按钮数随容器宽自适应，而这个容器宽度又由按钮数决定，来回振荡页码就一直晃 -->
            <v-pagination
              v-model="page"
              active-color="primary"
              density="compact"
              :length="pageCount"
              :total-visible="7"
            />
          </div>
        </template>
      </v-data-table>
    </v-sheet>

    <!--
      权限设置：按角色勾选「能去哪些页面」（数据落 PB role_route_rules，迁移 1797100000）。
      页面清单从路由表推导（router.options.routes），与守卫/菜单共用 canAccess 同一判定；
      「可执行操作」无运行时配置，仍由 permissions.ts 的静态动作表只读展示。
    -->
    <PageHeader class="my-3" description="按角色勾选可访问的页面；保存后守卫与侧边栏菜单立即同口径生效" icon="mdi-shield-check-outline" title="权限设置" />

    <!--
      审批人权限（自动对齐人员配置，**只读展示、不在此勾选**）：
        · 审批人员 —— 人员配置的「团队审批人」（含覆盖值）：有审批权限，但只能审批流到自己手上的单子；
        · 部门审批人 —— 人员配置的「部门审批人」（含覆盖值）：可审批属于自己部门内的全部审批单。
      名单由 utils/organazation 的 approverRosterOf 汇总（覆盖值灌入后 loadApprovers 会重取），
      维护入口就是下方「人员配置」区块 —— 这里勾选不了，改名单去那边换人。
    -->
    <div class="approver-cards d-flex flex-wrap ga-4 my-3">
      <v-sheet class="card-border pa-4 approver-card">
        <div class="d-flex align-center ga-2 pb-2">
          <v-icon icon="mdi-account-check-outline" size="18" />
          <span class="text-subtitle-2 font-weight-medium">审批人员</span>

          <v-chip color="info" label size="x-small" variant="tonal">
            {{ approverRoster.filter(r => r.teams.length > 0).length }} 人
          </v-chip>
        </div>

        <p class="text-[12px] text-medium-emphasis pb-2">
          有审批权限，但只能审批<strong>流到自己手上</strong>的审批单。名单自动取人员配置的「团队审批人」（含更换过的覆盖值），无需在此勾选。
        </p>

        <div class="d-flex flex-wrap ga-1">
          <v-chip
            v-for="r in approverRoster.filter(r => r.teams.length > 0)"
            :key="`team-${r.name}`"
            label
            size="small"
            variant="tonal"
          >
            {{ r.name }}
            <span class="text-[10px] text-medium-emphasis">&nbsp;（{{ r.teams.join('、') }}）</span>
          </v-chip>

          <span
            v-if="!approverRoster.some(r => r.teams.length > 0)"
            class="text-[12px] text-medium-emphasis"
          >
            还没有团队审批人 —— 到下方「人员配置」维护
          </span>
        </div>
      </v-sheet>

      <v-sheet class="card-border pa-4 approver-card">
        <div class="d-flex align-center ga-2 pb-2">
          <v-icon icon="mdi-office-building-outline" size="18" />
          <span class="text-subtitle-2 font-weight-medium">部门审批人</span>

          <v-chip color="info" label size="x-small" variant="tonal">
            {{ approverRoster.filter(r => r.depts.length > 0).length }} 人
          </v-chip>
        </div>

        <p class="text-[12px] text-medium-emphasis pb-2">
          可审批<strong>属于自己部门内</strong>的全部审批单（含该部门下所有团队）。名单自动取人员配置的「部门审批人」（含更换过的覆盖值），无需在此勾选。
        </p>

        <div class="d-flex flex-wrap ga-1">
          <v-chip
            v-for="r in approverRoster.filter(r => r.depts.length > 0)"
            :key="`dept-${r.name}`"
            label
            size="small"
            variant="tonal"
          >
            {{ r.name }}
            <span class="text-[10px] text-medium-emphasis">&nbsp;（{{ r.depts.join('、') }}）</span>
          </v-chip>

          <span
            v-if="!approverRoster.some(r => r.depts.length > 0)"
            class="text-[12px] text-medium-emphasis"
          >
            还没有部门审批人 —— 到下方「人员配置」维护
          </span>
        </div>
      </v-sheet>
    </div>

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <v-select
          v-model="permRole"
          class="filter-input"
          density="compact"
          hide-details
          :items="permRoleOptions"
          label="选择角色"
          :loading="permLoading"
          prepend-inner-icon="mdi-shield-account-outline"
          style="max-width: 260px"
          variant="outlined"
          @update:model-value="applyPermDraft"
        />

        <v-chip
          color="info"
          label
          size="small"
          variant="tonal"
        >
          可访问 <b>{{ permVisibleCount }}</b> / {{ permRouteItems.length }} 个页面
        </v-chip>

        <v-spacer />

        <v-btn :disabled="!permDirty" size="small" variant="text" @click="resetPermDraft">撤销改动</v-btn>

        <v-btn v-if="permHasOwnRule" size="small" variant="text" @click="askResetPerm">恢复默认</v-btn>

        <v-btn
          color="primary"
          :disabled="!permDirty"
          :loading="permSaving"
          size="small"
          variant="flat"
          @click="savePerm"
        >保存</v-btn>
      </div>

      <v-divider />

      <div v-if="!permRole" class="pa-8 text-center text-[13px] text-medium-emphasis">
        选择一个角色后，勾选它可以访问的页面（不勾选 = 不可访问）
      </div>

      <div v-else class="py-3">
        <div class="d-flex align-center flex-wrap ga-3 px-2 pb-3">
          <v-text-field
            v-model="permSearch"
            class="filter-input"
            clearable
            density="compact"
            hide-details
            label="搜索页面"
            prepend-inner-icon="mdi-magnify"
            single-line
            style="max-width: 240px"
            variant="outlined"
          />

          <span v-if="permInheritedFrom" class="text-[12px] text-medium-emphasis">
            该角色尚未单独设置，当前勾选来自默认权限口径；保存后以勾选为准
          </span>

          <span v-else class="text-[12px] text-medium-emphasis">
            已按勾选授权：勾了的页面才能进，保底页（入口页等）始终放行
          </span>
        </div>

        <div class="perm-groups">
          <div v-for="group in permGroups" :key="group.name" class="perm-group">
            <div class="perm-group__head">
              <span class="perm-group__title">{{ group.name }}</span>
              <span class="text-[12px] text-medium-emphasis">{{ group.visible }} / {{ group.routes.length }}</span>
              <v-spacer />
              <v-btn size="x-small" variant="text" @click="setPermGroup(group, true)">全选</v-btn>
              <v-btn size="x-small" variant="text" @click="setPermGroup(group, false)">全不选</v-btn>
            </div>

            <div class="perm-grid">
              <v-checkbox
                v-for="r in group.shown"
                :key="r.path"
                class="fv-check text-[12px]"
                color="primary"
                density="compact"
                :disabled="isProtectedPermPath(r.path)"
                hide-details
                :model-value="!permDraftDenied.has(r.path)"
                @update:model-value="setPermAllowed(r.path, $event)"
              >
                <template #label>
                  <v-tooltip location="top">
                    <template #activator="{ props }">
                      <span class="text-[12px]" v-bind="props">{{ r.title }}</span>
                    </template>
                    {{ r.path }}
                  </v-tooltip>
                </template>
              </v-checkbox>
            </div>
          </div>
        </div>

        <v-divider class="mt-3" />

        <div class="perm-chips px-2 py-2">
          <span class="text-[12px] text-medium-emphasis mr-2">可执行操作（随角色档位固定）：</span>

          <v-tooltip
            v-for="a in permActions"
            :key="a.key"
            location="top"
          >
            <template #activator="{ props }">
              <v-chip label size="small" variant="tonal" v-bind="props">{{ a.title }}</v-chip>
            </template>
            {{ a.desc }}
          </v-tooltip>

          <span v-if="permActions.length === 0" class="text-disabled">—</span>
        </div>
      </div>
    </v-sheet>

    <!-- 团队 → 默认审批人：数据在 data/people.json（页面上的「新增团队」直接写它，见 utils/peopleConfig） -->
    <PageHeader class="my-3" description="管理团队默认审批人；部门审批人按部门维护（同部门的团队共用）" icon="mdi-account-multiple-outline" title="人员配置" />

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <div class="flex-grow-1">
          <span class="text-[13px] text-medium-emphasis">
            <b class="text-primary">{{ approverRows.length }}</b> 个团队</span>

          <span v-if="customCount" class="text-[12px] text-medium-emphasis ml-2">
            · 团队已改 <b class="text-primary">{{ customCount }}</b> 个</span>

          <span v-if="deptCustomCount" class="text-[12px] text-medium-emphasis ml-2">
            · 部门已改 <b class="text-primary">{{ deptCustomCount }}</b> 个</span>
        </div>

        <v-btn
          color="primary"
          prepend-icon="mdi-account-plus-outline"
          size="small"
          variant="flat"
          @click="openAddPerson"
        >新增团队</v-btn>

        <v-text-field
          v-model="approverSearch"
          class="filter-input"
          clearable
          density="compact"
          hide-details
          label="搜索团队 / 审批人"
          prepend-inner-icon="mdi-magnify"
          single-line
          style="max-width: 260px"
          variant="outlined"
        />
      </div>

      <v-divider />

      <v-data-table
        class="text-[12px]"
        density="compact"
        :headers="approverHeaders"
        hover
        :items="approverRows"
        :items-per-page="10"
        :items-per-page-options="[10, 20, 50]"
        :loading="approverLoading"
        :search="approverSearch"
      >
        <!-- 上级部门：hover 出铅笔，点击就地变文本框（回车/失焦保存，Esc 取消；写 data/people.json，见 saveDeptEdit） -->
        <template #item.parent="{ item }">
          <v-text-field
            v-if="deptEditGroup === item.group"
            v-model="deptEditDraft"
            autofocus
            class="dept-inline-input"
            density="compact"
            hide-details
            :loading="deptSaving"
            placeholder="新部门"
            single-line
            variant="outlined"
            @blur="onDeptBlur"
            @keydown.enter="onDeptEnter"
            @keydown.esc.prevent="deptEditGroup = ''"
          />

          <div v-else class="d-flex align-center ga-1">
            <span class="text-[12px]">{{ item.parent }}</span>

            <v-icon-btn
              aria-label="修改部门"
              class="dept-pencil"
              icon="mdi-pencil-outline"
              size="x-small"
              title="修改部门"
              variant="text"
              @click="openDeptEdit(item)"
            />
          </div>
        </template>

        <template #item.manager="{ item }">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-img v-if="item.avatar" :alt="item.manager" :src="item.avatar" />
              <span v-else class="text-[12px] font-weight-semibold">{{ item.manager?.slice(0, 1) }}</span>
            </v-avatar>

            <div class="d-flex flex-column">
              <span class="text-[13px] font-semibold">{{ item.manager || '—' }}</span>
              <span v-if="item.email" class="text-[11px] text-medium-emphasis">{{ item.email }}</span>
            </div>
          </div>
        </template>
        <!-- 部门审批人：部门级维护（同部门的团队共用），默认取 organazation 的 parentManager -->
        <template #item.deptManager="{ item }">
          <div class="d-flex align-center ga-2">
            <span class="text-[13px] font-semibold">{{ item.deptManager || '—' }}</span>

            <v-chip v-if="item.deptSource === 'custom'" color="primary" size="x-small" variant="tonal">
              已改
            </v-chip>

            <v-btn size="x-small" variant="text" @click="openDeptPicker(item)">更换</v-btn>

            <v-btn
              v-if="item.deptSource === 'custom'"
              size="x-small"
              variant="text"
              @click="resetDeptApprover(item)"
            >恢复默认</v-btn>
          </div>
        </template>

        <template #item.source="{ value }">
          <v-chip :color="value === 'custom' ? 'primary' : undefined" size="x-small" variant="tonal">
            {{ value === 'custom' ? '已改' : '默认' }}
          </v-chip>
        </template>

        <template #item.action="{ item }">
          <div class="d-flex justify-center ga-1">
            <v-btn color="primary" size="small" variant="tonal" @click="openPicker(item)">更换</v-btn>

            <v-btn
              v-if="item.source === 'custom'"
              size="x-small"
              variant="text"
              @click="resetApprover(item)"
            >恢复默认</v-btn>
          </div>
        </template>
      </v-data-table>
    </v-sheet>

    <PageHeader class="my-3" description="管理仓库对应类型" icon="mdi-warehouse" title="仓库配置" />

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <div class="flex-grow-1 d-flex align-center ga-2">
          <span class="text-[13px] text-medium-emphasis">
            <b class="text-primary">{{ warehouseRows.length }}</b> 个仓库</span>
        </div>

        <v-btn v-if="warehouseCustom" size="small" variant="text" @click="askResetWarehouses">恢复默认</v-btn>

        <v-btn
          color="primary"
          prepend-icon="mdi-plus"
          size="small"
          variant="flat"
          @click="openWarehouseAdd"
        >新增仓库</v-btn>

        <v-text-field
          v-model="warehouseSearch"
          class="filter-input"
          clearable
          density="compact"
          hide-details
          label="搜索分类 / 仓库名"
          prepend-inner-icon="mdi-magnify"
          single-line
          style="max-width: 240px"
          variant="outlined"
        />
      </div>

      <v-divider />

      <v-data-table
        class="text-[12px]"
        density="compact"
        :headers="warehouseHeaders"
        hover
        :items="warehouseRows"
        :items-per-page="10"
        :items-per-page-options="[10, 20, 50]"
        :loading="warehouseLoading"
        :search="warehouseSearch"
      >
        <template #item.parent="{ value }">
          <v-chip color="info" label size="small" variant="tonal">{{ value }}</v-chip>
        </template>

        <template #item.name="{ value }">
          <span class="text-[12px]">{{ value }}</span>
        </template>

        <template #item.action="{ item }">
          <div class="d-flex justify-center ga-1">
            <v-btn color="primary" size="small" variant="tonal" @click="openWarehouseEdit(item)">编辑</v-btn>
            <v-btn size="small" variant="text" @click="askRemoveWarehouse(item)">删除</v-btn>
          </div>
        </template>
      </v-data-table>
    </v-sheet>

    <PageHeader
      class="my-3"
      description="按部门控制「任务 / 数据管理」表格里显示哪些产品字段；默认全部可见，子部门未单独设置时继承上级；部门可多选，保存即批量应用"
      icon="mdi-table-eye"
      title="数据字段显示"
    />

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <v-autocomplete
          v-model="fieldVisDeptPaths"
          chips
          class="filter-input"
          clearable
          closable-chips
          density="compact"
          hide-details
          item-title="label"
          item-value="path"
          :items="fieldVisDeptOptions"
          label="选择部门（可多选）"
          :loading="fieldVisLoading"
          multiple
          prepend-inner-icon="mdi-account-group-outline"
          style="max-width: 420px"
          variant="outlined"
          @update:model-value="applyFieldVisDraft"
        />

        <v-chip
          v-if="fieldVisDeptPath"
          color="info"
          label
          size="small"
          variant="tonal"
        >
          显示 <b>{{ fieldVisVisibleCount }}</b> / {{ PRODUCT_FIELDS.length }} 个字段
        </v-chip>

        <v-spacer />

        <v-btn :disabled="!fieldVisDirty" size="small" variant="text" @click="resetFieldVisDraft">撤销改动</v-btn>

        <v-btn v-if="fieldVisHasOwnRule" size="small" variant="text" @click="resetFieldVis">恢复默认（全部显示）</v-btn>

        <v-btn
          color="primary"
          :disabled="fieldVisDeptPaths.length === 0 || !fieldVisDirty"
          :loading="fieldVisSaving"
          size="small"
          variant="flat"
          @click="saveFieldVis"
        >保存</v-btn>
      </div>

      <v-divider />

      <div v-if="fieldVisDeptPaths.length === 0" class="pa-8 text-center text-[13px] text-medium-emphasis">
        选择一个或多个部门后，勾选可见的数据字段（不勾选 = 隐藏；默认全部可见）；多选保存即对所选部门批量应用同一套配置
      </div>

      <div v-else class="py-3">
        <div class="d-flex align-center flex-wrap ga-3 px-2 pb-3">
          <v-text-field
            v-model="fieldVisSearch"
            class="filter-input"
            clearable
            density="compact"
            hide-details
            label="搜索字段"
            prepend-inner-icon="mdi-magnify"
            single-line
            style="max-width: 240px"
            variant="outlined"
          />

          <span v-if="fieldVisInheritedFrom" class="text-[12px] text-medium-emphasis">
            本部门尚未单独设置，当前勾选状态来自上级「{{ fieldVisInheritedFrom }}」；保存后仅对本部门生效
          </span>

          <span v-else-if="fieldVisDeptPaths.length > 1" class="text-[12px] text-medium-emphasis">
            已选 {{ fieldVisDeptPaths.length }} 个部门，保存将对所选部门写入相同的勾选状态
          </span>

          <span v-else class="text-[12px] text-medium-emphasis">
            未勾选的字段对该部门成员隐藏；保存后立即生效
          </span>
        </div>

        <div class="fv-groups">
          <div v-for="group in fieldVisGroups" :key="group.name" class="fv-group">
            <div class="fv-group__head">
              <span class="fv-group__title">{{ group.name }}</span>
              <span class="text-[12px] text-medium-emphasis">{{ group.visible }} / {{ group.fields.length }}</span>
              <v-spacer />
              <v-btn size="x-small" variant="text" @click="setFieldVisGroup(group, true)">全选</v-btn>
              <v-btn size="x-small" variant="text" @click="setFieldVisGroup(group, false)">全不选</v-btn>
            </div>

            <div class="fv-grid">
              <v-checkbox
                v-for="f in group.shown"
                :key="f.key"
                class="fv-check text-[12px]"
                color="primary"
                density="compact"
                hide-details
                :label="f.title"
                :model-value="!fieldVisDraftHidden.has(f.key)"
                @update:model-value="setFieldVisible(f.key, $event)"
              >
                <template #label>
                  <span class="text-[12px]">{{ f.title }}</span>
                </template>
              </v-checkbox>
            </div>
          </div>
        </div>
      </div>
    </v-sheet>

    <PageHeader class="my-3" description="呆滞库存管理制度 · 责任归属与标准：二级原因 → 各部门承担比率" icon="mdi-chart-donut" title="责任划分" />

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <!--
          区内页签：「责任规则」= 原来的比率表（原样未动）；「责任人设置」= 逐条规则从通讯录点名。
          两份视图共用同一份 respRows 数据与同一条保存链路，切页签不重新拉库。
        -->
        <v-tabs v-model="respTab" class="top-tabs" density="compact" :hide-slider="true">
          <v-tab class="text-none" value="rules">
            <v-icon class="mr-2" size="16">mdi-chart-donut</v-icon>
            <span class="text-[13px]">责任规则</span>
            <span class="sheet-tab-count">{{ respRows.length }}</span>
          </v-tab>

          <v-tab class="text-none" value="owners">
            <v-icon class="mr-2" size="16">mdi-account-multiple-check-outline</v-icon>
            <span class="text-[13px]">责任人设置</span>
          </v-tab>
        </v-tabs>

        <div class="flex-grow-1 d-flex align-center ga-2">
          <span class="text-[13px] text-medium-emphasis">
            <b class="text-primary">{{ respRows.length }}</b> 条规则</span>

          <span v-if="respCustom" class="text-[12px] text-medium-emphasis">· 已自定义（非制度表默认）</span>
        </div>

        <!-- 右侧动作区跟着页签走：规则页签才有 新增/恢复默认/搜索；责任人页签只读展示 + 逐条选择 -->
        <template v-if="respTab === 'rules'">
          <v-btn v-if="respCustom" size="small" variant="text" @click="askResetResp">恢复默认</v-btn>

          <v-btn
            color="primary"
            prepend-icon="mdi-plus"
            size="small"
            variant="flat"
            @click="openRespAdd"
          >新增规则</v-btn>

          <v-text-field
            v-model="respSearch"
            class="filter-input"
            clearable
            density="compact"
            hide-details
            label="搜索原因类别 / 二级原因"
            prepend-inner-icon="mdi-magnify"
            single-line
            style="max-width: 260px"
            variant="outlined"
          />
        </template>
      </div>

      <v-divider />

      <!-- 责任规则：原来的比率表，原样未动 -->
      <v-data-table
        v-if="respTab === 'rules'"
        class="text-[12px]"
        density="compact"
        :headers="respHeaders"
        hover
        :items="respDisplayRows"
        :items-per-page="10"
        :items-per-page-options="[10, 20, 50]"
        :loading="respLoading"
        :search="respSearch"
      >
        <template #item.category="{ value }">
          <v-chip color="info" label size="small" variant="tonal">{{ value || '—' }}</v-chip>
        </template>

        <template #item.reason="{ value }">
          <span class="text-[12px]">{{ value }}</span>
        </template>

        <template #item.action="{ item }">
          <div class="d-flex justify-center ga-1">
            <v-btn color="primary" size="small" variant="tonal" @click="openRespEdit(item)">编辑</v-btn>
            <v-btn size="small" variant="text" @click="askRemoveResp(item)">删除</v-btn>
          </div>
        </template>
      </v-data-table>

      <!--
        责任人设置：**全局按部门**（不按原因规则）—— 规则表那 10 个部门各自一格，
        每格显示部门名 + 已点名 chips（头像按 open_id 现查，× 移除即保存）+「点名」按钮
        弹通讯录弹窗。没配人的部门显示"未设置"；「恢复默认」清空整张表。
      -->
      <div v-else class="resp-owner-list pt-1 pb-2">
        <div class="d-flex justify-end pr-2 pb-1">
          <v-btn size="small" variant="text" @click="askResetRespOwners">全部清空</v-btn>
        </div>

        <div class="resp-owner-depts px-2">
          <div v-for="e in respOwnerEntries" :key="e.dept" class="resp-owner-dept d-flex align-center flex-wrap ga-2 px-3 py-2">
            <div class="resp-owner-dept-name text-[13px] font-weight-medium">
              {{ e.dept }}
            </div>

            <div class="d-flex align-center flex-wrap ga-1 flex-grow-1 resp-owner-chips">
              <template v-if="e.owners.length > 0">
                <v-chip
                  v-for="o in e.owners"
                  :key="o.open_id"
                  class="resp-owner-chip"
                  closable
                  color="primary"
                  size="small"
                  variant="tonal"
                  @click:close="removeRespOwner(e.dept, o.open_id)"
                >
                  <template #prepend>
                    <v-avatar class="mr-n1" size="18">
                      <v-img v-if="ownerAvatar(o.open_id)" :alt="o.name" :src="ownerAvatar(o.open_id)" />
                      <span v-else class="text-[10px]">{{ ownerInitial(o.name) }}</span>
                    </v-avatar>
                  </template>

                  <span class="ml-2">{{ o.name }}</span>
                </v-chip>
              </template>

              <span v-else class="text-[12px] text-disabled">未设置</span>
            </div>

            <v-btn
              color="primary"
              min-width="0"
              prepend-icon="mdi-account-plus-outline"
              size="small"
              variant="tonal"
              @click="openOwnerPicker(e.dept)"
            >点名</v-btn>
          </div>
        </div>
      </div>
    </v-sheet>

    <v-dialog v-model="warehouseDialog" max-width="520">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon icon="mdi-warehouse" size="16" />
            </v-avatar>

            <span class="text-[15px] font-bold">{{ warehouseEditing ? '编辑仓库' : '新增仓库' }}</span>
          </div>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="warehouseDialog = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-5 d-flex align-center gap-2">
          <v-combobox
            v-model="warehouseDraft.parent"
            class="w-[60px] filter-input"
            density="compact"
            hide-details="auto"
            :items="warehouseParents"
            label="上级分类"
            placeholder="如：本地仓 / 中转仓 / 海外仓 / 平台仓"
            variant="outlined"
          >
            <template #message>
              <span class="text-[11px]">可以直接输入新的分类名，保存后它也会出现在候选里</span>
            </template>
          </v-combobox>

          <v-text-field
            v-model="warehouseDraft.name"
            class="filter-input"
            density="compact"
            hide-details="auto"
            label="仓库名"
            placeholder="如：广州仓 / FBA仓"
            variant="outlined"
          />
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="warehouseDialog = false">取消</v-btn>
          <v-btn color="primary" :loading="warehouseSaving" variant="flat" @click="saveWarehouseDraft">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!--
      责任划分编辑弹窗：10 个部门各一格比率输入（0~1，留空 = 不承担）。
      合计只展示不拦截 —— "按归属部门各担 100%" 的规则（如产品质量问题五个部门各 1）合计天然 > 100%。
    -->
    <v-dialog v-model="respDialog" max-width="640">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon icon="mdi-chart-donut" size="16" />
            </v-avatar>

            <span class="text-[15px] font-bold">{{ respEditing !== null ? '编辑责任划分' : '新增责任划分规则' }}</span>
          </div>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="respDialog = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-5">
          <div class="d-flex ga-3 mb-3">
            <v-text-field
              v-model="respDraft.reason"
              class="filter-input"
              density="compact"
              hide-details="auto"
              label="二级原因"
              placeholder="如：产品侵权-发明专利侵权"
              variant="outlined"
            />

            <v-combobox
              v-model="respDraft.category"
              class="filter-input"
              clearable
              density="compact"
              hide-details="auto"
              :items="respCategoryOptions"
              label="原因类别"
              placeholder="运营类 / 库存管理类 / …"
              variant="outlined"
            >
              <template #message>
                <span class="text-[11px]">可直接输入新的类别名</span>
              </template>
            </v-combobox>
          </div>

          <div class="text-[12px] text-medium-emphasis mb-2">各部门承担比率（0 ~ 1，留空 = 该部门不承担）</div>

          <div class="resp-ratio-grid">
            <v-text-field
              v-for="d in RESPONSIBILITY_DEPTS"
              :key="d"
              v-model="respDraft.ratios[d]"
              class="filter-input"
              clearable
              density="compact"
              hide-details="auto"
              :label="d"
              max="1"
              min="0"
              step="0.05"
              type="number"
              variant="outlined"
            />
          </div>

          <div class="text-[11px] text-medium-emphasis mt-3">
            当前合计：<b>{{ respDraftSumText }}</b>；多部门各担 100%（合计 &gt; 100%）的规则属正常形态
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="respDialog = false">取消</v-btn>
          <v-btn color="primary" :loading="respSaving" variant="flat" @click="saveRespDraft">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!--
      责任人点名弹窗：给某个部门从通讯录点名 —— OrgTree 点人加入暂存、再点一次取消，
      可连续点多个；部门节点不收（与「更换审批人」同一口径）。保存才写库，取消丢弃暂存。
    -->
    <v-dialog v-model="ownerDialog" max-width="720">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon icon="mdi-account-multiple-check-outline" size="16" />
            </v-avatar>

            <span class="text-[15px] font-bold">
              责任人点名
              <span v-if="ownerTargetDept" class="text-[13px] font-normal text-primary ml-1">【{{ ownerTargetDept }}】</span>
            </span>
          </div>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="ownerDialog = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-4">
          <div class="text-[12px] text-medium-emphasis mb-2">
            在通讯录里点选成员（可多选，再点一次取消）；「{{ ownerTargetDept }}」已有
            <b>{{ ownerDraft.length }}</b> 人
          </div>

          <div v-if="ownerDraft.length > 0" class="d-flex align-center flex-wrap ga-1 mb-3">
            <v-chip
              v-for="u in ownerDraft"
              :key="u.open_id"
              closable
              color="primary"
              size="small"
              variant="tonal"
              @click:close="toggleOwnerDraft(u)"
            >
              {{ u.name }}
            </v-chip>
          </div>

          <!-- 通讯录自带搜索与刷新；高度由 .approver-tree 收住（与「更换审批人」同一个类） -->
          <div class="approver-tree">
            <OrgTree @select="onOwnerOrgSelect" />
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="ownerDialog = false">取消</v-btn>
          <v-btn color="primary" :loading="ownerSaving" variant="flat" @click="saveOwnerDraft">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 删除 / 恢复默认确认弹窗：仓库与责任划分共用，按 confirmKind 切换文案与动作 -->
    <v-dialog v-model="confirmOpen" max-width="460">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center ga-2 px-6 py-4">
          <v-avatar :color="confirmIsReset ? 'warning' : 'error'" size="28" variant="tonal">
            <v-icon size="16">{{ confirmIsReset ? 'mdi-backup-restore' : 'mdi-delete-outline' }}</v-icon>
          </v-avatar>

          <span class="text-[15px] font-semibold">{{ confirmTitle }}</span>
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-5 text-[13px]">
          <template v-if="confirmKind === 'reset'">
            将清空维护表里的 <b>{{ warehouseRows.length }}</b> 条记录
          </template>

          <template v-else-if="confirmKind === 'resp-reset'">
            将清空维护表里的 <b>{{ respRows.length }}</b> 条记录，回到制度表默认的
            <b>{{ DEFAULT_RESPONSIBILITY_ROWS.length }}</b> 条
          </template>

          <template v-else-if="confirmKind === 'resp-remove'">
            确定删除「<b>{{ respConfirmLabel }}</b>」吗？删除后呆滞库存将不再按它划分责任。
          </template>

          <template v-else-if="confirmKind === 'resp-owners-reset'">
            将清空全部 <b>10</b> 个部门的责任人名单（规则表比率不受影响）。
          </template>

          <template v-else-if="confirmKind === 'user-remove'">
            确定删除成员「<b>{{ userRemoveLabel }}</b>」吗？
            删除后他将无法登录，他的偏好设置一并清除；
            他经手过的审批单<b>不受影响</b>。
          </template>

          <template v-else-if="confirmKind === 'perm-reset'">
            将清除「<b>{{ permRole ? ROLE_LABELS[permRole] : '' }}</b>」的勾选记录，恢复为默认权限口径（未登记的路由按静态表放行）。
          </template>

          <template v-else>
            确定删除「<b>{{ warehouseConfirmLabel }}</b>」吗？
            删除后新建的审批单里不会再出现它。
          </template>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="closeConfirm">取消</v-btn>

          <v-btn
            :color="confirmIsReset ? 'warning' : 'error'"
            :loading="confirmLoading"
            variant="flat"
            @click="runConfirm"
          >确定</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 更换默认审批人：直接复用「通讯录」（组织架构树） -->
    <v-dialog v-model="pickerOpen" max-width="900">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon icon="mdi-account-switch-outline" size="16" />
            </v-avatar>

            <span class="text-[15px] font-bold">
              更换「{{ picking?.name }}」的{{ picking?.kind === 'dept' ? '部门审批人' : '团队审批人' }}
            </span>
          </div>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="pickerOpen = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-4">
          <div class="text-[12px] text-medium-emphasis mb-3">
            在下面的通讯录里点选一位成员；当前是
            <b>{{ picking?.manager || '—' }}</b>
          </div>

          <!-- 通讯录自带搜索与刷新，这里只负责给它一个有界高度（见样式里的 .approver-tree） -->
          <div class="approver-tree">
            <OrgTree @select="onOrgSelect" />
          </div>

          <div v-if="picked" class="picked-box d-flex align-center ga-3 mt-3 px-3 py-2">
            <v-avatar color="primary" size="36" variant="tonal">
              <v-img v-if="picked.avatar" :alt="picked.name" :src="picked.avatar" />
              <span v-else class="text-[13px] font-weight-semibold">{{ picked.name.slice(0, 1) }}</span>
            </v-avatar>

            <div class="d-flex flex-column">
              <span class="text-[13px] font-semibold">{{ picked.name }}</span>

              <span class="text-[11px] text-medium-emphasis">
                {{ picked.department_path || picked.department || '—' }}
                <template v-if="picked.email"> · {{ picked.email }}</template>
              </span>
            </div>
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="pickerOpen = false">取消</v-btn>

          <v-btn
            color="primary"
            :disabled="!picked"
            :loading="saving"
            variant="flat"
            @click="savePicked"
          >保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!--
      新增团队 / 默认审批人：写的是 data/people.json（浏览器碰不到仓库文件，所以要经 app server 落盘，
      见 utils/peopleConfig 与 server/people.ts）。
      「更换」那个弹窗改的是 PB 里的覆盖值，两者不冲突：JSON 是默认值，覆盖值只顶掉某一行的人。
    -->
    <v-dialog v-model="addOpen" max-width="820">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <div class="d-flex align-center ga-2">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon icon="mdi-account-plus-outline" size="16" />
            </v-avatar>

            <span class="text-[15px] font-bold">新增团队</span>
          </div>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="addOpen = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-4">
          <div class="d-flex ga-3">
            <!-- combobox：部门可以直接输入新的（新建部门时没人能选） -->
            <v-combobox
              v-model="addDraft.parent"
              class="filter-input h-[28px]"
              density="compact"
              :items="fieldVisDeptOptions"
              label="上级部门"
              placeholder="选已有部门，或直接输入新部门"
              variant="outlined"
            >
              <template #message>
                <span class="text-[11px]">同部门的团队共用「部门审批人」；新部门请顺手在 JSON 里补 parentManager</span>
              </template>
            </v-combobox>

            <v-text-field
              v-model="addDraft.group"
              class="filter-input"
              density="compact"
              hide-details="auto"
              label="团队名"
              placeholder="如：美4组"
              single-line
              variant="outlined"
            />
          </div>

          <div class="text-[12px] text-medium-emphasis mt-4 mb-2">
            团队审批人：<b>{{ addDraft.manager || '未选择' }}</b>
            <span v-if="addDraft.managerEmail"> · {{ addDraft.managerEmail }}</span>
          </div>

          <!-- 通讯录自带搜索与刷新；高度由 .approver-tree 收住（与「更换审批人」同一个类） -->
          <div class="approver-tree">
            <OrgTree @select="onAddOrgSelect" />
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />
          <v-btn variant="text" @click="addOpen = false">取消</v-btn>
          <v-btn color="primary" :loading="addSaving" variant="flat" @click="saveNewPerson">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!--
      改团队所属部门不再走弹窗：表格「上级部门」列 hover 出铅笔，点击就地变文本框，
      回车 / 失焦保存、Esc 取消（见模板 #item.parent 与 saveDeptEdit）。
      数据链路不变：PATCH /api/people 写 data/people.json，只挪 parent，
      挪完后台重合并一次，「部门审批人」自动变成新部门的那个人（没配则显示 —）。
    -->

    <!-- 权限变更弹窗 -->
    <v-dialog v-model="model" max-width="560">
      <v-card class="overflow-hidden">
        <v-card-title class="d-flex align-center justify-space-between px-6 py-4">
          <span class="d-flex align-center ga-2 text-[15px] font-semibold">
            <v-avatar color="primary" size="28" variant="tonal">
              <v-icon size="16">mdi-shield-account</v-icon>
            </v-avatar>
            权限变更
            <!-- 带上目标名字：这张表里每行的按钮长一样，不写清楚改的是谁很容易点错人 -->
            <span v-if="editingUser" class="text-[13px] font-normal text-medium-emphasis">
              · {{ editingUser.name || editingUser.email || editingUser.id }}
            </span>
          </span>

          <v-icon-btn icon="mdi-close" size="small" variant="text" @click="model = false" />
        </v-card-title>

        <v-divider />

        <v-card-text class="px-6 py-5">
          <div class="text-[12px] font-bold ig-dim mb-1">目标角色</div>

          <v-radio-group v-model="currentRole" class="role-radio" hide-details>
            <div class="d-flex flex-column ga-2">
              <div
                v-for="r in roleList"
                :key="r.key"
                class="role-option"
                :class="{ 'role-option-active': currentRole === r.key }"
                @click="currentRole = r.key"
              >
                <v-radio
                  class="ma-0 text-[14px]"
                  color="primary"
                  hide-details
                  :ripple="false"
                  :value="r.key"
                >
                  <template #label>
                    <div class="d-flex flex-column ml-2">
                      <span class="text-[13px] font-semibold">{{ r.title }}</span>
                      <span class="text-[12px] text-medium-emphasis">默认拥有 {{ r.permission.length }} 项权限</span>
                    </div>
                  </template>
                </v-radio>

                <v-spacer />

                <v-chip
                  v-if="currentRole === r.key"
                  color="primary"
                  label
                  size="x-small"
                  variant="tonal"
                >当前</v-chip>
              </div>
            </div>
          </v-radio-group>

          <div class="d-flex align-center justify-space-between mt-5 mb-2">
            <div class="text-[12px] font-bold ig-dim mb-1">角色权限</div>
          </div>

          <div class="perms-box px-3 py-2">
            <v-checkbox
              v-for="p in rolePermission"
              :key="p.key"
              class="perms-checkbox"
              color="primary"
              density="compact"
              hide-details
              :model-value="true"
              readonly
            >
              <template #label>
                <span class="text-[13px]">{{ p.title }}</span>
              </template>
            </v-checkbox>
          </div>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-6 py-3">
          <v-spacer />

          <v-btn
            color="primary"
            size="small"
            text="取消"
            variant="tonal"
            @click="model = false"
          />

          <v-btn
            color="primary"
            :loading="updating"
            size="small"
            text="确认变更"
            @click="handleUpdate"
          />
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>
<script lang="ts" setup>
  import type { OrgSelectedUser, OrgSelectPayload } from '@/components/OrgTree.vue'
  // 删除成员走 app server 特权接口（users 的 deleteRule 不放行超管，见 server/userDelete.ts）
  import { deleteUser, fetchOrgTreeCache, type OrgTreeNode } from '@/api/api'
  import OrgTree from '@/components/OrgTree.vue'
  import PageHeader from '@/components/PageHeader.vue'
  import pb from '@/pocketbase.ts'
  import { useAppStore } from '@/stores/app'
  import { useAvatarDirectory } from '@/stores/avatarDirectory'
  import { useFieldVisibilityStore } from '@/stores/fieldVisibility'
  import { useRouteAccessStore } from '@/stores/routeAccess'
  import { useUserStore } from '@/stores/user'
  import { findDeptChangeProblem, findPersonProblem, PEOPLE_JSON_PATH } from '@/types/people'
  import {
    deleteDeptApproverOverride,
    deleteGroupApproverOverride,
    FIELD_VISIBILITY_SETUP_ERROR,
    getDeptApproverOverrides,
    getGroupApproverOverrides,
    getUserInfo,
    loadResponsibilities,
    loadRespOwners,
    loadWarehouses,
    resetResponsibilities,
    resetRespOwners,
    resetWarehouses,
    RESP_OWNERS_SETUP_ERROR,
    RESP_SETUP_ERROR,
    ROLE_ROUTE_SETUP_ERROR,
    saveDeptApprover,
    saveGroupApprover,
    saveResponsibilities,
    saveRespOwner,
    saveWarehouses,
    updateUserRole,
    type UserInfo,
    WAREHOUSE_SETUP_ERROR,
  } from '@/utils/collection'
  import {
    findFieldVisibilityProblem,
    normalizeDeptPath,
    normalizeHiddenFields,
    resolveFieldVisibility,
  } from '@/utils/fieldVisibility'
  import {
    type ApproverDisplayRow,
    attachDeptApprovers,
    countCustom,
    defaultDeptApproverRows,
    defaultGroupApproverRows,
    type DeptApproverRow,
    mergeDeptApprovers,
    mergeGroupApprovers,
  } from '@/utils/groupApprovers'
  // 覆盖值灌进动态审批人的取人状态（teamManagerOf / parentManagerOf 先查覆盖值）
  import { applyApproverOverrides, approverRosterOf } from '@/utils/organazation'
  /*
   * 人员配置的落库口：数据只有一份 data/people.json（见 types/people 的文件头）。
   * addPersonRow 会经 app server 写文件、并把写完的整份清单换进内存表 ——
   * 于是「换人」那种 PB 覆盖值与本页新增的默认值能在同一张表里并列显示。
   */
  import { addPersonRow, updatePersonDept } from '@/utils/peopleConfig'
  /*
   * 角色档位的**唯一事实源**：下面 roleList 的 key 与中文名都从这里取。
   * 之前这张页自己抄了一份，多出个 `admin`、还把 `approval` 标成「审批人员」——
   * 选「管理员」写进库的是 `admin`，而路由守卫 normalizeRole('admin') 会把它归成最低档，
   * 权限静默失效（见 roleList 上的说明）。
   */
  import { allowedActionsOf, type AppRole, canAccess, normalizeRole, ROLE_LABELS } from '@/utils/permissions'
  import { PRODUCT_FIELD_GROUPS, PRODUCT_FIELDS, type ProductField } from '@/utils/productFields'
  import {
    cleanOwners,
    cleanResponsibilityRow,
    DEFAULT_RESPONSIBILITY_ROWS,
    emptyRespOwnerEntries,
    findBadResponsibility,
    formatRatio,
    ownersOfDept,
    RESPONSIBILITY_DEPTS,
    responsibilityCategories,
    type ResponsibilityDept,
    type ResponsibilityOwner,
    type ResponsibilityRow,
    type RespOwnerEntry,
  } from '@/utils/responsibility'
  // 权限设置区勾选链路的纯逻辑：保底页清单 + 勾选结果清洗（见 utils/routeAccess）
  import { PROTECTED_PATHS, sanitizeRouteAccessPaths } from '@/utils/routeAccess'
  import {
    cleanWarehouse,
    findBadWarehouse,
    warehouseKey,
    type WarehouseRow,
  } from '@/utils/warehouse'

  const appStore = useAppStore()
  /** 权限设置区的页面清单从路由表推导（router.options.routes），不自己抄路径 */
  const router = useRouter()
  const currentRole = ref('')
  const data = ref<UserInfo[]>([])
  /**
   * 成员列表取数中（挂到「成员」那张表的 `:loading` 上）。
   *
   * 与同文件的 approverLoading / warehouseLoading 同一套写法：进去置 true、复位放 finally，
   * 请求失败时表格不会永久停在加载态（这张表原来连标志都没有，进来先是"空表一闪"）。
   */
  const memberLoading = ref(false)
  async function getDatas () {
    memberLoading.value = true
    try {
      const res = await getUserInfo()
      data.value = res
      // ⚠️ 列表可能为空（集合规则没放行 / 库里还没人），不能直接读 `res[0].role` ——
      //    那会抛 TypeError 打断 onMounted 里后面的 loadApprovers / loadWarehouseList
      currentRole.value = normalizeRole(res[0]?.role)
    } finally {
      memberLoading.value = false
    }
  }
  const model = ref(false)
  const search = ref('')
  const page = ref(1)
  const itemsPerPage = ref(5)

  /**
   * 可分配的角色档位。
   *
   * ⚠️ key 必须与 `utils/permissions.ts` 的 `AppRole` **完全一致**，中文名直接取 `ROLE_LABELS`。
   * 这里原来自己抄了一份，结果多出一个 `admin`、还把 `approval` 标成「审批人员」：
   * 弹窗里选「管理员」写进库的是 `admin`，而路由守卫 `normalizeRole('admin')`
   * 会把它归成最低档「一般员工」—— 界面上显示"已改成功"，权限却静默失效。
   *
   * permission 只是**界面说明**（这一档大致能做什么），真正的判定在 permissions.ts 的
   * ROUTE_ROLES / ACTION_ROLES 两张表里，别拿它当权限依据。
   */
  const roleList = ref([
    {
      key: 'superAdmin' as AppRole,
      title: ROLE_LABELS.superAdmin,
      permission: [
        { key: 'manageApproval', title: '审批管理' },
        { key: 'manageUser', title: '用户管理' },
        { key: 'manageRole', title: '角色管理' },
        { key: 'manageProduct', title: '产品管理' },
        { key: 'manageApprovalFlow', title: '审批流管理' },
      ],
    },
    {
      key: 'approval' as AppRole,
      title: ROLE_LABELS.approval,
      permission: [
        { key: 'manageApproval', title: '审批管理' },
        { key: 'manageUser', title: '用户管理' },
        { key: 'manageProduct', title: '产品管理' },
        { key: 'manageApprovalFlow', title: '审批流管理' },
      ],
    },
    {
      key: 'approver' as AppRole,
      title: ROLE_LABELS.approver,
      permission: [
        { key: 'handleApproval', title: '办理名下审批单' },
        { key: 'viewApproval', title: '查看审批单' },
        { key: 'searchApproval', title: '搜索审批单' },
      ],
    },
    {
      key: 'deptApprover' as AppRole,
      title: ROLE_LABELS.deptApprover,
      permission: [
        { key: 'handleDeptApproval', title: '办理部门审批单' },
        { key: 'viewApproval', title: '查看审批单' },
        { key: 'searchApproval', title: '搜索审批单' },
      ],
    },
    {
      key: 'normal' as AppRole,
      title: ROLE_LABELS.normal,
      permission: [
        { key: 'viewApproval', title: '查看审批单' },
        { key: 'searchApproval', title: '搜索审批单' },
      ],
    },
  ])
  /** 弹窗里选中的那个角色的权限明细 */
  const rolePermission = computed(() => {
    return roleList.value.find(item => item.key === currentRole.value)?.permission || []
  })

  /* ==================== 权限设置（按角色勾选可访问页面） ==================== */
  /*
   * 与「数据字段显示」同构的草稿链路：选角色 → 勾选 → 撤销/恢复默认/保存。
   * 与它的两点差别：
   *   · 存的是**允许**清单且语义是翻转——保存过的角色改为「勾了才放行」
   *     （见 utils/routeAccess 的口径说明），所以保底页（入口页 + 权限管理页）
   *     在界面上禁勾、保存时强制保留，防止把自己锁死；
   *   · 数据落 PB role_route_rules（迁移 1797100000），stores/routeAccess
   *     保存后 reload，守卫/菜单/页面判定立即同口径生效。
   */

  /** 五档角色按原有顺序展示（superAdmin → approval → approver → deptApprover → normal） */
  const APP_ROLES: AppRole[] = ['superAdmin', 'approval', 'approver', 'deptApprover', 'normal']

  const routeAccess = useRouteAccessStore()

  const permRole = ref<AppRole | ''>('')
  const permLoading = ref(false)
  const permSaving = ref(false)
  const permSearch = ref('')
  /** 草稿里没勾的页面（界面勾选 = 允许，所以这里是"没勾的"那批） */
  const permDraftDenied = ref<Set<string>>(new Set())
  /** 进入该角色时的草稿快照（判断有没有改过；数组即可，比较时按集合语义） */
  const permBaseline = ref<string[]>([])
  /** 该角色有没有自己的覆盖行（false 时「恢复默认」没有意义） */
  const permHasOwnRule = ref(false)
  /** 该角色尚未单独设置（勾选状态来自静态权限表的推导） */
  const permInheritedFrom = ref(false)

  const permRoleOptions = APP_ROLES.map(role => ({ title: ROLE_LABELS[role], value: role }))

  /**
   * 可勾选的页面清单：从路由表派生（站内业务路由，必须配了中文名）。
   * 路由表是唯一来源——新增页面自动出现在勾选列表里，不用维护第二份。
   */
  const permRouteItems = computed(() =>
    router.options.routes.flatMap(r => {
      const title = r.meta?.title
      if (r.meta?.public || typeof title !== 'string') return []
      return [{ path: r.path, title }]
    }),
  )

  /** 保底页（该角色入口页 + 超管的权限管理页）：无条件放行，界面禁勾 */
  function isProtectedPermPath (path: string): boolean {
    return !!permRole.value && PROTECTED_PATHS[permRole.value].includes(path)
  }

  /** 路由分组的静态声明：新分组在这里加一行（path 前缀 or 精确匹配） */
  interface PermGroupDef { name: string, match: (path: string) => boolean }
  const PERM_GROUPS: PermGroupDef[] = [
    { name: '审批任务', match: p => ['/home', '/mine', '/singleJudge', '/approvalPage', '/approvalDetail'].includes(p) },
    { name: '数据查看', match: p => ['/setDatas', '/analyze', '/lossCalc'].includes(p) },
    { name: '业务配置', match: p => ['/workStream', '/approvalModel', '/createStream', '/mockRun', '/feeSettings'].includes(p) },
    { name: '系统设置', match: p => ['/roleSetting', '/userSetting', '/alarmSetting', '/knowledge', '/logic', '/editRule', '/editStream', '/'].includes(p) },
  ]

  /** 分组渲染的一行：routes = 整组的页面（全选/全不选用），shown = 命中搜索词的（渲染用） */
  interface PermGroupView { name: string, routes: Array<{ path: string, title: string }>, shown: Array<{ path: string, title: string }>, visible: number }

  const permGroups = computed<PermGroupView[]>(() => {
    const kw = permSearch.value.trim().toLowerCase()
    const match = (r: { path: string, title: string }) => `${r.title} ${r.path}`.toLowerCase().includes(kw)

    const groups: PermGroupView[] = PERM_GROUPS.map(group => {
      const routes = permRouteItems.value.filter(r => group.match(r.path))
      return {
        name: group.name,
        routes,
        shown: kw ? routes.filter(r => match(r)) : routes,
        visible: routes.filter(r => !permDraftDenied.value.has(r.path)).length,
      }
    })

    // 兜底：清单里没归组的路由（以后新加的页面）单独成组，别在界面上消失
    const grouped = new Set(PERM_GROUPS.flatMap(g => permRouteItems.value.filter(r => g.match(r.path)).map(r => r.path)))
    const rest = permRouteItems.value.filter(r => !grouped.has(r.path))
    if (rest.length > 0) {
      groups.push({
        name: '其它',
        routes: rest,
        shown: kw ? rest.filter(r => match(r)) : rest,
        visible: rest.filter(r => !permDraftDenied.value.has(r.path)).length,
      })
    }

    return groups.filter(g => g.routes.length > 0)
  })

  const permVisibleCount = computed(() => permRouteItems.value.length - permDraftDenied.value.size)

  /** 草稿是否改过（按"没勾集合"比较，与勾选顺序无关） */
  const permDirty = computed(() => {
    const baseline = permBaseline.value
    if (baseline.length !== permDraftDenied.value.size) {
      return true
    }
    return baseline.some(path => !permDraftDenied.value.has(path))
  })

  /** 该角色静态口径下允许的路径（无覆盖时的勾选基线，口径与 canAccess 一致） */
  function staticAllowedPaths (role: AppRole): string[] {
    return permRouteItems.value
      .filter(r => canAccess(role, r.path))
      .map(r => r.path)
  }

  /**
   * 切角色 / 保存后：把草稿重置成该角色的"实际生效值"。
   * 没配过时展示静态口径的推导（管理员看到的就是成员实际看到的），保存才落成覆盖行。
   */
  function applyPermDraft () {
    const role = permRole.value
    if (!role) {
      permDraftDenied.value = new Set()
      permBaseline.value = []
      permHasOwnRule.value = false
      permInheritedFrom.value = false
      return
    }

    const own = routeAccess.rules.find(rule => rule.role === role)
    const effective = own ? own.paths : staticAllowedPaths(role)

    permHasOwnRule.value = !!own
    permInheritedFrom.value = !own
    permBaseline.value = permRouteItems.value.map(r => r.path).filter(p => !effective.includes(p))
    permDraftDenied.value = new Set(permBaseline.value)
  }

  /** 撤销本次改动（回到进入该角色时的状态） */
  function resetPermDraft () {
    applyPermDraft()
  }

  /** 单个页面的勾选（勾上 = 允许 = 从"没勾"集合里移除） */
  function setPermAllowed (path: string, allowed: boolean | null) {
    const next = new Set(permDraftDenied.value)
    if (allowed) {
      next.delete(path)
    } else {
      next.add(path)
    }
    permDraftDenied.value = next
  }

  /** 分组全选 / 全不选（保底页除外，按整组算，不受搜索词影响） */
  function setPermGroup (group: PermGroupView, allowed: boolean) {
    const next = new Set(permDraftDenied.value)
    for (const r of group.routes) {
      if (isProtectedPermPath(r.path)) {
        continue
      }
      if (allowed) {
        next.delete(r.path)
      } else {
        next.add(r.path)
      }
    }
    permDraftDenied.value = next
  }

  /** 写失败时的提示：集合没建 / 权限不够就把原因原样说出来 */
  function permErrorHint (error: unknown): string {
    return error instanceof Error && error.name === ROLE_ROUTE_SETUP_ERROR
      ? error.message
      : '保存失败，请稍后重试'
  }

  async function savePerm () {
    const role = permRole.value
    if (!role) {
      return
    }

    const allowed = permRouteItems.value
      .map(r => r.path)
      .filter(p => !permDraftDenied.value.has(p))

    permSaving.value = true
    try {
      await routeAccess.save({ role, paths: sanitizeRouteAccessPaths(role, allowed, permRouteItems.value.map(r => r.path)) })
      applyPermDraft()
      appStore.notify(
        `已保存「${ROLE_LABELS[role]}」的页面授权（允许 ${allowed.length} 个页面）`,
        'success',
      )
    } catch (error) {
      console.error('[roleSetting] 保存角色页面授权失败:', error)
      appStore.notify(permErrorHint(error), 'error')
    } finally {
      permSaving.value = false
    }
  }

  /** 恢复默认：先弹确认（动的是权限本身），删掉该角色的覆盖行（= 回静态权限表） */
  function askResetPerm () {
    if (!permRole.value) {
      return
    }
    confirmTarget.value = null
    confirmKind.value = 'perm-reset'
  }

  async function resetPerm () {
    const role = permRole.value
    if (!role) {
      return
    }

    permSaving.value = true
    try {
      await routeAccess.reset(role)
      applyPermDraft()
      appStore.notify(`「${ROLE_LABELS[role]}」已恢复为默认权限口径`, 'success')
    } catch (error) {
      console.error('[roleSetting] 恢复角色页面授权失败:', error)
      appStore.notify(permErrorHint(error), 'error')
    } finally {
      permSaving.value = false
    }
  }

  /** 初始化：拉覆盖表 + 预选登录人的角色（管理员一进来就能看自己这档） */
  async function loadPermSection () {
    permLoading.value = true
    try {
      await routeAccess.ensure()
      if (!permRole.value) {
        const mine = normalizeRole(userStore.user?.role)
        if (APP_ROLES.includes(mine)) {
          permRole.value = mine
        }
      }
    } finally {
      permLoading.value = false
      applyPermDraft()
    }
  }

  /** 表头用不到（勾选式布局没有列头），动作清单只给勾选区底部的只读展示 */
  const permActions = computed(() => allowedActionsOf(permRole.value || 'superAdmin'))

  /**
   * 表格「权限」列：按**该成员自己的**角色推导。
   * 旧实现直接 v-for 了上面的 rolePermission，于是全表每一行显示的都是
   * 「弹窗当前选中角色」的权限 —— 与这名成员毫无关系。
   */
  function permissionsOf (item: UserInfo) {
    const role = normalizeRole(item.role)
    return roleList.value.find(r => r.key === role)?.permission ?? []
  }
  const headers = ref([
    {
      align: 'center',
      key: 'avatar_url',
      sortable: false,
      title: '头像',
    },
    { title: '用户名', key: 'name', align: 'center' },
    { title: '部门', key: 'department', align: 'center' },
    { title: '邮箱', key: 'email', align: 'center' },
    { title: '角色', key: 'role', align: 'center' },
    { title: '权限', key: 'permission', align: 'center' },
    { title: '权限变更', key: 'action', align: 'center', sortable: false },
  ] as const)

  const pageCount = computed(() => {
    return Math.ceil(data.value.length / itemsPerPage.value)
  })

  /**
   * 角色 key → 中文名。
   * 与 userSetting.vue 用同一口径（normalizeRole + ROLE_LABELS）：库里若有历史脏值（如 `admin`），
   * 按最低档展示，而不是把一个英文串直接丢到界面上。
   */
  function roleName (value: unknown): string {
    if (value == null || value === '') return '—'
    return ROLE_LABELS[normalizeRole(String(value))]
  }

  /** 权限列可能是数组或字符串，统一转成可读文本 */
  function formatPermission (value: unknown): string {
    if (Array.isArray(value)) {
      const list = value
        .map(v => (typeof v === 'string' ? v : v?.title ?? ''))
        .filter(Boolean)
      return list.length > 0 ? list.join('、') : '—'
    }
    return value == null || value === '' ? '—' : String(value)
  }
  /** 权限变更弹窗正在改的那个成员 —— 点哪行就改哪行 */
  const editingUser = ref<UserInfo | null>(null)
  const updating = ref(false)

  /**
   * ⚠️ 目标必须是**被点的那一行**。
   * 旧实现写死 `data.value[0].id`，也就是列表第一条（按当时的口径正好是登录者自己），
   * 于是点任何一行的「权限变更」都在改自己，别人的角色永远动不了。
   */
  function goEdit (item: UserInfo) {
    editingUser.value = item
    // 弹窗默认选中他当前的角色，方便对比着改
    currentRole.value = normalizeRole(item.role)
    model.value = true
  }

  /* ==================== 删除成员 ==================== */
  /*
   * 只有超级管理员能删（服务端拿调用者 token 问 PB 核实，见 server/userDelete.ts）。
   * 前端删不掉也不该删：users 的 deleteRule 仍是默认的"本人才能删自己"，删别人必然 403。
   * · 删自己（自锁）与最后一个超管（无人再能管理角色）在服务端拦截；确认框里提前置灰同一规则。
   * · 他的偏好设置（user_preferences）由 PB 级联清理；经手过的审批单不属于他，不跟着删。
   */
  const removingUser = ref<UserInfo | null>(null)

  /** 该行能不能点删除：自己（无论什么角色）与最后一个超管都拦 —— 与服务端同一口径 */
  function removeBlockedReason (item: UserInfo): string {
    if (pb.authStore.record?.id === item.id) {
      return '不能删除自己的账号'
    }
    if (normalizeRole(item.role) === 'superAdmin' && data.value.filter(u => normalizeRole(u.role) === 'superAdmin').length <= 1) {
      return '最后一个超级管理员不可删除'
    }
    return ''
  }

  function askRemoveUser (item: UserInfo) {
    const blocked = removeBlockedReason(item)
    if (blocked) {
      appStore.notify(blocked, 'warning')
      return
    }
    removingUser.value = item
    confirmKind.value = 'user-remove'
  }

  /** 确认弹窗里显示的名字（删错人代价太大，标题与正文都要带上） */
  const userRemoveLabel = computed(() => removingUser.value?.name || removingUser.value?.email || removingUser.value?.id || '')

  async function runRemoveUser () {
    const target = removingUser.value
    if (!target) {
      return
    }
    const summary = await deleteUser(target.id)
    appStore.notify(
      summary.deleted
        ? `成员「${summary.name || target.name || summary.id}」已删除`
        : '该成员已被删除过，无需重复操作',
      'success',
    )
    // 重新拉一次：表格要立刻少一行（删的也可能正是当前页其他人改过的）
    await getDatas()
  }

  async function handleUpdate () {
    const target = editingUser.value
    if (!target) {
      return
    }
    const next = normalizeRole(currentRole.value)
    updating.value = true
    try {
      await updateUserRole(target.id, next)
      // 重新拉一次：表格的「角色」列要立刻反映新值（改的也可能正是登录者自己）
      await getDatas()
      model.value = false
      appStore.notify(`「${target.name || target.email || target.id}」已改为${ROLE_LABELS[next]}`, 'success')
    } catch (error) {
      console.error('[roleSetting] 修改角色失败:', error)
      // 旧实现的 updateUserRole 会吞掉错误，失败时界面静默无反应；现在必须说出来
      appStore.notify('角色变更失败，请稍后重试', 'error')
    } finally {
      updating.value = false
    }
  }

  const approverRows = ref<ApproverDisplayRow[]>([])
  /** 部门审批人（按部门一行；同一部门的团队共用，贴在团队行上展示） */
  const deptApproverRows = ref<DeptApproverRow[]>([])
  const approverLoading = ref(false)
  const approverSearch = ref('')
  const approverHeaders = ref([
    { title: '上级部门', key: 'parent', align: 'start' },
    { title: '团队', key: 'group', align: 'start' },
    { title: '团队审批人', key: 'manager', align: 'start', sortable: false },
    { title: '部门审批人', key: 'deptManager', align: 'start', sortable: false },
    { title: '来源', key: 'source', align: 'center' },
    { title: '操作', key: 'action', align: 'center', sortable: false },
  ] as const)
  const customCount = computed(() => countCustom(approverRows.value))
  /** 有几个部门被换过部门审批人（同部门的多行只算一次） */
  const deptCustomCount = computed(() => deptApproverRows.value.filter(d => d.source === 'custom').length)

  /**
   * 拉覆盖值并与文件里的默认值合并（团队、部门两套覆盖值）。
   * 覆盖值读取失败时按"没有任何覆盖"处理（见 getGroupApproverOverrides / getDeptApproverOverrides），
   * 于是 PB 还没应用迁移时也能看到默认值，不至于整页白屏。
   */
  /** 审批人名单（「审批人员」「部门审批人」两张展示卡的数据源）：覆盖值灌入后要重取（覆盖 Map 无响应性） */
  const approverRoster = ref(approverRosterOf())

  async function loadApprovers () {
    approverLoading.value = true
    try {
      const [teamOverrides, deptOverrides] = await Promise.all([
        getGroupApproverOverrides(),
        getDeptApproverOverrides(),
      ])
      deptApproverRows.value = mergeDeptApprovers(defaultDeptApproverRows(), deptOverrides)
      approverRows.value = attachDeptApprovers(
        mergeGroupApprovers(defaultGroupApproverRows(), teamOverrides),
        deptApproverRows.value,
      )
      // 数据已在手，顺手灌进动态审批人的取人状态（organazation 的覆盖表）——
      // 这样本页换人后建单立刻按新人解析，不必等用户刷新页面走启动时的 hydrate
      applyApproverOverrides(teamOverrides, deptOverrides)
      // 名单卡也跟着重取：approverRosterOf 读的覆盖 Map 没有响应性（见它的说明）
      approverRoster.value = approverRosterOf()
    } finally {
      approverLoading.value = false
    }
  }

  const pickerOpen = ref(false)
  /** 正在换人的对象：团队（默认审批人）或部门（部门审批人） */
  interface PickTarget {
    kind: 'team' | 'dept'
    /** 团队名 / 部门名 */
    name: string
    /** 仅团队：所属部门（覆盖记录里冗余存一份） */
    parent?: string
    manager: string
  }
  const picking = ref<PickTarget | null>(null)
  const picked = ref<OrgSelectedUser | null>(null)
  const saving = ref(false)

  /** 换团队的默认审批人 */
  function openPicker (row: ApproverDisplayRow) {
    picking.value = { kind: 'team', name: row.group, parent: row.parent, manager: row.manager }
    picked.value = null
    pickerOpen.value = true
  }

  /** 换部门审批人（部门级：同部门下的团队共用这一个） */
  function openDeptPicker (row: ApproverDisplayRow) {
    picking.value = { kind: 'dept', name: row.parent, manager: row.deptManager }
    picked.value = null
    pickerOpen.value = true
  }

  /** 通讯录里只能选**人**：点到部门时忽略并提示，否则会把部门名当成审批人存进去 */
  function onOrgSelect (payload: OrgSelectPayload | null) {
    if (!payload) {
      return
    }
    if (payload.type !== 'user') {
      appStore.notify('请在通讯录里点选成员，而不是部门', 'warning')
      return
    }
    picked.value = payload.user
  }

  async function savePicked () {
    const target = picking.value
    const user = picked.value
    if (!target || !user) {
      return
    }
    const contact = {
      manager: user.name,
      manager_email: user.email,
      manager_avatar: user.avatar,
      manager_department: user.department,
      manager_department_path: user.department_path,
    }
    saving.value = true
    try {
      await (target.kind === 'dept' ? saveDeptApprover({ dept: target.name, ...contact }) : saveGroupApprover({ group: target.name, parent: target.parent, ...contact }))
      await loadApprovers()
      pickerOpen.value = false
      const what = target.kind === 'dept' ? '部门审批人' : '默认审批人'
      appStore.notify(`「${target.name}」的${what}已改为 ${user.name}`, 'success')
    } catch (error) {
      console.error('[roleSetting] 保存审批人失败:', error)
      // 失败必须显式提示：静默失败的话，下次进页面又变回旧值，用户会以为界面在骗他
      appStore.notify('保存失败，请稍后重试', 'error')
    } finally {
      saving.value = false
    }
  }

  /* ==================== 新增团队（写 data/people.json） ==================== */
  /*
   * 与上面「更换审批人」的分工：
   *   · 这里 = **默认值**（JSON 里的一行）：团队清单本身长了、或给新团队指定默认审批人；
   *   · 上面 = **覆盖值**（PB group_approvers）：团队不变，只把这一行的默认人换掉。
   * 两者合并显示在同一张表里（见 utils/groupApprovers 的 mergeGroupApprovers）。
   */

  const addOpen = ref(false)
  const addSaving = ref(false)
  /** 草稿：审批人相关的三个字段来自通讯录（邮箱/头像可缺，JSON 里存下来表格才有得显示） */
  const addDraft = ref({ parent: '', group: '', manager: '', managerEmail: '', managerAvatar: '' })

  /** 部门候选：现有清单里出现过的部门（combobox，可直接输入新部门） */
  const deptOptions = computed(() => [...new Set(approverRows.value.map(r => r.parent).filter(Boolean))])

  function openAddPerson () {
    addDraft.value = {
      // 预填第一个部门：多数新增都是往已有部门里加团队，省一次点选
      parent: deptOptions.value[0] ?? '',
      group: '',
      manager: '',
      managerEmail: '',
      managerAvatar: '',
    }
    addOpen.value = true
  }

  /** 通讯录里只能选**人**：点到部门时忽略并提示（与「更换审批人」同一口径） */
  function onAddOrgSelect (payload: OrgSelectPayload | null) {
    if (!payload) {
      return
    }
    if (payload.type !== 'user') {
      appStore.notify('请在通讯录里点选成员，而不是部门', 'warning')
      return
    }
    addDraft.value.manager = payload.user.name
    addDraft.value.managerEmail = payload.user.email ?? ''
    addDraft.value.managerAvatar = payload.user.avatar ?? ''
  }

  async function saveNewPerson () {
    const draft = addDraft.value
    // 前端先拦一道（必填 / 团队重名），口径与服务端共用 types/people 的 findPersonProblem
    const problem = findPersonProblem(draft, approverRows.value)
    if (problem) {
      appStore.notify(problem, 'warning')
      return
    }

    addSaving.value = true
    try {
      await addPersonRow({
        parent: draft.parent.trim(),
        // 新团队的部门负责人留空：那是「部门级」的值，已有部门由该部门其他行提供，
        // 新部门则请在 JSON 里补 parentManager（弹窗里有提示）
        parentManager: '',
        group: draft.group.trim(),
        manager: draft.manager.trim(),
        ...(draft.managerEmail ? { managerEmail: draft.managerEmail } : {}),
        ...(draft.managerAvatar ? { managerAvatar: draft.managerAvatar } : {}),
      })
      // 内存表已被 addPersonRow 换掉，重新合并一次就能看到新行（不必刷新页面）
      await loadApprovers()
      addOpen.value = false
      appStore.notify(`团队「${draft.group.trim()}」已保存到 ${PEOPLE_JSON_PATH}`, 'success')
    } catch (error) {
      console.error('[roleSetting] 新增团队失败:', error)
      // 服务端返回的原因（重名 / 缺字段）原样展示：这类失败必须让人看见
      appStore.notify(error instanceof Error ? error.message : '保存失败，请稍后重试', 'error')
    } finally {
      addSaving.value = false
    }
  }

  /* ==================== 修改团队所属部门（写 data/people.json） ==================== */
  /*
   * 与「新增团队」同一个落盘口（app server），只是方法换成 PATCH /api/people。
   * 团队名是这份清单的唯一键（types/people 的 personKey），所以只改部门、不碰团队名。
   * 交互是行内就地编辑：「上级部门」列 hover 出铅笔，点击就地变文本框（见模板 #item.parent）。
   */

  const deptSaving = ref(false)
  /** 正在改部门的团队名（= 该行文本框的显示开关，保存时只发 group + parent） */
  const deptEditGroup = ref('')
  const deptEditDraft = ref('')

  function openDeptEdit (row: ApproverDisplayRow) {
    deptEditGroup.value = row.group
    deptEditDraft.value = row.parent
  }

  /** 回车提交；中文输入法选词的回车（isComposing / key === 'Process'）不算提交 */
  function onDeptEnter (e: KeyboardEvent) {
    if (e.isComposing || e.key === 'Process') return
    saveDeptEdit()
  }

  /** 失焦=提交（保存中不动：成功后文本框会随编辑态清空自行卸载）；Esc 在模板里直接退出 */
  function onDeptBlur () {
    if (!deptEditGroup.value || deptSaving.value) return
    saveDeptEdit()
  }

  async function saveDeptEdit () {
    const group = deptEditGroup.value
    const dept = String(deptEditDraft.value ?? '').trim()
    // 前端先拦一道，口径与服务端共用 types/people 的 findDeptChangeProblem
    const problem = findDeptChangeProblem(group, dept, approverRows.value)
    if (problem) {
      appStore.notify(problem, 'warning')
      return
    }
    // 部门没变就不发请求：写盘 + 重拉一遍没有意义，直接退出编辑
    const current = approverRows.value.find(r => r.group === group)?.parent ?? ''
    if (current === dept) {
      deptEditGroup.value = ''
      return
    }

    deptSaving.value = true
    try {
      await updatePersonDept(group, dept)
      // PATCH 完成 = 保存成功：提示与退出编辑立即做，不等 loadApprovers——
      // 覆盖值拉取偶尔拖十几秒，提示会被饿死；表格刷新放后台跑
      // （updatePersonDept 已把内存表换成新数据，「部门审批人」列由后台合并刷新）
      appStore.notify(`团队「${group}」已移至「${dept}」`, 'success')
      deptEditGroup.value = ''
      void loadApprovers().catch(() => {})
    } catch (error) {
      console.error('[roleSetting] 修改团队部门失败:', error)
      // 服务端返回的原因（团队不存在 / 部门没填）原样展示
      appStore.notify(error instanceof Error ? error.message : '保存失败，请稍后重试', 'error')
    } finally {
      deptSaving.value = false
    }
  }

  /** 恢复默认：删掉团队的覆盖记录，回到 organazation.ts 里的那个人 */
  async function resetApprover (row: ApproverDisplayRow) {
    try {
      await deleteGroupApproverOverride(row.group)
      await loadApprovers()
      appStore.notify(`「${row.group}」已恢复为默认审批人`, 'success')
    } catch (error) {
      console.error('[roleSetting] 恢复默认失败:', error)
      appStore.notify('恢复失败，请稍后重试', 'error')
    }
  }

  /** 恢复默认：删掉部门的覆盖记录（同部门下的团队一起回到默认） */
  async function resetDeptApprover (row: ApproverDisplayRow) {
    try {
      await deleteDeptApproverOverride(row.parent)
      await loadApprovers()
      appStore.notify(`「${row.parent}」已恢复为默认部门审批人`, 'success')
    } catch (error) {
      console.error('[roleSetting] 恢复部门审批人失败:', error)
      appStore.notify('恢复失败，请稍后重试', 'error')
    }
  }

  /* ==================== 仓库（仓位）清单 ==================== */
  /*
   * 与上面「团队 → 默认审批人」的差别：那边是**逐行覆盖**（默认值为主、只换个人），
   * 这里是**整表替换** —— 仓库要能新增、改名、删除，逐行覆盖表达不了"删掉某一项"。
   * 口径（见 utils/warehouse 的文件头）：维护表里有记录就完全以它为准，空表才用文件默认值。
   */

  const warehouseRows = ref<WarehouseRow[]>([])
  const warehouseCustom = ref(false)
  const warehouseLoading = ref(false)
  const warehouseSearch = ref('')
  const warehouseHeaders = ref([
    { title: '序号', key: 'index', align: 'start' },
    { title: '仓库名', key: 'name', align: 'start' },
    { title: '上级分类', key: 'parent', align: 'start' },
    { title: '操作', key: 'action', align: 'center', sortable: false },
  ] as const)

  /** 写失败时的提示：环境没准备好（没应用迁移）就把原因原样说出来，其余换成通用文案 */
  function warehouseErrorHint (error: unknown): string {
    return error instanceof Error && error.name === WAREHOUSE_SETUP_ERROR
      ? error.message
      : '操作失败，请稍后重试'
  }

  /** 维护表读不出来（未应用迁移）时 `loadWarehouses` 会回落默认值，页面照常可用 */
  async function loadWarehouseList () {
    warehouseLoading.value = true
    try {
      const res = await loadWarehouses()
      warehouseRows.value = res.rows
      warehouseCustom.value = res.custom
    } finally {
      warehouseLoading.value = false
    }
  }

  /** 上级分类的候选：清单里已出现过的（弹窗里是 combobox，可以直接写新的） */
  const warehouseParents = computed(() => [...new Set(warehouseRows.value.map(r => r.parent))])

  const warehouseDialog = ref(false)
  /** 正在编辑的那一行；null = 新增 */
  const warehouseEditing = ref<WarehouseRow | null>(null)
  const warehouseDraft = ref<WarehouseRow>({ parent: '', name: '', index: 0 })
  const warehouseSaving = ref(false)

  function openWarehouseAdd () {
    warehouseEditing.value = null
    warehouseDraft.value = { parent: warehouseParents.value[0] ?? '', name: '', index: 0 }
    warehouseDialog.value = true
  }

  function openWarehouseEdit (row: WarehouseRow) {
    warehouseEditing.value = { ...row }
    warehouseDraft.value = { ...row }
    warehouseDialog.value = true
  }

  async function saveWarehouseDraft () {
    const editing = warehouseEditing.value
    // 改自己时不该跟"自己"判重：只有**其余行**参与重复检查（改成同分类同名会被拦下）
    const others = warehouseRows.value.filter(r => !editing || warehouseKey(r) !== warehouseKey(editing))
    const bad = findBadWarehouse(warehouseDraft.value, others)
    if (bad) {
      appStore.notify(bad, 'warning')
      return
    }

    const next = cleanWarehouse(warehouseDraft.value)
    const list = editing
      ? warehouseRows.value.map(r => (warehouseKey(r) === warehouseKey(editing) ? next : r))
      : [...warehouseRows.value, next]

    warehouseSaving.value = true
    try {
      await saveWarehouses(list)
      await loadWarehouseList()
      warehouseDialog.value = false
      appStore.notify(`「${next.parent} / ${next.name}」已保存`, 'success')
    } catch (error) {
      console.error('[roleSetting] 保存仓库失败:', error)
      // 与「换审批人」同理：写失败必须说出来，否则下次进页面又变回旧值
      appStore.notify(warehouseErrorHint(error), 'error')
    } finally {
      warehouseSaving.value = false
    }
  }

  /*
   * 删除与「恢复默认」都动维护表，所以都要先确认。
   * 仓库与责任划分共用这一个弹窗，按 `confirmKind` 切换文案与动作，
   * 避免为四件"取消/确定"几乎一样的事写两套弹窗。
   */
  const confirmKind = ref<'remove' | 'reset' | 'resp-remove' | 'resp-reset' | 'resp-owners-reset' | 'user-remove' | 'perm-reset' | null>(null)
  /** 仓库删除存行对象；责任划分删除存带 idx 的行（同名规则合法共存，按索引定位才稳）；成员删除存账号行 */
  const confirmTarget = ref<WarehouseRow | (ResponsibilityRow & { idx: number }) | UserInfo | null>(null)
  const confirmLoading = ref(false)
  const confirmOpen = computed({
    get: () => confirmKind.value !== null,
    set: (open: boolean) => {
      if (!open) {
        confirmKind.value = null
      }
    },
  })

  const confirmIsReset = computed(() => confirmKind.value === 'reset' || confirmKind.value === 'resp-reset' || confirmKind.value === 'resp-owners-reset' || confirmKind.value === 'perm-reset')
  const confirmTitle = computed(() => {
    if (confirmKind.value === 'reset') return '恢复默认仓库清单'
    if (confirmKind.value === 'resp-reset') return '恢复默认责任划分'
    if (confirmKind.value === 'resp-remove') return '删除责任划分规则'
    if (confirmKind.value === 'resp-owners-reset') return '清空全部部门责任人'
    if (confirmKind.value === 'user-remove') return '删除成员'
    if (confirmKind.value === 'perm-reset') return '恢复默认页面授权'
    return '删除仓库'
  })
  /** 确认文案里"删除对象"的名字（模板里不直接摸联合类型的字段，类型上过不去） */
  const warehouseConfirmLabel = computed(() => {
    const t = confirmTarget.value
    return t && !('reason' in t) && 'parent' in t ? `${t.parent} / ${t.name}` : ''
  })
  const respConfirmLabel = computed(() => {
    const t = confirmTarget.value
    return t && 'reason' in t ? t.reason : ''
  })

  function askRemoveWarehouse (row: WarehouseRow) {
    // 只留一条时不给删：删掉最后一条 = 清空维护表 = 整份默认清单又回来，用户会以为界面在骗他
    if (warehouseRows.value.length <= 1) {
      appStore.notify('至少要留一个仓库；想回到默认清单请点「恢复默认」', 'warning')
      return
    }
    confirmTarget.value = row
    confirmKind.value = 'remove'
  }

  function askResetWarehouses () {
    confirmTarget.value = null
    confirmKind.value = 'reset'
  }

  function closeConfirm () {
    confirmKind.value = null
    confirmTarget.value = null
  }

  async function runConfirm () {
    const kind = confirmKind.value
    const target = confirmTarget.value
    if (!kind) {
      return
    }
    confirmLoading.value = true
    try {
      switch (kind) {
        case 'user-remove': {
          await runRemoveUser()

          break
        }
        case 'reset': {
          await resetWarehouses()
          appStore.notify('已恢复为默认仓库清单', 'success')

          break
        }
        case 'resp-reset': {
          await resetResponsibilities()
          appStore.notify('已恢复为制度表默认的责任划分', 'success')

          break
        }
        case 'resp-owners-reset': {
          await resetRespOwners()
          appStore.notify('已清空全部部门责任人', 'success')

          break
        }
        case 'perm-reset': {
          await resetPerm()

          break
        }
        default: { if (kind === 'resp-remove' && target && 'idx' in target) {
          // 同名规则合法共存（制度表里"外观专利侵权（产品合规中心承接）"本就有两行），按索引删
          await saveResponsibilities(respRows.value.filter((_, i) => i !== target.idx))
          appStore.notify(`已删除「${target.reason}」`, 'success')
        } else if (target && !('reason' in target) && 'parent' in target) {
          // 仓库行：与成员账号的判别字段是 parent（UserInfo 没有；带 reason 的是责任划分行）
          const list = warehouseRows.value.filter(r => warehouseKey(r) !== warehouseKey(target))
          await saveWarehouses(list)
          appStore.notify(`已删除「${target.parent} / ${target.name}」`, 'success')
        }
        }
      }
      switch (kind) {
        case 'resp-owners-reset': {
          await loadRespOwnerList()

          break
        }
        case 'user-remove': {
          // 成员列表已在 runRemoveUser 里刷新过，这里无需再拉

          break
        }
        case 'perm-reset': {
          // 页面授权已在 resetPerm 里 reload 过（store 层），无需再拉

          break
        }
        default: {
          await (kind === 'reset' || kind === 'remove' ? loadWarehouseList() : loadRespList())
        }
      }
      closeConfirm()
    } catch (error) {
      console.error('[roleSetting] 清单写入失败:', error)
      // 部门责任人的集合没建（未应用迁移）有自己的错误名，其余复用各自的提示；
      // 删成员的错误在服务端已给出明确文案（权限 / 删自己 / 最后一个超管），原样展示
      const hint = kind === 'resp-owners-reset'
        ? respOwnersErrorHint(error)
        : kind === 'user-remove'
          ? (error instanceof Error ? error.message : '删除失败，请稍后重试')
          : kind === 'perm-reset'
            ? permErrorHint(error)
            : kind.startsWith('resp') ? respErrorHint(error) : warehouseErrorHint(error)
      appStore.notify(hint, 'error')
    } finally {
      confirmLoading.value = false
    }
  }

  /* ==================== 数据字段显示（部门 → 产品字段显隐） ==================== */
  /*
   * 口径见 utils/fieldVisibility 的文件头：只存"隐藏"的字段（没有规则 = 全部可见），
   * 本部门没配则继承最近的上级部门。数据落 PB field_visibility_rules（1797000000 迁移），
   * 表格侧由 stores/fieldVisibility + composables/useDataTableLayout 消费。
   */

  const userStore = useUserStore()
  const fieldVisibility = useFieldVisibilityStore()

  /** 通讯录部门树拍平后的候选（label 用完整路径，重名部门一眼能分清） */
  interface DeptOption { id: string, name: string, path: string, label: string }
  /** 分组渲染的一行：fields = 整组的字段（全选/全不选用），shown = 命中搜索词的（渲染用） */
  interface FieldGroupView { name: string, fields: ProductField[], shown: ProductField[], visible: number }

  const fieldVisDeptOptions = ref<DeptOption[]>([])
  /** 选中的部门路径（多选：保存时对所选部门批量写入同一套勾选状态） */
  const fieldVisDeptPaths = ref<string[]>([])
  /** 单选语义下的「当前部门」（取第一个；继承提示 / 恢复默认按钮等单部门逻辑用它） */
  const fieldVisDeptPath = computed(() => fieldVisDeptPaths.value[0] ?? '')
  const fieldVisLoading = ref(false)
  const fieldVisSaving = ref(false)
  const fieldVisSearch = ref('')
  /** 草稿里隐藏的字段（界面上勾选 = 可见，所以这里是"没勾的"那批） */
  const fieldVisDraftHidden = ref<Set<string>>(new Set())
  /** 本部门没有自己的规则、当前显示的是继承来的配置时，记下上级路径（仅单选时给出） */
  const fieldVisInheritedFrom = ref('')

  const fieldByKey = new Map(PRODUCT_FIELDS.map(f => [f.key, f]))

  const fieldVisGroups = computed<FieldGroupView[]>(() => {
    const kw = fieldVisSearch.value.trim().toLowerCase()
    const match = (f: ProductField) => `${f.title} ${f.key}`.toLowerCase().includes(kw)

    const groups: FieldGroupView[] = PRODUCT_FIELD_GROUPS.map(group => {
      const fields = group.keys
        .map(key => fieldByKey.get(key))
        .filter((f): f is ProductField => !!f)
      return {
        name: group.name,
        fields,
        shown: kw ? fields.filter(f => match(f)) : fields,
        visible: fields.filter(f => !fieldVisDraftHidden.value.has(f.key)).length,
      }
    })

    // 兜底：字段清单里没归组的（以后新加的字段）单独成组，别在界面上消失
    const grouped = new Set(PRODUCT_FIELD_GROUPS.flatMap(g => g.keys))
    const rest = PRODUCT_FIELDS.filter(f => !grouped.has(f.key))
    if (rest.length > 0) {
      groups.push({
        name: '其它',
        fields: rest,
        shown: kw ? rest.filter(f => match(f)) : rest,
        visible: rest.filter(f => !fieldVisDraftHidden.value.has(f.key)).length,
      })
    }

    return groups.filter(g => g.shown.length > 0)
  })

  const fieldVisVisibleCount = computed(() => PRODUCT_FIELDS.length - fieldVisDraftHidden.value.size)

  /** 部门当前「实际生效」的隐藏字段集合：自己的规则优先，否则继承最近上级；都没有 = 全部可见 */
  function effectiveFieldVisOf (deptPath: string): string[] {
    const path = normalizeDeptPath(deptPath)
    if (!path) {
      return []
    }
    const own = ownFieldVisRule(path)
    if (own) {
      return normalizeHiddenFields(own.hidden_fields)
    }
    const resolved = resolveFieldVisibility(fieldVisibility.rules, { department_path: path })
    return resolved ? normalizeHiddenFields(resolved.rule.hidden_fields) : []
  }

  /**
   * 草稿是否改过（按"隐藏集合"比较，与勾选顺序无关）。
   * 多选时与「任一选中部门」的当前生效配置比较：哪怕草稿与第一个部门一致，
   * 只要和某个所选部门不同就允许保存（支持不改勾选、直接把配置复制到其它部门）。
   */
  const fieldVisDirty = computed(() => {
    const draft = fieldVisDraftHidden.value
    return fieldVisDeptPaths.value.some(rawPath => {
      const effective = effectiveFieldVisOf(rawPath)
      if (effective.length !== draft.size) {
        return true
      }
      return effective.some(key => !draft.has(key))
    })
  })

  /** 唯一选中部门有没有自己的规则（false 时「恢复默认」没有意义；多选时该按钮不出现） */
  const fieldVisHasOwnRule = computed(() =>
    fieldVisDeptPaths.value.length === 1 && ownFieldVisRule(fieldVisDeptPath.value) !== null,
  )

  /** 本部门自己的规则（不含继承） */
  function ownFieldVisRule (deptPath: string) {
    const path = normalizeDeptPath(deptPath)
    if (!path) {
      return null
    }
    return fieldVisibility.rules.find(rule => normalizeDeptPath(rule.dept_path) === path) ?? null
  }

  /**
   * 切部门 / 保存后：把草稿重置成「第一个选中部门」的实际生效值。
   * 本部门没配过时展示继承到的配置（管理员看到的就是成员实际看到的），保存才会落成本部门的规则。
   * 多选时同样取第一个部门的配置作起点，保存再对全部所选部门写入同一套勾选状态。
   */
  function applyFieldVisDraft (next?: unknown) {
    // v-model 之外再接一层 @update:model-value：清空（null）/ 单值都归一成字符串数组
    if (next !== undefined) {
      const list = Array.isArray(next) ? next : (next == null ? [] : [next])
      fieldVisDeptPaths.value = list.map(String)
    }

    const path = normalizeDeptPath(fieldVisDeptPath.value)
    fieldVisInheritedFrom.value = ''
    if (!path) {
      fieldVisDraftHidden.value = new Set()
      return
    }

    const effective = effectiveFieldVisOf(path)
    fieldVisDraftHidden.value = new Set(effective)

    // 继承提示只对单选部门给出：多选时各部门继承来源可能不同，用顶部的批量提示替代
    if (fieldVisDeptPaths.value.length === 1) {
      const own = ownFieldVisRule(path)
      const resolved = resolveFieldVisibility(fieldVisibility.rules, { department_path: path })
      fieldVisInheritedFrom.value = !own && resolved?.inherited ? resolved.rule.dept_path : ''
    }
  }

  /** 撤销本次改动（回到进入该部门时的状态） */
  function resetFieldVisDraft () {
    applyFieldVisDraft()
  }

  /** 单个字段的勾选（勾上 = 可见 = 从隐藏集合里移除） */
  function setFieldVisible (key: string, visible: boolean | null) {
    const next = new Set(fieldVisDraftHidden.value)
    if (visible) {
      next.delete(key)
    } else {
      next.add(key)
    }
    fieldVisDraftHidden.value = next
  }

  /** 分组全选 / 全不选（按整组算，不受搜索词影响） */
  function setFieldVisGroup (group: FieldGroupView, visible: boolean) {
    const next = new Set(fieldVisDraftHidden.value)
    for (const f of group.fields) {
      if (visible) {
        next.delete(f.key)
      } else {
        next.add(f.key)
      }
    }
    fieldVisDraftHidden.value = next
  }

  /** 写失败时的提示：环境没准备好（未应用迁移）就把原因原样说出来 */
  function fieldVisErrorHint (error: unknown): string {
    return error instanceof Error && error.name === FIELD_VISIBILITY_SETUP_ERROR
      ? error.message
      : '保存失败，请稍后重试'
  }

  async function saveFieldVis () {
    // 多选 = 批量：对每个选中部门写入同一套勾选状态（一部门一行，逐个 save）
    const options = fieldVisDeptPaths.value
      .map(raw => fieldVisDeptOptions.value.find(o => o.path === normalizeDeptPath(raw)))
      .filter((o): o is DeptOption => !!o)
    if (options.length === 0) {
      return
    }

    const hidden = [...fieldVisDraftHidden.value]
    const problem = findFieldVisibilityProblem(hidden)
    if (problem) {
      appStore.notify(problem, 'warning')
      return
    }

    fieldVisSaving.value = true
    try {
      for (const option of options) {
        await fieldVisibility.save({
          dept_id: option.id,
          dept: option.name,
          dept_path: option.path,
          hidden_fields: hidden,
        })
      }
      applyFieldVisDraft()
      const names = options.map(o => o.name).join('、')
      appStore.notify(
        hidden.length > 0
          ? `已保存 ${options.length} 个部门的字段显示（隐藏 ${hidden.length} 个字段）：${names}`
          : `${options.length} 个部门已设为全部字段可见：${names}`,
        'success',
      )
    } catch (error) {
      console.error('[roleSetting] 保存部门字段显示失败:', error)
      appStore.notify(fieldVisErrorHint(error), 'error')
    } finally {
      fieldVisSaving.value = false
    }
  }

  /** 恢复默认：删掉本部门的规则行（= 不限制；父部门若配过则回到继承状态） */
  async function resetFieldVis () {
    const path = normalizeDeptPath(fieldVisDeptPath.value)
    if (!path) {
      return
    }
    const name = fieldVisDeptOptions.value.find(o => o.path === path)?.name ?? path.split(' / ').at(-1) ?? path

    fieldVisSaving.value = true
    try {
      await fieldVisibility.reset(path)
      applyFieldVisDraft()
      appStore.notify(`「${name}」已恢复为全部字段可见`, 'success')
    } catch (error) {
      console.error('[roleSetting] 恢复部门字段显示失败:', error)
      appStore.notify(fieldVisErrorHint(error), 'error')
    } finally {
      fieldVisSaving.value = false
    }
  }

  /**
   * 通讯录树 → 部门候选。path = 从根到当前节点的名字栈，
   * 与 `users.department_path` / utils/orgDirectory 的拼接口径一致（「 / 」连接）。
   */
  function flattenDeptOptions (tree: OrgTreeNode[] | null | undefined): DeptOption[] {
    const out: DeptOption[] = []
    const walk = (nodes: OrgTreeNode[] | undefined, ancestors: string[]) => {
      for (const node of nodes ?? []) {
        const name = String(node.name ?? '').trim()
        const here = name ? [...ancestors, name] : ancestors
        if (here.length > 0) {
          const path = here.join(' / ')
          out.push({ id: String(node.id ?? ''), name: name || path, path, label: path })
        }
        walk(node.children, here)
      }
    }
    walk(tree ?? undefined, [])
    return out
  }

  async function loadFieldVisibilitySection () {
    fieldVisLoading.value = true
    try {
      await fieldVisibility.ensure()
      try {
        const res = await fetchOrgTreeCache()
        fieldVisDeptOptions.value = flattenDeptOptions(res?.data?.tree)
      } catch (error) {
        // 缓存还没生成（去「组织架构」页刷新一次）/ 服务端不可达：区块照常显示，只是选不了部门
        console.warn('[roleSetting] 读取通讯录部门树失败:', error)
        appStore.notify('读取通讯录部门树失败，请先在「组织架构」页刷新缓存', 'warning')
      }

      // 预选登录人所在部门（树里能对上才选）
      const mine = normalizeDeptPath(userStore.user?.department_path)
      if (fieldVisDeptPaths.value.length === 0 && mine && fieldVisDeptOptions.value.some(o => o.path === mine)) {
        fieldVisDeptPaths.value = [mine]
      }
    } finally {
      fieldVisLoading.value = false
      applyFieldVisDraft()
    }
  }

  /* ==================== 责任划分（呆滞库存 · 责任归属与标准） ==================== */
  /*
   * 与仓库配置同款整表替换口径（见 utils/responsibility 的文件头）：
   * 维护表（PB responsibility_rules）有记录就完全以它为准，空表才用文件里的默认 24 条。
   * 「恢复默认」= 清空维护表。
   */

  /** 表格显示行：比率拍平成 '60%' / '—' 字符串列（v-data-table 直接渲染，无需逐列写 slot） */
  type RespDisplayRow = ResponsibilityRow & { idx: number, cells: string[] }

  const respRows = ref<ResponsibilityRow[]>([])
  const respCustom = ref(false)
  const respLoading = ref(false)
  const respSearch = ref('')
  const respHeaders = computed(() => [
    { title: '原因类别', key: 'category', align: 'start' },
    { title: '二级原因', key: 'reason', align: 'start' },
    ...RESPONSIBILITY_DEPTS.map((d, i) => ({
      title: d,
      key: `cells.${i}`,
      align: 'center' as const,
      sortable: false,
    })),
    { title: '操作', key: 'action', align: 'center', sortable: false },
  ] as const)

  const respDisplayRows = computed<RespDisplayRow[]>(() =>
    respRows.value.map((r, idx) => ({
      ...r,
      ratios: { ...r.ratios },
      idx,
      cells: RESPONSIBILITY_DEPTS.map(d => formatRatio(r.ratios[d])),
    })),
  )

  /** 写失败时的提示：环境没准备好（没应用迁移）就把原因原样说出来，其余换成通用文案 */
  function respErrorHint (error: unknown): string {
    return error instanceof Error && error.name === RESP_SETUP_ERROR
      ? error.message
      : '操作失败，请稍后重试'
  }

  /** 维护表读不出来（未应用迁移）时 loadResponsibilities 会回落默认值，页面照常可用 */
  async function loadRespList () {
    respLoading.value = true
    try {
      const res = await loadResponsibilities()
      respRows.value = res.rows
      respCustom.value = res.custom
    } finally {
      respLoading.value = false
    }
  }

  const respDialog = ref(false)
  /** 正在编辑的行索引；null = 新增（同名规则合法共存，按索引定位才稳） */
  const respEditing = ref<number | null>(null)
  /** 草稿：比率存字符串，输入框友好（空串 = 该部门不承担） */
  const respDraft = ref<{ reason: string, category: string, ratios: Record<string, string> }>({
    reason: '',
    category: '',
    ratios: {},
  })
  const respSaving = ref(false)

  /** 原因类别候选：现有清单里出现过的（combobox，可直接输入新的） */
  const respCategoryOptions = computed(() => responsibilityCategories(respRows.value))

  const respDraftSumText = computed(() => {
    const sum = RESPONSIBILITY_DEPTS.reduce((s, d) => s + (Number(respDraft.value.ratios[d]) || 0), 0)
    return `${Math.round(sum * 1000) / 10}%`
  })

  function emptyRatioDraft (): Record<string, string> {
    return Object.fromEntries(RESPONSIBILITY_DEPTS.map(d => [d, '']))
  }

  function openRespAdd () {
    respEditing.value = null
    respDraft.value = {
      reason: '',
      category: respCategoryOptions.value[0] ?? '',
      ratios: emptyRatioDraft(),
    }
    respDialog.value = true
  }

  function openRespEdit (row: RespDisplayRow) {
    respEditing.value = row.idx
    respDraft.value = {
      reason: row.reason,
      category: row.category,
      ratios: Object.fromEntries(
        RESPONSIBILITY_DEPTS.map(d => [d, row.ratios[d] == null ? '' : String(row.ratios[d])]),
      ),
    }
    respDialog.value = true
  }

  /** 把草稿里的字符串比率解析成数字；返回错误文案（字符串）或解析结果 */
  function parseRespRatios (): Record<string, number> | string {
    const out: Record<string, number> = {}
    for (const d of RESPONSIBILITY_DEPTS) {
      const raw = String(respDraft.value.ratios[d] ?? '').trim()
      if (raw === '') continue
      const n = Number(raw)
      if (!Number.isFinite(n) || n < 0 || n > 1) {
        return `「${d}」的承担比率需在 0 ~ 1 之间`
      }
      out[d] = n
    }
    return out
  }

  async function saveRespDraft () {
    const ratios = parseRespRatios()
    if (typeof ratios === 'string') {
      appStore.notify(ratios, 'warning')
      return
    }
    const candidate = cleanResponsibilityRow({
      reason: respDraft.value.reason,
      category: respDraft.value.category,
      ratios,
    })
    // 前端先拦一道（原因必填 / 至少一个部门有比率），口径与 utils/responsibility 共用
    const bad = findBadResponsibility(candidate)
    if (bad) {
      appStore.notify(bad, 'warning')
      return
    }

    const editing = respEditing.value
    const list = editing === null
      ? [...respRows.value, candidate]
      : respRows.value.map((r, i) => (i === editing ? candidate : r))

    respSaving.value = true
    try {
      await saveResponsibilities(list)
      await loadRespList()
      respDialog.value = false
      appStore.notify(`「${candidate.reason}」已保存`, 'success')
    } catch (error) {
      console.error('[roleSetting] 保存责任划分失败:', error)
      // 与仓库同理：写失败必须说出来，否则下次进页面又变回旧值
      appStore.notify(respErrorHint(error), 'error')
    } finally {
      respSaving.value = false
    }
  }

  function askRemoveResp (row: RespDisplayRow) {
    // 只留一条时不给删：删掉最后一条 = 清空维护表 = 整份默认清单又回来
    if (respRows.value.length <= 1) {
      appStore.notify('至少要留一条规则；想回到制度表默认清单请点「恢复默认」', 'warning')
      return
    }
    confirmTarget.value = { ...row }
    confirmKind.value = 'resp-remove'
  }

  function askResetResp () {
    confirmTarget.value = null
    confirmKind.value = 'resp-reset'
  }

  /* ==================== 责任人设置（区内第二个页签） ==================== */
  /*
   * 责任人**全局按部门**（不按原因规则）：规则表那 10 个部门各自一份通讯录点名的名单，
   * 存 PB responsibility_owners 表（一部门一行，dept 唯一；见 migration 1796000000 与
   * collection 的 loadRespOwners / saveRespOwner）。改一个部门只动它自己那一行。
   * 头像不在快照里：进页签时预热 avatarDirectory（ensure），展示时按 open_id 现查。
   */

  const respTab = ref<'rules' | 'owners'>('rules')

  /*
   * 进责任人页签时预热头像目录（一个会话只发一次请求，见 stores/avatarDirectory）：
   * chip 上的小头像按 open_id 现查，目录没回来前先退回首字。
   */
  watch(respTab, tab => {
    if (tab === 'owners') {
      void avatarDirectory.ensure()
    }
  })

  /** 10 个部门的责任人名单（固定骨架，没配的部门 owners 为空数组） */
  const respOwnerEntries = ref<RespOwnerEntry[]>(emptyRespOwnerEntries())

  async function loadRespOwnerList () {
    const res = await loadRespOwners()
    respOwnerEntries.value = res.entries
  }

  const avatarDirectory = useAvatarDirectory()
  /** 头像现查：目录没加载时返回空串退回首字（AvatarLookup 兼容 {open_id}） */
  function ownerAvatar (openId: string) {
    return avatarDirectory.avatarOf({ open_id: openId })
  }
  /** 无头像时 chip 头像位退回首字 */
  function ownerInitial (name: string) {
    return String(name ?? '').trim().slice(0, 1) || '?'
  }

  /** 正在给哪个部门点名；'' = 弹窗未开 */
  const ownerTargetDept = ref<ResponsibilityDept | ''>('')
  /** 弹窗内的暂存名单（只属于目标部门）：保存才写库，取消丢弃 */
  const ownerDraft = ref<ResponsibilityOwner[]>([])
  const ownerDialog = ref(false)
  const ownerSaving = ref(false)

  function openOwnerPicker (dept: ResponsibilityDept) {
    ownerTargetDept.value = dept
    ownerDraft.value = ownersOfDept(respOwnerEntries.value, dept).map(o => ({ ...o }))
    ownerDialog.value = true
  }

  /**
   * OrgTree 选中回调：点人 = 加入/移出暂存（再点一次取消，多选入口）；
   * 点部门不收（与「更换审批人」同一口径）。
   */
  function onOwnerOrgSelect (payload: OrgSelectPayload | null) {
    if (!payload) {
      return
    }
    if (payload.type !== 'user') {
      appStore.notify('请在通讯录里点选成员，而不是部门', 'warning')
      return
    }
    const u = payload.user
    toggleOwnerDraft({
      open_id: u.open_id,
      name: u.name,
      email: u.email ?? '',
      department_path: u.department_path || u.department || '',
    })
  }

  /** 暂存区里已有 → 移出；没有 → 追加（chip 的 closable 与通讯录点选共用这一份去重逻辑） */
  function toggleOwnerDraft (u: ResponsibilityOwner) {
    const i = ownerDraft.value.findIndex(o => o.open_id === u.open_id)
    if (i === -1) {
      ownerDraft.value.push(u)
    } else {
      ownerDraft.value.splice(i, 1)
    }
  }

  async function saveOwnerDraft () {
    const dept = ownerTargetDept.value
    if (!dept) {
      return
    }
    const owners = cleanOwners(ownerDraft.value) ?? []
    ownerSaving.value = true
    try {
      await saveRespOwner(dept, owners)
      await loadRespOwnerList()
      ownerDialog.value = false
      const names = owners.map(o => o.name).join('、') || '（空）'
      appStore.notify(`「${dept}」责任人已保存：${names}`, 'success')
    } catch (error) {
      console.error('[roleSetting] 保存责任人失败:', error)
      appStore.notify(respOwnersErrorHint(error), 'error')
    } finally {
      ownerSaving.value = false
    }
  }

  /** chip 的 × 直接去掉一个人并立即保存（与点名弹窗同一链路；失败时 reload 会回滚显示） */
  async function removeRespOwner (dept: ResponsibilityDept, openId: string) {
    const rest = ownersOfDept(respOwnerEntries.value, dept).filter(o => o.open_id !== openId)
    try {
      await saveRespOwner(dept, rest)
      await loadRespOwnerList()
      appStore.notify('已移除该责任人', 'success')
    } catch (error) {
      console.error('[roleSetting] 移除责任人失败:', error)
      appStore.notify(respOwnersErrorHint(error), 'error')
    }
  }

  function askResetRespOwners () {
    confirmTarget.value = null
    confirmKind.value = 'resp-owners-reset'
  }

  /** 部门责任人写失败时的提示：集合没建（未应用迁移）就把原因原样说出来 */
  function respOwnersErrorHint (error: unknown): string {
    return error instanceof Error && error.name === RESP_OWNERS_SETUP_ERROR
      ? error.message
      : '操作失败，请稍后重试'
  }

  onMounted(() => {
    getDatas()
    loadApprovers()
    loadWarehouseList()
    loadFieldVisibilitySection()
    loadPermSection()
    loadRespList()
    loadRespOwnerList()
    document.body.classList.add('role-setting-page')
  })

  onBeforeUnmount(() => {
    document.body.classList.remove('role-setting-page')
  })
</script>

<style scoped>
.ig-dim {
  color: var(--ig-text-dim);
}

/*
 * 区块标题（人员配置 / 仓库配置 / 责任划分）：图标 + 文字。
 * .ig-header 自带 justify-content: space-between（它是给「标题块 + 右侧页签」的页头用的），
 * 区块标题只有一段内容，不覆盖的话图标会被推到最右边 —— 改成左对齐 + 8px 间距。
 */
.section-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
}

/* 可点选的角色卡片行 */
.role-option {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border: 1px solid var(--ig-line);
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
}

.role-option:hover {
  background-color: rgba(var(--ig-line-rgb), 0.5);
}

.role-option-active {
  border-color: rgb(var(--v-theme-primary));
  background-color: color-mix(in srgb, rgb(var(--v-theme-primary)) 7%, transparent);
}

/* 角色权限格子 */
.perms-box {
  display: flex;
  flex-wrap: wrap;
  gap: 0 18px;
  background-color: rgba(var(--ig-line-rgb), 0.4);
  border: 1px solid var(--ig-line);
  border-radius: 10px;
}

/* 权限设置表格里的 chips 容器：允许换行，页面/动作多时撑行高而不是撑横向滚动 */
.perm-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 4px 0;
}

.perms-checkbox {
  flex: 0 0 auto;
}

.role-radio :deep(.v-selection-control) {
  --v-selection-control-size: 20px;
}

.role-radio :deep(.v-selection-control__input) {
  font-size: 12px;
}

:deep(th.v-data-table__th--sortable.v-data-table-column--align-center .v-data-table-header__content) {
  box-sizing: border-box;
  padding-inline-start: 1em;
}

.approver-tree :deep(.org-sheet) {
  max-height: 420px;
}

/* 选中的那个人：主色淡底标出来（深浅色都用同一套 rgb(var(--v-theme-*)) 表达式） */
.picked-box {
  background-color: rgb(var(--v-theme-primary) / 7%);
  border: 1px solid rgb(var(--v-theme-primary) / 22%);
  border-radius: 10px;
}

:deep(.v-data-table-footer__items-per-page > .v-select .v-field__outline) {
  --v-field-border-opacity: 0.2;
}

:global(body.role-setting-page .v-select__content .v-list-item),
:global(body.role-setting-page .v-select__content .v-list-item-title),
:global(body.role-setting-page .v-select__content .v-list-item-subtitle),
:global(body.role-setting-page .v-combobox__content .v-list-item),
:global(body.role-setting-page .v-combobox__content .v-list-item-title),
:global(body.role-setting-page .v-combobox__content .v-list-item-subtitle) {
  font-size: 12px;
}

/* 「上级部门」就地编辑：铅笔默认隐形，行 hover（或键盘聚焦）才出现 */
.dept-pencil {
  opacity: 0;
  transition: opacity 0.15s ease;
}

:deep(tr:hover .dept-pencil),
.dept-pencil:focus-visible {
  opacity: 1;
}

.dept-inline-input {
  max-width: 220px;
}

/* 责任划分编辑弹窗：10 个部门比率两列排布（列宽收住，输入窄一点） */
.resp-ratio-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
}

/*
 * 责任人设置页签：**全局按部门**点名 —— 10 个部门一格一行（与规则表 10 列同源顺序），
 * 部门名固定宽，chips 占满剩余宽度（窄屏 flex-wrap 兜底）。
 */
.resp-owner-list {
  max-height: 560px;
  overflow-y: auto;
}

/* 部门格底色比卡片底稍深一档，扫一眼能分清"哪行是一个部门" */
.resp-owner-dept {
  background-color: rgba(var(--ig-line-rgb), 0.35);
  border-radius: 8px;
}

.resp-owner-depts {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 部门名固定宽：所有行的 chips 起点对齐，比让内容推着走整齐 */
.resp-owner-dept-name {
  flex: 0 0 120px;
}

/* chips 区收一个最小高度：没配人时「未设置」占位不会把行高压塌 */
.resp-owner-chips {
  min-height: 24px;
}

/* 区内页签：复用审批模型页 top-tabs 的按钮式形态（本页原来没有 v-tabs，补这几条） */
.top-tabs {
  flex: 0 0 auto;
  width: fit-content;
  padding: 0;
}

.top-tabs :deep(.v-slide-group__content) {
  gap: 6px;
}

.top-tabs :deep(.v-tab) {
  min-width: 0;
  height: 34px;
  padding: 0 16px;
  border-radius: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-weight: 500;
  letter-spacing: 0;
  text-transform: none;
  transition: background-color 0.18s, color 0.18s;
}

.top-tabs :deep(.v-tab .v-icon) {
  color: inherit;
}

.top-tabs :deep(.v-tab:hover) {
  background: rgba(var(--v-theme-on-surface), 0.05);
}

/* 选中的那一个：淡主色圆角块（暗色档提到 22% 才有分量，与审批模型页同一套数字） */
.top-tabs :deep(.v-tab--selected),
.top-tabs :deep(.v-tab--selected:hover) {
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  background: rgba(var(--v-theme-primary), 0.1);
}

.v-theme--dark .top-tabs :deep(.v-tab--selected),
.v-theme--dark .top-tabs :deep(.v-tab--selected:hover) {
  background: rgba(var(--v-theme-primary), 0.22);
}

/* 不用 Vuetify 的下划线滑块：选中态由填充块表达 */
.top-tabs :deep(.v-tabs-slider) {
  display: none;
}

/* 页签里的条数徽标（与审批模型页同名类、同一套观感） */
.sheet-tab-count {
  margin-left: 6px;
  padding: 0 6px;
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.6);
  background: rgba(var(--v-theme-on-surface), 0.08);
  border-radius: 8px;
}

.top-tabs :deep(.v-tab--selected) .sheet-tab-count {
  color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.14);
}

/* ===== 数据字段显示：按产品字段分组的小卡片 ===== */
.fv-groups {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.fv-group {
  padding: 6px 12px 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}

.fv-group__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  margin-bottom: 2px;
}

.fv-group__title {
  font-size: 13px;
  font-weight: 700;
}

.fv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  column-gap: 8px;
}

/* 复选框贴左：默认的 v-input 有额外的起始内边距，组排时会显得参差 */
.fv-check {
  margin-inline-start: 0;
}

/* ===== 权限设置：按角色勾选页面的分组卡片（镜像「数据字段显示」的 .fv-*） ===== */
.perm-groups {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 12px;
}

.perm-group {
  padding: 6px 12px 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}

.perm-group__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  margin-bottom: 2px;
}

.perm-group__title {
  font-size: 13px;
  font-weight: 700;
}

.perm-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  column-gap: 8px;
}

/* ===== 审批人权限展示卡（自动对齐人员配置，只读）：窄屏单列、并排时等宽 ===== */
.approver-card {
  flex: 1 1 340px;
  min-width: min(100%, 300px);
}
</style>
