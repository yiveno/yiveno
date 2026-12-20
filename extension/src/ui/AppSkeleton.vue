<script setup lang="ts">
/**
 * 自研骨架占位块原语：宽高圆角可配；默认微光扫过；prefers-reduced-motion 时静态。
 */
defineOptions({ name: 'AppSkeleton' })

withDefaults(
  defineProps<{
    /** CSS 宽度（如 `20px` / `62%` / `100%`） */
    width?: string
    /** CSS 高度 */
    height?: string
    /** CSS 圆角；默认 `--radius-sm` */
    radius?: string
  }>(),
  {
    width: '100%',
    height: '1rem',
    radius: 'var(--radius-sm)'
  }
)
</script>

<template>
  <span
    class="app-skeleton"
    aria-hidden="true"
    :style="{
      width,
      height,
      borderRadius: radius
    }"
  />
</template>

<style scoped>
.app-skeleton {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
  background: color-mix(in srgb, var(--on-surface) 10%, var(--surface));
  background-image: linear-gradient(
    90deg,
    transparent 0%,
    color-mix(in srgb, var(--on-surface) 12%, transparent) 45%,
    color-mix(in srgb, var(--on-surface) 22%, transparent) 50%,
    color-mix(in srgb, var(--on-surface) 12%, transparent) 55%,
    transparent 100%
  );
  background-repeat: no-repeat;
  background-size: 200% 100%;
  animation: app-skeleton-shimmer var(--motion-duration-shimmer) var(--motion-easing-standard)
    infinite;
}

@keyframes app-skeleton-shimmer {
  0% {
    background-position: 100% 0;
  }

  100% {
    background-position: -100% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-skeleton {
    background-image: none;
    animation: none;
  }
}
</style>
