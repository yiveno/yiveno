<script setup lang="ts">
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import {
  dismissToast,
  pauseToastDismiss,
  resumeToastDismiss,
  type AppToastAction,
  type AppToastTone
} from '@/ui/use-app-toast'

defineOptions({ name: 'AppToast' })

const props = defineProps<{
  id: number
  tone: AppToastTone
  message: string
  action?: AppToastAction
}>()

const iconByTone: Record<AppToastTone, AppIconName> = {
  info: 'info',
  success: 'check_circle',
  warning: 'triangle_alert',
  error: 'circle_alert'
}

function handleDismiss(): void {
  dismissToast(props.id)
}

function handleAction(): void {
  props.action?.onClick()
  dismissToast(props.id)
}

function handlePause(): void {
  pauseToastDismiss(props.id)
}

function handleResume(): void {
  resumeToastDismiss(props.id)
}

/** focusout：焦点仍在本条内（如关钮）则不停表 */
function handleFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget
  if (next instanceof Node && (event.currentTarget as HTMLElement).contains(next)) {
    return
  }
  handleResume()
}
</script>

<template>
  <div
    class="app-toast ui-toast"
    :class="[`app-toast--${props.tone}`, `ui-toast--${props.tone}`]"
    :role="props.tone === 'error' ? 'alert' : 'status'"
    :aria-live="props.tone === 'error' ? undefined : 'polite'"
    @pointerenter="handlePause"
    @pointerleave="handleResume"
    @focusin="handlePause"
    @focusout="handleFocusOut"
  >
    <AppIcon class="app-toast__icon ui-toast__tone-fg" :name="iconByTone[props.tone]" size="18px" />
    <p class="app-toast__message">{{ props.message }}</p>
    <button
      v-if="props.action"
      type="button"
      class="app-toast__action"
      :class="{ 'app-toast__action--with-icon': Boolean(props.action.icon) }"
      :title="props.action.label"
      :aria-label="props.action.label"
      @click="handleAction"
    >
      <AppIcon v-if="props.action.icon" :name="props.action.icon" size="16px" />
      <span>{{ props.action.label }}</span>
    </button>
    <button
      type="button"
      class="app-toast__dismiss"
      :aria-label="t('app_toast_dismiss')"
      @click="handleDismiss"
    >
      <AppIcon name="close" size="16px" />
    </button>
  </div>
</template>

<style scoped>
.app-toast {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  box-sizing: border-box;
  width: fit-content;
  max-width: min(420px, calc(100vw - var(--space-lg) * 2));
  padding: var(--space-sm) var(--space-sm) var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-sm);
  pointer-events: auto;
  animation: app-toast-enter var(--motion-duration-medium) var(--motion-easing-emphasized);
}

.app-toast__icon {
  flex-shrink: 0;
}

/* 四态着色 → design-tokens .ui-toast--* + .ui-toast__tone-fg */

.app-toast__message {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.app-toast__action {
  flex-shrink: 0;
  margin: 0;
  padding: var(--space-2xs) var(--space-xs);
  border: 0;
  border-radius: var(--radius);
  font-size: var(--text-body);
  font-weight: 600;
  line-height: var(--leading-relaxed);
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

/* 带图标的动作钮（如 5s 撤销）：图标与文案并排，保持可点击高 */
.app-toast__action--with-icon {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 36px;
  padding: 0 var(--space-xs);
  white-space: nowrap;
}

.app-toast__action:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-toast__action:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-toast__action:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-toast__action:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

/* ghost 小关闭：去圈；icon 吃 accent（批 V6）；语气色留给左侧 status icon */
.app-toast__dismiss {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 40px;
  height: 40px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.app-toast__dismiss:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-toast__dismiss:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-toast__dismiss:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-toast__dismiss:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

@keyframes app-toast-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-toast {
    animation: none;
  }

  .app-toast__action,
  .app-toast__dismiss {
    transition: none;
  }
}
</style>
