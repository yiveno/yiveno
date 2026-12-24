<script setup lang="ts">
/**
 * Yiveno Modal Dialog：原生 `<dialog showModal>` + `closedby`；顶层焦点陷阱 / Esc 由 UA。
 * Teleport → body；竖向固定顶偏移（可视区内），不按整页高度垂直居中。
 * loading 时 closedby=none + cancel preventDefault，禁止关闭。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppIconButton from '@/ui/AppIconButton.vue'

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
    /** sm=420px；md=520px；lg≈483px / max-height 92vh（手动摘录等大表单） */
    size?: 'sm' | 'md' | 'lg'
    /**
     * body 区纵向溢出：auto=默认可滚（其他表面不变）；
     * hidden=零滚动（表单自管内滚，标题/按钮恒见）。
     */
    bodyOverflow?: 'auto' | 'hidden'
    /** Esc 关闭（映射 closedby；loading 时强制禁） */
    closeOnEscape?: boolean
    /**
     * 点遮罩关闭（默认关；映射 closedby=any）。
     * 仅纯只读浏览弹窗可显式 true；确认 / 表单 / 不可逆一律禁。
     */
    closeOnBackdrop?: boolean
    /**
     * 右上角关闭 X（默认关）。
     * 无页脚取消、又需鼠标可见关闭时显式开启；loading 时禁用。
     */
    showCloseButton?: boolean
    /** 进行中时禁止关闭（含 Esc / 光驱退 / X） */
    loading?: boolean
  }>(),
  {
    size: 'sm',
    bodyOverflow: 'auto',
    closeOnEscape: true,
    closeOnBackdrop: false,
    showCloseButton: false,
    loading: false
  }
)

const emit = defineEmits<{
  close: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const descriptionId = `${titleId}-desc`
/** 忽略程序 close() 触发的原生 close（由 open=false 驱动，勿再 emit） */
let closingFromProp = false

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

/**
 * closedby：loading → none；光驱退+Esc → any；仅 Esc → closerequest；皆禁 → none。
 */
const closedBy = computed(() => {
  if (props.loading) {
    return 'none'
  }
  if (props.closeOnBackdrop) {
    return 'any'
  }
  if (props.closeOnEscape) {
    return 'closerequest'
  }
  return 'none'
})

function requestClose(): void {
  if (props.loading) {
    return
  }
  emit('close')
}

/** loading 时拦住 Esc / 光驱退（closedby=none 兜底；cancel 再防一层） */
function onDialogCancel(event: Event): void {
  if (props.loading || (!props.closeOnEscape && !props.closeOnBackdrop)) {
    event.preventDefault()
  }
}

/** 用户经 closedby / 表单 method=dialog 关闭 → 回写 open */
function onDialogClose(): void {
  if (closingFromProp) {
    closingFromProp = false
    return
  }
  if (props.open) {
    emit('close')
  }
}

async function syncDialogOpen(open: boolean): Promise<void> {
  await nextTick()
  const dialog = dialogRef.value
  if (!dialog) {
    return
  }
  if (open) {
    if (!dialog.open) {
      dialog.showModal()
    }
    return
  }
  if (dialog.open) {
    closingFromProp = true
    dialog.close()
  }
}

watch(
  () => props.open,
  open => {
    void syncDialogOpen(open)
  },
  { immediate: true }
)
</script>

<template>
  <!--
    Teleport 到 body：避开 Settings 等滚动祖先 / transform 包含块。
    原生 dialog 顶层 + ::backdrop；竖向顶偏移，禁整页垂直居中。
  -->
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="app-modal"
      :class="[`app-modal--${size}`, `app-modal--body-${bodyOverflow}`]"
      :closedby="closedBy"
      :aria-labelledby="titleId"
      :aria-describedby="ariaDescribedBy"
      @cancel="onDialogCancel"
      @close="onDialogClose"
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
      <p v-if="description" :id="descriptionId" class="app-modal__description ui-muted-meta">
        {{ description }}
      </p>

      <div class="app-modal__body">
        <slot />
      </div>

      <div v-if="$slots.error" class="app-modal__error" role="alert">
        <slot name="error" />
      </div>

      <AppButtonGroup v-if="$slots.actions" class="app-modal__actions" justify="end" align="center">
        <slot name="actions" />
      </AppButtonGroup>
    </dialog>
  </Teleport>
</template>

<style scoped>
/*
 * 原生 dialog：自身即面板；::backdrop 吃遮罩。
 * 未打开隐藏是 UA/[open] 语义——禁止基座写 display（会盖掉关闭态）。
 * 仅 [open] 设 flex 列；竖向顶对齐：max(--space-xl, 12vh)，禁 place-items:center。
 * 面板 overflow hidden + body 内滚：标题 / 说明 / 按钮区恒可见，不被长内容顶出。
 */
.app-modal {
  gap: var(--space-sm);
  box-sizing: border-box;
  width: min(100%, 420px);
  max-width: calc(100vw - 2 * var(--space-lg));
  max-height: min(90vh, 640px);
  margin: max(var(--space-xl), 12vh) auto var(--space-lg);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  outline: none;
  color: var(--on-surface);
  background: var(--surface-card);
  overflow: hidden;
  overscroll-behavior: contain;
  box-shadow: var(--shadow-ink-md);
}

.app-modal[open] {
  display: flex;
  flex-direction: column;
}

.app-modal::backdrop {
  background: var(--overlay-scrim);
}

.app-modal--md {
  width: min(100%, 520px);
}

/*
 * lg：宽约 sm×1.15；高上限 92vh（token），且扣掉顶/底 margin，避免面板+偏移撑出视口。
 * 小视口仍受 max-width 夹紧。
 */
.app-modal--lg {
  width: min(100%, var(--app-modal-width-lg, 30.1875rem));
  max-height: min(
    var(--app-modal-max-height-lg, 92vh),
    calc(100dvh - max(var(--space-xl), 12vh) - var(--space-lg))
  );
}

/*
 * 可选：body 禁滚（默认 --body-auto 保持原 overflow-y:auto，零影响其它表面）。
 * flex 列让单子槽吃满剩余高，供表单内滚。
 */
.app-modal--body-hidden .app-modal__body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.app-modal__header {
  display: flex;
  flex-shrink: 0;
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
  flex-shrink: 0;
}

.app-modal__body {
  display: grid;
  flex: 1 1 auto;
  gap: var(--space-sm);
  min-width: 0;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
}

.app-modal__error {
  flex-shrink: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--danger);
}

/* 排布由 AppButtonGroup（gap --space-xs）；此处仅保留页脚语义钩子 */
.app-modal__actions {
  flex-shrink: 0;
  width: 100%;
}
</style>
