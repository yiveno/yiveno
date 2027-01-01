<script setup lang="ts">
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import {
  APP_TOAST_HEIGHT_PX,
  APP_TOAST_ICON_PX,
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
  dismissible: boolean
  action?: AppToastAction
}>()

const iconByTone: Record<AppToastTone, AppIconName> = {
  info: 'info',
  success: 'check_circle',
  warning: 'triangle_alert',
  error: 'circle_alert',
  progress: 'loader_circle'
}

const iconSize = `${APP_TOAST_ICON_PX}px`
/** 与 scoped CSS `height: 36px` 同步；契约锁常量名 */
void APP_TOAST_HEIGHT_PX

function handleDismiss(): void {
  if (!props.dismissible) {
    return
  }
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
    :class="[
      `app-toast--${props.tone}`,
      `ui-toast--${props.tone}`,
      {
        'app-toast--dismissible': props.dismissible,
        'app-toast--progress': props.tone === 'progress'
      }
    ]"
    :role="props.tone === 'error' ? 'alert' : 'status'"
    :aria-live="props.tone === 'error' ? undefined : 'polite'"
    :aria-busy="props.tone === 'progress' ? 'true' : undefined"
    @pointerenter="handlePause"
    @pointerleave="handleResume"
    @focusin="handlePause"
    @focusout="handleFocusOut"
  >
    <AppIcon
      class="app-toast__icon ui-toast__tone-fg"
      :class="{ 'app-toast__icon--spin': props.tone === 'progress' }"
      :name="iconByTone[props.tone]"
      :size="iconSize"
    />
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
      v-if="props.dismissible"
      type="button"
      class="app-toast__dismiss"
      :aria-label="t('app_toast_dismiss')"
      @click="handleDismiss"
    >
      <AppIcon name="close" size="14px" />
    </button>
  </div>
</template>

<style scoped>
.app-toast {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: fit-content;
  max-width: min(420px, calc(100vw - var(--space-lg) * 2));

  /* 几何常量与 APP_TOAST_HEIGHT_PX=36 同步（禁 v-bind：stylelint） */
  height: 36px;
  padding: 0 var(--space-sm) 0 var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--surface-raised);
  box-shadow: var(--shadow-popover-sm);
  pointer-events: auto;
}

.app-toast__icon {
  flex-shrink: 0;
}

.app-toast__icon--spin {
  animation: yiveno-spin var(--motion-duration-spin) var(--motion-easing-linear) infinite;
}

/* 四态着色 → design-tokens .ui-toast--* + .ui-toast__tone-fg */

.app-toast__message {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: 1;
  color: var(--on-surface);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-toast__action {
  flex-shrink: 0;
  margin: 0;
  padding: 0 var(--space-2xs);
  border: 0;
  border-radius: var(--radius-full);
  font-size: var(--text-meta);
  font-weight: 600;
  line-height: 1;
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

/* 带图标的动作钮（如撤销）：图标与文案并排，吃满胶囊高 */
.app-toast__action--with-icon {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  height: 28px;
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

/* ghost 小关闭：胶囊内 28 触达；icon 吃 accent */
.app-toast__dismiss {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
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

@media (prefers-reduced-motion: reduce) {
  .app-toast__icon--spin {
    animation: none;
  }

  .app-toast__action,
  .app-toast__dismiss {
    transition: none;
  }
}
</style>
