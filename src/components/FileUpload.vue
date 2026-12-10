<template>
  <div class="d-flex align-center ga-2">
    <!-- 上传链路未实现前禁掉选择入口，避免用户以为文件已经提交 -->
    <input
      ref="fileInput"
      class="d-none"
      disabled
      type="file"
      @change="onFileSelected"
    >

    <v-btn
      class="text-none pa-0"
      color="primary"
      disabled
      prepend-icon="mdi-link-variant"
      size="small"
      variant="text"
    >
      上传附件
    </v-btn>

    <span class="text-caption text-grey text-[13px]">附件上传暂未开放</span>

    <span v-if="fileName" class="text-caption text-grey text-truncate text-[13px]">
      本地选中（未上传）：{{ fileName }}
      <v-btn
        class="ml-2"
        icon
        size="20px"
        variant="text"
        @click="fileName = ''"
      >
        <v-icon class="text-grey" size="15px">mdi-close</v-icon>
      </v-btn>
    </span>
  </div>
</template>

<script lang="ts" setup>
  const fileInput = ref<HTMLInputElement>()
  const fileName = ref('')

  // function calculateTime(time){
  //     const now=new Date()
  //     const diff=now.getTime()-time.getTime()
  //     return diff
  // }

  function onFileSelected (event: Event) {
    const input = event.target as HTMLInputElement
    fileName.value = input.files?.[0]?.name ?? ''
    // 入口已 disabled，这里只保留本地选中态，不会写进表单或上传后端
    // TODO: 上传附件
  }

  onMounted(() => {})
</script>

<style scoped>
</style>
