<script setup lang="ts">
/**
 * 官网顶栏身份区：与扩展身份胶囊同口径（头像 + Free/PRO；Pro 炫彩底）。
 * 已登录：胶囊打开下拉；姓名在菜单首行；定价 / 退出为行动项。
 * 档位：缓存命中直接落定；未命中则主动 settle 订阅（不靠整页刷新）。
 * 未登录：保留 Sign in → /login。几何对齐扩展 AppPageHeader §6.2.12。
 */
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { t } from '../i18n/t'
import { getSession } from '../services/auth'
import {
  startWebsiteAuthLiveness,
  type WebsiteAuthLivenessStop
} from '../services/auth-session-liveness'
import { extractProfileFromUserMetadata } from '../services/extension-auth-handoff'
import { isWebsiteLoginPath } from '../services/is-website-login-path'
import {
  clearNavIsProCache,
  readNavIsProCache,
  subscribeNavIsProCacheChanged
} from '../services/nav-pro-badge-cache'
import { settleNavPlan } from '../services/settle-nav-plan'
import { subscribeExtensionAuthChanged } from '../services/ui-bridge'

defineOptions({ name: 'AuthNav' })

const props = defineProps<{
  /**
   * 由 Astro 注入的当前 pathname（SSR/CSR 同源）。
   * 缺省时回退 window（仅客户端孤立挂载 / 测试）。
   */
  pathname?: string
}>()

const user = ref<{ email?: string; avatarUrl?: string; name?: string } | null>(null)
/** 当前会话 userId；换账号时与缓存绑定对拍。 */
const signedInUserId = ref<string | null>(null)
/**
 * 档位：
 * - pending = 缓存未命中且 settle 飞行中（真实未知中间态）
 * - free / pro = 已核实（缓存或 settle / Pricing 写入）
 * - unknown = settle 超时/失败后的诚实落定（退出骨架；不写假 Free 缓存）
 * 官网无安装级 trial 签（trial 仅扩展未登录路径）。
 */
const planState = ref<'pending' | 'free' | 'pro' | 'unknown'>('pending')
const loading = ref(true)
const menuOpen = ref(false)
const menuEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)
const avatarBroken = ref(false)

const MENU_ID = 'yiveno-site-auth-menu'

/**
 * /login 壳不展示 Sign in。
 * 必须用 Astro 传入的 pathname，禁止 SSR 读 window（否则恒 false → hydration mismatch）。
 */
const isLoginPage = computed(() => {
  const fromProp = props.pathname?.trim()
  if (fromProp) {
    return isWebsiteLoginPath(fromProp)
  }
  if (typeof window === 'undefined') {
    return false
  }
  return isWebsiteLoginPath(window.location.pathname)
})

const isPro = computed(() => planState.value === 'pro')
const showAvatarImage = computed(() => Boolean(user.value?.avatarUrl) && !avatarBroken.value)

/** 档位可见文案；pending / unknown 空串（pending 用动画槽，unknown 用静槽）。 */
const planLabel = computed(() => {
  if (planState.value === 'pro') {
    return t('pricing.pro.tier')
  }
  if (planState.value === 'free') {
    return t('pricing.free.tier')
  }
  return ''
})

/** 胶囊读屏：账号 · 姓名 · 档位（pending / unknown 不暴露档位）。 */
const capsuleAriaLabel = computed(() => {
  const name = user.value?.name?.trim() || user.value?.email?.trim() || ''
  const parts = [t('nav.account')]
  if (name) {
    parts.push(name)
  }
  if (planState.value === 'pro') {
    parts.push(t('pricing.pro.tier'))
  } else if (planState.value === 'free') {
    parts.push(t('pricing.free.tier'))
  }
  return parts.join(' · ')
})

let stopLiveness: WebsiteAuthLivenessStop | null = null
let stopExtensionAuth: (() => void) | null = null
let stopNavPlanCache: (() => void) | null = null
/** settle 世代：登出 / 换号时递增，丢弃过期结果。 */
let settleEpoch = 0

function applyPlanFromCache(userId: string): void {
  const cached = readNavIsProCache(userId)
  if (cached === true) {
    planState.value = 'pro'
    return
  }
  if (cached === false) {
    planState.value = 'free'
    return
  }
  planState.value = 'pending'
}

/**
 * 缓存未命中时主动拉订阅落定；超时/失败 → unknown（退出骨架，不写缓存）。
 */
async function settlePlanIfNeeded(accessToken: string, userId: string): Promise<void> {
  if (planState.value !== 'pending') {
    return
  }
  const epoch = ++settleEpoch
  const outcome = await settleNavPlan({ accessToken, userId })
  if (epoch !== settleEpoch || signedInUserId.value !== userId) {
    return
  }
  if (outcome.status === 'ok') {
    planState.value = outcome.isPro ? 'pro' : 'free'
    return
  }
  console.warn('[AuthNav] 档位 settle 失败，退出 pending 骨架', outcome.errorCode)
  planState.value = 'unknown'
}

async function loadAuthNav(): Promise<void> {
  const session = await getSession()
  if (session?.user) {
    const userId = session.user.id
    const prevUserId = signedInUserId.value
    // 换账号：清掉上一账号缓存，避免假 Pro
    if (prevUserId && prevUserId !== userId) {
      settleEpoch += 1
      clearNavIsProCache()
    }
    const profile = extractProfileFromUserMetadata(
      session.user.user_metadata as Record<string, unknown> | undefined
    )
    user.value = {
      email: session.user.email,
      ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
      name: profile.displayName || session.user.email
    }
    signedInUserId.value = userId
    avatarBroken.value = false
    applyPlanFromCache(userId)
    loading.value = false
    if (planState.value === 'pending' && session.access_token) {
      void settlePlanIfNeeded(session.access_token, userId)
    }
  } else {
    settleEpoch += 1
    user.value = null
    signedInUserId.value = null
    planState.value = 'pending'
    avatarBroken.value = false
    loading.value = false
  }
}

/** 是否可用 CSS anchor()（扩展面 148 必有；官网须降级）。 */
function cssAnchorSupported(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    ? CSS.supports('top', 'anchor(bottom)')
    : false
}

function applyAnchorFallbackPosition(): void {
  const root = rootEl.value
  const trigger = triggerEl.value
  const menu = menuEl.value
  if (!root || !trigger || !menu || cssAnchorSupported()) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const gap = 4
  root.style.setProperty('--site-auth-menu-top', `${rect.bottom + gap}px`)
  root.style.setProperty(
    '--site-auth-menu-right',
    `${Math.max(0, window.innerWidth - rect.right)}px`
  )
}

function clearAnchorFallbackPosition(): void {
  const root = rootEl.value
  if (!root) {
    return
  }
  root.style.removeProperty('--site-auth-menu-top')
  root.style.removeProperty('--site-auth-menu-right')
}

function onMenuToggle(event: Event): void {
  const toggle = event as ToggleEvent
  menuOpen.value = toggle.newState === 'open'
  if (menuOpen.value) {
    applyAnchorFallbackPosition()
  } else {
    clearAnchorFallbackPosition()
  }
}

onMounted(() => {
  void loadAuthNav()
  void startWebsiteAuthLiveness(() => {
    settleEpoch += 1
    user.value = null
    signedInUserId.value = null
    planState.value = 'pending'
    clearNavIsProCache()
    void loadAuthNav()
  }).then(stop => {
    stopLiveness = stop
  })
  // 扩展登出/登录时刷新 Nav（同浏览器 UI 桥；可见页才有意义）
  stopExtensionAuth = subscribeExtensionAuthChanged(() => {
    if (document.visibilityState !== 'visible') {
      return
    }
    void loadAuthNav()
  })
  // Pricing 等同页 settle 写缓存时即时落定（sessionStorage 同 tab 无 storage 事件）
  stopNavPlanCache = subscribeNavIsProCacheChanged(detail => {
    if (!signedInUserId.value) {
      return
    }
    if (detail.isPro === null) {
      return
    }
    if (detail.userId && detail.userId !== signedInUserId.value) {
      return
    }
    planState.value = detail.isPro ? 'pro' : 'free'
  })
})

onUnmounted(() => {
  settleEpoch += 1
  clearAnchorFallbackPosition()
  stopLiveness?.()
  stopLiveness = null
  stopExtensionAuth?.()
  stopExtensionAuth = null
  stopNavPlanCache?.()
  stopNavPlanCache = null
})
</script>

<template>
  <div
    ref="rootEl"
    class="auth-nav"
    :data-open="menuOpen ? 'true' : 'false'"
    :data-anchor="cssAnchorSupported() ? 'css' : 'fallback'"
  >
    <!-- loading：同几何胶囊占位（头像 22 + 档位槽），避免 Sign in ↔ 胶囊跳变过大 -->
    <span
      v-if="!isLoginPage && loading"
      class="auth-nav__capsule auth-nav__capsule--skel"
      role="status"
      aria-live="polite"
      :aria-label="t('account.loading')"
    >
      <span class="auth-nav__skel-avatar" aria-hidden="true" />
      <span class="auth-nav__skel-tier" aria-hidden="true" />
    </span>
    <a v-else-if="!isLoginPage && !user" href="/login" class="nav-link auth-nav__guest">
      {{ t('nav.sign_in') }}
    </a>
    <template v-else-if="user">
      <button
        ref="triggerEl"
        type="button"
        class="auth-nav__capsule"
        :class="{ 'auth-nav__capsule--pro': isPro }"
        :popovertarget="MENU_ID"
        :aria-expanded="menuOpen"
        aria-haspopup="menu"
        :aria-controls="MENU_ID"
        :aria-label="capsuleAriaLabel"
        :aria-busy="planState === 'pending' ? 'true' : undefined"
      >
        <span class="auth-nav__avatar-wrap" :class="{ 'auth-nav__avatar-wrap--pro': isPro }">
          <img
            v-if="showAvatarImage"
            :src="user.avatarUrl"
            alt=""
            class="auth-nav__avatar"
            width="22"
            height="22"
            referrerpolicy="no-referrer"
            @error="avatarBroken = true"
          />
          <img
            v-else
            src="/images/logo-mark.svg"
            alt=""
            class="auth-nav__avatar auth-nav__avatar--brand"
            width="22"
            height="22"
            decoding="async"
          />
        </span>
        <span class="auth-nav__tier" aria-hidden="true">
          <span v-if="planState === 'pending'" class="auth-nav__tier-slot" />
          <span
            v-else-if="planState === 'unknown'"
            class="auth-nav__tier-slot auth-nav__tier-slot--settled"
          />
          <span v-else class="auth-nav__tier-label" :class="{ 'auth-nav__tier-label--pro': isPro }">
            {{ planLabel }}
          </span>
        </span>
      </button>

      <div
        :id="MENU_ID"
        ref="menuEl"
        class="auth-nav__menu"
        popover="auto"
        role="menu"
        :aria-label="t('nav.account')"
        @toggle="onMenuToggle"
      >
        <!-- 姓名首行：展示位，非行动项 -->
        <p class="auth-nav__menu-name ui-ellipsis" role="none">{{ user.name }}</p>
        <ul class="auth-nav__menu-list">
          <li role="none">
            <a role="menuitem" class="auth-nav__menu-item" href="/pricing">
              {{ t('footer.pricing') }}
            </a>
          </li>
          <li role="none">
            <a role="menuitem" class="auth-nav__menu-item" href="/logout">
              {{ t('nav.sign_out') }}
            </a>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>

<style scoped>
.auth-nav {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-xs);
  min-width: 0;
}

.auth-nav__guest {
  display: inline-flex;
  align-items: center;
  min-height: 40px; /* 对齐扩展身份胶囊高 AppPageHeader .app-page-header__identity-capsule */
  text-decoration: none;
  color: var(--nav-muted);
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.005em;
}

.auth-nav__guest:hover,
.auth-nav__guest:focus-visible {
  color: var(--nav-fg);
}

.auth-nav__guest:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

/*
 * 身份胶囊几何：对齐扩展 AppPageHeader（设计标准 §6.2.12）
 * 高 40px · 左右 --space-xs · gap --space-2xs · --radius-full · 头像 22px
 * Pro 底 / 白字 / 头像环：共享 --pro-gradient / --pro-on-soft / --pro-avatar-ring（brand.css）
 */
.auth-nav__capsule {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  width: fit-content;
  min-width: 0;
  max-width: 100%;
  height: 40px; /* 同扩展 .app-page-header__identity-capsule */
  margin: 0;
  padding: 0 var(--space-xs);
  border: none;
  border-radius: var(--radius-full);
  /*
   * Free / pending：克制灰洗。扩展用 --on-surface-muted 12%；
   * 官网顶栏 home Hero 反白靠 --nav-muted，同比例以免暗底不可见。
   */
  color: var(--nav-muted);
  background: color-mix(in srgb, var(--nav-muted) 12%, transparent);
  overflow: visible;
  cursor: pointer;
  font: inherit;
}

.auth-nav__capsule:hover:not(:disabled) {
  background: color-mix(in srgb, var(--nav-muted) 18%, transparent);
}

.auth-nav__capsule:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.auth-nav__capsule--pro {
  color: var(--pro-on-soft);
  background: var(--pro-gradient);
}

.auth-nav__capsule--pro:hover:not(:disabled) {
  background: var(--pro-gradient);
  /* 同扩展：炫彩保留 + 白半透明 inset（禁 filter / 几何变换） */
  box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--on-inverse) 10%, transparent);
}

.auth-nav__capsule--skel {
  cursor: default;
  pointer-events: none;
}

.auth-nav__skel-avatar {
  width: 22px; /* 同扩展头像直径 */
  height: 22px;
  border-radius: 50%;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--nav-muted) 28%, transparent);
  opacity: 0.85;
  animation: auth-nav-skel var(--motion-duration-skel) ease-in-out infinite;
}

.auth-nav__skel-tier {
  display: block;
  width: 2.75rem; /* 同扩展 AppAccountIdentityChip pending 槽宽 */
  height: 0.625rem;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--nav-muted) 28%, transparent);
  opacity: 0.85;
  animation: auth-nav-skel var(--motion-duration-skel) ease-in-out infinite;
}

.auth-nav__avatar-wrap {
  position: relative;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  border-radius: 50%;
  line-height: 0;
  overflow: visible;
}

/* Pro 头像环：同扩展 ::after + mask；token --pro-avatar-ring */
.auth-nav__avatar-wrap--pro::after {
  position: absolute;
  inset: -2px;
  border-radius: 50%;
  background: var(--pro-avatar-ring);
  pointer-events: none;
  content: '';

  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px));
}

.auth-nav__avatar {
  display: block;
  width: 22px; /* 同扩展 .app-page-header__avatar */
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  box-sizing: border-box;
}

.auth-nav__avatar--brand {
  padding: var(--space-3xs); /* 同扩展 brand fallback */
  object-fit: contain;
  background: color-mix(in srgb, var(--nav-muted) 12%, transparent);
}

.auth-nav__tier {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.75rem;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  white-space: nowrap;
}

.auth-nav__tier-slot {
  display: block;
  box-sizing: border-box;
  width: 2.75rem;
  height: 0.625rem;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, currentColor 28%, transparent);
}

/* settle 失败/超时：同几何静槽，禁无限骨架动画 */
.auth-nav__tier-slot--settled {
  background: color-mix(in srgb, currentColor 14%, transparent);
  opacity: 0.55;
}

.auth-nav__tier-label--pro {
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.08em; /* 同扩展大写 PRO 字距 */
  text-transform: uppercase;
  color: inherit;
}

.nav-link {
  text-decoration: none;
  color: var(--nav-muted);
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.005em;
}

/* 下拉：对齐 WebsiteLanguageSwitcher 纸面浮层 + popover=auto */
.auth-nav__menu {
  margin: 0;
  inset: auto;
  top: var(--site-auth-menu-top, auto);
  right: var(--site-auth-menu-right, auto);
  bottom: auto;
  left: auto;
  z-index: calc(var(--z-nav) + 5);
  min-width: 11.5rem;
  max-width: min(18rem, calc(100vw - 2 * var(--space-md)));
  padding: var(--space-sm) var(--space-xs) var(--space-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-md);
  color: var(--on-surface);
}

@supports (top: anchor(bottom)) {
  .auth-nav__menu {
    position-anchor: auto;
    top: calc(anchor(bottom) + var(--space-xs));
    right: anchor(right);
    bottom: auto;
  }
}

.auth-nav__menu-name {
  margin: 0 var(--space-xs) var(--space-xs);
  padding-bottom: var(--space-xs);
  border-bottom: 1px solid var(--border);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.auth-nav__menu-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
}

.auth-nav__menu-item {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--text-body);
  font-weight: 450;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}

.auth-nav__menu-item:hover,
.auth-nav__menu-item:focus-visible {
  background: color-mix(in srgb, var(--sage) 14%, transparent);
}

.auth-nav__menu-item:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

@keyframes auth-nav-skel {
  0%,
  100% {
    opacity: 0.55;
  }

  50% {
    opacity: 0.95;
  }
}

@media (prefers-reduced-motion: reduce) {
  .auth-nav__skel-avatar,
  .auth-nav__skel-tier {
    animation: none;
  }
}
</style>
