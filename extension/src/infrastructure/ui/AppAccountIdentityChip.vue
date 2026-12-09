<script setup lang="ts">
import { computed } from 'vue'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'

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

/**
 * 已知态图标：按「数据在哪」区分（本机 / 账号无云同步 / 云同步可用）；
 * 同尺寸同色，不做颜色或填充等级编码。
 */
const iconName = computed((): AppIconName | null => {
  switch (displayState.value) {
    case 'trial':
      return 'smartphone'
    case 'free':
      return 'user'
    case 'pro':
      return 'cloud'
    default:
      return null
  }
})

/** 读屏全句事实；unknown 不暴露。 */
const ariaLabel = computed(() => {
  switch (displayState.value) {
    case 'trial':
      return t('account_identity_aria_trial')
    case 'free':
      return t('account_identity_aria_free')
    case 'pro':
      return t('account_identity_aria_pro')
    default:
      return undefined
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
      'app-account-identity-chip--tab': isTab,
      'app-account-identity-chip--pro': displayState === 'pro'
    }"
    :role="isUnknown ? undefined : 'status'"
    :aria-label="isUnknown ? undefined : ariaLabel"
    :aria-hidden="isUnknown ? true : undefined"
  >
    <AppIcon v-if="iconName" :name="iconName" :size="14" />
    {{ label }}
  </span>
</template>

<style scoped>
.app-account-identity-chip {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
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

/* confirmed Pro：浅渐变底 + 深色字（对比度见设计标准 §6.2.12）；trial/Free/unknown 保持中性签 */
.app-account-identity-chip--pro {
  color: var(--pro-on-soft);
  background: var(--pro-gradient-soft);
}
</style>
