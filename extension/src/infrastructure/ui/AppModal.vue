<script setup lang="ts">
/**
 * Yiveno Modal Dialog：遮罩 + 卡片 + 标题/内容/操作区；内置 Esc、焦点陷阱。
 */
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'

import {
  bindModalFocusTrap,
  ensureModalFocusRestoreTracking,
  resolveModalRestoreFocus
} from '@/infrastructure/ui/use-modal-focus-trap'

defineOptions({ name: 'AppModal' })

const props = withDefaults(
  defineProps<{
    /** 受控显隐 */
    open: boolean
    /** 标题（aria-labelledby） */
    title: string
    /** 副文案（aria-describedby；须与可见文本对应） */
    description?: string | undefined
    /**
     * 额外 aria-describedby id（如确认正文 / 自定义说明块）。
     * 须指向实际存在于 DOM 的可见描述节点。
     */
    describedByIds?: string | string[] | undefined
    /** sm=420px；md=520px（多选项弹层） */
    size?: 'sm' | 'md'
    /** Esc 关闭 */
    closeOnEscape?: boolean
    /**
     * 点遮罩关闭（默认关）。
     * 仅纯只读浏览弹窗可显式 true；确认 / 表单 / 不可逆一律禁。
     */
    closeOnBackdrop?: boolean
    /** 进行中时禁止关闭 */
    loading?: boolean
  }>(),
  {
    size: 'sm',
    closeOnEscape: true,
    closeOnBackdrop: false,
    loading: false
  }
)

const emit = defineEmits<{
  close: []
}>()

const panelRef = ref<HTMLElement | null>(null)
const titleId = useId()
const descriptionId = `${titleId}-desc`
let releaseFocusTrap: (() => void) | null = null
let releaseEscapeListener: (() => void) | null = null

const ariaDescribedBy = computed(() => {
  const ids: string[] = []
  if (props.description) {
    ids.push(descriptionId)
  }
  const extra = props.describedByIds
  if (typeof extra === 'string' && extra.trim()) {
    ids.push(extra.trim())
  } else if (Array.isArray(extra)) {
    for (const id of extra) {
      if (typeof id === 'string' && id.trim()) {
        ids.push(id.trim())
      }
    }
  }
  return ids.length > 0 ? ids.join(' ') : undefined
})

function requestClose(): void {
  if (props.loading) {
    return
  }
  emit('close')
}

/** 遮罩点击：仅 closeOnBackdrop 显式放行时关闭 */
function handleBackdropClick(): void {
  if (!props.closeOnBackdrop) {
    return
  }
  requestClose()
}

function bindEscapeListener(): void {
  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (!props.open || !props.closeOnEscape || props.loading) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      requestClose()
    }
  }

  document.addEventListener('keydown', onDocumentKeyDown)
  releaseEscapeListener = () => {
    document.removeEventListener('keydown', onDocumentKeyDown)
    releaseEscapeListener = null
  }
}

function teardownModalListeners(): void {
  releaseFocusTrap?.()
  releaseFocusTrap = null
  releaseEscapeListener?.()
  releaseEscapeListener = null
}

async function setupModalListeners(): Promise<void> {
  // 同步捕获：nextTick / busy 禁用前写入本层还原目标
  ensureModalFocusRestoreTracking()
  const restoreFocusTo = resolveModalRestoreFocus()
  teardownModalListeners()
  await nextTick()
  if (!props.open || !panelRef.value) {
    return
  }
  releaseFocusTrap = bindModalFocusTrap(panelRef.value, { restoreFocusTo })
  bindEscapeListener()
}

watch(
  () => props.open,
  open => {
    if (open) {
      void setupModalListeners()
      return
    }
    teardownModalListeners()
  },
  { immediate: true }
)

onUnmounted(() => {
  teardownModalListeners()
})
</script>

<template>
  <!-- 点遮罩默认不关（须 closeOnBackdrop）；内容区点击不关；Esc / 操作按钮不变 -->
  <div v-if="open" class="app-modal-backdrop" @click.self="handleBackdropClick">
    <div
      ref="panelRef"
      class="app-modal"
      :class="`app-modal--${size}`"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      :aria-describedby="ariaDescribedBy"
      tabindex="-1"
    >
      <h2 :id="titleId" class="app-modal__title">{{ title }}</h2>
      <p v-if="description" :id="descriptionId" class="app-modal__description">
        {{ description }}
      </p>

      <div class="app-modal__body">
        <slot />
      </div>

      <div v-if="$slots.error" class="app-modal__error" role="alert">
        <slot name="error" />
      </div>

      <div v-if="$slots.actions" class="app-modal__actions">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  padding: var(--space-lg);
  background: var(--overlay-scrim);
}

.app-modal {
  display: grid;
  gap: var(--space-sm);
  width: min(100%, 420px);
  max-height: min(90vh, 640px);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  outline: none;
  background: var(--surface-card);
  overflow: auto;
  box-shadow: var(--shadow-ink-md);
}

.app-modal--md {
  width: min(100%, 520px);
}

.app-modal__title {
  margin: 0;
  font-size: var(--text-title);
  line-height: var(--leading-tight);
}

.app-modal__description {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.app-modal__body {
  display: grid;
  gap: var(--space-sm);
  min-width: 0;
}

.app-modal__error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.app-modal__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-xs);
}
</style>
