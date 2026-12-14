<script setup lang="ts">
/**
 * 账号档位签：trial / free / pro 出真实文案；unknown 不出档位文案。
 * pending = 异步未 settle → 同几何加载占位（禁用 trial 等猜测值冒充）。
 * 已 settle 文案：tabular + 多 locale sizer 定宽（对齐最长档位字，禁 Trial↔Free 挤宽）。
 */
import { computed } from 'vue'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'

defineOptions({ name: 'AppAccountIdentityChip' })

const props = withDefaults(
  defineProps<{
    /** 账号身份态；unknown 不显档位文案 */
    state: AccountIdentityState
    /**
     * 异步未 settle（鉴权/订阅尚在飞）：同几何加载占位，无档位文案。
     * 与 unknown 可并存；pending 优先于文案。
     */
    pending?: boolean
    /**
     * 外观：pill = 全圆角签；tab = 左圆右方贴边页签（遗留）；
     * 页头现用 pill + embedded 嵌进身份胶囊。
     */
    variant?: 'pill' | 'tab'
    /**
     * 嵌进页头身份胶囊：去自有底/定宽，只留档位文案（+ 可选档位 icon）。
     * 读屏名由外层胶囊按钮 aria-label 承担。
     */
    embedded?: boolean
  }>(),
  {
    pending: false,
    variant: 'pill',
    embedded: false
  }
)

/** 仅 confirmed 档位出文案；unknown / pending 为空。 */
const label = computed(() => {
  if (props.pending || props.state === 'unknown') {
    return ''
  }
  switch (props.state) {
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
 * 同尺寸同色，不做颜色或填充等级编码。pending / unknown 无图标。
 */
const iconName = computed((): AppIconName | null => {
  if (props.pending || props.state === 'unknown') {
    return null
  }
  switch (props.state) {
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

/** 读屏全句事实；pending / unknown 不暴露档位。 */
const ariaLabel = computed(() => {
  if (props.pending || props.state === 'unknown') {
    return undefined
  }
  switch (props.state) {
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

const showLoadingSlot = computed(() => props.pending)
const isUnresolved = computed(() => props.state === 'unknown' || props.pending)
const isTab = computed(() => props.variant === 'tab' && !props.embedded)
const isEmbedded = computed(() => props.embedded)
const showProPaint = computed(() => props.state === 'pro' && !props.pending && !props.embedded)
</script>

<template>
  <span
    class="app-account-identity-chip"
    :class="{
      'app-account-identity-chip--unknown': isUnresolved && !showLoadingSlot,
      'app-account-identity-chip--pending': showLoadingSlot,
      'app-account-identity-chip--tab': isTab,
      'app-account-identity-chip--embedded': isEmbedded,
      'app-account-identity-chip--pro': showProPaint
    }"
    :role="isUnresolved || isEmbedded ? undefined : 'status'"
    :aria-label="isUnresolved || isEmbedded ? undefined : ariaLabel"
    :aria-hidden="isUnresolved || isEmbedded ? true : undefined"
    :aria-busy="showLoadingSlot ? 'true' : undefined"
  >
    <!--
      DEF-01：图标槽恒在（14px），pending/unknown 不可见占位；ready 填真实 icon。
      禁 ready 突插 icon 导致 56↔60px 横跳。
    -->
    <span v-if="!isEmbedded" class="app-account-identity-chip__icon-slot" aria-hidden="true">
      <AppIcon v-if="iconName" :name="iconName" :size="14" />
    </span>
    <!--
      pending / settle 同宽：共用 sizer 栈定宽；pending 叠加载条，settle 叠档位文案。
    -->
    <span class="app-account-identity-chip__label-stack">
      <span
        class="app-account-identity-chip__sizer app-account-identity-chip__sizer--trial"
        aria-hidden="true"
      />
      <span
        class="app-account-identity-chip__sizer app-account-identity-chip__sizer--free"
        aria-hidden="true"
      />
      <span
        class="app-account-identity-chip__sizer app-account-identity-chip__sizer--pro"
        aria-hidden="true"
      />
      <span
        class="app-account-identity-chip__sizer app-account-identity-chip__sizer--trial-zh"
        aria-hidden="true"
      />
      <span v-if="showLoadingSlot" class="app-account-identity-chip__slot" aria-hidden="true" />
      <span v-else class="app-account-identity-chip__label">{{ label }}</span>
    </span>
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

  /* DEF-01：锁三态同宽（icon 槽 + 最长档位字 + padding） */
  min-width: 4.25rem;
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

/* DEF-01：14×14 图标占位恒在；无 icon 时仍占几何 */
.app-account-identity-chip__icon-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 14px;
  height: 14px;
}

/* 页头贴边页签（遗留）：定宽定高对齐图标行；内侧（左）圆角，靠边（右）方角 */
.app-account-identity-chip--tab {
  width: 3.5rem;
  height: 40px;
  border-radius: var(--radius-full) 0 0 var(--radius-full);
}

/* 嵌进身份胶囊：透明底、自适应宽，只贡献档位字 / 占位槽 */
.app-account-identity-chip--embedded {
  min-width: 3.5rem;
  height: auto;
  padding: 0;
  border-radius: 0;
  color: inherit;
  background: transparent;
}

/* 已解析 unknown：占几何槽，无底色无文案（不猜档位） */
.app-account-identity-chip--unknown {
  color: transparent;
  background: transparent;
}

/* 加载占位：同 min-width，禁可见「加载中」文案 */
.app-account-identity-chip--pending {
  color: transparent;
}

.app-account-identity-chip__slot {
  display: block;
  box-sizing: border-box;
  width: 2.75rem;
  height: 0.625rem;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--on-surface) 14%, transparent);
}

.app-account-identity-chip--embedded .app-account-identity-chip__slot {
  background: color-mix(in srgb, currentColor 28%, transparent);
}

/* 定宽字槽：叠放 ::before sizer 取最长 locale；tabular 减档位残差 */
.app-account-identity-chip__label-stack {
  display: grid;
  justify-items: center;
  font-variant-numeric: tabular-nums;
}

.app-account-identity-chip__sizer,
.app-account-identity-chip__label,
.app-account-identity-chip__slot {
  grid-area: 1 / 1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.app-account-identity-chip__label-stack > .app-account-identity-chip__slot {
  place-self: center center;

  /* 叠在 sizer 格内时取消白空约束，保持加载条几何 */
  white-space: normal;
  font-variant-numeric: normal;
}

.app-account-identity-chip__sizer {
  visibility: hidden;
  pointer-events: none;
}

.app-account-identity-chip__sizer--trial::before {
  content: 'Trial';
}

.app-account-identity-chip__sizer--free::before {
  content: 'Free';
}

.app-account-identity-chip__sizer--pro::before {
  content: 'Pro';
}

.app-account-identity-chip__sizer--trial-zh::before {
  content: '试用';
}

/* confirmed Pro：浅渐变底 + 深色字；trial/Free/unknown/pending 保持中性 */
.app-account-identity-chip--pro {
  color: var(--pro-on-soft);
  background: var(--pro-gradient-soft);
}
</style>
