<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  subscribeSoftToast,
  useSoftToast,
  type SoftToastItem,
  type SoftToastTone
} from '../composables/use-soft-toast'
import { t } from '../i18n/t'

defineOptions({ name: 'SoftToastHost' })

const toastApi = useSoftToast()
const items = ref<SoftToastItem[]>([])
/** 避免 Astro/SSR Teleport 水合不匹配：仅客户端挂载浮层 */
const mounted = ref(false)
let unsubscribe: (() => void) | null = null

onMounted(() => {
  mounted.value = true
  unsubscribe = subscribeSoftToast(next => {
    items.value = next
  })
})

onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = null
})

const markByTone: Record<SoftToastTone, string> = {
  info: 'i',
  success: '✓',
  warning: '!',
  error: '!'
}

/** 粘性错误可手动关；等待 info 粘性仍靠完成/转错误收口 */
function showDismiss(item: SoftToastItem): boolean {
  return item.sticky && item.tone === 'error'
}

function onDismiss(id: number): void {
  toastApi.dismiss(id)
}
</script>

<template>
  <Teleport v-if="mounted" to="body">
    <div class="soft-toast-host">
      <div
        v-for="item in items"
        :key="item.id"
        class="soft-toast ui-toast"
        :class="[
          `soft-toast--${item.tone}`,
          `ui-toast--${item.tone}`,
          { 'soft-toast--dismissible': showDismiss(item) }
        ]"
        :role="item.tone === 'error' ? 'alert' : 'status'"
        :aria-live="item.tone === 'error' ? 'assertive' : 'polite'"
      >
        <span class="soft-toast__mark ui-toast__tone-bg" aria-hidden="true">{{
          markByTone[item.tone]
        }}</span>
        <p class="soft-toast__message">{{ item.message }}</p>
        <button
          v-if="showDismiss(item)"
          type="button"
          class="soft-toast__dismiss"
          :aria-label="t('toast.dismiss')"
          :title="t('toast.dismiss')"
          @click="onDismiss(item.id)"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.soft-toast-host {
  position: fixed;
  z-index: var(--z-toast);
  top: max(var(--space-md), env(safe-area-inset-top));
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-xs);
  width: max-content;
  max-width: min(26rem, calc(100vw - 2rem));
  transform: translateX(-50%);
  pointer-events: none;
}

.soft-toast {
  display: inline-flex;
  align-items: flex-start;
  gap: var(--space-xs);
  box-sizing: border-box;
  width: fit-content;
  max-width: 100%;
  padding: calc(var(--space-xs) + 2px) calc(var(--space-sm) + 2px);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-raised);
  box-shadow: 0 8px 24px color-mix(in srgb, var(--ink) 12%, transparent);
  animation: soft-toast-enter var(--motion-duration-medium) var(--motion-easing-emphasized);
}

.soft-toast--dismissible {
  pointer-events: auto;
}

.soft-toast__mark {
  flex-shrink: 0;
  width: 1.15rem;
  height: 1.15rem;
  margin-top: var(--space-3xs);
  border-radius: var(--radius-full);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: 1.15rem;
  text-align: center;
  color: var(--on-inverse);
  /* 四态底色 → design-tokens .ui-toast--* + .ui-toast__tone-bg */
}

.soft-toast__message {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  color: var(--on-surface);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  overflow-wrap: anywhere;
}

.soft-toast__dismiss {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  margin: calc(var(--space-3xs) * -1) calc(var(--space-3xs) * -1) calc(var(--space-3xs) * -1) 0;
  padding: 0;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  color: var(--accent);
  cursor: pointer;
}

.soft-toast__dismiss:hover {
  color: var(--accent-hover);
}

.soft-toast__dismiss:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

@keyframes soft-toast-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .soft-toast {
    animation: none;
  }
}
</style>
