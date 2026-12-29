<script setup lang="ts">
/**
 * 自研开关：受控 modelValue；失败回滚由父组件保持旧值即可。
 * busy 时不可切换，thumb 呼吸动画提示进行中。
 * 传入 confirmChannel 时，左侧附固定 20×20px 微确认静默槽（零 CLS）。
 */
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'

defineOptions({ name: 'AppSwitch' })

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    disabled?: boolean
    /** 异步写设置进行中：阻切换 + aria-busy + thumb 脉冲 */
    busy?: boolean
    ariaLabel?: string
    /** 可选微确认具名通道（设置即时生效）；未传时不渲染槽位 */
    confirmChannel?: string
  }>(),
  {
    disabled: false,
    busy: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

function onToggle() {
  if (props.disabled || props.busy) {
    return
  }
  emit('update:modelValue', !props.modelValue)
}
</script>

<template>
  <span v-if="confirmChannel" class="app-switch-confirm-wrap">
    <AppMicroConfirm mode="slot" :channel="confirmChannel" size="16px" label-align="end" />
    <button
      class="app-switch"
      :class="{ 'app-switch--busy': busy }"
      type="button"
      role="switch"
      :aria-checked="modelValue"
      :aria-busy="busy ? 'true' : undefined"
      :aria-label="ariaLabel"
      :disabled="disabled"
      @click="onToggle"
    >
      <span class="app-switch__track" aria-hidden="true">
        <span class="app-switch__thumb" />
      </span>
    </button>
  </span>
  <button
    v-else
    class="app-switch"
    :class="{ 'app-switch--busy': busy }"
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-busy="busy ? 'true' : undefined"
    :aria-label="ariaLabel"
    :disabled="disabled"
    @click="onToggle"
  >
    <span class="app-switch__track" aria-hidden="true">
      <span class="app-switch__thumb" />
    </span>
  </button>
</template>

<style scoped>
.app-switch-confirm-wrap {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-xs);
}

.app-switch {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  min-height: 40px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.app-switch:disabled {
  /* 保留开/关轨道色相；蒙版滤镜（批 V5.1 · 取代 chrome 换色） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.app-switch:focus-visible .app-switch__track {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-switch__track {
  position: relative;
  display: block;
  width: 52px;
  height: 32px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--on-surface) 18%, var(--surface));
  transition: background-color var(--motion-duration-short) var(--motion-easing-standard);
}

.app-switch[aria-checked='true'] .app-switch__track {
  background: var(--accent);
}

.app-switch__thumb {
  position: absolute;
  top: var(--space-2xs);
  left: var(--space-2xs);
  width: 24px;
  height: 24px;
  border-radius: var(--radius-full);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-sm);
  transform: translateX(0);
  transition: transform var(--motion-duration-short) var(--motion-easing-standard);
}

.app-switch[aria-checked='true'] .app-switch__thumb {
  transform: translateX(20px);
}

/* busy：thumb 呼吸，提示写设置进行中（不改布局） */
.app-switch--busy .app-switch__thumb {
  animation: app-switch-busy-pulse var(--motion-duration-pulse) var(--motion-easing-standard)
    infinite;
}

@keyframes app-switch-busy-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-switch__track,
  .app-switch__thumb {
    transition: none;
  }

  .app-switch--busy .app-switch__thumb {
    animation: none;
  }
}
</style>
