<script lang="ts" setup>
  /**
   * 表格里的图片缩略图 + hover 右侧浮出大图。
   *
   * - 缩略图固定 size 见方（默认 48，与表格里原 v-img 一致），hover 后在**原图右侧**
   *   弹出 previewSize 见方的大图；贴近视口右缘放不下时自动翻到左侧。
   * - 大图 Teleport 到 body 用 fixed 定位：两种表格（fixed-header 的 v-data-table、
   *   goods-table）都是 overflow 裁剪容器，普通 absolute 浮层会被切掉、还会被
   *   横向滚走，所以必须挂在 body 层用视口坐标定位。
   * - 浮层 pointer-events:none：鼠标一离开缩略图就收起，也不会挡住表格里的点击。
   * - 弹出/收起带 scale + opacity 的轻微「弹出」动效（cubic-bezier 末段过冲，带回弹）。
   * - 无值时显示 "—"，与各表格原来的空态一致。
   */
  const props = withDefaults(
    defineProps<{
      /** 图片地址；空值显示占位符 */
      src?: string | null
      /** 缩略图边长（px） */
      size?: number
      /** hover 大图边长（px） */
      previewSize?: number
      alt?: string
    }>(),
    { src: null, size: 48, previewSize: 260, alt: '' },
  )

  const thumb = ref<HTMLElement | null>(null)
  /** 浮层显隐（enter 延迟后置 true，leave 立即收起） */
  const active = ref(false)
  /** 浮层的 fixed 坐标（视口坐标，show() 里按缩略图 rect 算） */
  const pos = ref({ top: 0, left: 0 })
  /** 右侧放不下 → 翻到左侧（transform-origin 跟着换边，弹出方向始终朝向空侧） */
  const flip = ref(false)

  let showTimer: ReturnType<typeof setTimeout> | undefined

  /** 稍作延迟再弹出：快速扫过一整列缩略图时不至于一路闪屏 */
  function enter () {
    if (!props.src) return
    clearTimeout(showTimer)
    showTimer = setTimeout(show, 120)
  }

  function show () {
    const el = thumb.value
    if (!el) return
    const r = el.getBoundingClientRect()
    const gap = 8
    const w = props.previewSize
    flip.value = r.right + gap + w > window.innerWidth
    pos.value = {
      // 垂直居中跟随缩略图，越出视口上下边缘就往回收
      top: Math.max(8, Math.min(r.top + r.height / 2 - w / 2, window.innerHeight - w - 8)),
      left: flip.value ? r.left - gap - w : r.right + gap,
    }
    active.value = true
  }

  function leave () {
    clearTimeout(showTimer)
    active.value = false
  }

  /** 表格横向/纵向滚动、页面滚动时 fixed 坐标就失效了，直接收起最稳 */
  function hideOnScroll () {
    leave()
  }

  onMounted(() => window.addEventListener('scroll', hideOnScroll, true))
  onBeforeUnmount(() => {
    clearTimeout(showTimer)
    window.removeEventListener('scroll', hideOnScroll, true)
  })

  const popStyle = computed(() => ({
    top: `${pos.value.top}px`,
    left: `${pos.value.left}px`,
    width: `${props.previewSize}px`,
    height: `${props.previewSize}px`,
  }))
</script>

<template>
  <span
    ref="thumb"
    class="hover-img"
    :style="{ width: `${size}px`, height: `${size}px` }"
    @mouseenter="enter"
    @mouseleave="leave"
  >
    <img v-if="src" :alt="alt" class="hover-img__thumb" :src="src">
    <span v-else class="hover-img__empty">—</span>

    <Teleport to="body">
      <Transition name="hover-img-pop">
        <div
          v-if="active && src"
          class="hover-img__pop"
          :class="{ 'hover-img__pop--flip': flip }"
          :style="popStyle"
        >
          <img :alt="alt" :src="src">
        </div>
      </Transition>
    </Teleport>
  </span>
</template>

<style lang="scss" scoped>
.hover-img {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  cursor: zoom-in;
}

.hover-img__thumb {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 4px;
}

.hover-img__empty {
  color: rgba(var(--v-theme-on-surface), 0.38);
}

/* —— 浮层 —— */
/*
 * z-index：压过表格内部元素（fixed 表头 / hover 行），但低于 Vuetify 弹窗（~2000）——
 * 点开「点击放大」之类的 overlay 时浮层自然被盖住，不会抢在最上面。
 */
.hover-img__pop {
  position: fixed;
  z-index: 1500;
  overflow: hidden;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
  box-shadow:
    0 6px 24px rgba(0, 0, 0, 0.18),
    0 0 0 1px rgba(var(--v-border-color), 0.12);
  pointer-events: none;
  transform-origin: left center;

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.hover-img__pop--flip {
  transform-origin: right center;
}

/* 轻微弹出：从 88% 缩放 + 透明进入，末段轻微过冲带一点回弹 */
.hover-img-pop-enter-active {
  transition:
    opacity 0.16s ease,
    transform 0.22s cubic-bezier(0.34, 1.4, 0.44, 1);
}

.hover-img-pop-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}

.hover-img-pop-enter-from,
.hover-img-pop-leave-to {
  opacity: 0;
  transform: scale(0.88);
}
</style>
