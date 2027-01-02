<script setup lang="ts">
/**
 * 确认类 Modal：薄封装 AppModal，固定 Cancel + Confirm 操作区。
 * 危险确认：确认钮必含 icon+文案+danger；取消纯文案（无 icon）。
 * error 非空：确认钮文案自动切「重试」+ 失败红叉（不另报 toast）。
 */
import { computed, nextTick, useId, useTemplateRef, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import AppButton from '@/ui/AppButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppModal from '@/ui/AppModal.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

defineOptions({ name: 'AppConfirmModal' })

const props = withDefaults(
  defineProps<{
    /** 受控显隐 */
    open: boolean
    /** 标题 */
    title: string
    /** 标题下副文案（aria-describedby） */
    description?: string | undefined
    /** 正文（可与 default slot 并存；无 description 时亦挂 describedby） */
    body?: string | undefined
    /** 确认按钮文案 */
    confirmLabel: string
    /** 取消按钮文案 */
    cancelLabel: string
    /** loading 时确认按钮文案；缺省同 confirmLabel */
    confirmLoadingLabel?: string | undefined
    /** 确认按钮着色；danger 时确认钮 filled+danger+icon，初焦落取消（DOM 序） */
    confirmTone?: 'default' | 'danger'
    /**
     * 确认按钮左侧 icon（Lucide 登记名）。
     * danger 时必显：缺省回落 `delete`（trash-2）；清空/退出等调用方须显式传入 eraser/logout。
     */
    confirmIcon?: AppIconName | undefined
    /** 确认按钮 variant；缺省一律 filled（可显式覆写） */
    confirmVariant?: 'filled' | 'outlined'
    /** 取消按钮 variant */
    cancelVariant?: 'outlined' | 'text'
    /** 进行中：禁止关闭（取消钮默认同禁；见 cancelWhileLoading） */
    loading?: boolean
    /**
     * loading 时仍允许点取消：用于批删中止等「进行中可停」场景。
     * 点击取消发 abort（不发 close）；确认钮仍 busy。
     */
    cancelWhileLoading?: boolean
    /** 额外禁用确认按钮（如未勾选同意） */
    confirmDisabled?: boolean
    /** 错误文案（显示在 actions 上方）；非空时确认钮切重试 + 红叉 */
    error?: string | undefined
    /** Esc 关闭 */
    closeOnEscape?: boolean
  }>(),
  {
    confirmTone: 'default',
    cancelVariant: 'outlined',
    loading: false,
    cancelWhileLoading: false,
    confirmDisabled: false,
    closeOnEscape: true
  }
)

const emit = defineEmits<{
  close: []
  confirm: []
  /** loading + cancelWhileLoading 时取消钮触发（中止，不关窗） */
  abort: []
}>()

/** 确认钮微确认通道（同页同时仅一确认弹层）。 */
const CONFIRM_MICRO_CHANNEL = 'app-confirm-modal:confirm'

const bodyId = useId()

/** 正文存在时把 id 交给 AppModal，保证 aria-describedby 指向可见文本 */
const bodyDescribedByIds = computed(() => (props.body ? bodyId : undefined))

/** 确认默认 filled（含危险）；可被 confirmVariant 显式覆写 */
const resolvedConfirmVariant = computed<'filled' | 'outlined'>(() => {
  if (props.confirmVariant) {
    return props.confirmVariant
  }
  return 'filled'
})

/**
 * 危险确认强制 icon；非 danger 仅在显式传入时显示。
 * 缺省 danger → delete（trash-2）；清空/退出等勿依赖缺省。
 */
const resolvedConfirmIcon = computed<AppIconName | null>(() => {
  if (props.confirmIcon) {
    return props.confirmIcon
  }
  if (props.confirmTone === 'danger') {
    return 'delete'
  }
  return null
})

/** error 非空 → 确认钮切重试态（busy 文案优先）。 */
const isRetryState = computed(() => Boolean(props.error && !props.loading))

/** 确认可见文案：busy → loading；失败 → 重试；否则原 label */
const confirmVisibleLabel = computed(() => {
  if (props.loading && props.confirmLoadingLabel) {
    return props.confirmLoadingLabel
  }
  if (isRetryState.value) {
    return t('action_retry')
  }
  return props.confirmLabel
})

/** title/aria：重试态用 action_retry，避免仍读原确认文案 */
const confirmTitle = computed(() => (isRetryState.value ? t('action_retry') : props.confirmLabel))

/** 确认钮 icon：重试态 refresh；否则原 resolved */
const confirmDisplayIcon = computed<AppIconName | null>(() => {
  if (isRetryState.value) {
    return 'refresh'
  }
  return resolvedConfirmIcon.value
})

const cancelButtonRef = useTemplateRef<InstanceType<typeof AppButton>>('cancelButtonRef')

/** 危险确认：打开后初焦落取消（DOM 序 + 显式 focus；jsdom/部分 UA 上 showModal 不挪焦）。 */
watch(
  () => [props.open, props.confirmTone] as const,
  async ([open, tone]) => {
    if (!open || tone !== 'danger') {
      return
    }
    await nextTick()
    await nextTick()
    const root = cancelButtonRef.value?.$el
    const button =
      root instanceof HTMLButtonElement
        ? root
        : root instanceof HTMLElement
          ? root.querySelector('button')
          : null
    button?.focus()
  },
  { immediate: true }
)

/** error 新入：确认钮失败红叉（不另 toast）。 */
watch(
  () => props.error,
  (next, prev) => {
    if (!props.open || !next || next === prev) {
      return
    }
    void nextTick(() => {
      triggerMicroConfirm(CONFIRM_MICRO_CHANNEL, 'error', {
        label: t('micro_confirm_save_failed'),
        labelIcon: 'circle_alert',
        announce: next
      })
    })
  }
)
</script>

<template>
  <AppModal
    :open="open"
    :title="title"
    :description="description"
    :described-by-ids="bodyDescribedByIds"
    :loading="loading"
    :close-on-escape="closeOnEscape"
    @close="emit('close')"
  >
    <p v-if="body" :id="bodyId" class="app-confirm-modal__body ui-muted-meta">{{ body }}</p>
    <slot />

    <template v-if="error" #error>{{ error }}</template>

    <template #actions>
      <AppButton
        ref="cancelButtonRef"
        type="button"
        data-testid="app-confirm-modal-cancel"
        :disabled="loading && !cancelWhileLoading"
        :title="cancelLabel"
        :variant="cancelVariant"
        @click="loading && cancelWhileLoading ? emit('abort') : emit('close')"
      >
        {{ cancelLabel }}
      </AppButton>
      <AppButton
        type="button"
        :tone="confirmTone"
        :busy="loading"
        :disabled="confirmDisabled"
        :title="confirmTitle"
        :variant="resolvedConfirmVariant"
        data-testid="app-confirm-modal-confirm"
        @click="emit('confirm')"
      >
        <AppMicroConfirm :channel="CONFIRM_MICRO_CHANNEL" size="18px">
          <AppIcon v-if="confirmDisplayIcon" :name="confirmDisplayIcon" size="18px" />
        </AppMicroConfirm>
        <span>{{ confirmVisibleLabel }}</span>
      </AppButton>
    </template>
  </AppModal>
</template>
