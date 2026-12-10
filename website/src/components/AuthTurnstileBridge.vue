<script setup lang="ts">
/**
 * 扩展匿名 signup 用：渲染 Turnstile，成功后经 UI 桥回传 captcha token。
 * 不要求官网登录；不收集除 token 外的信息。
 * 状态机：verifying（loading/ready）→ done / failed / timeout；locale 可经 URL 参数覆盖（不写偏好）。
 */
import { onMounted, onUnmounted, ref } from 'vue'
import {
  getWebsiteEffectiveUiLocale,
  parseTurnstileBridgeLocaleParam,
  toWebsiteBcp47LangTag,
  type WebsiteUiLocaleId
} from '../i18n/locale'
import { t } from '../i18n/t'
import {
  isTurnstileConfigured,
  renderTurnstile,
  type TurnstileRenderHandle
} from '../services/turnstile'
import { publishWebsiteTurnstileToken } from '../services/ui-bridge'

defineOptions({ name: 'AuthTurnstileBridge' })

const statusText = ref('')
const turnstileHost = ref<HTMLElement | null>(null)
let turnstileHandle: TurnstileRenderHandle | null = null
let sent = false
let unmounted = false
/** 桥页显式 locale；null 时走站点生效语言 */
let bridgeLocale: WebsiteUiLocaleId | null = null
/** 成功后自关 / 错误路径延时自关；卸载时必须 clear，避免关到用户已导航去的页 */
let closeTimerId: ReturnType<typeof setTimeout> | null = null
/** 挂载起 30s 未发送 → timeout 文案（widget 保持；迟到 token 仍可 done） */
let pageTimeoutId: ReturnType<typeof setTimeout> | null = null

function bridgeT(key: Parameters<typeof t>[0]): string {
  return bridgeLocale ? t(key, bridgeLocale) : t(key)
}

function extensionIdFromUrl(): string {
  return new URLSearchParams(window.location.search).get('extension_id')?.trim() ?? ''
}

function localeFromUrl(): WebsiteUiLocaleId | null {
  return parseTurnstileBridgeLocaleParam(new URLSearchParams(window.location.search).get('locale'))
}

/** 脚本打开的 tab 可关；手动打开关不掉是预期，由扩展清扫兜底。 */
function scheduleWindowClose(delayMs: number): void {
  if (closeTimerId != null) {
    clearTimeout(closeTimerId)
  }
  closeTimerId = setTimeout(() => {
    closeTimerId = null
    try {
      window.close()
    } catch {
      /* 非脚本打开的页关不掉，忽略 */
    }
  }, delayMs)
}

function applyBridgeDocumentLocale(locale: WebsiteUiLocaleId): void {
  document.title = t('turnstile.meta.title', locale)
  document.documentElement.lang = toWebsiteBcp47LangTag(locale)
}

function onToken(token: string | null): void {
  if (unmounted) {
    return
  }
  if (!token) {
    // error / expired（及 remove 回调）：未发送时切 failed；timeout 不自关
    if (!sent) {
      statusText.value = bridgeT('turnstile.status.unavailable')
    }
    return
  }
  if (sent) {
    return
  }
  sent = true
  if (pageTimeoutId != null) {
    clearTimeout(pageTimeoutId)
    pageTimeoutId = null
  }
  const extensionId = extensionIdFromUrl()
  publishWebsiteTurnstileToken(token, extensionId ? { extensionId } : undefined)
  statusText.value = bridgeT('turnstile.status.done')
  // 500ms：给 Port fire-and-forget 留 flush 时间
  scheduleWindowClose(500)
}

onMounted(async () => {
  bridgeLocale = localeFromUrl()
  const effectiveLocale = bridgeLocale ?? getWebsiteEffectiveUiLocale()
  if (bridgeLocale) {
    applyBridgeDocumentLocale(bridgeLocale)
  }

  statusText.value = t('turnstile.status.loading', effectiveLocale)
  pageTimeoutId = setTimeout(() => {
    pageTimeoutId = null
    if (!sent && !unmounted) {
      statusText.value = t('turnstile.status.timeout', effectiveLocale)
    }
  }, 30_000)

  if (!isTurnstileConfigured()) {
    statusText.value = t('turnstile.status.unavailable', effectiveLocale)
    console.warn('[AuthTurnstileBridge] Turnstile site key missing')
    scheduleWindowClose(30_000)
    return
  }
  const host = turnstileHost.value
  if (!host) {
    statusText.value = t('turnstile.status.unavailable', effectiveLocale)
    console.warn('[AuthTurnstileBridge] host element missing')
    scheduleWindowClose(30_000)
    return
  }
  try {
    turnstileHandle = await renderTurnstile(host, onToken)
    if (!sent && !unmounted) {
      statusText.value = t('turnstile.status.ready', effectiveLocale)
    }
  } catch (error) {
    statusText.value = t('turnstile.status.unavailable', effectiveLocale)
    console.warn('[AuthTurnstileBridge] Turnstile render failed', error)
    scheduleWindowClose(30_000)
  }
})

onUnmounted(() => {
  unmounted = true
  if (closeTimerId != null) {
    clearTimeout(closeTimerId)
    closeTimerId = null
  }
  if (pageTimeoutId != null) {
    clearTimeout(pageTimeoutId)
    pageTimeoutId = null
  }
  turnstileHandle?.remove()
  turnstileHandle = null
})
</script>

<template>
  <div class="auth-turnstile-bridge">
    <p class="ui-status" role="status">{{ statusText }}</p>
    <div
      ref="turnstileHost"
      class="auth-turnstile-bridge__widget"
      :aria-label="bridgeT('login.turnstile.aria')"
    />
  </div>
</template>

<style scoped>
.auth-turnstile-bridge {
  max-width: 28rem;
  margin: var(--space-section) auto;
  padding: 0 var(--space-md);
  text-align: center;
}

.auth-turnstile-bridge__widget {
  display: flex;
  justify-content: center;
  min-height: 1.5rem;
  margin-top: var(--space-md);
}
</style>
