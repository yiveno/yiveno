<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { t } from '../i18n/t'
import { getSession } from '../services/auth'
import {
  startWebsiteAuthLiveness,
  type WebsiteAuthLivenessStop
} from '../services/auth-session-liveness'
import { extractProfileFromUserMetadata } from '../services/extension-auth-handoff'
import { isWebsiteLoginPath } from '../services/is-website-login-path'
import { clearNavIsProCache, readNavIsProCache } from '../services/nav-pro-badge-cache'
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
/** Pro 时顶栏头像 1px Sage 环；优先读会话缓存，不对账堵导航。 */
const isPro = ref(false)
const loading = ref(true)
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
let stopLiveness: WebsiteAuthLivenessStop | null = null
let stopExtensionAuth: (() => void) | null = null

function applyProFromCache(): void {
  const cached = readNavIsProCache()
  isPro.value = cached === true
}

async function loadAuthNav(): Promise<void> {
  const session = await getSession()
  if (session?.user) {
    const profile = extractProfileFromUserMetadata(
      session.user.user_metadata as Record<string, unknown> | undefined
    )
    user.value = {
      email: session.user.email,
      ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
      name: profile.displayName || session.user.email
    }
    applyProFromCache()
  } else {
    user.value = null
    isPro.value = false
  }
  loading.value = false
}

onMounted(() => {
  void loadAuthNav()
  void startWebsiteAuthLiveness(() => {
    user.value = null
    isPro.value = false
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
})

onUnmounted(() => {
  stopLiveness?.()
  stopLiveness = null
  stopExtensionAuth?.()
  stopExtensionAuth = null
})
</script>

<template>
  <div class="auth-nav">
    <!-- loading：定宽占位槽（对齐登录后头像+名字），避免 Sign in ↔ 头像跳变 -->
    <span
      v-if="!isLoginPage && loading"
      class="auth-nav__slot auth-nav__slot--skel"
      role="status"
      aria-live="polite"
      :aria-label="t('account.loading')"
    >
      <span class="auth-nav__skel-avatar" aria-hidden="true" />
      <span class="auth-nav__skel-name" aria-hidden="true" />
    </span>
    <a
      v-else-if="!isLoginPage && !user"
      href="/login"
      class="nav-link auth-nav__slot auth-nav__slot--guest"
    >
      {{ t('nav.sign_in') }}
    </a>
    <a v-else-if="user" href="/pricing" class="nav-link user-info auth-nav__slot">
      <img
        v-if="user.avatarUrl"
        :src="user.avatarUrl"
        alt=""
        class="avatar"
        :class="{ 'avatar--pro': isPro }"
      />
      <img
        v-else
        src="/images/logo-mark.svg"
        alt=""
        class="avatar avatar--brand"
        :class="{ 'avatar--pro': isPro }"
        width="28"
        height="28"
        decoding="async"
      />
      <span class="auth-nav__name">{{ user.name }}</span>
    </a>
  </div>
</template>

<style scoped>
.auth-nav {
  display: flex;
  align-items: center;
  gap: var(--space-xs);

  /* 定宽槽：头像 28 + gap + 约 8–10 字符名；加载前后总宽不变 */
  min-width: 9.75rem;
  justify-content: flex-end;
}

.auth-nav__slot {
  box-sizing: border-box;
  min-width: 9.75rem;
  max-width: 9.75rem;
  min-height: 28px;
}

.auth-nav__slot--skel {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-xs);
}

.auth-nav__slot--guest {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
}

.auth-nav__skel-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--border) 70%, transparent);
  opacity: 0.85;
  animation: auth-nav-skel 1.2s ease-in-out infinite;
}

.auth-nav__skel-name {
  display: block;
  width: 5.5rem;
  height: 12px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--border) 70%, transparent);
  opacity: 0.85;
  animation: auth-nav-skel 1.2s ease-in-out infinite;
}

.auth-nav__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.nav-link {
  text-decoration: none;
  color: var(--nav-muted);
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.005em;
}

.nav-link:hover,
.nav-link:focus-visible {
  color: var(--nav-fg);
}

.nav-link:focus-visible {
  outline: 2px solid var(--sage);
  outline-offset: 2px;
}

.user-info {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
}

.avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  box-sizing: border-box;
}

.avatar--brand {
  box-sizing: border-box;
  padding: var(--space-2xs);
  object-fit: contain;
  background: color-mix(in srgb, var(--sage) 12%, transparent);
}

/* 1px Sage：档位信号，无光晕 / 无加粗 */
.avatar--pro {
  box-shadow: 0 0 0 1px var(--sage);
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
  .auth-nav__skel-name {
    animation: none;
  }
}
</style>
