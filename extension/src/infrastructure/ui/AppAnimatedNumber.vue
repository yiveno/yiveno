<script setup lang="ts">
/**
 * 整数滚动数字：值变化时约 300ms ease-out 从当前显示值滚到终值；
 * 中途改值从当前显示续滚；首挂直接终值；prefers-reduced-motion 直切。
 * 视觉专用（aria-hidden）；读屏文案由调用方用终值提供。
 */
import { onBeforeUnmount, ref, watch } from 'vue'

import {
  ANIMATED_NUMBER_DURATION_MS,
  interpolateAnimatedNumber
} from '@/infrastructure/ui/app-animated-number'

defineOptions({ name: 'AppAnimatedNumber' })

const props = defineProps<{
  /** 目标整数（截断为 int） */
  value: number
}>()

const displayValue = ref(0)

let rafId: number | null = null
let animFrom = 0
let animTo = 0
let animStartMs = 0
/** 已完成首帧直显；之后的 value 变化才滚动 */
let hasShownInitial = false

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function cancelRaf(): void {
  if (rafId === null) {
    return
  }
  cancelAnimationFrame(rafId)
  rafId = null
}

function setImmediate(next: number): void {
  cancelRaf()
  const target = Math.trunc(next)
  displayValue.value = target
  animFrom = target
  animTo = target
}

function tick(now: number): void {
  const elapsed = now - animStartMs
  const progress = Math.min(1, elapsed / ANIMATED_NUMBER_DURATION_MS)
  displayValue.value = interpolateAnimatedNumber(animFrom, animTo, progress)
  if (progress < 1) {
    rafId = requestAnimationFrame(tick)
    return
  }
  rafId = null
  displayValue.value = animTo
}

function startAnim(to: number): void {
  const target = Math.trunc(to)
  if (prefersReducedMotion()) {
    setImmediate(target)
    return
  }
  // 中途改值：从当前显示值续滚
  cancelRaf()
  animFrom = displayValue.value
  animTo = target
  if (animFrom === animTo) {
    return
  }
  animStartMs = performance.now()
  rafId = requestAnimationFrame(tick)
}

watch(
  () => props.value,
  next => {
    if (!hasShownInitial) {
      // 首次：直接终值，不滚动
      setImmediate(next)
      hasShownInitial = true
      return
    }
    startAnim(next)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  cancelRaf()
})
</script>

<template>
  <span class="app-animated-number" aria-hidden="true">{{ displayValue }}</span>
</template>

<style scoped>
.app-animated-number {
  font-variant-numeric: tabular-nums;
}
</style>
