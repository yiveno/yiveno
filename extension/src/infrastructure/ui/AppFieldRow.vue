<script setup lang="ts">
/**
 * Settings 字段行原语：左 copy（标题+说明）/ 右 value；
 * 导航型整行 button（可点热区铺满行）+ 可选右侧 value + chevron。
 * 类名沿用 settings-field-row*，与 settings-panel.css 兼容。
 * infoTip = B 档机制说明（label 后 AppInfoTip）；hint = A 档可见后果小字。
 */
import { useSlots } from 'vue'

import AppInfoTip from '@/infrastructure/ui/AppInfoTip.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'

defineOptions({ name: 'AppFieldRow' })

withDefaults(
  defineProps<{
    /** 左侧标题；也可用 #label 槽 */
    label?: string
    /** 左侧 A 档可见说明；也可用 #hint 槽 */
    hint?: string
    /** B 档机制说明（label 后 info icon tooltip） */
    infoTip?: string
    /** info icon aria-label；有 infoTip 时必填（由调用方 t()） */
    infoTipAriaLabel?: string
    /** default=普通行；nav=整行可点导航 */
    variant?: 'default' | 'nav'
    /** default=普通；danger=危险区着色 */
    tone?: 'default' | 'danger'
    disabled?: boolean
    title?: string
    ariaLabel?: string
    id?: string
  }>(),
  {
    variant: 'default',
    tone: 'default',
    disabled: false
  }
)

const emit = defineEmits<{
  click: [event: MouseEvent]
}>()

const slots = useSlots()

function onNavClick(event: MouseEvent): void {
  emit('click', event)
}
</script>

<template>
  <button
    v-if="variant === 'nav'"
    :id="id"
    type="button"
    class="settings-field-row settings-field-row--nav-row"
    :class="{ 'settings-field-row--danger': tone === 'danger' }"
    :disabled="disabled"
    :title="title"
    :aria-label="ariaLabel"
    @click="onNavClick"
  >
    <div class="settings-field-row__copy">
      <p class="settings-field-row__label">
        <span class="settings-field-row__label-text">
          <slot name="label">{{ label }}</slot>
        </span>
        <AppInfoTip
          v-if="infoTip && infoTipAriaLabel"
          :text="infoTip"
          :ariaLabel="infoTipAriaLabel"
        />
      </p>
      <p v-if="slots.hint || hint" class="settings-field-row__hint">
        <slot name="hint">{{ hint }}</slot>
      </p>
    </div>
    <span class="settings-field-row__trail">
      <span v-if="slots.value" class="settings-field-row__value">
        <slot name="value" />
      </span>
      <AppIcon name="chevron_right" size="18px" />
    </span>
  </button>
  <div
    v-else
    :id="id"
    class="settings-field-row"
    :class="{ 'settings-field-row--danger': tone === 'danger' }"
  >
    <div class="settings-field-row__copy">
      <p class="settings-field-row__label">
        <span class="settings-field-row__label-text">
          <slot name="label">{{ label }}</slot>
        </span>
        <AppInfoTip
          v-if="infoTip && infoTipAriaLabel"
          :text="infoTip"
          :ariaLabel="infoTipAriaLabel"
        />
      </p>
      <p v-if="slots.hint || hint" class="settings-field-row__hint">
        <slot name="hint">{{ hint }}</slot>
      </p>
      <slot name="extra-hint" />
    </div>
    <div v-if="slots.value" class="settings-field-row__value">
      <slot name="value" />
    </div>
  </div>
</template>
