<script setup lang="ts">
import { computed } from 'vue'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'AppAccountIdentityChip' })

const props = withDefaults(
  defineProps<{
    /** 账号身份态；unknown 仅占位不显文案 */
    state: AccountIdentityState
    /**
     * 外观：pill = 全圆角签（Settings 账号区）；tab = 左圆右方贴边页签（页头）。
     */
    variant?: 'pill' | 'tab'
  }>(),
  {
    variant: 'pill'
  }
)

/**
 * 展示态：pill 的 unknown 仍空占位；tab（页头）unknown 默认按试用，
 * 避免鉴权回包前顶栏空白。
 */
const displayState = computed(() => {
  if (props.variant === 'tab' && props.state === 'unknown') {
    return 'trial'
  }
  return props.state
})

/** 已知态 / tab 默认试用文案；pill+unknown 为空。 */
const label = computed(() => {
  switch (displayState.value) {
    case 'trial':
      return t('account_identity_trial')
    case 'free':
      return t('settings_subscription_tier_free')
    case 'pro':
      return t('settings_subscription_tier_pro')
    default:
      return ''
  }
})

/** 仅 pill 的 unknown 走透明占位；tab 已映射为 trial，不透明。 */
const isUnknown = computed(() => displayState.value === 'unknown')
const isTab = computed(() => props.variant === 'tab')
</script>

<template>
  <span
    class="app-account-identity-chip"
    :class="{
      'app-account-identity-chip--unknown': isUnknown,
      'app-account-identity-chip--tab': isTab
    }"
    :aria-hidden="isUnknown ? true : undefined"
  >
    {{ label }}
  </span>
</template>

<style scoped>
.app-account-identity-chip {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  min-width: 3.5rem;
  height: 22px;
  padding: 0 var(--space-xs);
  border-radius: var(--radius-full);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  text-align: center;
  white-space: nowrap;
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface-muted) 12%, transparent);
}

/* 页头贴边页签：定宽定高对齐图标行；内侧（左）圆角，靠边（右）方角 */
.app-account-identity-chip--tab {
  width: 3.5rem;
  height: 40px;
  border-radius: var(--radius-full) 0 0 var(--radius-full);
}

/* 未知：只占槽位，无底色无文案 */
.app-account-identity-chip--unknown {
  color: transparent;
  background: transparent;
}
</style>
