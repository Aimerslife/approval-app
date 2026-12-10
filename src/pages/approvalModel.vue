<template>
  <v-container class="ig-page h-[calc(100vh-32px)] bg-app d-flex" fluid>
    <v-sheet class="model-sheet card-border p-4">
      <div class="d-flex align-center justify-space-between flex-wrap ga-2">
        <v-tabs v-model="topTab" class="top-tabs" density="compact" :hide-slider="true">
          <v-tab class="text-none" value="template">
            <v-icon class="mr-2" size="16">mdi-file-document-multiple-outline</v-icon>
            <span class="text-[13px]">审批模板</span>
            <span class="sheet-tab-count">{{ chians.length }}</span>
          </v-tab>

          <v-tab class="text-none" value="type">
            <v-icon class="mr-2" size="16">mdi-tag-multiple-outline</v-icon>
            <span class="text-[13px]">审批类型</span>
            <span class="sheet-tab-count">{{ universalDraftList }}</span>
          </v-tab>
        </v-tabs>

        <div class="d-flex align-center ga-2">
          <template v-if="topTab === 'template'">
            <!-- 导入 / 导出 JSON：用来在环境之间搬模板（文件格式见 utils/templateJson） -->
            <v-btn
              class="me-2 text-none"
              prepend-icon="mdi-file-import-outline"
              size="small"
              variant="tonal"
              @click="openImport"
            >
              <span class="mb-1">导入 JSON</span>
            </v-btn>

            <v-btn
              class="me-2 text-none"
              color="primary"
              prepend-icon="mdi-plus"
              size="small"
              variant="flat"
              @click="createStream"
            ><span class="mb-1">新模板</span></v-btn>
          </template>

          <!--
            「审批类型」页签无需工具栏：编辑器就内嵌在下方页签体里（全局一份清单，
            见 utils/approvalTypes 的 UNIVERSAL_CODE 模块注释）。
          -->
          <template v-else />
        </div>
      </div>

      <v-divider class="mt-3" />

      <!--
        表格区**自己滚动**：整页是纵向 flex、这里是 flex:1 的那一段，
        剩下的位置留给底部页签，页签就能一直贴在窗口最下方（见 model-sheet 的说明）。
      -->
      <div class="model-sheet-scroll">
        <!-- 表格区自己滚（model-table 锁 flex:1 + min-height:0）：数据再多也不撑开外层，
             滚动条属于表格内部，表头 fixed-header 吸顶，落点与底部页签常驻不动。
             items-per-page=-1：hide-default-footer 只藏页脚、不关分页，默认每页 10 行
             会把第 11 条起的数据静默截掉（分组模式下组头还计入限额），必须显式关掉 -->
        <v-data-table
          v-if="topTab === 'template'"
          class="text-body-small model-table"
          :custom-key-sort="customKeySort"
          density="compact"
          fixed-header
          :group-by="tab === 'main' ? [{ key: 'sectionName', order: 'asc' }] : undefined"
          :headers="headers"
          hide-default-footer
          hover
          item-value="name"
          :items="rows"
          :items-per-page="-1"
          :loading="loading"
          open-all
        >
          <!--
            表头自定义：Vuetify 分组模式下会往内部列里注入 key='data-table-group' 的「Group」列，
            直接渲染就是 6 列表头 vs 5 列数据行 → 整体错位一列（占位列/width:0 都治不了，
            auto 表格布局按「每行第 N 个 cell」组列）。这里自己滤掉注入列渲染 5 个 th，
            列序与数据行完全一致。
          -->
          <template #headers="{ columns }">
            <tr>
              <th
                v-for="col in columns.filter(c => c.key !== 'data-table-group')"
                :key="String(col.key)"
                class="v-data-table__td v-data-table-column--align-start v-data-table__th text-body-small"
              >
                <div class="v-data-table-header__content">
                  <span>{{ col.title }}</span>
                </div>
              </th>
            </tr>
          </template>

          <!-- 取数中：骨架占位（与 BI 数据表同款，loading 行与空态行互斥） -->
          <template #loading>
            <TableEmptyState skeleton />
          </template>
          <!-- 空态三态：读取失败可重试 / 正本空可一键新建 / 副本空给指引 -->
          <template #no-data>
            <TableEmptyState
              :error="fetchError"
              :hint="tab === 'copy' ? '还没有副本：在正本里点「复制」会生成一张带「- 副本」后缀的草稿' : '还没有审批模板，从一张新模板开始'"
              @retry="getDatas()"
            >
              <template v-if="tab === 'main'" #action>
                <v-btn
                  class="mt-3"
                  color="primary"
                  prepend-icon="mdi-plus"
                  size="small"
                  variant="tonal"
                  @click="createStream"
                >新建模板</v-btn>
              </template>
            </TableEmptyState>
          </template>

          <!-- 区块组头（原生分组行的自定义渲染）：本体是「点开/收起」，hover 浮现改名/删除；同时是拖拽落点 -->
          <template #group-header="{ item, toggleGroup, isGroupOpen }">
            <tr
              class="model-group"
              :class="{ 'model-group--drop': dropTarget === item.value }"
              @click="toggleGroup(item)"
              @dragleave="onGroupDragLeave(item.value, $event)"
              @dragover.prevent="dropTarget = item.value"
              @drop.prevent="onDropToGroup(item.value, $event)"
            >
              <td :colspan="visibleColspan">
                <div class="model-group__inner">
                  <v-icon size="16">{{ isGroupOpen(item) ? 'mdi-folder-open-outline' : 'mdi-folder-outline' }}</v-icon>
                  <span class="model-group__name">{{ item.value || '未分组' }}</span>
                  <span class="sheet-tab-count">{{ item.items.length }}</span>
                  <v-spacer />
                  <!-- 区块操作只对真区块开放；未分组没有名字、也不能删 -->
                  <template v-if="item.value">
                    <v-icon-btn
                      icon="mdi-pencil"
                      size="24"
                      title="重命名区块"
                      variant="plain"
                      @click.stop="openRenameSection(item.value)"
                    >
                      <v-icon size="16" />
                    </v-icon-btn>

                    <v-icon-btn
                      icon="mdi-delete-outline"
                      size="24"
                      title="删除区块（模板移回未分组）"
                      variant="plain"
                      @click.stop="openDeleteSection(item.value)"
                    >
                      <v-icon size="16" />
                    </v-icon-btn>
                  </template>
                </div>
              </td>
            </tr>
          </template>

          <template #item="{ item }">
            <TemplateModelRow
              :draggable="tab === 'main'"
              :item="item"
              @badge="openBadge"
              @copy="copyParten"
              @edit="goEdit"
              @export="exportOne"
              @preview="openPreview"
              @promote="promoteParten"
              @remove="removeParten"
              @rename="openRename"
            />
          </template>
        </v-data-table>

        <!--
          「审批类型」页签 = 内嵌的通用结论清单编辑器（全局一份）。
          每条结论 = 显示文案 + 绑定的结论码；清单级展示方式（单选/多选）+ 启用开关；
          保存走 saveApprovalTypeOverride({ kind: 'global' }, UNIVERSAL_CODE, …)：
          办理侧、建单快照与本页共用同一份数据（见 utils/approvalTypes 的模块注释）。
          22 个内置结论码不再是可编辑实体，只作为「绑定结论码」下拉的候选字典。
        -->
        <div
          v-else
          class="universal-panel"
          :class="{ 'universal-panel--loading': typeLoading }"
        >
          <!-- 读覆盖层时骨架占位 -->
          <TableEmptyState v-if="typeLoading" skeleton />

          <template v-else>
            <!-- 头部：启用开关 + 展示方式（一行摆下） -->
            <div class="d-flex align-center flex-wrap ga-3">
              <v-avatar color="primary" size="30" variant="tonal">
                <v-icon size="16">mdi-format-list-checks</v-icon>
              </v-avatar>

              <div class="flex-grow-1">
                <div class="text-[13px] font-weight-medium">通用结论清单</div>

                <div class="text-[11px] text-medium-emphasis">
                  {{ universalEnabledNow ? '已启用 · 办理选项摆这份清单' : '未启用 · 办理选项按模板环节配置' }}
                </div>
              </div>

              <v-switch
                v-model="universalRowEnabled"
                color="primary"
                density="compact"
                hide-details
                :label="universalRowEnabled ? '启用' : '停用'"
                @update:model-value="markUniversalDirty"
              />
            </div>

            <v-divider class="my-3" />

            <!-- 展示方式 -->
            <div class="d-flex align-center flex-wrap ga-3">
              <div class="universal-title">展示方式</div>

              <v-select
                v-model="universalControl"
                class="universal-control-select filter-select"
                density="compact"
                hide-details
                item-title="title"
                item-value="value"
                :items="universalControlItems"
                :menu-props="{ contentClass: 'filter-menu' }"
                variant="outlined"
                @update:model-value="markUniversalDirty"
              />

              <span class="text-[11px] text-medium-emphasis">{{ universalControlHint }}</span>
            </div>

            <!--
              结论清单（以结论码为主）：一个码一个卡片，码下可挂多条展示文案，
              每条文案可单独配输入框（选中该条时办理人要补填的信息）。
            -->
            <div class="d-flex align-center mt-4 mb-2">
              <div class="universal-title">结论清单（按结论码分组：一个码下可挂多条文案）</div>
              <v-spacer />

              <v-btn
                class="text-none"
                color="primary"
                prepend-icon="mdi-plus"
                size="small"
                variant="tonal"
                @click="addUniversalGroup"
              >加结论码</v-btn>
            </div>

            <div v-if="universalGroups.length === 0" class="universal-empty">
              还没有结论。加一个结论码（如 pass），码下加文案（如「同意接收」），启用后办理选项就会摆这些文案
            </div>

            <div v-for="(group, gi) in universalGroups" :key="group.code" class="universal-group">
              <!-- 组头：绑定码下拉 + 该码下的文案 chips + 组删除 -->
              <div class="d-flex align-center flex-wrap ga-2 mb-2">
                <v-select
                  v-model="group.code"
                  class="universal-code-select"
                  density="compact"
                  hide-details
                  item-title="label"
                  item-value="value"
                  :items="universalResultItems"
                  label="结论码"
                  :menu-props="{ contentClass: 'filter-menu' }"
                  variant="outlined"
                  @update:model-value="markUniversalDirty"
                />

                <v-chip
                  v-for="(li, i) in group.items"
                  :key="i"
                  class="text-[12px]"
                  label
                  size="small"
                  variant="tonal"
                >{{ li.label || '(空文案)' }}</v-chip>

                <v-spacer />

                <v-icon-btn
                  color="error"
                  icon="mdi-delete-outline"
                  size="small"
                  title="删除这个结论码（连同它的全部文案）"
                  variant="text"
                  @click="removeUniversalGroup(gi)"
                />
              </div>

              <!-- 组内文案行：文案 + 输入框配置 + 上移 + 下移 + 删除 -->
              <div v-for="(li, i) in group.items" :key="i" class="universal-row">
                <v-text-field
                  v-model="li.label"
                  density="compact"
                  hide-details
                  label="显示文案"
                  placeholder="如：同意接收"
                  variant="outlined"
                  @update:model-value="markUniversalDirty"
                />

                <!-- 输入框配置：开关式——开着 = 选中这条文案时办理人要补填一个信息 -->
                <v-btn
                  class="text-none shrink-0"
                  :color="li.input ? 'primary' : undefined"
                  prepend-icon="mdi-form-textbox"
                  size="x-small"
                  :variant="li.input ? 'tonal' : 'text'"
                  @click="toggleUniversalInput(gi, i)"
                >{{ li.input ? `输入框·${li.input.label || '未命名'}` : '输入框' }}</v-btn>

                <v-btn
                  class="text-none shrink-0"
                  prepend-icon="mdi-arrow-up"
                  size="x-small"
                  variant="text"
                  @click="moveUniversal(gi, i, -1)"
                >上移</v-btn>

                <v-btn
                  class="text-none shrink-0"
                  prepend-icon="mdi-arrow-down"
                  size="x-small"
                  variant="text"
                  @click="moveUniversal(gi, i, 1)"
                >下移</v-btn>

                <v-icon-btn
                  color="error"
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  @click="removeUniversal(gi, i)"
                />
              </div>

              <!-- 组尾：加一条同码文案 -->
              <v-btn
                class="text-none"
                prepend-icon="mdi-plus"
                size="x-small"
                variant="text"
                @click="addUniversalItem(gi)"
              >这个码下加文案</v-btn>
            </div>

            <div class="text-[11px] text-medium-emphasis mt-2">
              启用后办理选项摆全部文案（同一码的多条文案走同一条流程线）；配了输入框的文案，
              选中时会多出一个必填/选填的补充输入（记进结论明细）。多选形态下输入框不生效（收集不下）。
              未启用时一切照旧。
            </div>

            <!-- 预览：直接复用办理侧的 OptionFormRenderer（radio 或 checkbox 形态，与办理页同一份实现） -->
            <div class="d-flex align-center mt-4 mb-2">
              <div class="universal-title">预览</div>
              <v-spacer />

              <v-btn
                class="text-none"
                prepend-icon="mdi-restore"
                size="x-small"
                variant="text"
                @click="resetUniversalPreview"
              >重置预览</v-btn>
            </div>

            <v-sheet class="universal-preview pa-4" rounded="lg">
              <OptionFormRenderer
                v-model="universalPreviewValues"
                :fields="universalPreviewFields"
              />
            </v-sheet>

            <!-- 操作条：保存 / 恢复默认（恢复 = 删全局层的特殊码覆盖行，回到未启用） -->
            <v-divider class="my-3" />

            <div class="d-flex align-center flex-wrap ga-2">
              <span class="text-[11px] text-medium-emphasis">
                「恢复默认」= 删掉全局的通用清单（回到未启用，办理选项照旧）
              </span>

              <v-spacer />

              <v-btn class="text-none" variant="text" @click="reloadUniversalDraft">重置</v-btn>

              <v-btn class="text-none" :loading="universalResetting" variant="text" @click="resetUniversal">
                恢复默认
              </v-btn>

              <v-btn
                class="text-none"
                color="primary"
                :disabled="!universalDirty"
                :loading="universalSaving"
                variant="tonal"
                @click="saveUniversal"
              >保存</v-btn>
            </div>
          </template>
        </div>

        <!-- 新区块的拖拽落点：拖模板进来弹命名框，填名即建区（区块随模板而生，不设空区块）。 -->
        <div
          v-if="topTab === 'template' && tab === 'main' && mainChians.length > 0"
          class="model-new-section"
          :class="{ 'model-new-section--over': newSectionOver }"
          @dragleave="onNewSectionDragLeave"
          @dragover.prevent="newSectionOver = true"
          @drop.prevent="onDropNewSection($event)"
        >
          <v-icon icon="mdi-plus" size="14" />
          把模板拖到这里，新建区块
        </div>
      </div>

      <div v-if="topTab === 'template'" class="sheet-tab-bar">
        <div v-if="tab === 'copy' && rows.length > 0" class="mb-1 text-[12px] text-medium-emphasis">
          副本是改到一半的草稿：建单不会用到它们（建单按「组别 + 模板」精确查名字）。
          改好名字、点行尾 ↑ 移入正本即可。
        </div>

        <v-tabs v-model="tab" class="sheet-tabs" density="compact" :hide-slider="true">
          <v-tab v-for="t in sheetTabs" :key="t.value" :value="t.value">
            <v-icon class="mr-1" size="14">{{ t.icon }}</v-icon>
            <span class="text-[12px]">{{ t.title }}</span>
            <span class="sheet-tab-count">{{ t.count }}</span>
          </v-tab>
        </v-tabs>
      </div>
    </v-sheet>

    <v-dialog v-model="dialog" width="auto">
      <template v-if="currentPanel == 'delete'">
        <v-card min-width="400">
          <v-card-title>
            <v-icon size="20">mdi-delete-outline</v-icon>
            <span class="text-[14px] ml-1">删除审批模板</span>
          </v-card-title>

          <v-card-text>
            <span class="text-[13px]">删除后将无法恢复，请确认是否删除？</span>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              size="small"
              text="确认"
              variant="tonal"
              @click="removeNode"
            />
          </template>
        </v-card>
      </template>

      <template v-else-if="currentPanel == 'promote'">
        <v-card min-width="420">
          <v-card-title>
            <v-icon size="18">mdi-arrow-up-bold-box-outline</v-icon>
            <span class="text-[14px] ml-1">移入正本</span>
          </v-card-title>

          <v-card-text>
            <v-text-field
              v-model="streamName"
              clearable
              hint="名字里不能再带「- 副本」；改好确认，这张就出现在正本里"
              label="正本名称"
              persistent-hint
              :rules="[streamNameRule]"
              variant="outlined"
            />
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              size="small"
              text="移入正本"
              variant="tonal"
              @click="promoteNode"
            />
          </template>
        </v-card>
      </template>

      <!-- 模板改名：表格行名称旁的按钮触发（建单按名字查模板，重名一律当场拦下） -->
      <template v-else-if="currentPanel == 'rename'">
        <v-card min-width="420">
          <v-card-title>
            <v-icon size="18">mdi-pencil</v-icon>
            <span class="text-[14px] ml-1">重命名模板</span>
          </v-card-title>

          <v-card-text>
            <v-text-field
              v-model="streamName"
              clearable
              hide-details="auto"
              label="模板名称"
              :rules="[streamNameRule]"
              variant="outlined"
              @keyup.enter="renameNode"
            />

            <div class="text-[12px] text-medium-emphasis mt-3">
              建单按「组别 + 模板」精确查名字：改名后，建单表格里选的模板名要跟着改；
              与现有模板重名会被拦下。
            </div>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :loading="renaming"
              size="small"
              text="确认"
              variant="tonal"
              @click="renameNode"
            />
          </template>
        </v-card>
      </template>

      <!-- 新建区块命名（拖拽落到虚线区触发）：填名即建区并把模板移入 -->
      <template v-else-if="currentPanel == 'sectionNew'">
        <v-card min-width="420">
          <v-card-title>
            <v-icon size="18">mdi-folder-plus-outline</v-icon>
            <span class="text-[14px] ml-1">新建区块</span>
          </v-card-title>

          <v-card-text>
            <v-text-field
              v-model="pendingNewName"
              clearable
              hide-details="auto"
              label="区块名称"
              placeholder="例如：财务类、行政类"
              variant="outlined"
            />

            <div class="text-[12px] text-medium-emphasis mt-3">将把模板「{{ currentItemName }}」移入新区块。</div>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :loading="sectionBusy"
              size="small"
              text="创建并移入"
              variant="tonal"
              @click="newSectionConfirm"
            />
          </template>
        </v-card>
      </template>

      <!-- 区块改名：组内模板的 section 一并更新 -->
      <template v-else-if="currentPanel == 'sectionRename'">
        <v-card min-width="420">
          <v-card-title>
            <v-icon size="18">mdi-pencil</v-icon>
            <span class="text-[14px] ml-1">重命名区块</span>
          </v-card-title>

          <v-card-text>
            <v-text-field
              v-model="sectionRenameNew"
              clearable
              hide-details="auto"
              label="区块名称"
              variant="outlined"
            />

            <div class="text-[12px] text-medium-emphasis mt-3">
              区块「{{ sectionRenameOld }}」里的 {{ renameGroupSize }} 张模板将一并改名。
            </div>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :loading="sectionBusy"
              size="small"
              text="确认"
              variant="tonal"
              @click="renameSectionConfirm"
            />
          </template>
        </v-card>
      </template>

      <!-- 删除区块：模板全部移回未分组（模板本身不动） -->
      <template v-else-if="currentPanel == 'sectionDelete'">
        <v-card min-width="420">
          <v-card-title>
            <v-icon size="18">mdi-delete-outline</v-icon>
            <span class="text-[14px] ml-1">删除区块</span>
          </v-card-title>

          <v-card-text>
            <span class="text-[13px]">
              区块「{{ sectionDeleteName }}」里的 {{ deleteGroupSize }} 张模板将移回「未分组」，模板本身不受影响。确认删除？
            </span>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :loading="sectionBusy"
              size="small"
              text="确认"
              variant="tonal"
              @click="deleteSectionConfirm"
            />
          </template>
        </v-card>
      </template>

      <!-- 导入 JSON：选文件 → 当场解析出名字 / 环节数 → 确认后建一张新模板 -->
      <template v-else-if="currentPanel == 'import'">
        <v-card min-width="520">
          <v-card-title>
            <v-icon size="18">mdi-file-import-outline</v-icon>
            <span class="text-[14px] ml-1">导入审批模板（JSON）</span>
          </v-card-title>

          <v-card-text>
            <v-file-input
              v-model="importFile"
              accept=".json,application/json"
              density="compact"
              hide-details="auto"
              label="选择模板 JSON 文件"
              prepend-icon=""
              prepend-inner-icon="mdi-file-upload-outline"
              variant="outlined"
              @update:model-value="readImportFile"
            />

            <!-- 解析成功才给名称 / 摘要：解析失败时下面只有一条原因，不给"看起来能提交"的输入框 -->
            <template v-if="importPayload">
              <v-text-field
                v-model="importName"
                class="mt-3"
                density="compact"
                hide-details="auto"
                label="模板名称"
                :rules="[streamNameRule]"
                variant="outlined"
              />

              <div class="mt-2 d-flex align-center flex-wrap ga-2 text-[12px] text-medium-emphasis">
                <v-chip color="primary" label size="x-small" variant="tonal">
                  {{ importPayload.status ? '启用' : '未启用' }}
                </v-chip>

                <v-chip
                  v-if="importBadgeMeta"
                  :color="importBadgeMeta.color"
                  label
                  size="x-small"
                  variant="tonal"
                >{{ importBadgeMeta.label }}</v-chip>

                <span v-if="importPayload.chain.chain.length > 0">{{ importPayload.chain.chain.length }} 个审批环节</span>
                <span v-else-if="importPayload.chain.flow?.length">环节由流程结构展开</span>
                <span v-if="importPayload.chain.flow?.length">{{ importPayload.chain.flow.length }} 个流程节点</span>
                <span v-if="!importPayload.chain.flow?.length" class="text-warning">（没有流程结构，只有链路）</span>
              </div>

              <div class="mt-2 text-[11px] text-medium-emphasis">
                导入只会新建一张模板（不会覆盖同名的），id / 创建时间这些源记录信息不会带过来。
              </div>
            </template>

            <v-alert
              v-if="importError"
              class="mt-3"
              density="compact"
              type="error"
              variant="tonal"
            >
              {{ importError }}
            </v-alert>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :disabled="!importPayload"
              :loading="importing"
              size="small"
              text="确认导入"
              variant="tonal"
              @click="importNode"
            />
          </template>
        </v-card>
      </template>

      <!-- 标志编辑：预设三选（正常审批流/弃置环节/模板流程）或自定义文本，可清除 -->
      <template v-else-if="currentPanel == 'badge'">
        <v-card width="400">
          <v-card-title>
            <v-icon size="18">mdi-tag-outline</v-icon>
            <span class="text-[14px] ml-1">设置标志 · {{ badgeTarget?.name }}</span>
          </v-card-title>

          <v-card-text>
            <!-- 预设候选：含「自定义…」，选中它才出现下面的文本框 -->
            <v-select
              v-model="badgeChoice"
              clearable
              density="compact"
              hide-details="auto"
              item-title="label"
              item-value="value"
              :items="badgeChoiceItems"
              label="标志"
              variant="outlined"
            />

            <v-text-field
              v-if="badgeChoice === CUSTOM_BADGE"
              v-model="badgeCustomText"
              class="mt-3"
              counter="30"
              density="compact"
              hide-details="auto"
              label="自定义标志"
              :rules="[badgeCustomRule]"
              variant="outlined"
            />

            <div class="mt-2 text-[11px] text-medium-emphasis">
              标志只是模板的分类标签（表格上以 chip 展示）。单据时间线的弃置段（「进入弃置流程」
              标题与背景色）按流程结构自动识别 —— 审批真正走到弃置环节的那几环就会标出来。
            </div>
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              :loading="badgeSaving"
              size="small"
              text="保存"
              variant="tonal"
              @click="saveBadge"
            />
          </template>
        </v-card>
      </template>

      <template v-else>
        <v-card min-width="400">
          <v-card-title class="d-flex align-center justify-space-between">
            <div>
              <v-icon size="18">mdi-content-copy</v-icon>
              <span class="text-[14px] ml-1">复制审批模板</span>
            </div>

            <v-switch
              v-model="status"
              color="primary"
              false-icon="mdi-close"
              hide-details
              true-icon="mdi-check"
            >
              <template #label>
                <span class="text-[12px]">{{ status ? '开启' : '关闭' }}</span>
              </template>
            </v-switch>
          </v-card-title>

          <v-card-text>
            <v-text-field
              v-model="streamName"
              clearable
              hint="审批流名称不能为空"
              label="例如：报销审批"
              persistent-hint
              :rules="[streamNameRule]"
              variant="outlined"
            />
          </v-card-text>

          <template #actions>
            <v-btn
              class="ms-auto"
              color="error"
              size="small"
              text="取消"
              @click="dialog = false"
            />

            <v-btn
              color="primary"
              size="small"
              text="确认"
              variant="tonal"
              @click="copyNode"
            />
          </template>
        </v-card>
      </template>
    </v-dialog>
    <!-- 流程图预览：只读，可缩放平移查看条件分支 -->
    <v-dialog v-model="previewOpen" width="1200">
      <v-card>
        <v-card-title class="d-flex align-center">
          <v-icon color="primary" size="18">mdi-chart-sankey-variant</v-icon>
          <span class="text-[14px] ml-1">流程预览 · {{ previewItem?.name }}</span>
          <v-spacer />

          <v-icon-btn icon="mdi-close" size="24" variant="plain" @click="previewOpen = false">
            <v-icon size="16" />
          </v-icon-btn>
        </v-card-title>

        <v-card-text>
          <FlowPreview
            v-if="previewOpen"
            :chain="previewItem?.chain?.chain"
            controls
            :flow="previewItem?.chain?.flow"
            :graph="previewItem?.chain?.graph"
            height="70vh"
          />
        </v-card-text>
      </v-card>
    </v-dialog>

  </v-container>
</template>

<script lang="ts" setup>
  import type { ApprovalModal } from '@/types/approval'
  import type { ApprovalTypeOverrideMap } from '@/utils/approvalTypes'
  // 通用清单预览复用办理侧渲染器（radio / checkbox 同一份实现，预览即所得）
  import OptionFormRenderer from '@/components/approval/OptionFormRenderer.vue'
  // 表格行（名称/状态/流程概览/操作）：正本按区块分节后有 N 张小表，行渲染统一抽到这里复用
  import TemplateModelRow from '@/components/approval/TemplateModelRow.vue'
  import FlowPreview from '@/components/FlowPreview.vue'
  // 表格空态/骨架：与 BI 数据表（workStream/setDatas）同一套三态形态
  import TableEmptyState from '@/components/TableEmptyState.vue'
  import { useAppStore } from '@/stores/app'
  // 「审批类型」页签 = 通用结论清单：绑定码字典、生效态解析与草稿/落库的字段组法，全部复用 utils 的既有实现
  import {
    DEFAULT_TYPE_TEMPLATES,
    resolveTypeTemplate,
    UNIVERSAL_CODE,
    universalConclusionsFromFields,
    universalFieldsOf,
  } from '@/utils/approvalTypes'
  import { approvalTypeWriteHint, loadApprovalTypeOverrides, saveApprovalTypeOverride } from '@/utils/approvalTypeStore'
  import { addApproval, deleteApproval, findTemplatesUsing, getApproval, updateApprovalModel } from '@/utils/collection'
  import { devLog } from '@/utils/devLog'
  import { errorMessage } from '@/utils/errorMessage'
  // 标志（badge）：预设字典与码/文案互转（编辑弹窗用），见 utils/templateBadge
  import { badgeMetaOf, badgeTextOfValue, badgeValueOfText, TEMPLATE_BADGES } from '@/utils/templateBadge'
  // 正本 / 副本的名规约（判定、去标记、生成）：只此一处，别在本页再拼字符串
  import { copyNameOf, isTemplateCopy, primeNameOf } from '@/utils/templateCopy'
  // 模板 JSON 的导出 / 导入：文件格式、解析规则、重名处理都在里面（本页只负责按钮与提示）
  import {
    downloadTemplateJson,
    parseTemplateJson,
    type TemplatePayload,
    uniqueTemplateName,
  } from '@/utils/templateJson'

  const appStore = useAppStore()
  const router = useRouter()
  const chians = ref<ApprovalModal[]>([])

  /**
   * 顶层页签：审批模板 / 审批类型。
   *
   * 为什么不拆两个页面：「审批类型」的作用域就是模板（默认全局 / 只覆盖某一张），
   * 拆开之后每次都要在两个页面之间带着 id 跳来跳去；收在同一张卡片里，
   * 切页签不会丢数据，也不用等页面重挂载。
   */
  const topTab = ref<'template' | 'type'>('template')

  /**
   * 模板取数中（挂到表格的 `:loading` 上）。
   *
   * 名字用 `loading` 而不是 `templateLoading`：本页只有这一张表，不用像 roleSetting
   * （一个页面三张表）那样按实体区分。⚠️ 用 `loading` 当名字要留意别和**行内**的
   * 提交态混用 —— 行内动作（复制 / 删除 / 移入正本）各自有自己的 flag，见下。
   */
  const loading = ref(false)
  /** 模板列表读取失败信息（非空时表格空态显示失败态 + 重试，见 getDatas） */
  const fetchError = ref('')

  /**
   * 底部页签：正本 / 副本（Excel 的 sheet 那种形态）。
   *
   * 分区口径只有一条 —— 名字里带「- 副本」就是副本（见 utils/templateCopy），
   * 所以"移入正本"就是**改个名字**，不涉及换表 / 复制数据。
   */
  const tab = ref<'main' | 'copy'>('main')
  /** 正本：名字里没有副本标记的 */
  const mainChians = computed(() => chians.value.filter(t => !isTemplateCopy(t.name)))
  /** 副本：复制出来的那一批草稿 */
  const copyChians = computed(() => chians.value.filter(t => isTemplateCopy(t.name)))
  /**
   * 当前页签要显示的数据。
   * 正本行补一个派生字段 sectionName（undefined/空格都归一成 ''，即「未分组」）——
   * 交给 v-data-table 的 group-by 用，保证旧数据（无 section 字段）和空值只归进一个组。
   */
  const rows = computed(() => {
    if (tab.value === 'copy') {
      return copyChians.value
    }
    return mainChians.value.map(t => ({ ...t, sectionName: String(t.section ?? '').trim() }))
  })
  /** 页签本身（带条数，省得两边来回切着数） */
  const sheetTabs = computed(() => [
    { value: 'main' as const, title: '正本', icon: 'mdi-file-check-outline', count: mainChians.value.length },
    { value: 'copy' as const, title: '副本', icon: 'mdi-content-copy', count: copyChians.value.length },
  ])

  function createStream () {
    router.push({
      path: '/createStream',
    })
  }
  const status = ref(false)
  const streamName = ref<string>('')
  const streamNameRule = (v: string) => !!v || '审批流名称不能为空'
  const dialog = ref(false)
  const currentId = ref('')
  const headers = [
    { title: '名称', key: 'name' },
    { title: '状态', key: 'status' },
    { title: '标志', key: 'badge' },
    { title: '流程', key: 'chain' },
    { title: '创建时间', key: 'created' },
    { title: '操作', key: 'action', align: 'start' },
  ] as const
  /** 组头行的 td colspan 用（表头与数据行都是 6 列） */
  const visibleColspan = headers.length

  /**
   * 组序固定：未分组（''）永远排最后，其余区块按中文名序。
   * group-by 的项默认 order=false，sortItems 会直接跳过它 —— 组顺序退化为「数据首次出现序」，
   * 刷新一次漂一次；所以 group-by 项显式给 order:'asc'，让它真走这条比较器。
   */
  const customKeySort = {
    sectionName: (a: string, b: string) => {
      if (!a && !b) return 0
      if (!a) return 1
      if (!b) return -1
      return a.localeCompare(b, 'zh')
    },
  }

  /* ==================== 审批类型（第二页签 = 通用结论清单，全局一份） ==================== */

  /*
   * 页签里不再有 22 码表格与「全局 / 模板」作用域体系：结论配置收敛为**一份通用清单**
   * （见 utils/approvalTypes 的 UNIVERSAL_CODE 模块注释）。数据仍存 approval_types 集合
   * 的特殊码覆盖行（只读写全局层），办理侧 / 建单快照 / 本页编辑器读同一份；
   * 22 个内置结论码降级为「绑定结论码」下拉的候选字典（universalResultItems）。
   */
  const typeLoading = ref(false)
  /** 全局层的覆盖（清单只有这一层；历史模板级覆盖仍兼容生效，只是不再提供编辑入口） */
  const globalTypeOverrides = ref<ApprovalTypeOverrideMap>({})
  /** 类型数据读过了没有：切到页签时才读，打开页面不必多发请求 */
  const typeLoaded = ref(false)

  /**
   * 读全局层的类型覆盖（现在只有通用清单这一个码有效）。
   *
   * 只读一层、一次请求：清单已收敛为全局一份，作用域体系随 22 码表格一起下线。
   * 读到的 `overrides` 同时作为草稿源（铺进 universalDraft，见 reloadUniversalDraft）
   * 与生效态判定源（universalEnabledNow）。
   */
  async function loadTypes () {
    typeLoading.value = true
    try {
      const globalRow = await loadApprovalTypeOverrides({ kind: 'global' })
      globalTypeOverrides.value = globalRow.overrides
      typeLoaded.value = true
      reloadUniversalDraft()
    } catch (error) {
      console.error('[approvalModel] 读取审批类型失败:', error)
      appStore.notify('审批类型读取失败，请稍后重试', 'error')
    } finally {
      typeLoading.value = false
    }
  }

  /* ==================== 通用结论清单（草稿与存取，全局一份） ==================== */

  /*
   * 存的就是 approval_types 集合里特殊码 UNIVERSAL_CODE 的全局覆盖行（见 utils/approvalTypes）：
   * fields 由 universalFieldsOf 组、enabled 是启用开关——办理侧、建单快照与本页编辑器读同一份。
   * 编辑模型是**以结论码为主**的分组结构（universalGroups），落库前摊平成清单。
   */

  /** 草稿类型（universalControlItems 的 value 之一；radio 缺省） */
  type UniversalControl = 'radio' | 'checkbox' | 'select' | 'chips'

  /** 一个文案行（草稿）：文案 + 可选的输入框配置（选中这条时办理人要补填的信息） */
  interface UniversalItemDraft {
    label: string
    input: { label: string, required: boolean } | null
  }

  /** 一个结论码分组（草稿）：一个码 + 它名下的全部展示文案 */
  interface UniversalGroupDraft {
    code: string
    items: UniversalItemDraft[]
  }

  /** 草稿：分组清单 + 展示方式 + 启用开关（进页签时从全局覆盖铺，见 reloadUniversalDraft） */
  const universalDraft = ref<{ groups: UniversalGroupDraft[], control: UniversalControl, enabled: boolean }>({
    groups: [],
    control: 'radio',
    enabled: false,
  })
  /** 有改动才允许保存（避免"什么都没改也写一层覆盖"） */
  const universalDirty = ref(false)
  /** 全局层是否已存过通用清单覆盖（「恢复默认」按钮的存在意义） */
  const universalOverridden = ref(false)
  const universalSaving = ref(false)
  const universalResetting = ref(false)

  /** 草稿分组（模板直接用） */
  const universalGroups = computed(() => universalDraft.value.groups)

  /** 页签计数徽标：全部码下的文案总数 */
  const universalDraftList = computed(() => universalDraft.value.groups.reduce((n, g) => n + g.items.length, 0))

  /**
   * 通用清单当前是否「启用且成形状」（头部状态文案用）。
   *
   * 口径与 utils 的 universalEnabledOf 一致：启用 + 至少一条可用结论。
   * 清单只有全局一层，直接对全局层解析即可。
   */
  const universalEnabledNow = computed(() => {
    const row = resolveTypeTemplate(UNIVERSAL_CODE, [globalTypeOverrides.value])
    if (!row || row.enabled === false) return false
    const list = universalConclusionsFromFields(row.fields)
    return !!list && list.length > 0
  })

  /** 草稿的启用开关（直接读写草稿对象） */
  const universalRowEnabled = computed({
    get: () => universalDraft.value.enabled,
    set: (v: boolean) => {
      universalDraft.value.enabled = v
    },
  })

  /**
   * 展示方式候选（radio 默认）。加候选时**两处同步**：
   * utils/approvalTypes 的 UNIVERSAL_CONTROLS（读取侧认的形状）+ universalFieldsOf 签名。
   */
  const universalControlItems = [
    { value: 'radio', title: '单选按钮（radio）' },
    { value: 'select', title: '下拉（select）' },
    { value: 'chips', title: '按钮组（chips）' },
    { value: 'checkbox', title: '多选（checkbox）' },
  ] as const

  const universalControl = computed({
    get: () => universalDraft.value.control,
    set: (v: 'radio' | 'checkbox' | 'select' | 'chips') => {
      universalDraft.value.control = v
    },
  })

  /** 每种展示方式的一句话说明：办理人会看到什么、流程怎么走 */
  const universalControlHint = computed(() => ({
    radio: '一次只能选一个结论，流程按它的结论码走',
    select: '选项收进下拉框，条目多时办理页不摊开',
    chips: '色彩化按钮点击即选，一眼扫完所有结论',
    checkbox: '勾选收集信息：勾了哪些记进结论明细，流程走向按第一个勾选项的结论码走',
  }[universalDraft.value.control] ?? '一次只能选一个结论，流程按它的结论码走'))

  /** 绑定码候选 = 22 个内置结论码（清单只是换文案与摆法，选路仍认现有码） */
  const universalResultItems = computed(() => DEFAULT_TYPE_TEMPLATES.map(t => ({ value: t.code, label: `${t.name}（${t.code}）` })))

  /**
   * 把全局层的覆盖铺进草稿（loadTypes 后 / 操作条「重置」按钮共用）。
   *
   * 全局层存过 → 编辑那份（摊平的清单按码归组，保持原顺序）；没存过 → 空清单、单选、未启用。
   */
  function reloadUniversalDraft () {
    const row = globalTypeOverrides.value[UNIVERSAL_CODE]
    const parsed = row ? universalConclusionsFromFields(row.fields) : null
    /*
     * 展示方式原样铺回：只认候选里的四种，没配 / 存了老格式 / 存了别的东西 → 回 radio。
     * （先前只有 radio/checkbox 两种时是二元判定，加新形态后必须查表，否则 select/chips
     * 存进去再读回来会被折成 radio，用户看到"我明明配的下拉怎么变单选了"。）
     */
    const rawControl = String(row?.fields?.[0]?.control ?? 'radio')
    const control: UniversalControl = (universalControlItems.some(i => i.value === rawControl)
      ? rawControl
      : 'radio') as UniversalControl
    /* 摊平 → 分组：同一个码的文案归进同一组（首次出现的位置定组顺序，输入框配置原样带回） */
    const groups: UniversalGroupDraft[] = []
    for (const c of parsed ?? []) {
      let g = groups.find(x => x.code === c.result)
      if (!g) {
        g = { code: c.result, items: [] }
        groups.push(g)
      }
      g.items.push({ label: c.label, input: c.input ? { ...c.input } : null })
    }
    universalDraft.value = {
      groups,
      control,
      enabled: row ? row.enabled !== false : false,
    }
    universalOverridden.value = row !== undefined
    universalDirty.value = false
    resetUniversalPreview()
  }

  function markUniversalDirty () {
    universalDirty.value = true
  }

  /** 加一个结论码分组（默认绑第一个内置码，文案空着等用户填） */
  function addUniversalGroup () {
    universalDraft.value.groups.push({ code: DEFAULT_TYPE_TEMPLATES[0]?.code ?? '', items: [] })
    markUniversalDirty()
  }

  /** 删一个结论码分组（连同它名下的全部文案） */
  function removeUniversalGroup (index: number) {
    universalDraft.value.groups.splice(index, 1)
    markUniversalDirty()
  }

  /** 在某个码下加一条文案 */
  function addUniversalItem (gi: number) {
    universalDraft.value.groups[gi]?.items.push({ label: '', input: null })
    markUniversalDirty()
  }

  /** 删某个码下的一条文案 */
  function removeUniversal (gi: number, index: number) {
    universalDraft.value.groups[gi]?.items.splice(index, 1)
    markUniversalDirty()
  }

  /** 某个码下文案的上移 / 下移（delta = -1 | 1，越界不动） */
  function moveUniversal (gi: number, index: number, delta: number) {
    const items = universalDraft.value.groups[gi]?.items
    if (!items) return
    const to = index + delta
    if (to < 0 || to >= items.length) return
    const [item] = items.splice(index, 1)
    items.splice(to, 0, item!)
    markUniversalDirty()
  }

  /** 开/关某条文案的输入框：开着就给个默认配置（必填「补充说明」），关掉即整个配置丢弃 */
  function toggleUniversalInput (gi: number, index: number) {
    const item = universalDraft.value.groups[gi]?.items[index]
    if (!item) return
    item.input = item.input ? null : { label: '补充说明', required: true }
    markUniversalDirty()
  }

  /** 分组草稿 → 摊平清单（落库 / 预览共用；文案空的条目直接滤掉，读取侧还会再兜一道） */
  function universalFlatOfDraft () {
    return universalDraft.value.groups.flatMap(g =>
      g.items
        .filter(it => it.label.trim() !== '')
        .map(it => ({
          label: it.label.trim(),
          result: g.code,
          ...(it.input ? { input: { label: it.input.label, required: it.input.required } } : {}),
        })))
  }

  /** 草稿 → 落库形状（fields 由 universalFieldsOf 组） */
  function universalOverrideOfDraft () {
    return {
      fields: universalFieldsOf(universalFlatOfDraft(), universalDraft.value.control),
      note: '',
      enabled: universalDraft.value.enabled,
    }
  }

  /** 预览：把草稿组回 TypeField[] 直接喂渲染器（与办理侧同一份渲染实现） */
  const universalPreviewFields = computed(() => universalFieldsOf(universalFlatOfDraft(), universalDraft.value.control))
  const universalPreviewValues = ref<Record<string, unknown>>({})

  function resetUniversalPreview () {
    universalPreviewValues.value = {}
  }

  /** 保存通用清单：空清单也允许存（enabled 随开关）——办理侧对不成形状的行一律按未启用处理 */
  async function saveUniversal () {
    universalSaving.value = true
    try {
      await saveApprovalTypeOverride({ kind: 'global' }, UNIVERSAL_CODE, universalOverrideOfDraft())
      await loadTypes()
      appStore.notify(universalDraft.value.enabled
        ? '通用结论清单已保存（启用后，办理选项摆清单条目）'
        : '通用结论清单已保存（未启用，办理选项照旧）', 'success')
    } catch (error) {
      console.error('[approvalModel] 保存通用结论清单失败:', error)
      appStore.notify(approvalTypeWriteHint(error), 'error')
    } finally {
      universalSaving.value = false
    }
  }

  /** 通用清单的「恢复默认」：删掉全局层的特殊码行（回到未启用，办理选项照旧） */
  async function resetUniversal () {
    universalResetting.value = true
    try {
      await saveApprovalTypeOverride({ kind: 'global' }, UNIVERSAL_CODE, null)
      await loadTypes()
      appStore.notify('通用结论清单已恢复默认（未启用）', 'success')
    } catch (error) {
      console.error('[approvalModel] 恢复通用清单失败:', error)
      appStore.notify(approvalTypeWriteHint(error), 'error')
    } finally {
      universalResetting.value = false
    }
  }

  watch(topTab, value => {
    if (value !== 'type') {
      return
    }
    // 第一次进类型页签才读；之后来回切不重复请求
    if (!typeLoaded.value) {
      void loadTypes()
    }
  })

  // ===== 流程预览 =====
  const previewOpen = ref(false)
  const previewItem = ref<ApprovalModal | null>(null)
  const currentPanel = ref('delete')
  function openPreview (item: ApprovalModal) {
    previewItem.value = item
    previewOpen.value = true
  }

  function goEdit (id: string) {
    router.push({
      path: '/createStream',
      query: {
        id,
      },
    })
  }

  async function copyNode () {
    // 校验不能复用 streamNameRule：它返回 true | string，
    // 非空时是 true、为空时是提示字符串（两者都 truthy），取反后恒为 false
    if (!streamName.value.trim()) {
      appStore.notify('审批流名称不能为空', 'error')
      return
    }
    const currentNode = chians.value.find(item => item.id === currentId.value)
    if (!currentNode?.chain) {
      appStore.notify('未找到源模板，请刷新后重试', 'error')
      return
    }
    try {
      // 只取模板三要素 + 标志，不整条拷贝：避免把 id / created 等源记录元数据带进新记录
      await addApproval(streamName.value.trim(), Number(status.value), {
        chain: currentNode.chain.chain,
        flow: currentNode.chain.flow,
        graph: currentNode.chain.graph,
      }, currentNode.badge)
      appStore.notify('复制成功，已放进「副本」页签', 'success')
      dialog.value = false
      // 原页面不动：留在当前页签（正本列表刷新后视觉不变），不自动跳到「副本」；
      // 新副本在哪由提示文案说明，需要时再点页签过去看
      await getDatas()
    } catch (error) {
      console.error('[approvalModel] 复制模板失败:', error)
      appStore.notify('复制失败，请稍后重试', 'error')
    }
  }

  async function getDatas () {
    loading.value = true
    try {
      const res = await getApproval()
      chians.value = res
      fetchError.value = ''
      devLog(res)
    } catch (error) {
      // 失败态交给表格空态展示（带重试按钮）；原先无 catch，报错会直接 unhandled
      fetchError.value = errorMessage(error)
      appStore.notify('模板列表读取失败，请稍后重试', 'error')
    } finally {
      loading.value = false
    }
  }
  /**
   * 打开"删除确认"前，先查**有没有别的模板引用了它**（见 utils/templateRef 的 collectTemplateRefs）。
   *
   * 为什么拦在这里而不是"删完再说"：模板之间是按 id 引用的，删掉被引用的那张，
   * 引用它的模板会在**下一次建单时**才失败 —— 那时问题已经从"改配置"变成"单据建不出来"，
   * 而且报错的地方离原因很远（建单页只会说"引用的模板已不存在"）。
   * 所以删除前直接拦下，并点名"谁在引用"。
   */
  async function removeParten (id: string) {
    const users = await findTemplatesUsing(id)
    if (users.length > 0) {
      const names = users.slice(0, 3).map(u => `「${u.name || '未命名模板'}」`).join('、')
      appStore.notify(
        `不能删除：${names}${users.length > 3 ? ` 等 ${users.length} 个模板` : ''}引用了这张模板，请先在那些模板里去掉引用`,
        'error',
      )
      return
    }
    dialog.value = true
    currentId.value = id
    currentPanel.value = 'delete'
  }
  async function copyParten (id: string) {
    const source = chians.value.find(item => item.id === id)
    // 每次打开都重置弹窗字段，否则会残留上一次的名称 / 开关状态。
    // 名字走 copyNameOf：对副本再复制不会叠成「- 副本 - 副本」（见 utils/templateCopy）
    streamName.value = copyNameOf(source?.name)
    status.value = source?.status === 1
    currentId.value = id
    currentPanel.value = 'copy'
    dialog.value = true
  }

  /**
   * 打开「移入正本」：名称预填**去掉副本后缀**的正本名，用户还能再改（需求就是"改名 + 转移"）。
   */
  function promoteParten (item: ApprovalModal) {
    streamName.value = primeNameOf(item.name)
    status.value = item.status === 1
    currentId.value = item.id
    currentPanel.value = 'promote'
    dialog.value = true
  }

  /**
   * 移入正本 = **改掉名字里的「- 副本」标记**（不是换表、也不是复制数据）。
   *
   * 两道拦截，都是"不说清楚就会被当成点了没反应"的情况：
   *   ① 名称里还带标记 → 移过去照样是副本，当场点明；
   *   ② 与正本重名 → 建单是按 `<组别>模板` **按名字**取模板的（见 pages/workStream 的
   *      taskTemplateNameOf），重名之后"这一行取到哪张"就不确定了，所以直接拦下。
   */
  async function promoteNode () {
    const name = streamName.value.trim()
    if (!name) {
      appStore.notify('名称不能为空', 'error')
      return
    }
    if (isTemplateCopy(name)) {
      appStore.notify('名称里还带着「- 副本」，去掉后才能移入正本', 'error')
      return
    }
    if (chians.value.some(t => t.id !== currentId.value && String(t.name ?? '').trim() === name)) {
      appStore.notify(`正本里已经有叫「${name}」的模板了，请换个名字`, 'error')
      return
    }
    const res = await updateApprovalModel(currentId.value, { name })
    if (!res) {
      appStore.notify('移入失败，请稍后重试', 'error')
      return
    }
    appStore.notify(`「${name}」已移入正本`, 'success')
    dialog.value = false
    await getDatas()
  }

  /** 改名提交中（按钮 loading，防连点重复提交） */
  const renaming = ref(false)

  /**
   * 打开「重命名」：表格行名称旁的铅笔按钮触发，预填当前名。
   *
   * 每次打开都重置弹窗字段（同 copyParten 的习惯），否则会残留上一次的输入。
   * 正本 / 副本都走这里：副本若保留「- 副本」标记就仍落在副本页签（规约见 utils/templateCopy）。
   */
  function openRename (item: ApprovalModal) {
    streamName.value = String(item.name ?? '')
    currentId.value = item.id
    currentPanel.value = 'rename'
    dialog.value = true
  }

  /**
   * 重命名模板 = updateApprovalModel({ name })，与「移入正本」同一条落库路。
   *
   * 拦截口径（模板名会被按名字精确引用）：
   *   ① 不能为空；
   *   ② 正本改名不允许改出「- 副本」标记 —— 会整张掉进副本页签（副本随用户便，不拦）；
   *   ③ 与其它模板重名 → 建单按 `<组别>模板` 按名字取（见 promoteNode 注释），直接拦下。
   */
  async function renameNode () {
    const name = streamName.value.trim()
    if (!name) {
      appStore.notify('名称不能为空', 'error')
      return
    }
    const node = chians.value.find(t => t.id === currentId.value)
    if (node && !isTemplateCopy(node.name) && isTemplateCopy(name)) {
      appStore.notify('正本名称里不能带「- 副本」标记，会掉进副本页签', 'error')
      return
    }
    if (chians.value.some(t => t.id !== currentId.value && String(t.name ?? '').trim() === name)) {
      appStore.notify(`已经有叫「${name}」的模板了，请换个名字`, 'error')
      return
    }
    if (node && String(node.name ?? '').trim() === name) {
      dialog.value = false
      return
    }
    renaming.value = true
    try {
      const res = await updateApprovalModel(currentId.value, { name })
      if (!res) {
        appStore.notify('改名失败，请稍后重试', 'error')
        return
      }
      appStore.notify(`已重命名为「${name}」`, 'success')
      dialog.value = false
      await getDatas()
    } finally {
      renaming.value = false
    }
  }
  async function removeNode () {
    const { code, message } = await deleteApproval(currentId.value)
    if (code === 0) {
      await getDatas()
    }
    // 失败时也要走 error 样式：原先无论成败都用 success 绿色对勾，会误导操作者
    appStore.notify(message, code === 0 ? 'success' : 'error')
    dialog.value = false
  }

  /* ==================== 标志（badge）：表格 chip 的编辑弹窗 ==================== */

  /*
   * 「自定义」在下拉里的哨兵值：预设候选的 value 是存储码（normal/discard/ref），
   * 自定义没有码 —— 用这个哨兵区分"选了自定义"，提交时以文本框内容为准。
   * 见 utils/templateBadge（存储口径：预设存码、自定义存原文）。
   */
  const CUSTOM_BADGE = '__custom__'

  /** 正在编辑标志的那张模板（null = 弹窗没开） */
  const badgeTarget = ref<ApprovalModal | null>(null)
  /** 下拉选中项：预设的存储码 / CUSTOM_BADGE（自定义）/ null（未选，保存即清除） */
  const badgeChoice = ref<string | null>(null)
  /** 自定义文本（仅 badgeChoice === CUSTOM_BADGE 时显示与生效） */
  const badgeCustomText = ref('')
  /** 保存中（按钮 loading，防连点） */
  const badgeSaving = ref(false)

  /** 下拉候选：预设三条 + 「自定义…」哨兵（顺序即展示顺序） */
  const badgeChoiceItems = [
    ...Object.entries(TEMPLATE_BADGES).map(([value, m]) => ({ value, label: m.label })),
    { value: CUSTOM_BADGE, label: '自定义…' },
  ]

  /** 自定义文本校验：非空且不超过字段上限（pb_migrations 里 badge text max 30） */
  const badgeCustomRule = (v: string) => (!!v && v.trim().length > 0) || '自定义标志不能为空'

  /**
   * 打开「设置标志」：表格行的标志 chip 触发。
   * 回显口径：预设按存储码反查 label；自定义原文 → 哨兵 + 文本框；未设置 → 全空（保存即清除）。
   */
  function openBadge (item: ApprovalModal) {
    badgeTarget.value = item
    const raw = String(item.badge ?? '').trim()
    if (!raw) {
      badgeChoice.value = null
      badgeCustomText.value = ''
    } else if (TEMPLATE_BADGES[raw]) {
      badgeChoice.value = raw
      badgeCustomText.value = ''
    } else {
      badgeChoice.value = CUSTOM_BADGE
      badgeCustomText.value = raw
    }
    currentPanel.value = 'badge'
    dialog.value = true
  }

  /**
   * 保存标志 = updateApprovalModel({ badge })（Partial 传什么存什么，画布保存链路不碰它）。
   * 落库值：预设存码（渲染侧可读），自定义存原文，未选 / 清空 = 清除标志（空串）。
   */
  async function saveBadge () {
    const target = badgeTarget.value
    if (!target) {
      dialog.value = false
      return
    }
    if (badgeChoice.value === CUSTOM_BADGE && !badgeCustomText.value.trim()) {
      appStore.notify('自定义标志不能为空', 'error')
      return
    }
    const badge = badgeChoice.value === CUSTOM_BADGE
      ? badgeValueOfText(badgeCustomText.value)
      : badgeValueOfText(badgeChoice.value)
    badgeSaving.value = true
    try {
      const res = await updateApprovalModel(target.id, { badge })
      if (!res) {
        appStore.notify('保存失败，请稍后重试', 'error')
        return
      }
      appStore.notify(badge ? `标志已设为「${badgeTextOfValue(badge)}」` : '标志已清除', 'success')
      dialog.value = false
      await getDatas()
    } finally {
      badgeSaving.value = false
    }
  }

  /* ==================== 区块集合（正本按区块分组：v-data-table 原生 group + 拖拽） ==================== */

  /** 「未分组」是空 section 的展示名，是保留字 —— 不允许真的建叫这个名字的区块 */
  const LOOSE_LABEL = '未分组'

  /** 现有区块名（新建 / 改名查重用；区块随模板而生，组内最后一个移走区块自然消失） */
  const sectionNames = computed(() => [
    ...new Set(mainChians.value.map(t => String(t.section ?? '').trim()).filter(Boolean)),
  ])

  /** 某区块（'' = 未分组）下的模板 */
  function itemsOfSection (name: string) {
    return mainChians.value.filter(t => String(t.section ?? '').trim() === name)
  }

  /* ---- 拖拽移动：拖到区块组头 = 移入该区块（组头即落点，折叠与否都能落） ---- */

  /** 拖拽悬停中的区块名（组头高亮用） */
  const dropTarget = ref<string | null>(null)

  /**
   * dragleave 只在真正离开组头整行时才清除高亮 —— 移到行内子元素上也会触发
   * dragleave（此时 relatedTarget 还在行内），不能见 leave 就清。
   */
  function onGroupDragLeave (section: string, e: DragEvent) {
    const to = e.relatedTarget as Node | null
    const el = e.currentTarget as HTMLElement
    if ((!to || !el.contains(to)) && dropTarget.value === section) {
      dropTarget.value = null
    }
  }

  /** 落到区块组头：同一区块直接忽略，否则更新这条模板的 section */
  async function onDropToGroup (section: string, e: DragEvent) {
    dropTarget.value = null
    const id = e.dataTransfer?.getData('application/x-approval-template') ?? ''
    if (!id) return
    const t = mainChians.value.find(x => x.id === id)
    if (!t || String(t.section ?? '').trim() === section) return
    const res = await updateApprovalModel(id, { section })
    if (!res) {
      appStore.notify('移动失败，请稍后重试', 'error')
      return
    }
    appStore.notify(section ? `「${t.name}」已移入区块「${section}」` : `「${t.name}」已移出区块`, 'success')
    await getDatas()
  }

  /* ---- 拖到表格下方虚线区 = 新建区块并移入（区块随模板而生，不设空区块） ---- */

  /** 虚线落点的悬停态 */
  const newSectionOver = ref(false)

  /** 落点后的命名弹窗：把哪张模板移进新区块 */
  const currentItemName = ref('')
  const pendingNewId = ref('')
  const pendingNewName = ref('')
  const sectionBusy = ref(false)

  /** dragleave 真正离开虚线区才取消悬停高亮（同组头逻辑） */
  function onNewSectionDragLeave (e: DragEvent) {
    const to = e.relatedTarget as Node | null
    const el = e.currentTarget as HTMLElement
    if (!to || !el.contains(to)) {
      newSectionOver.value = false
    }
  }

  function onDropNewSection (e: DragEvent) {
    newSectionOver.value = false
    const id = e.dataTransfer?.getData('application/x-approval-template') ?? ''
    if (!id) return
    const t = mainChians.value.find(x => x.id === id)
    if (!t) return
    pendingNewId.value = id
    currentItemName.value = t.name
    pendingNewName.value = ''
    currentPanel.value = 'sectionNew'
    dialog.value = true
  }

  async function newSectionConfirm () {
    const name = pendingNewName.value.trim()
    if (!name) {
      appStore.notify('请填写区块名称', 'error')
      return
    }
    if (name === LOOSE_LABEL) {
      appStore.notify(`区块名不能叫「${LOOSE_LABEL}」`, 'error')
      return
    }
    if (sectionNames.value.includes(name)) {
      appStore.notify(`已经有叫「${name}」的区块了 —— 想移进去，直接把模板拖到它的组头上`, 'error')
      return
    }
    sectionBusy.value = true
    try {
      const res = await updateApprovalModel(pendingNewId.value, { section: name })
      if (!res) {
        appStore.notify('移动失败，请稍后重试', 'error')
        return
      }
      appStore.notify(`「${currentItemName.value}」已移入新区块「${name}」`, 'success')
      dialog.value = false
      await getDatas()
    } finally {
      sectionBusy.value = false
    }
  }

  /* ---- 区块改名 / 删除区块（都是对组内模板的批量 section 更新） ---- */

  const sectionRenameOld = ref('')
  const sectionRenameNew = ref('')
  const renameGroupSize = ref(0)
  const sectionDeleteName = ref('')
  const deleteGroupSize = ref(0)

  function openRenameSection (name: string) {
    sectionRenameOld.value = name
    sectionRenameNew.value = name
    renameGroupSize.value = itemsOfSection(name).length
    currentPanel.value = 'sectionRename'
    dialog.value = true
  }

  async function renameSectionConfirm () {
    const next = sectionRenameNew.value.trim()
    if (!next) {
      appStore.notify('区块名称不能为空', 'error')
      return
    }
    if (next === sectionRenameOld.value) {
      dialog.value = false
      return
    }
    if (next === LOOSE_LABEL) {
      appStore.notify(`区块名不能叫「${LOOSE_LABEL}」`, 'error')
      return
    }
    if (sectionNames.value.includes(next)) {
      appStore.notify(`已经有叫「${next}」的区块了（改名成同名区块等于合并，这里暂不支持）`, 'error')
      return
    }
    const group = itemsOfSection(sectionRenameOld.value)
    if (group.length === 0) {
      appStore.notify('区块不存在，请刷新后重试', 'error')
      return
    }
    sectionBusy.value = true
    try {
      const results = await Promise.all(group.map(t => updateApprovalModel(t.id, { section: next })))
      if (results.some(r => !r)) {
        appStore.notify('部分模板改名失败，请刷新后重试', 'error')
        await getDatas()
        return
      }
      appStore.notify(`区块已改名为「${next}」`, 'success')
      dialog.value = false
      await getDatas()
    } finally {
      sectionBusy.value = false
    }
  }

  function openDeleteSection (name: string) {
    sectionDeleteName.value = name
    deleteGroupSize.value = itemsOfSection(name).length
    currentPanel.value = 'sectionDelete'
    dialog.value = true
  }

  /** 删区块 = 组内模板的 section 置空（移回未分组），模板本身不受影响 */
  async function deleteSectionConfirm () {
    const group = itemsOfSection(sectionDeleteName.value)
    if (group.length === 0) {
      appStore.notify('区块不存在，请刷新后重试', 'error')
      return
    }
    sectionBusy.value = true
    try {
      const results = await Promise.all(group.map(t => updateApprovalModel(t.id, { section: '' })))
      if (results.some(r => !r)) {
        appStore.notify('部分模板移出失败，请刷新后重试', 'error')
        await getDatas()
        return
      }
      appStore.notify(`区块「${sectionDeleteName.value}」已删除，组内模板移回未分组`, 'success')
      dialog.value = false
      await getDatas()
    } finally {
      sectionBusy.value = false
    }
  }

  /* ==================== JSON 导出 / 导入 ==================== */

  /**
   * 导入弹窗里选中的文件 / 解析结果（null = 还没选或解析失败）。
   * 类型带上数组：v-file-input 没开 `multiple` 时 Vuetify 仍可能给数组（版本差异），两边都认。
   */
  const importFile = ref<File | File[] | null>(null)
  const importPayload = ref<TemplatePayload | null>(null)
  /** 导入文件里带的标志（展示用；preset 查表、自定义原文，见 utils/templateBadge） */
  const importBadgeMeta = computed(() => badgeMetaOf(importPayload.value?.badge))
  /** 导入后的模板名：预填文件里的名字，撞名时自动接「（导入）」（见 uniqueTemplateName） */
  const importName = ref('')
  const importError = ref('')
  const importing = ref(false)

  /** 导出这一行为 JSON 文件（文件名 = 模板名，非法字符会被替换，见 templateFileName） */
  function exportOne (item: ApprovalModal) {
    try {
      const json = downloadTemplateJson(item)
      const flow = json.chain.flow?.length ?? 0
      appStore.notify(`「${json.name}」已导出（${json.chain.chain.length} 个环节${flow ? ` / ${flow} 个流程节点` : ''}）`, 'success')
    } catch (error) {
      console.error('[approvalModel] 导出模板失败:', error)
      appStore.notify('导出失败，请稍后重试', 'error')
    }
  }

  /** 打开导入弹窗：每次都清空上一次选的文件与解析结果，别让人误提交上次那份 */
  function openImport () {
    importFile.value = null
    importPayload.value = null
    importName.value = ''
    importError.value = ''
    currentPanel.value = 'import'
    dialog.value = true
  }

  /**
   * 选了文件就**当场解析**：能立刻告诉用户"这个文件能不能用、里面有几环"，
   * 而不是等到点「确认导入」才失败。解析失败只显示原因，确认按钮保持禁用。
   */
  async function readImportFile (value: File | File[] | null) {
    const file = Array.isArray(value) ? value[0] : value
    importPayload.value = null
    importName.value = ''
    importError.value = ''
    if (!file) {
      return
    }
    try {
      const payload = parseTemplateJson(await file.text())
      importPayload.value = payload
      // 撞名就自动加后缀：模板是**按名字**查的，重名会让"取到哪一张"变得不确定
      importName.value = uniqueTemplateName(payload.name, chians.value.map(t => t.name))
    } catch (error) {
      importError.value = error instanceof Error ? error.message : '文件解析失败'
    }
  }

  /**
   * 确认导入 = 建一张**新模板**（不覆盖同名的那张）。
   *
   * 落库走 addApproval（与「复制」同一条路）：它内部已 catch，失败时**返回 error 对象**
   * 而不是抛出 —— 所以这里必须按返回值判成败，不能只靠 try/catch。
   */
  async function importNode () {
    const payload = importPayload.value
    if (!payload) {
      appStore.notify('请先选择一个模板 JSON 文件', 'error')
      return
    }
    const name = importName.value.trim()
    if (!name) {
      appStore.notify('模板名称不能为空', 'error')
      return
    }
    importing.value = true
    try {
      const res = await addApproval(name, payload.status, { ...payload.chain }, payload.badge)
      if (res instanceof Error) {
        appStore.notify('导入失败，请稍后重试', 'error')
        return
      }
      appStore.notify(`已导入「${name}」，可在表格里继续编辑`, 'success')
      dialog.value = false
      // 名字里带「- 副本」的会落在副本页签（与复制同一套规约），否则在正本
      tab.value = isTemplateCopy(name) ? 'copy' : 'main'
      await getDatas()
    } catch (error) {
      console.error('[approvalModel] 导入模板失败:', error)
      appStore.notify('导入失败，请稍后重试', 'error')
    } finally {
      importing.value = false
    }
  }

  onMounted(() => {
    getDatas()
  })
</script>

<style scoped>
.model-table :deep(td),
.model-table :deep(th) {
  height: 56px;
}

/*
 * 分组下的模板行整体左缩进 10px（tr 上 margin 在表格布局无效，
 * 落在首列 padding：默认 16px + 10 = 26px）；组头行有自己的 padding: 0 !important，不受影响。
 */
.model-table :deep(tr.row-draggable td:first-child) {
  padding-left: 40px;
}

/*
 * 顶层页签（审批模板 / 审批类型）：**包裹式按钮**（按设计稿的形态）。
 *
 *   · 整组不套外壳：底就是卡片本身，只在两个页签之间留 6px 间距；
 *   · 选中的那个自己是一块**淡蓝圆角按钮**（主色 10% 填充 + 主色文字与图标）；
 *   · 未选中是透明底、常规灰字，hover 才浮出一点点底色。
 *
 * 与底部 正本/副本（Excel 表格式页签）刻意区分开：
 * 上面这组切的是"整块视图"，不是同一张表里的两页数据。
 *
 * `width: fit-content` 必须写：v-tabs 默认 flex 拉伸，不收紧的话这组按钮会被拉满整行。
 */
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

/* 图标跟着文字走：未选中灰、选中蓝，不用逐个传 color */
.top-tabs :deep(.v-tab .v-icon) {
  color: inherit;
}

.top-tabs :deep(.v-tab:hover) {
  background: rgba(var(--v-theme-on-surface), 0.05);
}

/* 选中的那一个：淡蓝圆角块（也压住 hover，免得鼠标划过时被冲淡） */
.top-tabs :deep(.v-tab--selected),
.top-tabs :deep(.v-tab--selected:hover) {
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  background: rgba(var(--v-theme-primary), 0.1);
}

/* 暗色档：同一个 10% 主色在深底上太淡，提到 22% 才有"被选中"的分量 */
.v-theme--dark .top-tabs :deep(.v-tab--selected),
.v-theme--dark .top-tabs :deep(.v-tab--selected:hover) {
  background: rgba(var(--v-theme-primary), 0.22);
}

/* 不用 Vuetify 的下划线滑块：选中态由上面那块填充表达 */
.top-tabs :deep(.v-tabs-slider) {
  display: none;
}

/* 选中项里的条数徽标跟着主色走（未选中仍是主题灰） */
.top-tabs :deep(.v-tab--selected) .sheet-tab-count {
  background: rgba(var(--v-theme-primary), 0.14);
}

/*
 * 整页纵向 flex：卡片撑满窗口高度，表格区占掉其中的可伸缩部分，
 * 剩下的位置留给底部页签 —— 页签因此**始终贴在窗口最下方**，
 * 表格数据再多也只是表格自己滚，不会把页签顶出屏幕。
 *
 * `min-height: 0` 两处都不能省：flex 子项默认 min-height:auto（按内容撑），
 * 少了它里面的滚动区会连整个页面一起顶高、`overflow-y` 就不生效了。
 */
.model-sheet {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.model-sheet-scroll {
  /* 纵向 flex：表格 flex:1 占满后落点自然贴底；overflow-y 只作兜底（见下方 .model-table 注释） */
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

/*
 * 两张表的独立滚动：表格占满滚动区剩余高度（flex:1）并允许收缩（min-height:0），
 * 收缩后由它内部的 .v-table__wrapper（overflow:auto，Vuetify 自带）滚动，
 * 表头 fixed-header 吸顶——滚动条属于表格，落点与底部页签不参与滚动。
 * `.model-sheet-scroll` 的 overflow-y:auto 退为兜底（正常时表格恒填满，不会触发）。
 */
.model-sheet-scroll > .model-table {
  flex: 1 1 auto;
  min-height: 0;
}

/* 底部固定条：表格与页签之间那道横线也由它拉开（不再靠 v-tabs 的外边距） */
.sheet-tab-bar {
  flex: 0 0 auto;
  margin-top: 10px;
  /*
   * 兜底：整页高度是按「窗口 − 顶部系统栏」算的，万一有几像素零头让页面能滚，
   * 这一条仍然贴住视口下沿，不会被推出去（有背景才盖得住从下面滚上来的行）。
   */
  position: sticky;
  bottom: 0;
  z-index: 1;
  background: rgb(var(--v-theme-surface));
}

/*
 * 底部页签（正本 / 副本）—— 照 Excel 的 sheet 分页来：
 * 页签挂在数据**下面**、上圆角贴着一条横线，选中的那张底色提亮 + 一道主色下沿，
 * 看上去就是"这一叠数据属于这张标签"。取色全走主题变量，深浅两种模式都跟着走。
 */
.sheet-tabs {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding-top: 6px;
}

.sheet-tabs :deep(.v-slide-group__content) {
  gap: 4px;
  align-items: flex-end;
}

.sheet-tabs :deep(.v-tab) {
  min-width: 0;
  height: 32px;
  padding: 0 14px;
  /* border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity)); */
  border-bottom: none;
  border-radius: 8px 8px 0 0;
  /* background: rgba(var(--v-theme-surface-variant), 0.35); */
  color: rgba(var(--v-theme-on-surface), 0.7);
  font-weight: 500;
  text-transform: none;
}

.sheet-tabs :deep(.v-tab--selected) {
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  box-shadow: inset 0 -2px 0 0 rgb(var(--v-theme-primary));
}

/* 不用 Vuetify 的下划线滑块：选中态由上面那条下沿表达 */
.sheet-tabs :deep(.v-tabs-slider) {
  display: none;
}

/** 页签上的条数徽标 */
.sheet-tab-count {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-surface), 0.08);
  font-size: 11px;
  line-height: 16px;
}

/*
 * 区块组头（v-data-table 原生分组行的自定义渲染，2026-11-12）：
 * 本体是「点开/收起」，hover 浮现改名/删除；拖拽悬停时整行高亮成虚线落点。
 */
.model-group {
  cursor: pointer;
  user-select: none;
}

.model-group td {
  padding: 0 !important;

  border-bottom: none !important;
}

.model-group__inner {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 10px;
}

.model-group__name {
  font-weight: 600;
  font-size: 13px;
}

.model-group .v-icon-btn {
  opacity: 0;
  transition: opacity 0.15s;
}

.model-group:hover .v-icon-btn {
  opacity: 1;
}

.model-group--drop td {
  background: rgba(var(--v-theme-primary), 0.14);
  outline: 2px dashed rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

/* 新区块的拖拽落点：表格自己滚（见 .model-table），落点常驻在表格正下方、
 * 恒等于滚动区底部，不参与滚动也无需 sticky。hover 中高亮成主色。
 * DOM 位置必须保持在两张表之后（上方 v-else 配对约束）。 */
.model-new-section {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  /* 锁死不被 flex 压缩：表格 flex:1 按内容高参与分配，shrink 默认会把 44px 压成细条 */
  flex-shrink: 0;
  height: 44px;
  margin: 4px 0 12px;
  border: 1.5px dashed rgba(var(--v-theme-on-surface), 0.25);
  border-radius: 8px;
  color: rgba(var(--v-theme-on-surface), 0.5);
  font-size: 12px;
  transition: all 0.15s;
}

.model-new-section--over {
  border-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.08);
}

/* ==================== 通用结论清单弹窗 ==================== */

/* ==================== 「审批类型」页签 = 通用结论清单（内嵌编辑器） ==================== */

/* 内嵌面板：与模板表格同一滚动容器，留白稍收紧 */
.universal-panel {
  padding: 4px 2px;
}

.universal-panel--loading {
  padding: 24px 0;
}

/* 区块小标题（展示方式 / 结论清单 / 预览）：12px 加粗 */
.universal-title {
  font-size: 12px;
  font-weight: 600;
}

/*
 * 结论码分组卡片：一个码一张卡（淡底 + 圆角），码下文案行留进卡里，
 * 组与组之间一眼可分。
 */
.universal-group {
  padding: 8px 10px;
  margin-bottom: 8px;
  background: rgba(var(--v-theme-on-surface), 0.03);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 8px;
}

/* 组头的结论码下拉：定宽（码候选文案短，190px 放得下最长项） */
.universal-code-select {
  max-width: 220px;
}

/*
 * 结论行：一行 = 文案输入 + 绑定码下拉 + 上移 + 下移 + 删除。
 * 文案与绑定码 1:1.4 分宽（码候选文案更长），动作按钮按内容收紧。
 */
.universal-row {
  display: grid;
  grid-template-columns: 1fr 1.4fr auto auto 32px;
  gap: 6px;
  align-items: center;
  margin-bottom: 4px;
}

/* 展示方式下拉 */
.universal-control-select {
  max-width: 260px;
}

/* 空清单占位 */
.universal-empty {
  padding: 18px 12px;
  border: 1px dashed rgba(var(--v-theme-on-surface), 0.25);
  border-radius: 8px;
  color: rgba(var(--v-theme-on-surface), 0.5);
  font-size: 12px;
  text-align: center;
}

/* 预览盒：淡一层底色与编辑区隔开 */
.universal-preview {
  background: rgba(var(--v-theme-on-surface), 0.04);
}
</style>
