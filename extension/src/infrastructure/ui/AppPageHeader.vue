<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { resolveAccountIdentityState } from '@/core/identity/account-identity-state'
import {
  isSubscriptionSnapshotFresh,
  SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { openExtensionVaultPage } from '@/infrastructure/browser/extension-pages'
import { openExtensionOptionsPage } from '@/infrastructure/browser/extension-pages'
import { openExtensionAccountSettings } from '@/infrastructure/browser/website-page'
import { t } from '@/infrastructure/i18n/t'
import {
  authSignIn,
  fetchAuthState,
  fetchSubscriptionStatus,
  refreshAuthProfile
} from '@/infrastructure/messaging/background-client'
import AppAccountIdentityChip from '@/infrastructure/ui/AppAccountIdentityChip.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'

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
    /** Side Panel：展示详情导出入口（图标；常驻位，只切 disabled / pressed）。 */
    showDetailExport?: boolean
    /** 有可导出结果卡且未在导出模式时可点。 */
    detailExportEnabled?: boolean
    /** 导出多选进行中：aria-pressed=true，图标位不卸载。 */
    detailExportPressed?: boolean
    /** 导出入口 title / aria（如 Export）。 */
    detailExportLabel?: string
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
    showDetailExport: false,
    detailExportEnabled: false,
    detailExportPressed: false,
    detailExportLabel: '',
    titleHeading: false,
    showIdentityChip: true
  }
)

const emit = defineEmits<{
  /** 打开金库或设置失败时通知父级。 */
  navigateError: [message: string]
  /** 用户显式开新找回线程。 */
  newFind: []
  /** 用户进入详情导出多选。 */
  detailExport: []
}>()

const signedIn = ref(false)
/** 是否已成功读过鉴权态；未成功前不向 resolver 猜 signedIn。 */
const authKnown = ref(false)
/** 首轮鉴权请求已结束（成功或失败）；失败不得把 authKnown 置 true。 */
const authFetchSettled = ref(false)
/** 已登录后首轮订阅拉取已结束（成功或失败）。 */
const subscriptionFetchSettled = ref(false)
/** 安装级试用令牌（无账号） */
const hasInstallTrialToken = ref(false)
const avatarUrl = ref('')
const accountLabel = ref('')
const accountBusy = ref(false)
/** 头像图加载失败时回退图标，避免裂图。 */
const avatarBroken = ref(false)
/** 本机订阅快照（可为空；不新鲜时最多强制再拉一次）。 */
const subscriptionSnapshot = ref<SubscriptionSnapshot | null>(null)

const showVault = computed(() => props.current !== 'vault')
const showSettings = computed(() => props.current !== 'settings')
/** DEV-only：测试工作台入口；生产构建为 false，按钮不渲染。 */
const showProbeConsole = import.meta.env.DEV

/** 无品牌时：有会话标题则占左侧；空闲则整行工具条右对齐。 */
const showSessionTitle = computed(() => !props.showBrand && Boolean(props.sessionTitle?.trim()))
const headerLayoutClass = computed(() => {
  if (props.showBrand) {
    return null
  }
  return showSessionTitle.value ? 'app-page-header--with-session' : 'app-page-header--nav-only'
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
 * 档位尚未可展示：首轮鉴权未结束，或已登录且订阅未 settle。
 * pending 用同几何槽，禁止用 trial/Free/Pro 文案冒充。
 */
const identityPending = computed(() => {
  if (!authFetchSettled.value) {
    return true
  }
  if (!authKnown.value || signedIn.value !== true) {
    return false
  }
  return !subscriptionFetchSettled.value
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

async function refreshProChip(): Promise<void> {
  try {
    const response = await fetchSubscriptionStatus()
    if (!response.ok) {
      return
    }
    let snapshot = response.snapshot
    if (!isSubscriptionSnapshotFresh(snapshot)) {
      try {
        const refreshed = await fetchSubscriptionStatus({ refresh: true })
        if (refreshed.ok) {
          snapshot = refreshed.snapshot
        }
      } catch {
        // 强制刷新失败：保留本次已读到的既有快照，不猜
      }
    }
    subscriptionSnapshot.value = snapshot
  } catch {
    // 读失败保留既有快照，不猜测
  } finally {
    subscriptionFetchSettled.value = true
  }
}

async function refreshAuthChip() {
  try {
    const response = await fetchAuthState()
    // 读失败勿当未登录：否则 absorb/IDB 瞬时错误会把已登录头像打成访客图标
    if (!response.ok) {
      return
    }
    authKnown.value = true
    signedIn.value = response.signedIn
    hasInstallTrialToken.value = response.hasInstallTrialToken === true
    avatarUrl.value = response.avatarUrl?.trim() ?? ''
    accountLabel.value = response.displayName?.trim() || response.email?.trim() || ''
    avatarBroken.value = false

    if (!response.signedIn) {
      return
    }

    // 已登录但本地无头像：补拉一次 getUser（旧 session / refresh 冲掉后的自愈）
    if (!avatarUrl.value) {
      const refreshed = await refreshAuthProfile()
      if (refreshed.ok && refreshed.avatarUrl?.trim()) {
        avatarUrl.value = refreshed.avatarUrl.trim()
        accountLabel.value =
          refreshed.displayName?.trim() || refreshed.email?.trim() || accountLabel.value
        avatarBroken.value = false
      }
    }

    void refreshProChip()
  } catch {
    // 抛错保留既有状态，不猜测未登录
  } finally {
    authFetchSettled.value = true
  }
}

async function handleOpenVault() {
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

/** 打开 DEV 测试工作台；动态 import，避免生产包静态依赖 src/dev。 */
async function handleOpenProbeConsole() {
  if (!import.meta.env.DEV) {
    return
  }
  try {
    const { openProbeConsolePage } = await import('@/dev/probe-console/open-probe-console-page')
    await openProbeConsolePage()
  } catch {
    emit('navigateError', 'Could not open the DEV test workbench.')
  }
}

async function handleOpenAccount() {
  if (accountBusy.value) {
    return
  }
  accountBusy.value = true
  try {
    if (signedIn.value) {
      await openExtensionAccountSettings()
      return
    }
    const response = await authSignIn()
    if (!response.ok) {
      emit('navigateError', t('settings_error_auth_sign_in'))
    }
  } catch {
    emit(
      'navigateError',
      signedIn.value ? t('error_open_account') : t('settings_error_auth_sign_in')
    )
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

function handleDetailExport() {
  if (!props.detailExportEnabled) {
    return
  }
  emit('detailExport')
}

function handleSubscriptionStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local' || !(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY in changes)) {
    return
  }
  void refreshProChip()
}

/** 取消登录态 / 订阅快照订阅。 */
let stopWatchAuthSession: (() => void) | null = null

onMounted(() => {
  void refreshAuthChip()
  stopWatchAuthSession = watchAuthSessionStorage(() => {
    void refreshAuthChip()
  })
  chrome.storage.onChanged.addListener(handleSubscriptionStorageChanged)
})

onUnmounted(() => {
  stopWatchAuthSession?.()
  stopWatchAuthSession = null
  chrome.storage.onChanged.removeListener(handleSubscriptionStorageChanged)
})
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
    <div v-else-if="showSessionTitle" class="app-page-header__session">
      <component
        :is="titleHeading ? 'h1' : 'p'"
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
    </div>
    <!-- Side Panel 空闲：无品牌无会话标题时仍保留唯一 h1（视觉隐藏，布局不变） -->
    <h1 v-else-if="titleHeading" class="app-page-header__visually-hidden">{{ t('app_name') }}</h1>
    <!-- 导航 + 身份胶囊捆成工具行：有会话标题换行时胶囊仍跟 icon 同行，不跟标题跑 -->
    <div v-if="showNav" class="app-page-header__tools">
      <nav class="app-page-header__nav" :aria-label="t('nav_aria_label')">
        <!-- 操作组：本场找相关 -->
        <span
          v-if="showNewFind || showDetailExport"
          class="app-page-header__nav-group app-page-header__nav-group--ops"
        >
          <AppIconButton
            v-if="showNewFind"
            :title="t('nav_new_find')"
            :aria-label="t('nav_new_find')"
            :disabled="!newFindEnabled"
            @click="handleNewFind"
          >
            <AppIcon name="message_circle_plus" size="22px" />
          </AppIconButton>
          <AppIconButton
            v-if="showDetailExport"
            :title="detailExportLabel || t('detail_export_start')"
            :aria-label="detailExportLabel || t('detail_export_start')"
            :disabled="!detailExportEnabled"
            :aria-pressed="detailExportPressed ? 'true' : 'false'"
            @click="handleDetailExport"
          >
            <AppIcon name="download" size="22px" />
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
          <AppIconButton
            v-if="showVault"
            :title="t('nav_vault')"
            :aria-label="t('nav_vault')"
            @click="handleOpenVault"
          >
            <AppIcon name="library_books" size="22px" />
          </AppIconButton>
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

/* 无品牌、无会话：整行工具条靠右 */
.app-page-header--nav-only {
  justify-content: flex-end;
}

/* 无品牌、有会话标题：标题吃左侧剩余宽，工具行靠右；窄宽时标题与工具行整组换行 */
.app-page-header--with-session {
  flex-wrap: wrap;
  justify-content: space-between;
  row-gap: var(--space-2xs);
}

/* basis 让窄宽先整行换行；min-width:0 仍保证标题单行省略 */
.app-page-header--with-session .app-page-header__session {
  flex: 1 1 12rem;
  min-width: 0;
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

/* 导航 + 身份胶囊：同一行；左右与壳 gutter 对称，禁止贴边出血裁切 */
.app-page-header__tools {
  display: flex;
  flex-wrap: wrap;
  flex: 0 1 auto;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  max-width: 100%;
  margin-left: auto;
}

.app-page-header__nav-group {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0;
}

/* 操作组与导航组之间留一小段，组内仍叠热区 */
.app-page-header__nav-group--ops + .app-page-header__nav-group--pages {
  margin-left: var(--space-2xs);
}

/*
 * 身份胶囊：头像 + 档位文案合并；弹性宽，禁止定宽 + overflow 裁字。
 */
.app-page-header__identity-capsule {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  height: 40px;
  margin: 0;
  padding: 0 var(--space-sm) 0 var(--space-2xs);
  border: none;
  border-radius: var(--radius-full);
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface-muted) 12%, transparent);
  cursor: pointer;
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
  background: var(--pro-gradient-soft);
}

.app-page-header__identity-capsule--pro:hover:not(:disabled) {
  /* 压过通用 hover 换底；渐变保留 + inset 轻叠（禁 filter / 几何变换） */
  background: var(--pro-gradient-soft);
  box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--surface-ink) 6%, transparent);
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

.app-page-header__nav {
  display: flex;
  flex-wrap: nowrap;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-2xs);
}

.app-page-header__avatar-wrap {
  position: relative;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  border-radius: 50%;
  line-height: 0;
}

/*
 * Pro 头像环：绝对定位伪元素外扩 2px + mask 挖空成环，不改盒模型 →
 * Pro/非 Pro 零布局偏移。仅 identityState === pro；unknown 不加环（不猜）。
 */
.app-page-header__avatar-wrap--pro::after {
  position: absolute;
  inset: -2px;
  border-radius: 50%;
  background: var(--pro-gradient);
  pointer-events: none;
  content: '';

  /* 只留约 2px 环带；半透明品牌标不会透出整块渐变 */

  /* mask 几何色：用语义 surface-ink，禁止组件直触 Brand Core --ink */
  mask: radial-gradient(
    farthest-side,
    transparent calc(100% - 2px),
    var(--surface-ink) calc(100% - 2px)
  );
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
  padding: 2px;
  object-fit: contain;

  /* 无头像品牌标：中性底，不跟 Accent */
  background: color-mix(in srgb, var(--on-surface) 8%, transparent);
}

/* 空闲 Side Panel：仅 a11y 文档大纲用，不占布局、不可见 */
.app-page-header__visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
  overflow: hidden;

  /* sr-only：clip 已弃用，与 settings-file-input 同口径 */
  clip-path: inset(50%);
}
</style>
