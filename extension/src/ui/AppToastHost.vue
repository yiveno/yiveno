<script setup lang="ts">
/**
 * Tips 宿主：popover=manual 进 Top Layer，避免祖先 stacking / 裁切压过浮层。
 * 有队列时 showPopover；空队列 hidePopover；读屏由单条 Toast 承担（Host 不重复）。
 * 同时最多一条；入场滑入+淡入 / 退场淡出；RM 与动画总开关关 → 直达。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import AppToast from '@/ui/AppToast.vue'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import {
  APP_TOAST_ENTER_MS,
  APP_TOAST_EXIT_MS,
  APP_TOAST_SLIDE_PX,
  useAppToast
} from '@/ui/use-app-toast'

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
const motionEnabled = computed(() => interfaceAnimationEnabled())
const current = computed(() => toasts.value[0] ?? null)
/** 与 scoped CSS --app-toast-* 字面量同步；契约锁常量名 */
void [APP_TOAST_ENTER_MS, APP_TOAST_EXIT_MS, APP_TOAST_SLIDE_PX]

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
    <div
      ref="hostEl"
      class="app-toast-host"
      :class="{ 'app-toast-host--instant': !motionEnabled }"
      popover="manual"
      :style="{ top: props.topOffset }"
    >
      <Transition name="app-toast">
        <AppToast
          v-if="current"
          :id="current.id"
          :key="current.id"
          :tone="current.tone"
          :message="current.message"
          :dismissible="current.dismissible"
          v-bind="current.action ? { action: current.action } : {}"
        />
      </Transition>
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
  /* 时长/位移与 APP_TOAST_* 常量同步（禁 v-bind：stylelint） */
  --app-toast-enter-ms: 180ms;
  --app-toast-exit-ms: 120ms;
  --app-toast-slide-px: -8px;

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

.app-toast-enter-active {
  animation: app-toast-enter var(--app-toast-enter-ms) var(--motion-easing-emphasized);
}

.app-toast-leave-active {
  animation: app-toast-leave var(--app-toast-exit-ms) var(--motion-easing-standard);
}

@keyframes app-toast-enter {
  from {
    opacity: 0;
    transform: translateY(var(--app-toast-slide-px));
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes app-toast-leave {
  from {
    opacity: 1;
  }

  to {
    opacity: 0;
  }
}

.app-toast-host--instant .app-toast-enter-active,
.app-toast-host--instant .app-toast-leave-active {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .app-toast-enter-active,
  .app-toast-leave-active {
    animation: none;
  }
}
</style>
