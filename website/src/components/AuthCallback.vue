<script setup lang="ts">
import type { Session } from '@supabase/supabase-js'
import { onMounted, ref } from 'vue'
import {
  buildPostAuthHref,
  captureAuthReturnFromUrl,
  peekAuthReturn
} from '../services/auth-return'
import { signOut } from '../services/auth'
import { buildPortalFailedHref, runPortalIntentAfterSignIn } from '../services/run-portal-intent'
import { getSupabase } from '../services/supabase'
import {
  captureExtensionConnectParamsFromUrl,
  extractProfileFromUserMetadata,
  getPendingExtensionId,
  registerAndHandoffDeviceToExtension,
  type RegisterAndHandoffResult
} from '../services/extension-auth-handoff'
import { t } from '../i18n/t'

/**
 * 失败回登录页：先 local signOut，再带可分流的 connect_error。
 * 避免登录页残留官网 session 触发自动 finish 再兑 handoff。
 */
async function redirectConnectFailed(error?: string): Promise<void> {
  try {
    await signOut()
    console.warn('[AuthCallback] Connect 失败已 local signOut')
  } catch (err) {
    console.warn('[AuthCallback] Connect 失败 signOut', err)
  }
  const params = new URLSearchParams()
  params.set('extension_connected', '0')
  if (error?.trim()) {
    params.set('connect_error', error.trim().slice(0, 64))
  }
  // 保留 pending：用户可在登录页重试（sessionStorage）；URL 再写一份防丢
  const extensionId = getPendingExtensionId()?.trim()
  if (extensionId) {
    params.set('connect_extension', '1')
    params.set('extension_id', extensionId)
  }
  window.location.href = `/login?${params.toString()}`
}

const status = ref(t('login.status.signingIn'))

/** 跳回登录页，并带上可诊断的短错误码（避免超长 URL） */
function redirectLoginError(code: string, detail?: string | null): void {
  const pending = peekAuthReturn()
  const params = new URLSearchParams()
  params.set('error', code)
  if (detail) {
    // 截断，防止 error_description 过长
    params.set('detail', detail.slice(0, 180))
  }
  if (pending.next) params.set('next', pending.next)
  if (pending.intent) params.set('intent', pending.intent)
  // OAuth 上游失败也要保住 Connect 意图，便于用户换方式重试
  const extensionId = getPendingExtensionId()?.trim()
  if (extensionId) {
    params.set('connect_extension', '1')
    params.set('extension_id', extensionId)
  }
  window.location.href = `/login?${params.toString()}`
}

/** 用官网 session 注册 device token 并 handoff（失败不共享官网 refresh） */
async function tryRegisterHandoff(session: Session): Promise<RegisterAndHandoffResult> {
  const profile = extractProfileFromUserMetadata(
    session.user.user_metadata as Record<string, unknown> | undefined
  )
  return registerAndHandoffDeviceToExtension({
    websiteAccessToken: session.access_token,
    userId: session.user.id,
    ...(session.user.email ? { email: session.user.email } : {}),
    ...profile
  })
}

/**
 * 登录成功收尾优先级（工具页）：
 * 1) 本次 connect_extension → device-register + handoff → 立刻 local signOut → 登录页接通完成态
 * 2) intent=portal → 兑 portalUrl → local signOut → 跳 Dodo Portal
 * 3) 有 next / subscribe → 回跳官网意图（会话留给结账；结账终态再 signOut）
 * 4) 无意图 → signOut + 回登录引导（禁止常驻会话落定价页）
 */
async function finishWithSession(session: Session): Promise<void> {
  const pendingConnect = getPendingExtensionId()
  const authReturn = peekAuthReturn()

  if (pendingConnect) {
    status.value = t('login.status.connectingExtension')
    const handoff = await tryRegisterHandoff(session)
    if (handoff.status === 'ok') {
      try {
        await signOut()
        console.warn('[AuthCallback] Connect 终态已 local signOut')
      } catch (err) {
        console.warn('[AuthCallback] Connect 终态 signOut 失败', err)
      }
      window.location.href = '/login?extension_connected=1'
      return
    }
    if (handoff.status === 'account_mismatch') {
      status.value = t('login.status.connectAccountMismatch')
      window.setTimeout(() => {
        void redirectConnectFailed('account_mismatch')
      }, 3200)
      return
    }
    status.value = t('login.status.connectFailed')
    const failCode =
      handoff.status === 'failed' && handoff.error?.trim() ? handoff.error.trim() : 'failed'
    console.warn('[AuthCallback] Connect 失败', { failCode })
    window.setTimeout(() => {
      void redirectConnectFailed(failCode)
    }, 2800)
    return
  }

  // 失败回跳 URL 再写了 connect_extension，但 pending 已空 → 意图过期
  if (new URLSearchParams(window.location.search).get('connect_extension') === '1') {
    console.warn('[AuthCallback] URL 有 connect_extension 但 pending 为空，按过期处理')
    await redirectConnectFailed('missing_connect_pending')
    return
  }

  if (authReturn.intent === 'portal') {
    status.value = t('login.status.openingPortal')
    const portal = await runPortalIntentAfterSignIn(session.access_token)
    if (portal.status === 'redirected') return
    window.location.href = buildPortalFailedHref(portal.reason)
    return
  }

  if (authReturn.next || authReturn.intent === 'subscribe') {
    const href = buildPostAuthHref('/pricing')
    console.warn('[AuthCallback] 登录成功，回跳续意图（不 mint 扩展）', { href })
    window.location.href = href
    return
  }

  try {
    await signOut()
  } catch (err) {
    console.warn('[AuthCallback] 无意图 signOut 失败', err)
  }
  window.location.href = '/login'
}

onMounted(async () => {
  try {
    // OAuth 前在 /login 写入的 sessionStorage；此处再尝试从 query 捕获（防御）
    captureExtensionConnectParamsFromUrl()
    captureAuthReturnFromUrl()

    const url = new URL(window.location.href)

    // GoTrue / 上游 OAuth 错误（出现在 query，须在建 client 前读，避免被吞）
    const oauthError = url.searchParams.get('error')
    if (oauthError) {
      const description = url.searchParams.get('error_description')
      console.error('[AuthCallback] OAuth 回调错误', {
        error: oauthError,
        description
      })
      redirectLoginError('oauth_error', description || oauthError)
      return
    }

    const supabase = await getSupabase()

    // 主路径（implicit）：#access_token=
    const hash = window.location.hash
    if (hash.includes('access_token=')) {
      console.warn('[AuthCallback] 使用 hash access_token 设置 session')
      const params = new URLSearchParams(hash.replace(/^#/, ''))
      const accessToken = params.get('access_token') || ''
      const refreshToken = params.get('refresh_token') || ''
      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken
      })
      if (error || !data.session?.user?.id) {
        console.error('[AuthCallback] setSession 失败:', error)
        redirectLoginError('session_error', error?.message)
        return
      }
      await finishWithSession(data.session)
      return
    }

    // 兼容 PKCE：?code=
    const code = url.searchParams.get('code')
    if (code) {
      console.warn('[AuthCallback] 使用 PKCE code 换取 session')
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      if (error || !data.session?.user?.id) {
        console.error('[AuthCallback] exchangeCodeForSession 失败:', error)
        redirectLoginError('session_error', error?.message)
        return
      }
      await finishWithSession(data.session)
      return
    }

    const { data: existing } = await supabase.auth.getSession()
    if (existing.session?.user?.id) {
      console.warn('[AuthCallback] 复用已有 session')
      await finishWithSession(existing.session)
      return
    }

    console.error('[AuthCallback] 回调 URL 无 code / access_token，且无已有 session', {
      search: url.search,
      hash: url.hash ? '[present]' : ''
    })
    redirectLoginError('no_token')
  } catch (e) {
    console.error('[AuthCallback]', e)
    const message = e instanceof Error ? e.message : String(e)
    redirectLoginError('auth_error', message)
  }
})
</script>

<template>
  <p class="ui-status">{{ status }}</p>
</template>
