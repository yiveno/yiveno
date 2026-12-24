<script setup lang="ts">
/**
 * 账号档位签：trial / free / pro 出真实文案；unknown 不出档位文案。
 * pending = 异步未 settle → 同几何加载占位（禁用 trial 等猜测值冒充）。
 * 已 settle：独立 pill 留 icon 槽 + sizer；embedded 藏 icon 槽、字槽 sizer 锁三态零位移。
 * Pro（修正十）：大写 PRO + 炫彩渐变底；不挂云/星/皇冠；嵌胶囊底由外层承担。
 */
import { computed } from 'vue'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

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
     * 嵌进页头身份胶囊：去自有底；字槽 + icon 槽几何与独立 pill 对齐。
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

/** 仅 confirmed 档位出文案；unknown / pending 为空。可见 Pro 经 CSS 大写为 PRO。 */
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
 * 档位小图标：仅 trial / free（本机 / 无云同步示意）。
 * Pro 不挂功能图标（云同步只是权益之一；身份 = 炫彩渐变 + PRO）；槽仍占位 → 零位移。
 */
const iconName = computed((): AppIconName | null => {
  if (props.pending || props.state === 'unknown' || props.state === 'pro') {
    return null
  }
  switch (props.state) {
    case 'trial':
      return 'smartphone'
    case 'free':
      return 'user'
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
/** confirmed Pro：挂 --pro（大写 + 白字）；独立 pill 炫彩底，嵌胶囊底由外层承担。 */
const isPro = computed(() => props.state === 'pro' && !props.pending)
</script>

<template>
  <span
    class="app-account-identity-chip"
    :class="{
      'app-account-identity-chip--unknown': isUnresolved && !showLoadingSlot,
      'app-account-identity-chip--pending': showLoadingSlot,
      'app-account-identity-chip--tab': isTab,
      'app-account-identity-chip--embedded': isEmbedded,
      'app-account-identity-chip--pro': isPro
    }"
    :role="isUnresolved || isEmbedded ? undefined : 'status'"
    :aria-label="isUnresolved || isEmbedded ? undefined : ariaLabel"
    :aria-hidden="isUnresolved || isEmbedded ? true : undefined"
    :aria-busy="showLoadingSlot ? 'true' : undefined"
  >
    <!--
      DEF-01：图标槽恒在（14px）；Pro 空槽、trial/free 填 icon；pending/unknown 空槽。
      禁 ready 突插 / 套餐切换挤宽。
    -->
    <span class="app-account-identity-chip__icon-slot" aria-hidden="true">
      <AppIcon v-if="iconName" :name="iconName" :size="14" />
    </span>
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

  /* 独立 pill：内容自适应；左右 --space-xs 等距（约 8px） */
  width: fit-content;
  min-width: 0;
  height: 22px;
  padding: 0 var(--space-xs);
  border-radius: var(--radius-full);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  text-align: center;
  white-space: nowrap;
  color: var(--on-surface-muted);

  /* Free / trial：克制中性灰洗 */
  background: color-mix(in srgb, var(--on-surface-muted) 12%, transparent);
}

.app-account-identity-chip__icon-slot {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 14px;
  height: 14px;
}

/*
 * 独立 pill：icon 槽恒占 14px（Pro/pending/unknown 空槽）→ 套餐切换零横跳。
 * 禁 :has(svg) 藏空槽（曾致 Free→PRO 撑宽 CLS）。
 */

.app-account-identity-chip--tab {
  width: 3.5rem;
  height: 40px;
  border-radius: var(--radius-full) 0 0 var(--radius-full);
}

/*
 * 嵌进身份胶囊：透明底；藏 icon 槽（头像已在胶囊内）；
 * 字槽靠 sizer 网格锁 Trial/Free/PRO/试用 最大宽 → unknown/pending→档位只填充。
 */
.app-account-identity-chip--embedded {
  gap: 0;
  width: fit-content;
  min-width: 0;
  height: auto;
  padding: 0;
  border-radius: 0;
  color: inherit;
  background: transparent;
}

.app-account-identity-chip--embedded .app-account-identity-chip__icon-slot {
  display: none;
}

.app-account-identity-chip--unknown {
  color: transparent;
  background: transparent;
}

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

.app-account-identity-chip__label-stack {
  display: grid;
  justify-items: center;

  /* sizer 定宽：unknown/pending 空文案不得坍成 0 再 settle 撑开 */
  width: max-content;
  min-width: max-content;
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
  white-space: normal;
  font-variant-numeric: normal;
}

.app-account-identity-chip__sizer {
  display: block;
  visibility: hidden;
  pointer-events: none;
}

/*
 * 独立签：sizer 仍参与定宽（与 icon 槽一起锁 Free/Trial/PRO）；
 * 禁再 display:none（曾致 pending/unknown→档位或 Free→PRO 横跳）。
 */

.app-account-identity-chip__sizer--trial::before {
  content: 'Trial';
}

.app-account-identity-chip__sizer--free::before {
  content: 'Free';
}

/* 与可见大写 PRO + 0.08em 字距同宽 */
.app-account-identity-chip__sizer--pro::before {
  letter-spacing: 0.08em;
  content: 'PRO';
}

.app-account-identity-chip__sizer--trial-zh::before {
  content: '试用';
}

/*
 * confirmed Pro：白字 semibold 大写 PRO；独立 pill 炫彩底；
 * embedded 透明底（继承胶囊白字），不叠第二层渐变。
 */
.app-account-identity-chip--pro {
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--pro-on-soft);
  background: var(--pro-gradient);
}

/*
 * 独立 Pro pill：无功能图标 → 藏空 icon 槽，左右 --space-xs 视觉等距。
 * 不用 :has(svg)（DEF-01）；Free/trial 仍留槽；字槽 sizer 锁文案宽。
 */
.app-account-identity-chip--pro:not(.app-account-identity-chip--embedded) {
  gap: 0;
}

.app-account-identity-chip--pro:not(.app-account-identity-chip--embedded)
  .app-account-identity-chip__icon-slot {
  display: none;
}

/* letter-spacing 尾随空白拉偏右缘：抵消后与左侧 padding 视觉对称 */
.app-account-identity-chip--pro:not(.app-account-identity-chip--embedded)
  .app-account-identity-chip__label {
  margin-inline-end: -0.08em;
}

.app-account-identity-chip--pro.app-account-identity-chip--embedded {
  color: inherit;
  background: transparent;
}
</style>
