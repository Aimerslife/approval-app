<template>
  <div class="ig-page quick-nav-page">
    <v-container class="fill-height d-flex flex-column justify-center" max-width="1040">
      <div class="w-100">
        <!-- 顶部品牌区：限宽居中，避免 logo 随容器被拉满整行 -->
        <v-img
          alt="logo"
          class="mx-auto mb-3"
          height="96"
          max-width="240"
          src="@/assets/logo.png"
        />

        <div class="mb-10 text-center">
          <div class="ig-eyebrow">审批中心</div>
          <div class="ig-title">快速导航</div>
        </div>

        <v-row v-for="(item,index) in links" :key="index">
          <v-col v-for="link in item" :key="link.href" cols="12" sm="6">
            <v-card class="nav-card" rounded="lg" :to="link.href" variant="flat">
              <template #title>
                <span class="text-[19px] font-bold">{{ link.title }}</span>
              </template>

              <template #prepend>
                <v-avatar
                  class="nav-avatar ml-2 mr-1"
                  color="primary"
                  :icon="link.icon"
                  size="44"
                  variant="tonal"
                />
              </template>

              <template #subtitle>
                <span class="underline decoration-dashed">{{ link.subtitle }}</span>
              </template>

              <v-card-actions class="justify-end px-4 pb-3 pt-0">
                <v-icon class="nav-arrow" color="primary" icon="mdi-arrow-right" size="18" />
              </v-card-actions>
            </v-card>
          </v-col>
        </v-row>
      </div>
    </v-container>
  </div>
</template>

<script setup lang="ts">
  const links = [
    [
      {
        href: '/mine',
        icon: 'mdi-text-box-outline',
        subtitle: 'Explore my task.',
        title: '我的任务',
      },
      {
        href: '/setDatas',
        icon: 'mdi-star-circle-outline',
        subtitle: 'Explore available data.',
        title: '数据',
      },
    ], [
      {
        href: '/analyze',
        icon: 'mdi-widgets-outline',
        subtitle: 'Discover data analysis.',
        title: '看板',
      },
      {
        href: '/logic',
        icon: 'mdi-account-group-outline',
        subtitle: 'Find the logic of the approval process.',
        title: '说明文档',
      },
    ],
  ]
</script>

<style lang="scss" scoped>
/* ig：页面网格背景由 .ig-page 承担；卡片视觉走 ig 令牌 */
.quick-nav-page {
  min-height: 100%;

  .nav-card {
    height: 100%;
    border: 1px solid var(--ig-line);
    transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
  }

  .nav-card:hover {
    transform: translateY(-3px);
    border-color: var(--ig-primary);
    box-shadow: var(--ig-shadow);
  }

  .nav-arrow,
  .nav-avatar {
    transition: transform 0.18s ease;
  }

  /* 箭头右移 + 头像微放大：不用改布局，纯粹是"可进入"的提示 */
  .nav-card:hover .nav-arrow {
    transform: translateX(4px);
  }

  .nav-card:hover .nav-avatar {
    transform: scale(1.05);
  }
}

/* 用户关掉动效偏好时不做位移（无障碍；也让截图/打印时稳定） */
@media (prefers-reduced-motion: reduce) {

  .quick-nav .nav-card,
  .quick-nav .nav-arrow,
  .quick-nav .nav-avatar {
    transition: none;
  }

  .quick-nav .nav-card:hover,
  .quick-nav .nav-card:hover .nav-arrow,
  .quick-nav .nav-card:hover .nav-avatar {
    transform: none;
  }
}
</style>
