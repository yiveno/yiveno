<script setup lang="ts">
/**
 * Yiveno Modal Dialog：遮罩 + 卡片 + 标题/内容/操作区；内置 Esc、焦点陷阱。
 * Teleport → body；竖向固定顶偏移（可视区内），不按整页高度垂直居中。
 * 可选右上角关闭 X（showCloseButton；默认关，不改变既有弹窗）。
 */
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import AppButtonGroup from '@/infrastructure/ui/AppButtonGroup.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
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
    /**
     * 右上角关闭 X（默认关）。
     * 无页脚取消、又需鼠标可见关闭时显式开启；loading 时禁用。
     */
    showCloseButton?: boolean
    /** 进行中时禁止关闭 */
    loading?: boolean
  }>(),
  {
    size: 'sm',
    closeOnEscape: true,
    closeOnBackdrop: false,
    showCloseButton: false,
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
  <!--
    Teleport 到 body：避开 Settings 等滚动祖先 / transform 包含块，
    保证 fixed 相对视口。竖向用固定顶偏移，禁按整页高度垂直居中。
  -->
  <Teleport to="body">
    <!-- 点遮罩默认不关（须 closeOnBackdrop）；内容区点击不关；Esc / 可选 X / 操作按钮不变 -->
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
        <div class="app-modal__header">
          <h2 :id="titleId" class="app-modal__title">{{ title }}</h2>
          <AppIconButton
            v-if="showCloseButton"
            type="button"
            class="app-modal__close"
            :disabled="loading"
            :title="t('common_close')"
            :aria-label="t('common_close')"
            @click="requestClose"
          >
            <AppIcon name="close" />
          </AppIconButton>
        </div>
        <p v-if="description" :id="descriptionId" class="app-modal__description">
          {{ description }}
        </p>

        <div class="app-modal__body">
          <slot />
        </div>

        <div v-if="$slots.error" class="app-modal__error" role="alert">
          <slot name="error" />
        </div>

        <AppButtonGroup
          v-if="$slots.actions"
          class="app-modal__actions"
          justify="end"
          align="center"
        >
          <slot name="actions" />
        </AppButtonGroup>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.app-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: start center;

  /* 顶：固定偏移（≥ xl）；左右底：lg。禁按长页面垂直居中 */
  padding: max(var(--space-xl), 12vh) var(--space-lg) var(--space-lg);
  background: var(--overlay-scrim);
  overflow: auto;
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

.app-modal__header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
}

.app-modal__title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-title);
  line-height: var(--leading-tight);
}

.app-modal__close {
  flex-shrink: 0;

  /* 与标题顶对齐：略负边距抵消 icon 钮热区，避免顶栏虚胖 */
  margin: calc(var(--space-2xs) * -1) calc(var(--space-2xs) * -1) 0 0;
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

/* 排布由 AppButtonGroup（gap --space-xs）；此处仅保留页脚语义钩子 */
.app-modal__actions {
  width: 100%;
}
</style>
