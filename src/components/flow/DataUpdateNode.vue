<template>
  <div class="node-card dataupdate-node" :class="{ selected: props.selected }">
    <Handle :position="Position.Top" type="target" />

    <div class="node-head">
      <span class="head-icon">
        <v-icon color="#7c3aed" size="13">mdi-database-edit-outline</v-icon>
      </span>

      <span class="node-title-static">{{ props.title || '数据修改' }}</span>

      <button class="icon-btn del-btn" title="删除节点" @click.stop="emit('remove')">
        <v-icon size="13">mdi-trash-can-outline</v-icon>
      </button>
    </div>

    <div class="node-body">
      <!-- 启用开关：关掉 = 流程照走、不写库（临时下线不用删节点） -->
      <label class="du-enabled nodrag">
        <input v-model="spec.enabled" type="checkbox">
        <span>执行写库</span>
        <span class="du-enabled-hint">{{ spec.enabled ? '到达即写入' : '已停用，只走流程' }}</span>
      </label>

      <!--
        需要确认（需求口径 2026-12-15）：开 = 办理提交时弹确认框（checkbox 默认勾选），
        勾选才写库、不勾选绕过并留痕；关 = 到达即写（原行为）。
      -->
      <label class="du-enabled nodrag">
        <input v-model="spec.requireConfirm" type="checkbox">
        <span>需要确认</span>
        <span class="du-enabled-hint">{{ spec.requireConfirm ? '提交时勾选才写入' : '无需确认，到达即写' }}</span>
      </label>

      <!--
        自定义确认框正文（需求 2026-12-15）：勾了「需要确认」才出现；留空 = 默认文案
        （「本次提交将进入「xx」环节…」）。只换正文一段，字段清单预览始终保留。
      -->
      <input
        v-if="spec.requireConfirm"
        v-model="spec.confirmText"
        class="du-confirm-text nodrag"
        placeholder="确认框文案（留空用默认）"
      >

      <!--
        字段清单：卡片上只读展示，点击开悬浮窗编辑（与 ProbeNode 的条件同一套交互 ——
        卡片只有 268px，逐行编辑字段名/值时看不见全貌）。
      -->
      <button
        class="du-fields nodrag"
        :class="{ 'is-empty': spec.fields.length === 0 }"
        :title="FIELDS_HINT"
        type="button"
        @click.stop="openEditor"
      >
        <template v-if="spec.fields.length > 0">
          <span v-for="(f, i) in spec.fields" :key="i" class="du-field-line">
            {{ f.field }} {{ f.append ? '+=' : '=' }} {{ f.value || '（空）' }}
          </span>
        </template>

        <template v-else>
          点击配置要修改的字段
        </template>
      </button>

      <div class="du-hint">
        推进到这一环时写入关联的数据行；值里可用 <code>{:列名}</code> 取单据上的值。
        驳回后重新走到这里会**再写一次**（按新结论重写）。
      </div>
    </div>

    <!--
      编辑字段的悬浮窗。@keydown.stop：挡掉往 window 冒泡的按键 ——
      编辑器在那个层级监听 Delete 删节点，不然在悬浮窗里打字会把选中的节点删掉。
    -->
    <v-dialog v-model="editing" max-width="620">
      <v-card @keydown.stop>
        <v-card-title class="text-[15px]">配置要修改的字段</v-card-title>

        <v-card-text>
          <p class="text-[12px] text-medium-emphasis mb-2" style="white-space: pre-line">{{ FIELDS_HINT }}</p>

          <div v-for="(row, i) in draft" :key="i" class="du-edit-row">
            <v-text-field
              v-model="row.field"
              density="compact"
              hide-details
              list="du-field-options"
              placeholder="字段（与数据页列名一致）"
              variant="outlined"
            />

            <v-text-field
              v-model="row.value"
              class="du-edit-value"
              density="compact"
              hide-details
              placeholder="新值，支持 {:列名}"
              variant="outlined"
            />

            <!--
              追加（需求口径 2026-12-15）：勾选 = 不覆盖现值，服务端读现值、
              逗号拆分去重后与新值按序拼回 —— 目前仅支持表外列「淘汰团队」。
            -->
            <label class="du-append nodrag" title="勾选后不覆盖现值，而是把新值追加到现值后面（目前仅「淘汰团队」列支持追加）">
              <input v-model="row.append" type="checkbox">
              <span>追加</span>
            </label>

            <v-btn
              density="compact"
              icon="mdi-close"
              variant="text"
              @click="draft.splice(i, 1)"
            />
          </div>

          <v-btn
            class="mt-1"
            density="compact"
            prepend-icon="mdi-plus"
            variant="text"
            @click="draft.push({ field: '', value: '' })"
          >添加字段</v-btn>
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="editing = false">取消</v-btn>
          <v-btn color="#0052D9" variant="flat" @click="confirmFields">确认</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 字段候选：BI 字段映射表的全部中文列名 + 特批表外列（淘汰团队） -->
    <datalist id="du-field-options">
      <option v-for="f in BI_ROW_FIELDS" :key="f.field" :value="f.key" />
      <option v-for="k in EXTRA_FIELD_KEYS" :key="k" :value="k" />
    </datalist>

    <Handle :position="Position.Bottom" type="source" />
  </div>
</template>

<script lang="ts" setup>
  import type { DataUpdateSpec } from '@/types/approval'
  import { Handle, Position } from '@vue-flow/core'
  import { BI_ROW_FIELDS } from '@/utils/biRowFields'
  // 特批表外列（「淘汰团队」等）：字段候选里也列出来，追加语义见服务端 biRowUpdate
  import { DATA_UPDATE_EXTRA_FIELDS } from '@/utils/eliminateTeams'

  const props = defineProps<{
    /** 环节名（时间线上显示） */
    title?: string
    /** 直接改这个对象（父级持有同一引用）：与 ProbeNode 的 probe 同一套写法 */
    dataUpdate: DataUpdateSpec
    /** 该节点所有出边（数据修改不分流，保存期要求恰好一条） */
    branches: { id: string, label: string, toEnd?: boolean }[]
    selected?: boolean
  }>()

  const emit = defineEmits<{
    /** 删除此节点 */
    remove: []
  }>()

  /** 经 computed 拿这个对象再改它的字段（父子同一引用），见 ProbeNode 的说明 */
  const spec = computed(() => props.dataUpdate)

  /** 悬浮窗里的草稿：确认前不落到节点上（取消 = 什么都不改） */
  const editing = ref(false)
  const draft = ref<{ field: string, value: string, append?: boolean }[]>([])

  /** 特批表外列的中文列名（datalist 候选，与 BI 映射表列并列） */
  const EXTRA_FIELD_KEYS = Object.keys(DATA_UPDATE_EXTRA_FIELDS)

  function openEditor () {
    draft.value = spec.value.fields.map(f => ({
      field: f.field,
      value: f.value,
      append: f.append === true,
    }))
    editing.value = true
  }

  function confirmFields () {
    // 空行直接丢掉：字段名没填的行没有意义，留着只会让保存期校验报一条没必要的错
    spec.value.fields = draft.value
      .map(f => {
        const field = f.field.trim()
        const value = f.value.trim()
        // append 只在勾选时落库，普通行保持 { field, value } 形状不变
        return f.append === true ? { field, value, append: true as const } : { field, value }
      })
      .filter(f => f.field !== '')
    editing.value = false
  }

  const FIELDS_HINT = [
    '要写入数据行的字段：字段名必须与数据页的列名一致（不在映射表里的列保存时会被拦下）。',
    '新值支持 {:列名} 占位 —— 取当前审批单上的值，例如：评估结论 = {:评估结论}。',
    '勾选「追加」时不覆盖现值，而是把新值追加到现值后面（逗号分隔、自动去重）—— 目前仅「淘汰团队」列支持，例如：淘汰团队 += {:团队}。',
    '驳回后重新走到这一环会按新结论再写一次。',
  ].join('\n')
</script>

<style scoped>
.dataupdate-node {
  width: 268px;
  background: var(--flow-surface);
  border: 1px solid var(--flow-border);
  border-radius: 10px;
  box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
  overflow: hidden;
}

.dataupdate-node.selected {
  border-color: #7c3aed;
  box-shadow: 0 0 0 2px rgb(124 58 237 / 18%);
}

.node-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--flow-border);
  background: var(--flow-surface-2, var(--flow-surface));
}

.head-icon {
  display: flex;
  flex: none;
}

.node-title-static {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--flow-text);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--flow-text-muted);
  cursor: pointer;
}

.icon-btn:hover {
  color: var(--flow-red-text, #dc2626);
  background: var(--flow-red-soft, rgb(220 38 38 / 10%));
}

.node-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px 8px;
}

.du-enabled {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--flow-text-sub);
  cursor: pointer;
  user-select: none;
}

.du-enabled input {
  accent-color: #7c3aed;
}

.du-enabled-hint {
  font-size: 9px;
  color: var(--flow-text-muted);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/*
 * 自定义确认正文输入框：勾「需要确认」才出现（与 du-fields 同一套输入观感）。
 */
.du-confirm-text {
  width: 100%;
  padding: 3px 6px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--flow-input-text);
  border: 1px solid var(--flow-input-border);
  border-radius: 5px;
  background: var(--flow-input-bg);
}

.du-confirm-text::placeholder {
  color: var(--flow-text-muted);
}

.du-confirm-text:focus {
  outline: none;
  border-color: rgb(var(--v-theme-primary));
}

/*
 * 字段清单：只读展示 + 点击进悬浮窗编辑（与 ProbeNode 的条件同一套交互）。
 * overflow-wrap: anywhere 不能省 —— 值里会有很长的连续片段。
 */
.du-fields {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 2px 6px;
  font-size: 9px;
  line-height: 1.5;
  color: var(--flow-input-text);
  text-align: left;
  border: 1px dashed var(--flow-input-border);
  border-radius: 5px;
  background: var(--flow-input-bg);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  cursor: pointer;
}

.du-fields:hover {
  border-style: solid;
  border-color: rgb(var(--v-theme-primary));
}

.du-fields.is-empty {
  color: var(--flow-text-muted);
}

.du-field-line {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
}

.du-hint {
  font-size: 9.5px;
  line-height: 1.45;
  color: var(--flow-text-muted);
}

.du-hint code {
  font-size: 9px;
  color: var(--flow-text-sub);
}

.du-edit-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}

.du-edit-row :deep(.v-field) {
  font-size: 12px;
}

.du-append {
  flex: none;
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--flow-text-sub);
  cursor: pointer;
  user-select: none;
}

.du-append input {
  accent-color: #7c3aed;
}

.du-edit-value {
  flex: 1.2;
}
</style>
