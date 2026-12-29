<script setup lang="ts">
/**
 * 确认类 Modal：薄封装 AppModal，固定 Cancel + Confirm 操作区。
 * 危险确认：确认钮必含 icon+文案+danger；取消纯文案（无 icon）。
 */
import { computed, nextTick, useId, useTemplateRef, watch } from 'vue'

import AppButton from '@/ui/AppButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppModal from '@/ui/AppModal.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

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
    /** 进行中：禁止关闭 */
    loading?: boolean
    /** 额外禁用确认按钮（如未勾选同意） */
    confirmDisabled?: boolean
    /** 错误文案（显示在 actions 上方） */
    error?: string | undefined
    /** Esc 关闭 */
    closeOnEscape?: boolean
  }>(),
  {
    confirmTone: 'default',
    cancelVariant: 'outlined',
    loading: false,
    confirmDisabled: false,
    closeOnEscape: true
  }
)

const emit = defineEmits<{
  close: []
  confirm: []
}>()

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

/** 确认可见文案：busy 时换 loading 文案（slot 自管，避免 busyLabel 吞掉 icon） */
const confirmVisibleLabel = computed(() => {
  if (props.loading && props.confirmLoadingLabel) {
    return props.confirmLoadingLabel
  }
  return props.confirmLabel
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
        :disabled="loading"
        :title="cancelLabel"
        :variant="cancelVariant"
        @click="emit('close')"
      >
        {{ cancelLabel }}
      </AppButton>
      <AppButton
        type="button"
        :tone="confirmTone"
        :busy="loading"
        :disabled="confirmDisabled"
        :title="confirmLabel"
        :variant="resolvedConfirmVariant"
        data-testid="app-confirm-modal-confirm"
        @click="emit('confirm')"
      >
        <AppIcon v-if="resolvedConfirmIcon" :name="resolvedConfirmIcon" size="18px" />
        <span>{{ confirmVisibleLabel }}</span>
      </AppButton>
    </template>
  </AppModal>
</template>
