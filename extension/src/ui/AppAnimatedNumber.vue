<script setup lang="ts">
/**
 * 整数滚动数字：@property <integer> + transition + counter()；
 * 值变化时 --motion-duration-slow + emphasized；首挂直落不从 0 滚；prefers-reduced-motion 直切。
 * 视觉专用（aria-hidden）；读屏文案由调用方用终值提供。
 */
import { computed, nextTick, onMounted, ref } from 'vue'

import { ANIMATED_NUMBER_DURATION_MS } from '@/ui/app-animated-number'

defineOptions({ name: 'AppAnimatedNumber' })

const props = defineProps<{
  /** 目标整数（截断为 int） */
  value: number
}>()

/** 首帧写完终值后再开 transition，避免从 @property initial 0 滚入 */
const animateReady = ref(false)

const numberStyle = computed(() => ({
  '--app-animated-number': String(Math.trunc(props.value))
}))

onMounted(() => {
  void nextTick(() => {
    animateReady.value = true
  })
})
</script>

<template>
  <span
    class="app-animated-number"
    :class="{ 'app-animated-number--animate': animateReady }"
    :style="numberStyle"
    :data-duration-ms="ANIMATED_NUMBER_DURATION_MS"
    aria-hidden="true"
  />
</template>

<style>
/* 全局注册：多实例共用一名；值按元素独立 */
@property --app-animated-number {
  syntax: '<integer>';
  inherits: false;
  initial-value: 0;
}
</style>

<style scoped>
.app-animated-number {
  font-variant-numeric: tabular-nums;
  counter-reset: app-animated-number var(--app-animated-number);
}

.app-animated-number::after {
  content: counter(app-animated-number);
}

.app-animated-number--animate {
  transition: --app-animated-number var(--motion-duration-slow) var(--motion-easing-emphasized);
}

@media (prefers-reduced-motion: reduce) {
  .app-animated-number--animate {
    transition: none;
  }
}
</style>
