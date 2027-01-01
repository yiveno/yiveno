<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { resolveAccountIdentityState } from '@/core/identity/account-identity-state'
import type { AccountContextData } from '@/core/data-service/account-context'
import { DEVICE_SESSION_STORAGE_KEY, DeviceSessionSchema } from '@/core/identity/device-session'
import {
  TRIAL_TOKEN_SESSION_STORAGE_KEY,
  TrialTokenSessionSchema
} from '@/core/identity/trial-token-session'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { openExtensionVaultPage } from '@/infrastructure/browser/extension-pages'
import { openExtensionOptionsPage } from '@/infrastructure/browser/extension-pages'
import { openExtensionAccountSettings } from '@/infrastructure/browser/website-page'
import { useResource } from '@/infrastructure/data-service/use-resource'
import { t } from '@/infrastructure/i18n/t'
import AppAccountIdentityChip from '@/ui/AppAccountIdentityChip.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppVaultSessionBadge from '@/ui/AppVaultSessionBadge.vue'

defineOptions({ name: 'AppPageHeader' })

const props = withDefaults(
  defineProps<{
    /** 当前页面对应导航项；该入口不展示，避免自跳。 */
    current?: 'vault' | 'settings' | 'none'
    /** Side Panel：展示「新找一轮」入口（图标 + title/aria）。 */
    showNewFind?: boolean
    /** 有活动线程时可点；空壳时禁用。 */
    newFindEnabled?: boolean
    /**
     * 是否展示右侧导航（账号 / 金库 / 设置 / DEV）。
     * Getting Started 等首跑激活页可关，避免首屏 chrome 抢注意力。
     */
    showNav?: boolean
    /**
     * 是否展示左侧 logo + 产品名。
     * Side Panel 默认关：Chrome 面板标题已有品牌，再放会重复；无品牌时导航右对齐。
     */
    showBrand?: boolean
    /** Side Panel：本场找回会话标题（字面；无品牌时占左侧）。 */
    sessionTitle?: string | null
    /** 标题前缀（可见 This find / 这次找回）。 */
    sessionTitleLabel?: string | null
    /** 标题 a11y（This find: …）。 */
    sessionTitleAria?: string | null
    /**
     * 为 true 时品牌文案 / 会话标题渲染为 h1（视觉 class 不变）。
     * Side Panel 主壳传 true；其它页保持默认，避免重复 h1。
     */
    titleHeading?: boolean
    /**
     * 是否展示页头身份胶囊（头像 + trial/Free/Pro 档位合并）。
     * 有导航的顶栏默认开：Side Panel / Vault / Settings / Detail / Review 统一右上角。
     * 关时仍保留独立账号头像入口；Pro 头像渐变环不受本开关影响。
     */
    showIdentityChip?: boolean
    /**
     * Side Panel 本展开会话划选保存成功条数；>0 时金库 icon 右下角 +N。
     * 其它页保持 0。
     */
    vaultSessionSaveCount?: number
  }>(),
  {
    current: 'none',
    showNewFind: false,
    newFindEnabled: false,
    showNav: true,
    showBrand: true,
    sessionTitle: null,
    sessionTitleLabel: null,
    sessionTitleAria: null,
    titleHeading: false,
    showIdentityChip: true,
    vaultSessionSaveCount: 0
  }
)

const emit = defineEmits<{
  /** 打开金库或设置失败时通知父级。 */
  navigateError: [message: string]
  /** 用户显式开新找回线程。 */
  newFind: []
  /** 未登录点身份：父级走 authSignIn（ui 不直连 messaging）。 */
  signIn: []
  /** DEV 打开探针台：父级动态 import（ui 不直连 debug）。 */
  openProbeConsole: []
  /** 点击金库入口（打开前）；Side Panel 用以清零会话角标。 */
  vaultEntryClick: []
}>()

const signedIn = ref(false)
/** 本地 device/trial 已读完；未完成前不向 resolver 猜 signedIn。 */
const authKnown = ref(false)
/** 首帧本地身份读已结束（成功或失败）；失败不得把 authKnown 置 true。 */
const authHydrated = ref(false)
/** 安装级试用令牌（无账号） */
const hasInstallTrialToken = ref(false)
const avatarUrl = ref('')
const accountLabel = ref('')
const accountBusy = ref(false)
/** 头像图加载失败时回退图标，避免裂图。 */
const avatarBroken = ref(false)

/** account.context：首帧只读 storage；后台经 SW 协调核刷新。 */
const accountContext = useResource<AccountContextData>('account.context')

/** 由 context 信封派生订阅快照；无信封 / 字段未知 → null（不猜 Free）。 */
const subscriptionSnapshot = computed((): SubscriptionSnapshot | null => {
  const envelope = accountContext.envelope.value
  const sub = envelope?.data.subscription
  if (!envelope || !sub) {
    return null
  }
  return {
    isPro: sub.isPro,
    tier: sub.tier,
    status: sub.status,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    fetchedAt: new Date(envelope.fetchedAtMs).toISOString(),
    planId: sub.planId ?? null
  }
})

const showVault = computed(() => props.current !== 'vault')
const showSettings = computed(() => props.current !== 'settings')
/** DEV-only：测试工作台入口；生产构建为 false，按钮不渲染。 */
const showProbeConsole = import.meta.env.DEV

/** 无品牌时：有会话标题则填左侧槽；空标题仍挂同几何槽（H21，禁晚挂推顶栏高）。 */
const showSessionTitle = computed(() => !props.showBrand && Boolean(props.sessionTitle?.trim()))
const headerLayoutClass = computed(() => {
  if (props.showBrand) {
    return null
  }
  // Side Panel 等无品牌页：恒 with-session，空槽 data-empty 收窄，禁 nav-only↔session 布局跳变
  return 'app-page-header--with-session'
})

const showAvatarImage = computed(
  () => signedIn.value && Boolean(avatarUrl.value) && !avatarBroken.value
)

/** 账号中性身份签；auth 未就绪时传 null，避免猜态。 */
const identityState = computed(() =>
  resolveAccountIdentityState({
    signedIn: authKnown.value ? signedIn.value : null,
    snapshot: subscriptionSnapshot.value,
    hasInstallTrialToken: authKnown.value ? hasInstallTrialToken.value : null
  })
)

/**
 * 档位尚未可展示：本地身份未 hydrate，或已登录但 context 仍 unknown（超 maxStale / miss）。
 * pending 用同几何槽，禁止用 trial/Free/Pro 文案冒充；不猜 Free。
 */
const identityPending = computed(() => {
  if (!authHydrated.value || !accountContext.hydrated.value) {
    return true
  }
  if (!authKnown.value || signedIn.value !== true) {
    return false
  }
  return accountContext.freshness.value === 'unknown' || subscriptionSnapshot.value === null
})

/** 扩展包内 logo：浅色保持主标；深色切 mono-dark（跟随系统，零布局偏移）。 */
const brandLogoLightUrl = chrome.runtime.getURL('images/logo-mark.svg')
const brandLogoDarkUrl = chrome.runtime.getURL('images/logo-mark-mono-dark.svg')

const accountTitle = computed(() => {
  if (identityPending.value || !authKnown.value) {
    return t('nav_account')
  }
  if (!signedIn.value) {
    return t('nav_sign_in')
  }
  const parts = [t('nav_account')]
  if (accountLabel.value) {
    parts.push(accountLabel.value)
  }
  if (identityState.value === 'trial') {
    parts.push(t('account_identity_trial'))
  } else if (identityState.value === 'free') {
    parts.push(t('settings_subscription_tier_free'))
  } else if (identityState.value === 'pro') {
    parts.push(t('settings_subscription_tier_pro'))
  }
  return parts.join(' · ')
})

/**
 * 首帧只读 chrome.storage.local（零网络、零 IPC 等待）。
 * device_session → 头像/登录；trial → 试用签；Pro 来自 account.context 信封。
 */
async function hydrateIdentityFromLocalStorage(): Promise<void> {
  try {
    const bag = await chrome.storage.local.get([
      DEVICE_SESSION_STORAGE_KEY,
      TRIAL_TOKEN_SESSION_STORAGE_KEY
    ])
    const deviceParsed = DeviceSessionSchema.safeParse(bag[DEVICE_SESSION_STORAGE_KEY])
    const trialParsed = TrialTokenSessionSchema.safeParse(bag[TRIAL_TOKEN_SESSION_STORAGE_KEY])
    authKnown.value = true
    if (deviceParsed.success) {
      signedIn.value = true
      avatarUrl.value = deviceParsed.data.avatarUrl?.trim() ?? ''
      accountLabel.value =
        deviceParsed.data.displayName?.trim() || deviceParsed.data.email?.trim() || ''
      avatarBroken.value = false
      hasInstallTrialToken.value = false
    } else {
      signedIn.value = false
      avatarUrl.value = ''
      accountLabel.value = ''
      hasInstallTrialToken.value = trialParsed.success
    }
  } catch {
    // 读失败保留既有状态，不猜测未登录；不置 authKnown
  } finally {
    authHydrated.value = true
  }
}

const vaultButtonLabel = computed(() => {
  const n = Math.max(0, Math.trunc(props.vaultSessionSaveCount))
  if (n <= 0) {
    return t('nav_vault')
  }
  return t('nav_vault_session_saves', [String(n)])
})

async function handleOpenVault() {
  emit('vaultEntryClick')
  try {
    await openExtensionVaultPage()
  } catch {
    emit('navigateError', t('error_open_vault'))
  }
}

async function handleOpenSettings() {
  try {
    await openExtensionOptionsPage()
  } catch {
    emit('navigateError', t('error_open_settings'))
  }
}

/** 打开 DEV 测试工作台：上交 pages。 */
function handleOpenProbeConsole() {
  if (!import.meta.env.DEV) {
    return
  }
  emit('openProbeConsole')
}

async function handleOpenAccount() {
  if (accountBusy.value) {
    return
  }
  if (!signedIn.value) {
    emit('signIn')
    return
  }
  accountBusy.value = true
  try {
    await openExtensionAccountSettings()
  } catch {
    emit('navigateError', t('error_open_account'))
  } finally {
    accountBusy.value = false
  }
}

function handleNewFind() {
  if (!props.newFindEnabled) {
    return
  }
  emit('newFind')
}

/** 取消登录态订阅。 */
let stopWatchAuthSession: (() => void) | null = null

onMounted(() => {
  void hydrateIdentityFromLocalStorage()
  stopWatchAuthSession = watchAuthSessionStorage(() => {
    void hydrateIdentityFromLocalStorage()
  })
})

onUnmounted(() => {
  stopWatchAuthSession?.()
  stopWatchAuthSession = null
})

// 刷新统一归 useResource（挂载 / 切 active）；退登·换号·清缓存删除信封时零请求、同几何未知态
</script>

<template>
  <div class="app-page-header" :class="headerLayoutClass">
    <div v-if="showBrand" class="app-page-header__brand-row">
      <span class="app-page-header__logo-picture" aria-hidden="true">
        <img
          class="app-page-header__logo app-page-header__logo--light"
          :src="brandLogoLightUrl"
          alt=""
          width="20"
          height="20"
          decoding="async"
        />
        <img
          class="app-page-header__logo app-page-header__logo--dark"
          :src="brandLogoDarkUrl"
          alt=""
          width="20"
          height="20"
          decoding="async"
        />
      </span>
      <component :is="titleHeading ? 'h1' : 'p'" class="app-page-header__brand">{{
        t('app_name')
      }}</component>
    </div>
    <!--
      H21：无品牌时会话槽恒挂——空/满同几何；标题晚到只填充，禁 v-else-if 晚插推顶栏。
      空槽内仍放 visually-hidden h1（a11y 大纲），不占流。
    -->
    <div
      v-if="!showBrand"
      class="app-page-header__session"
      data-testid="app-page-header-session-slot"
      :data-empty="showSessionTitle ? 'false' : 'true'"
    >
      <component
        :is="titleHeading ? 'h1' : 'p'"
        v-if="showSessionTitle"
        class="app-page-header__session-heading"
        :role="titleHeading ? undefined : 'status'"
        :aria-label="sessionTitleAria || undefined"
      >
        <span v-if="sessionTitleLabel" class="app-page-header__session-label">
          {{ sessionTitleLabel }}
        </span>
        <span class="app-page-header__session-title" :title="sessionTitle || undefined">{{
          sessionTitle
        }}</span>
      </component>
      <h1 v-else-if="titleHeading" class="ui-visually-hidden app-page-header__visually-hidden">
        {{ t('app_name') }}
      </h1>
    </div>
    <!-- 导航 + 身份胶囊捆成工具行：有会话标题换行时胶囊仍跟 icon 同行，不跟标题跑 -->
    <div v-if="showNav" class="app-page-header__tools">
      <nav class="app-page-header__nav" :aria-label="t('nav_aria_label')">
        <!-- 操作组：本场找相关 -->
        <span v-if="showNewFind" class="app-page-header__nav-group app-page-header__nav-group--ops">
          <AppIconButton
            :title="t('nav_new_find')"
            :aria-label="t('nav_new_find')"
            :disabled="!newFindEnabled"
            @click="handleNewFind"
          >
            <AppIcon name="message_circle_plus" size="22px" />
          </AppIconButton>
        </span>
        <!-- 导航组：跨页入口；无身份胶囊时账号入口也在此 -->
        <span class="app-page-header__nav-group app-page-header__nav-group--pages">
          <AppIconButton
            v-if="!showIdentityChip"
            :title="accountTitle"
            :aria-label="accountTitle"
            :disabled="accountBusy"
            @click="handleOpenAccount"
          >
            <span
              class="app-page-header__avatar-wrap"
              :class="{ 'app-page-header__avatar-wrap--pro': identityState === 'pro' }"
            >
              <img
                v-if="showAvatarImage"
                class="app-page-header__avatar"
                :src="avatarUrl"
                alt=""
                width="22"
                height="22"
                referrerpolicy="no-referrer"
                @error="avatarBroken = true"
              />
              <span v-else-if="signedIn" class="app-page-header__avatar-picture" aria-hidden="true">
                <img
                  class="app-page-header__avatar app-page-header__avatar--brand app-page-header__logo--light"
                  :src="brandLogoLightUrl"
                  alt=""
                  width="22"
                  height="22"
                  decoding="async"
                />
                <img
                  class="app-page-header__avatar app-page-header__avatar--brand app-page-header__logo--dark"
                  :src="brandLogoDarkUrl"
                  alt=""
                  width="22"
                  height="22"
                  decoding="async"
                />
              </span>
              <AppIcon v-else name="account_circle" size="22px" />
            </span>
          </AppIconButton>
          <span v-if="showVault" class="app-page-header__vault-wrap">
            <AppIconButton
              :title="vaultButtonLabel"
              :aria-label="vaultButtonLabel"
              data-testid="app-page-header-vault"
              @click="handleOpenVault"
            >
              <AppIcon name="library_books" size="22px" />
            </AppIconButton>
            <AppVaultSessionBadge :count="vaultSessionSaveCount" />
          </span>
          <AppIconButton
            v-if="showSettings"
            :title="t('nav_settings')"
            :aria-label="t('nav_settings')"
            @click="handleOpenSettings"
          >
            <AppIcon name="settings" size="22px" />
          </AppIconButton>
          <span v-if="showProbeConsole" class="app-page-header__dev-only">
            <AppIconButton
              :title="t('nav_probe_workbench')"
              :aria-label="t('nav_probe_workbench')"
              @click="handleOpenProbeConsole"
            >
              <AppIcon name="package" size="22px" />
            </AppIconButton>
          </span>
        </span>
      </nav>
      <!-- Side Panel：头像 + 档位合并为单个身份胶囊（可点进账号）；禁贴边出血裁切 -->
      <button
        v-if="showIdentityChip"
        type="button"
        class="app-page-header__identity-capsule"
        :class="{ 'app-page-header__identity-capsule--pro': identityState === 'pro' }"
        :title="accountTitle"
        :aria-label="accountTitle"
        :aria-busy="identityPending ? 'true' : undefined"
        :disabled="accountBusy"
        @click="handleOpenAccount"
      >
        <span
          class="app-page-header__avatar-wrap"
          :class="{ 'app-page-header__avatar-wrap--pro': identityState === 'pro' }"
        >
          <img
            v-if="showAvatarImage"
            class="app-page-header__avatar"
            :src="avatarUrl"
            alt=""
            width="22"
            height="22"
            referrerpolicy="no-referrer"
            @error="avatarBroken = true"
          />
          <span v-else-if="signedIn" class="app-page-header__avatar-picture" aria-hidden="true">
            <img
              class="app-page-header__avatar app-page-header__avatar--brand app-page-header__logo--light"
              :src="brandLogoLightUrl"
              alt=""
              width="22"
              height="22"
              decoding="async"
            />
            <img
              class="app-page-header__avatar app-page-header__avatar--brand app-page-header__logo--dark"
              :src="brandLogoDarkUrl"
              alt=""
              width="22"
              height="22"
              decoding="async"
            />
          </span>
          <AppIcon v-else name="account_circle" size="22px" />
        </span>
        <AppAccountIdentityChip
          :state="identityState"
          :pending="identityPending"
          variant="pill"
          embedded
        />
      </button>
    </div>
  </div>
</template>

<style scoped>
.app-page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
  max-width: 100%;
  container-type: inline-size;
  container-name: page-header;
}

/* 无品牌、无会话：整行工具条靠右（遗留；Side Panel 已恒 with-session） */
.app-page-header--nav-only {
  justify-content: flex-end;
}

/*
 * 无品牌会话槽：标题吃左侧剩余宽，工具行靠右。
 * H21：nowrap 单行 + 标题省略，禁 wrap 跃第二行推整壳顶距（CLS 0.229 源）。
 */
.app-page-header--with-session {
  flex-wrap: nowrap;
  justify-content: space-between;
  align-items: center;
  min-width: 0;
}

/* 有标题：吃剩余宽并单行省略；空槽收窄为零宽，不挤工具行 */
.app-page-header--with-session .app-page-header__session:not([data-empty='true']) {
  flex: 1 1 12rem;
  min-width: 0;
}

.app-page-header--with-session .app-page-header__session[data-empty='true'] {
  flex: 0 0 0;
  width: 0;
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
}

.app-page-header__brand-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
}

.app-page-header__session {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
}

/*
 * 导航 + 身份胶囊：同一行；左右与壳 gutter 对称，禁止贴边出血裁切。
 * nowrap：禁身份 settle / 档位撑宽后 tools 换行推高顶栏（连带 composer/dock 同移 CLS）。
 * 宿主可覆写 --app-page-header-tools-column-gap（Side Panel 顶栏收紧）。
 */
.app-page-header__tools {
  display: flex;
  flex-wrap: nowrap;
  flex: 0 1 auto;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2xs);
  column-gap: var(--app-page-header-tools-column-gap, var(--space-2xs));
  min-width: 0;
  max-width: 100%;
  margin-left: auto;
}

.app-page-header__nav-group {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;

  /* 相邻 icon 钮视觉间距 4（热区 32；禁 gap:0 叠边造成「四周空、钮间远」） */
  gap: var(--space-2xs);
}

/* 金库入口：角标叠右下角，不占工具行宽 */
.app-page-header__vault-wrap {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  overflow: visible;
}

/* 操作组与导航组之间再留一段（组内已有 --space-2xs） */
.app-page-header__nav-group--ops + .app-page-header__nav-group--pages {
  margin-left: var(--space-2xs);
}

/*
 * 身份胶囊（修正十一）：内容自适应收紧；左右内边距对称 --space-xs（8px）；
 * 头像↔档位 gap --space-2xs；高/头像/渐变/字形不变。
 */
.app-page-header__identity-capsule {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: fit-content;
  min-width: 0;
  max-width: 100%;
  height: 40px;
  margin: 0;
  padding: 0 var(--space-xs);
  border: none;
  border-radius: var(--radius-full);
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface-muted) 12%, transparent);
  cursor: pointer;

  /* Pro 头像环 ::after 外扩 2px；禁止 hidden 裁环 */
  overflow: visible;
}

.app-page-header__identity-capsule:hover:not(:disabled) {
  background: color-mix(in srgb, var(--on-surface-muted) 18%, transparent);
}

.app-page-header__identity-capsule:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.app-page-header__identity-capsule:disabled {
  cursor: default;
  filter: var(--disabled-filter);
}

.app-page-header__identity-capsule--pro {
  color: var(--pro-on-soft);
  background: var(--pro-gradient);
}

.app-page-header__identity-capsule--pro:hover:not(:disabled) {
  /* 压过通用 hover 换底；炫彩保留 + 白半透明 inset（禁 filter / 几何变换） */
  background: var(--pro-gradient);
  box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--on-inverse) 10%, transparent);
}

/*
 * 窄栏（≤320px）：藏 DEV 等次要入口，保证身份胶囊不被挤没。
 * 360px 生产构建（无 DEV）布局不回退。
 */
@container page-header (max-width: 320px) {
  .app-page-header__dev-only {
    display: none;
  }

  .app-page-header__identity-capsule {
    flex-shrink: 0;
  }
}

.app-page-header__session-heading {
  display: flex;
  flex: 1 1 auto;
  align-items: baseline;
  gap: var(--space-2xs);
  min-width: 0;
  margin: 0;
  line-height: var(--leading-snug);
}

.app-page-header__session-label {
  flex-shrink: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  color: var(--on-surface-muted);
}

.app-page-header__session-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-semibold);
  white-space: nowrap;
  color: var(--on-surface);
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-page-header__logo-picture {
  display: block;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  line-height: 0;
}

.app-page-header__logo {
  display: block;
  width: 20px;
  height: 20px;
  object-fit: contain;
}

/*
 * Logo 跟 documentElement data-color-scheme（单点判定），不跟系统媒体。
 * 须压过 `.app-page-header__avatar { display: block }`：头像区 brand fallback
 * 同时挂 logo--light/dark，若特异性不够会双标叠出半透明 Y 痕迹。
 */
.app-page-header__logo--dark,
.app-page-header__avatar.app-page-header__logo--dark {
  display: none;
}

:global(:root[data-color-scheme='dark']) .app-page-header__logo--light,
:global(:root[data-color-scheme='dark']) .app-page-header__avatar.app-page-header__logo--light {
  display: none;
}

:global(:root[data-color-scheme='dark']) .app-page-header__logo--dark,
:global(:root[data-color-scheme='dark']) .app-page-header__avatar.app-page-header__logo--dark {
  display: block;
}

.app-page-header__avatar-picture {
  display: block;
  width: 22px;
  height: 22px;
  line-height: 0;
}

.app-page-header__brand {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--on-surface-muted);
}

/* 宿主可覆写 --app-page-header-nav-gap（Side Panel 顶栏压到 0） */
.app-page-header__nav {
  display: flex;
  flex-wrap: nowrap;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--app-page-header-nav-gap, var(--space-2xs));
}

.app-page-header__avatar-wrap {
  position: relative;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  border-radius: 50%;
  line-height: 0;
  overflow: visible;
}

/*
 * Pro 头像环（修正十）：白半透明描边环；伪元素外扩 + mask，不改盒模型 →
 * Pro/非 Pro 零布局偏移。仅 identityState === pro；unknown 不加环（不猜）。
 * mask 停色须实色 #000（禁 mask 内嵌套 var()）。
 */
.app-page-header__avatar-wrap--pro::after {
  position: absolute;
  inset: -2px;
  border-radius: 50%;
  background: var(--pro-avatar-ring);
  pointer-events: none;
  content: '';
  mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px));
}

.app-page-header__avatar {
  display: block;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
}

.app-page-header__avatar--brand {
  box-sizing: border-box;
  padding: var(--space-3xs);
  object-fit: contain;

  /* 无头像品牌标：中性底，不跟 Accent */
  background: color-mix(in srgb, var(--on-surface) 8%, transparent);
}

/* 空闲 Side Panel：仅 a11y 文档大纲用，不占布局、不可见 */
</style>
