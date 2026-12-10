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
      权限设置：把「谁能去哪些页面 / 能做哪些动作」摊开给人看（只读，不改配置）。
      数据不抄副本 —— 页面清单由路由表 + permissions.ts 的 canAccess 实时推导，
      动作清单由同一文件的 allowedActionsOf 给出，判定与守卫/菜单/按钮门控同源。
    -->
    <PageHeader class="my-3" description="各角色可访问的页面与可执行的操作（由权限表实时推导，只读展示）" icon="mdi-shield-check-outline" title="权限设置" />

    <v-sheet class="overflow-hidden card-border px-4 pt-4 pb-2">
      <div class="d-flex align-center flex-wrap ga-4 pr-5 pl-2 pt-1 pb-3">
        <div class="flex-grow-1">
          <span class="text-[13px] text-medium-emphasis">
            <b class="text-primary">{{ APP_ROLES.length }}</b> 个角色档位
            · 页面 <b class="text-primary">{{ pageAccessRows.length }}</b> 项
            · 操作 <b class="text-primary">{{ allActions.length }}</b> 项</span>
        </div>

        <!-- 动作说明较长，悬浮 v-tooltip 看（与全站气泡样式统一） -->
        <span class="text-[12px] text-medium-emphasis">操作说明悬浮在名称上可见</span>
      </div>

      <v-divider />

      <v-data-table
        class="text-[12px]"
        density="compact"
        :headers="permHeaders"
        hide-default-footer
        hover
        :items="pageAccessRows"
      >
        <template #item.role="{ item }">
          <v-chip color="primary" label size="small" variant="tonal">{{ item.roleLabel }}</v-chip>
        </template>

        <!-- 页面 chips：悬浮看路径；超出列宽自动换行 -->
        <template #item.pages="{ item }">
          <div class="perm-chips">
            <v-tooltip
              v-for="p in item.pages"
              :key="p.path"
              location="top"
            >
              <template #activator="{ props }">
                <v-chip label size="small" variant="tonal" v-bind="props">{{ p.title }}</v-chip>
              </template>
              {{ p.path }}
            </v-tooltip>

            <span v-if="item.pages.length === 0" class="text-disabled">—</span>
          </div>
        </template>

        <template #item.actions="{ item }">
          <div class="perm-chips">
            <v-tooltip
              v-for="a in item.actions"
              :key="a.key"
              location="top"
            >
              <template #activator="{ props }">
                <v-chip label size="small" variant="tonal" v-bind="props">{{ a.title }}</v-chip>
              </template>
              {{ a.desc }}
            </v-tooltip>

            <span v-if="item.actions.length === 0" class="text-disabled">—</span>
          </div>
        </template>
      </v-data-table>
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
              :items="deptOptions"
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
  import { deleteUser } from '@/api/api'
  import OrgTree from '@/components/OrgTree.vue'
  import PageHeader from '@/components/PageHeader.vue'
  import pb from '@/pocketbase.ts'
  import { useAppStore } from '@/stores/app'
  import { useAvatarDirectory } from '@/stores/avatarDirectory'
  import { findDeptChangeProblem, findPersonProblem, PEOPLE_JSON_PATH } from '@/types/people'
  import {
    deleteDeptApproverOverride,
    deleteGroupApproverOverride,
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
  import { applyApproverOverrides } from '@/utils/organazation'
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

  /* ==================== 权限设置（只读展示区） ==================== */
  /*
   * 与上面 roleList 的分工：roleList.permission 是**界面说明**（手写的，别当权限依据），
   * 这里摊开的是**真表** —— 页面与动作的判定与路由守卫 / 菜单 / 按钮门控同源，
   * 权限表一改，这张表跟着变，不需要维护两份。
   */

  /** 三档角色按页面上方 roleList 的顺序展示（superAdmin → approval → normal） */
  const APP_ROLES: AppRole[] = ['superAdmin', 'approval', 'normal']

  /**
   * 页面行：从路由表派生「每个角色能去的页面」。
   * · 只收站内业务路由：登录页（public）不算权限管辖范围；
   * · 中文名直接取路由 meta.title，与浏览器标签页同一个来源，不抄第二份；
   * · 未登记 ROUTE_ROLES 的路由 = 任何角色都能去（fail-open 口径，见 permissions.ts），
   *   canAccess 对它们恒真，展示口径自然一致（如「提醒设置」「文档」三档都会出现）。
   */
  const pageAccessRows = computed(() =>
    APP_ROLES.map(role => ({
      role,
      roleLabel: ROLE_LABELS[role],
      pages: router.options.routes.flatMap(r => {
        const title = r.meta?.title
        // 只收站内业务路由（登录页 public 不算权限管辖）且必须配了中文名
        if (r.meta?.public || typeof title !== 'string') return []
        return canAccess(role, r.path) ? [{ path: r.path, title }] : []
      }),
      actions: allowedActionsOf(role),
    })),
  )

  /** 表头用不到（列标题写死在 permHeaders），动作总数只给工具栏的统计句 */
  const allActions = computed(() => allowedActionsOf('superAdmin'))

  const permHeaders = ref([
    { title: '角色', key: 'role', align: 'start', sortable: false },
    { title: '可访问页面', key: 'pages', align: 'start', sortable: false },
    { title: '可执行操作', key: 'actions', align: 'start', sortable: false },
  ] as const)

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
  const confirmKind = ref<'remove' | 'reset' | 'resp-remove' | 'resp-reset' | 'resp-owners-reset' | 'user-remove' | null>(null)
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

  const confirmIsReset = computed(() => confirmKind.value === 'reset' || confirmKind.value === 'resp-reset' || confirmKind.value === 'resp-owners-reset')
  const confirmTitle = computed(() => {
    if (confirmKind.value === 'reset') return '恢复默认仓库清单'
    if (confirmKind.value === 'resp-reset') return '恢复默认责任划分'
    if (confirmKind.value === 'resp-remove') return '删除责任划分规则'
    if (confirmKind.value === 'resp-owners-reset') return '清空全部部门责任人'
    if (confirmKind.value === 'user-remove') return '删除成员'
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
      if (kind === 'resp-owners-reset') {
        await loadRespOwnerList()
      } else if (kind === 'user-remove') {
      // 成员列表已在 runRemoveUser 里刷新过，这里无需再拉
      } else {
        await (kind === 'reset' || kind === 'remove' ? loadWarehouseList() : loadRespList())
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
          : kind.startsWith('resp') ? respErrorHint(error) : warehouseErrorHint(error)
      appStore.notify(hint, 'error')
    } finally {
      confirmLoading.value = false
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
</style>
