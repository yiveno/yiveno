<script setup lang="ts">
/**
 * 确认类 Modal：薄封装 AppModal，固定 Cancel + Confirm 操作区。
 */
import { computed, nextTick, useId, useTemplateRef, watch } from 'vue'

import AppButton from '@/ui/AppButton.vue'
import AppModal from '@/ui/AppModal.vue'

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
    /** 确认按钮着色；danger 时确认钮 filled+danger，初焦落取消（DOM 序） */
    confirmTone?: 'default' | 'danger'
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
        :busy-label="confirmLoadingLabel"
        :disabled="confirmDisabled"
        :title="confirmLabel"
        :variant="resolvedConfirmVariant"
        @click="emit('confirm')"
      >
        {{ confirmLabel }}
      </AppButton>
    </template>
  </AppModal>
</template>
