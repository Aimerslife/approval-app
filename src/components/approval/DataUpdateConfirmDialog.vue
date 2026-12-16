<template>
  <!--
    「数据修改」写库确认框（需求口径 2026-12-15）：流程推进若会到达配了「需要确认」的
    数据修改环节，办理提交时在这里二次确认 —— checkbox **默认勾选**，勾选 = 写库；
    不勾选 = 绕过写库（时间线留痕）；「取消」= 中止本次提交（主链不动、表单保持打开）。
    由 useNodeSubmit 的 onDataUpdateConfirm 回调拉起（各办理入口页面各挂一个实例）。
  -->
  <v-dialog v-model="show" max-width="480" persistent>
    <v-card>
      <v-card-title class="text-[15px]">确认写入数据</v-card-title>

      <v-card-text>
        <p class="text-[13px] text-medium-emphasis mb-2">{{ bodyText }}</p>

        <div class="du-confirm-fields">
          <div v-for="(f, i) in fields" :key="i" class="du-confirm-field">
            {{ f.field }} {{ f.append ? '+=' : '=' }} {{ f.value || '（空）' }}
          </div>
        </div>

        <v-checkbox
          v-model="checked"
          class="mt-3"
          density="compact"
          hide-details
          label="确认写入（不勾选则本次绕过写库，时间线留痕）"
        />
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="finish(null)">取消</v-btn>
        <v-btn color="#0052D9" variant="flat" @click="finish(checked)">确认提交</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import { computed, ref } from 'vue'

  const show = ref(false)
  const name = ref('')
  /** 卡片自定义的确认正文（spec.confirmText）；空 = 用默认文案 */
  const text = ref('')
  /** append = true 的行显示为「+=」—— 语义是追加而非覆盖（见 DataUpdateNode 的说明） */
  const fields = ref<{ field: string, value: string, append?: boolean }[]>([])
  /** 默认勾选：不主动取消就按写库走（需求口径：默认勾选） */
  const checked = ref(true)

  /**
   * 正文一段：自定义文案（confirmText）优先；默认文案保留环节名。
   * 字段清单始终展示在正文下方 —— 写库内容预览不随自定义文案被吞掉。
   */
  const bodyText = computed(() => text.value.trim()
    || `本次提交将进入「${name.value}」环节，把以下字段写入关联数据行：`)

  let resolver: ((answer: boolean | null) => void) | null = null

  /**
   * 弹确认框并等用户表态：
   * resolve(true) = 勾选确认 → 正常写库；resolve(false) = 不勾选 → 绕过写库只留痕；
   * resolve(null) = 取消 → 中止本次提交。
   */
  function ask (info: { name: string, fields: { field: string, value: string, append?: boolean }[], text?: string }): Promise<boolean | null> {
    name.value = info.name
    fields.value = info.fields
    text.value = info.text ?? ''
    checked.value = true
    show.value = true
    return new Promise(resolve => {
      resolver = resolve
    })
  }

  function finish (answer: boolean | null) {
    show.value = false
    resolver?.(answer)
    resolver = null
  }

  defineExpose({ ask })
</script>

<style scoped>
.du-confirm-fields {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px dashed rgb(var(--v-theme-outline));
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.du-confirm-field {
  overflow-wrap: anywhere;
}
</style>
