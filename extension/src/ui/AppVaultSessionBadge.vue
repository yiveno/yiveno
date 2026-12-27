<script setup lang="ts">
/**
 * 金库入口会话 +N 角标：数字上滚出、新数下滚入（translateY）；
 * panel 时长 + standard；连加可中断重定向；RM 直切；出现时 pop（short + emphasized）。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'

defineOptions({ name: 'AppVaultSessionBadge' })

const props = defineProps<{
  /** 会话新增条数；≤0 不渲染（由父 v-if 或本组件内部隐藏） */
  count: number
}>()

const MOTION_PANEL_MS = 200

const visible = ref(false)
const fromValue = ref(0)
const toValue = ref(0)
const trackOffset = ref(0)
const popActive = ref(false)

let flightAnim: Animation | null = null
let popTimer: ReturnType<typeof setTimeout> | null = null
/** 上次已落定（或中断时当作起点）的展示值 */
let settledValue = 0

const trackRef = ref<HTMLElement | null>(null)

function clearPopTimer(): void {
  if (popTimer !== null) {
    clearTimeout(popTimer)
    popTimer = null
  }
}

function triggerPop(): void {
  clearPopTimer()
  popActive.value = false
  void nextTick(() => {
    popActive.value = true
    popTimer = setTimeout(() => {
      popActive.value = false
      popTimer = null
    }, MOTION_PANEL_MS)
  })
}

/**
 * 取消在飞滚动。commitTarget=true：中断重定向时把目标当成新起点。
 */
function cancelFlight(commitTarget = false): void {
  if (!flightAnim) {
    return
  }
  if (commitTarget) {
    settledValue = toValue.value
  }
  flightAnim.cancel()
  flightAnim = null
}

function snapTo(value: number): void {
  cancelFlight(false)
  settledValue = value
  fromValue.value = value
  toValue.value = value
  trackOffset.value = 0
}

function readStandardEasing(): string {
  if (typeof getComputedStyle !== 'function') {
    return 'cubic-bezier(0.2, 0, 0, 1)'
  }
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--motion-easing-standard')
    .trim()
  return raw || 'cubic-bezier(0.2, 0, 0, 1)'
}

async function scrollTo(next: number): Promise<void> {
  // 连加中断：从上一段目标起滚向最新值
  cancelFlight(true)
  const from = settledValue
  if (from === next) {
    snapTo(next)
    return
  }

  fromValue.value = from
  toValue.value = next
  trackOffset.value = 0
  await nextTick()

  const track = trackRef.value
  if (!track || typeof track.animate !== 'function') {
    snapTo(next)
    return
  }

  // 两行等高：0 → -50% 使旧数上滚出、新数入位
  const anim = track.animate([{ transform: 'translateY(0%)' }, { transform: 'translateY(-50%)' }], {
    duration: MOTION_PANEL_MS,
    easing: readStandardEasing(),
    fill: 'forwards'
  })
  flightAnim = anim
  try {
    await anim.finished
  } catch {
    // 中断 cancel：settled 已在 cancelFlight(true) 提交，由后续 scrollTo 接力
    return
  }
  if (flightAnim !== anim) {
    return
  }
  flightAnim = null
  settledValue = next
  fromValue.value = next
  toValue.value = next
  trackOffset.value = 0
  anim.cancel()
}

watch(
  () => props.count,
  (next, prev) => {
    const n = Math.max(0, Math.trunc(next))
    if (n <= 0) {
      cancelFlight(false)
      clearPopTimer()
      visible.value = false
      settledValue = 0
      fromValue.value = 0
      toValue.value = 0
      popActive.value = false
      return
    }

    const wasHidden = !visible.value
    visible.value = true

    if (wasHidden) {
      snapTo(n)
      triggerPop()
      return
    }

    if (prefersReducedMotion()) {
      snapTo(n)
      if (prev !== undefined && n > Math.trunc(prev)) {
        triggerPop()
      }
      return
    }

    // 连加：中断当前滚动，以已落定值为起点重定向到最新
    void scrollTo(n)
    if (prev !== undefined && n > Math.trunc(prev)) {
      triggerPop()
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  cancelFlight(false)
  clearPopTimer()
})
</script>

<template>
  <span
    v-if="visible"
    class="app-vault-session-badge"
    :class="{ 'app-vault-session-badge--pop': popActive }"
    data-testid="vault-session-badge"
    aria-hidden="true"
  >
    <span class="app-vault-session-badge__prefix">+</span>
    <span class="app-vault-session-badge__viewport">
      <span
        ref="trackRef"
        class="app-vault-session-badge__track"
        :style="{ transform: `translateY(${trackOffset}%)` }"
      >
        <span class="app-vault-session-badge__digit">{{ fromValue }}</span>
        <span class="app-vault-session-badge__digit">{{ toValue }}</span>
      </span>
    </span>
  </span>
</template>

<style scoped>
.app-vault-session-badge {
  position: absolute;
  right: 0;

  /* 略抬离 icon 底边，避免角标沉在书脊下方 */
  bottom: var(--space-2xs);
  z-index: var(--z-sticky);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--space-sm) + var(--space-3xs));
  height: calc(var(--space-sm) + var(--space-3xs));
  padding: 0 var(--space-3xs);
  border-radius: var(--radius-full);
  background: var(--accent);
  color: var(--on-accent);
  font-size: var(--text-caption);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  pointer-events: none;
  transform-origin: 100% 100%;
}

.app-vault-session-badge--pop {
  animation: app-vault-session-badge-pop var(--motion-duration-short)
    var(--motion-easing-emphasized);
}

.app-vault-session-badge__prefix {
  flex: none;
}

.app-vault-session-badge__viewport {
  display: block;
  overflow: hidden;
  height: 1em;
  line-height: 1;
}

.app-vault-session-badge__track {
  display: flex;
  flex-direction: column;
  will-change: transform;
}

.app-vault-session-badge__digit {
  display: block;
  height: 1em;
  line-height: 1;
}

@keyframes app-vault-session-badge-pop {
  0% {
    transform: scale(0.86);
  }

  60% {
    transform: scale(1.08);
  }

  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-vault-session-badge--pop {
    animation: none;
  }

  .app-vault-session-badge__track {
    will-change: auto;
  }
}
</style>
