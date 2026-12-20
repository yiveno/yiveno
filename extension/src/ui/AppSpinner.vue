<script setup lang="ts">
/**
 * 加载态旋转指示：无真实计数时用 spinner + 阶段文案，禁止折算假进度条。
 * 图标复用 AppIcon `loader_circle`；尺寸默认跟正文 token，颜色继承 currentColor。
 */
import { computed } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'

defineOptions({ name: 'AppSpinner' })

const props = withDefaults(
  defineProps<{
    /**
     * 边长；默认 `1em`（跟父级字号 / `--text-*`），勿写死 px。
     * 数字按 px（与 AppIcon 一致）。
     */
    size?: string | number | undefined
    /**
     * 有语义时：role=status + aria-label。
     * 缺省装饰性：aria-hidden。
     */
    ariaLabel?: string | undefined
  }>(),
  {
    size: '1em'
  }
)

const resolvedSize = computed(() =>
  typeof props.size === 'number' ? `${props.size}px` : props.size
)

const isSemantic = computed(() => Boolean(props.ariaLabel?.trim()))
</script>

<template>
  <span
    class="app-spinner"
    :role="isSemantic ? 'status' : undefined"
    :aria-label="isSemantic ? ariaLabel : undefined"
    :aria-hidden="isSemantic ? undefined : 'true'"
  >
    <AppIcon name="loader_circle" :size="resolvedSize" />
  </span>
</template>

<style scoped>
.app-spinner {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  color: currentColor;
  animation: app-spinner-rotate var(--motion-duration-spin) linear infinite;
}

@keyframes app-spinner-rotate {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-spinner {
    animation: none;
  }
}
</style>
