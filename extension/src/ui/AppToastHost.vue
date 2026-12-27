<script setup lang="ts">
/**
 * Toast 宿主：popover=manual 进 Top Layer，避免祖先 stacking / 裁切压过浮层。
 * 有队列时 showPopover；空队列 hidePopover；读屏由单条 Toast 承担（Host 不重复）。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import AppToast from '@/ui/AppToast.vue'
import { useAppToast } from '@/ui/use-app-toast'

defineOptions({ name: 'AppToastHost' })

const props = withDefaults(
  defineProps<{
    /** 相对视口顶部的 CSS 长度；默认 var(--space-md)。Side Panel 可抬到顶栏下方。 */
    topOffset?: string
  }>(),
  {
    topOffset: 'var(--space-md)'
  }
)

const { toasts } = useAppToast()
const hostEl = ref<HTMLElement | null>(null)

function syncPopoverOpen(open: boolean): void {
  const el = hostEl.value
  if (!el || typeof el.showPopover !== 'function' || typeof el.hidePopover !== 'function') {
    return
  }
  const isOpen = el.matches(':popover-open')
  if (open && !isOpen) {
    try {
      el.showPopover()
    } catch {
      // 同帧重复 show 等 UA 边界：忽略
    }
    return
  }
  if (!open && isOpen) {
    try {
      el.hidePopover()
    } catch {
      // 已关：忽略
    }
  }
}

watch(
  () => toasts.value.length,
  async length => {
    await nextTick()
    syncPopoverOpen(length > 0)
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  syncPopoverOpen(false)
})
</script>

<template>
  <Teleport to="body">
    <div ref="hostEl" class="app-toast-host" popover="manual" :style="{ top: props.topOffset }">
      <AppToast
        v-for="item in toasts"
        :id="item.id"
        :key="item.id"
        :tone="item.tone"
        :message="item.message"
        v-bind="item.action ? { action: item.action } : {}"
      />
    </div>
  </Teleport>
</template>

<style scoped>
/*
 * popover=manual：未打开隐藏是 UA 语义——禁止基座写 display。
 * 仅 :popover-open 设 flex；重置 UA 居中/边框后 fixed 贴顶。
 * Top Layer：免写 z-index（UA 顶层；勿再叠 --z-toast）。
 */
.app-toast-host {
  position: fixed;

  /* inset 须在 right/left 之前，否则简写覆盖长写 */
  inset: unset;
  right: 0;
  left: 0;
  flex-direction: column;
  align-items: center;
  gap: var(--space-xs);
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  pointer-events: none;
  overflow: visible;
}

.app-toast-host:popover-open {
  display: flex;
}
</style>
