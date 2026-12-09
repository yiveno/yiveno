<script setup lang="ts">
/**
 * 确认类 Modal：薄封装 AppModal，固定 Cancel + Confirm 操作区。
 */
import { computed, useId } from 'vue'

import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'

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
    /** 正文下方外链 href（可选；与 bodyLinkLabel 成对） */
    bodyLinkHref?: string | undefined
    /** 正文下方外链文案（可选） */
    bodyLinkLabel?: string | undefined
    /** 确认按钮文案 */
    confirmLabel: string
    /** 取消按钮文案 */
    cancelLabel: string
    /** loading 时确认按钮文案；缺省同 confirmLabel */
    confirmLoadingLabel?: string | undefined
    /** 确认按钮着色 */
    confirmTone?: 'default' | 'danger'
    /** 确认按钮 variant；缺省时 danger → filled，其余 → outlined */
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

/** 危险确认默认 filled，与 outlined 取消明确区分 */
const resolvedConfirmVariant = computed<'filled' | 'outlined'>(() => {
  if (props.confirmVariant) {
    return props.confirmVariant
  }
  return props.confirmTone === 'danger' ? 'filled' : 'outlined'
})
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
    <p v-if="body" :id="bodyId" class="app-confirm-modal__body">{{ body }}</p>
    <a
      v-if="bodyLinkHref && bodyLinkLabel"
      class="app-confirm-modal__body-link"
      :href="bodyLinkHref"
      target="_blank"
      rel="noopener noreferrer"
      >{{ bodyLinkLabel }}</a
    >
    <slot />

    <template v-if="error" #error>{{ error }}</template>

    <template #actions>
      <AppButton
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

<style scoped>
.app-confirm-modal__body {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.app-confirm-modal__body-link {
  display: inline-block;
  margin-top: var(--space-xs);
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  text-decoration: none;
  color: var(--accent);
}

.app-confirm-modal__body-link:hover,
.app-confirm-modal__body-link:focus-visible {
  text-decoration: underline;
  text-underline-offset: 0.12em;
}

.app-confirm-modal__body-link:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-confirm-modal__body-link:hover {
  color: var(--accent-hover);
}
</style>
