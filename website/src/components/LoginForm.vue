<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  classifyLoginAuthError,
  getSession,
  signInWithEmailOtp,
  signInWithOAuth,
  signOut,
  verifyEmailOtp
} from '../services/auth'
import {
  EMAIL_OTP_LENGTH,
  isCompleteOtpCode,
  isValidEmail,
  normalizeEmail,
  normalizeOtpCode
} from '../services/auth-email'
import {
  clearOtpResendCooldown,
  markOtpResendCooldown,
  OTP_RESEND_COOLDOWN_SEC,
  peekOtpResendCooldown,
  remainingOtpResendSecFor
} from '../services/otp-resend-cooldown'
import {
  buildLoginHref,
  buildPostAuthHref,
  captureAuthReturnFromUrl,
  peekAuthReturn
} from '../services/auth-return'
import { buildPortalFailedHref, runPortalIntentAfterSignIn } from '../services/run-portal-intent'
import {
  captureExtensionConnectParamsFromUrl,
  clearExtensionConnectParams,
  getPendingExtensionId
} from '../services/extension-auth-handoff'
import { runExtensionConnectFromWebsite } from '../services/run-extension-connect'
import { connectFailureMessageKey } from '../services/login-connect-error'
import { shouldShowEmailInvalidHint } from '../services/login-email-hint'
import {
  initialBotCheckState,
  isEmailSendCtaEnabled,
  reduceBotCheck,
  shouldAutoRetryBotCheckLoad,
  shouldGuideOAuthAfterBotCheck,
  type BotCheckState
} from '../services/login-bot-check-state'
import {
  isIncompleteConnectQuery,
  planLoginUrlIntentRestore,
  stripIncompleteConnectQuery
} from '../services/login-url-intent-restore'
import { resolvePrimaryInstallCta } from '../install/store-links'
import {
  isTurnstileConfigured,
  renderTurnstile,
  type TurnstileRenderHandle
} from '../services/turnstile'
import SoftToastHost from './SoftToastHost.vue'
import { useSoftToast } from '../composables/use-soft-toast'
import { t, tFormat } from '../i18n/t'
import type { WebsiteMessageKey } from '../i18n/t'

defineOptions({ name: 'LoginForm' })

const toast = useSoftToast()

type EmailStep = 'email' | 'code'

/** 正在发起 OAuth 的提供商；与邮箱流程互斥 */
const loadingProvider = ref<'google' | 'microsoft' | null>(null)
const emailBusy = ref(false)
const emailStep = ref<EmailStep>('email')
const emailInput = ref('')
/** 已成功发信的规范化邮箱 */
const pendingEmail = ref('')
const otpInput = ref('')
const emailInputEl = ref<HTMLInputElement | null>(null)
const otpInputEl = ref<HTMLInputElement | null>(null)
const resendSecondsLeft = ref(0)
let resendTimerId: ReturnType<typeof setInterval> | null = null

/** Turnstile：点击发码时触发；Secret 在 Supabase 校验 */
const turnstileEnabled = isTurnstileConfigured()
const turnstileHost = ref<HTMLElement | null>(null)
const captchaToken = ref<string | null>(null)
const botCheck = ref<BotCheckState>(initialBotCheckState(turnstileEnabled))
let turnstileHandle: TurnstileRenderHandle | null = null
/** 点击发码后等待 token 的 Promise 解析器 */
let tokenWaiter: {
  resolve: (token: string | null) => void
  timerId: ReturnType<typeof setTimeout>
} | null = null
/** 粘性等待 toast id（bot check / 接通） */
let pendingWaitToastId: number | null = null

/** 邮箱格式提示：仅失焦或提交后显示（禁止空框首屏就报 invalidEmail） */
const emailFieldTouched = ref(false)
const emailSubmitAttempted = ref(false)

const connectingExtension = ref(false)
const fromExtension = ref(false)
/** 正向 Connect 成功：停留本页给完成文案与回扩展引导 */
const connectComplete = ref(false)
/** 来自定价页 Subscribe：登录后回跳续付 */
const fromSubscribe = ref(false)
/** 来自定价页账单门户兜底：登录后兑 portal 再清会话 */
const fromPortal = ref(false)
/**
 * 有工具意图才出表单：扩展 Connect / 定价 Subscribe / portal 兜底。
 * 无意图直访 → 仅引导说明（官网已去常驻登录态）。
 */
const hasLoginIntent = ref(false)
/** 引导页：安装扩展 CTA（商店未上架则 disabled + soon 文案） */
const installHref = ref<string | null>(null)
const installLabelKey = ref<WebsiteMessageKey>('login.tool_guide.install_soon')
/** 已登录且正在跳转时，避免闪一下登录按钮 */
const redirecting = ref(false)
/** 首屏入场就绪（阶梯 rise） */
const motionReady = ref(false)
/** 验码/已登录跳转前整卡淡出 */
const leaving = ref(false)
/** 人机验证等待中（按钮 checking 态） */
const botCheckBusy = ref(false)

/** 与 CSS `.login-form--leaving` 时长对齐 */
const LOGIN_LEAVE_MS = 220

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    window.setTimeout(resolve, ms)
  })
}

/** 跳转前可选淡出整卡（reduced-motion 则瞬时） */
async function goAfterSignIn(href: string): Promise<void> {
  redirecting.value = true
  if (!prefersReducedMotion()) {
    leaving.value = true
    await sleep(LOGIN_LEAVE_MS)
  }
  window.location.replace(href)
}

const oauthOrConnectBusy = computed(
  () =>
    loadingProvider.value !== null ||
    connectingExtension.value ||
    emailBusy.value ||
    botCheckBusy.value
)

/** 主按钮只按邮箱格式高亮；Turnstile 在点击后触发/等待 */
const canSendEmail = computed(() =>
  isEmailSendCtaEnabled({
    emailValid: isValidEmail(emailInput.value),
    busy: oauthOrConnectBusy.value,
    phase: botCheck.value.phase
  })
)

const showEmailInvalidHint = computed(() =>
  shouldShowEmailInvalidHint({
    emailRaw: emailInput.value,
    fieldTouched: emailFieldTouched.value,
    submitAttempted: emailSubmitAttempted.value,
    isValid: isValidEmail(emailInput.value)
  })
)

/** 已发码且当前邮箱仍与发信地址一致时，在邮箱框下方展示验证码区 */
const showOtpField = computed(
  () =>
    emailStep.value === 'code' &&
    Boolean(pendingEmail.value) &&
    normalizeEmail(emailInput.value) === pendingEmail.value
)

const canVerifyOtp = computed(
  () => showOtpField.value && isCompleteOtpCode(otpInput.value) && !oauthOrConnectBusy.value
)

/** 主 CTA：未发码=发信；已发码=验码（同按钮，避免换树跳动） */
const primaryCtaDisabled = computed(() =>
  showOtpField.value ? !canVerifyOtp.value : !canSendEmail.value
)

/**
 * 主按钮禁用时的事前提示（按实际原因，不用笼统句）。
 * bot check 等待走粘性 toast，不占文档流。
 */
const primaryCtaDisabledHint = computed((): string | null => {
  if (!primaryCtaDisabled.value || oauthOrConnectBusy.value) {
    return null
  }
  if (showOtpField.value) {
    if (!isCompleteOtpCode(otpInput.value)) {
      return tFormat('login.error.otpIncomplete', { digits: EMAIL_OTP_LENGTH })
    }
    return null
  }
  if (showEmailInvalidHint.value) {
    return t('login.error.invalidEmail')
  }
  if (botCheck.value.phase === 'skipped') {
    return t('login.error.turnstileNotConfigured')
  }
  if (botCheck.value.phase === 'exhausted') {
    return t('login.error.botCheckExhausted')
  }
  return null
})

/** 操作反馈：分类归因后粘性错误 Toast；reasonCode 仅打日志 */
function flashAuthError(err: unknown, fallbackMessage?: string): void {
  const classified = classifyLoginAuthError(err, fallbackMessage ?? t('login.error.generic'))
  console.warn('[LoginForm] auth failure', { reasonCode: classified.reasonCode })
  clearStickyErrorToasts()
  toast.error(classified.message, 0)
}

const primaryCtaLabel = computed(() => {
  if (showOtpField.value) {
    return emailBusy.value ? t('login.cta.verifying') : t('login.cta.verify')
  }
  if (botCheckBusy.value) {
    return t('login.cta.checking')
  }
  return emailBusy.value ? t('login.cta.sending') : t('login.cta.send')
})

const showTurnstileRetry = computed(() => botCheck.value.phase === 'failed')

function resolveInstallCta(): void {
  const cta = resolvePrimaryInstallCta(window.location.hostname)
  installHref.value = cta.href
  installLabelKey.value = cta.href ? 'login.tool_guide.install' : 'login.tool_guide.install_soon'
}

function openPortalFromGuide(): void {
  clearStickyErrorToasts()
  window.location.assign(buildLoginHref('/pricing', 'portal'))
}

function clearTokenWaiter(token: string | null): void {
  if (!tokenWaiter) return
  window.clearTimeout(tokenWaiter.timerId)
  const { resolve } = tokenWaiter
  tokenWaiter = null
  resolve(token)
}

function dismissWaitToast(): void {
  if (pendingWaitToastId == null) return
  toast.dismiss(pendingWaitToastId)
  pendingWaitToastId = null
}

/** 粘性错误：用户关或下一次操作才清（等待 toast 不走此清） */
function clearStickyErrorToasts(): void {
  toast.dismissSticky(item => item.tone === 'error')
}

function failWaitToast(message: string): void {
  if (pendingWaitToastId != null) {
    // 等待→错误：保持粘性，不自动消失
    toast.update(pendingWaitToastId, 'error', message, 0)
    pendingWaitToastId = null
    return
  }
  toast.error(message, 0)
}

/** 改邮箱：仍在冷却的同址可恢复码区；换址则收起并清冷却键（防刷新又拉回旧址） */
watch(emailInput, raw => {
  const email = normalizeEmail(raw)
  const remaining = email ? remainingOtpResendSecFor(email) : 0
  if (remaining > 0) {
    pendingEmail.value = email
    emailStep.value = 'code'
    beginResendUiCountdown(remaining)
    return
  }
  if (emailStep.value !== 'code' || !pendingEmail.value) return
  if (email === pendingEmail.value) return
  abandonOtpForEmailChange()
})

/**
 * 放弃当前发码态：清 sessionStorage 冷却 + 收起码区。
 * 「Use a different email」与手动改址共用。
 */
function abandonOtpForEmailChange(): void {
  clearOtpResendCooldown()
  clearResendTimer()
  resendSecondsLeft.value = 0
  emailStep.value = 'email'
  pendingEmail.value = ''
  otpInput.value = ''
}

/** 显式换邮箱：退出码区并聚焦邮箱框（全选便于改） */
function useDifferentEmail(): void {
  if (oauthOrConnectBusy.value) return
  abandonOtpForEmailChange()
  void nextTick(() => {
    emailInputEl.value?.focus()
    emailInputEl.value?.select()
  })
}

function clearResendTimer(): void {
  if (resendTimerId != null) {
    clearInterval(resendTimerId)
    resendTimerId = null
  }
}

function focusOtpField(): void {
  void nextTick(() => {
    otpInputEl.value?.focus()
  })
}

/** 操作反馈一律走顶部粘性错误 Toast，不写进表单文档流；不自动消失 */
function flashError(message: string): void {
  clearStickyErrorToasts()
  toast.error(message, 0)
}

/** 仅驱动 UI 倒计时；不写 storage（恢复冷却时用） */
function beginResendUiCountdown(seconds: number): void {
  clearResendTimer()
  const safe = Math.max(0, Math.floor(seconds))
  resendSecondsLeft.value = safe
  if (safe <= 0) return
  resendTimerId = setInterval(() => {
    if (resendSecondsLeft.value <= 1) {
      resendSecondsLeft.value = 0
      clearResendTimer()
      return
    }
    resendSecondsLeft.value -= 1
  }, 1000)
}

/** 发码成功：写入 sessionStorage + UI 倒计时 */
function recordAndStartResendCooldown(email: string): void {
  markOtpResendCooldown(email, OTP_RESEND_COOLDOWN_SEC)
  beginResendUiCountdown(OTP_RESEND_COOLDOWN_SEC)
}

/**
 * 刷新后恢复：若冷却未尽，带回邮箱 + Code 区 + 剩余秒数。
 * 不自动再发信。
 */
function restoreOtpResendFromStorage(): void {
  const peek = peekOtpResendCooldown()
  if (!peek) return
  pendingEmail.value = peek.email
  emailInput.value = peek.email
  emailStep.value = 'code'
  otpInput.value = ''
  beginResendUiCountdown(peek.remainingSec)
  focusOtpField()
}

/**
 * OAuth 跳到 Google/Microsoft 后用户点后退：页面常从 bfcache 恢复，
 * loading 仍停在 Redirecting… 且按钮 disabled。pageshow 时清掉。
 */
function onPageShow(): void {
  if (loadingProvider.value != null) {
    loadingProvider.value = null
  }
}

async function tryHandoffCurrentSession(): Promise<'ok' | 'account_mismatch' | { failed: string }> {
  // 仅本次 connect_extension；禁止 last_extension_id 顺带 remint
  const extensionId = getPendingExtensionId()
  if (!extensionId) {
    return { failed: 'missing_connect_pending' }
  }
  connectingExtension.value = true
  dismissWaitToast()
  pendingWaitToastId = toast.info(t('login.toast.connectingExtension'), 0)
  try {
    // 全站唯一 device-register 入口：经 navigator.locks 互斥层
    const status = await runExtensionConnectFromWebsite(extensionId)
    if (status === 'ok') {
      dismissWaitToast()
      toast.success(t('login.toast.extensionConnected'))
      return 'ok'
    }
    // 失败：粘性等待转错误由调用方 flash；此处只收口等待 toast
    dismissWaitToast()
    if (status === 'account_mismatch') {
      return 'account_mismatch'
    }
    return { failed: status === 'failed' ? 'failed' : status }
  } finally {
    connectingExtension.value = false
  }
}

/** 清 URL 上的接通结果标记，避免刷新重复展示。 */
function clearExtensionConnectedQuery(): void {
  const clean = new URL(window.location.href)
  if (!clean.searchParams.has('extension_connected') && !clean.searchParams.has('connect_error')) {
    return
  }
  clean.searchParams.delete('extension_connected')
  clean.searchParams.delete('connect_error')
  window.history.replaceState({}, '', clean.pathname + clean.search + clean.hash)
}

/** 接通成功：本页完成态；立刻 local signOut（工具页终态，不留常驻会话）。 */
async function showConnectComplete(): Promise<void> {
  connectComplete.value = true
  fromExtension.value = false
  hasLoginIntent.value = true
  clearExtensionConnectedQuery()
  try {
    await signOut()
    console.warn('[LoginForm] Connect 终态已 local signOut')
  } catch (err) {
    console.warn('[LoginForm] Connect 终态 signOut 失败', err)
  }
}

/** 官网 session 已就绪后的收尾（Email OTP 本页校验 / 已登录直连共用）。 */
async function finishSignedInOnLoginPage(): Promise<void> {
  if (getPendingExtensionId()) {
    const handoff = await tryHandoffCurrentSession()
    if (handoff === 'ok') {
      await showConnectComplete()
      return
    }
    if (handoff === 'account_mismatch') {
      flashError(t('login.error.connectAccountMismatch'))
      return
    }
    flashError(t(connectFailureMessageKey(handoff.failed)))
    return
  }
  const pending = peekAuthReturn()
  if (pending.intent === 'portal') {
    const session = await getSession()
    const token = session?.access_token
    if (!token) {
      flashError(t('login.error.generic'))
      return
    }
    console.warn('[LoginForm] intent=portal，兑 portalUrl 后清会话')
    const portal = await runPortalIntentAfterSignIn(token)
    if (portal.status === 'redirected') return
    await goAfterSignIn(buildPortalFailedHref(portal.reason))
    return
  }
  if (pending.next || pending.intent === 'subscribe') {
    console.warn('[LoginForm] 已登录，回跳续意图（不 mint 扩展）', pending)
    await goAfterSignIn(buildPostAuthHref('/pricing'))
    return
  }
  // 无意图却带着残余 session：清掉并停在引导
  console.warn('[LoginForm] 无工具意图，清残余 session')
  try {
    await signOut()
  } catch (err) {
    console.warn('[LoginForm] 清残余 session 失败', err)
  }
  hasLoginIntent.value = false
}

/** 将回调失败映射为用户可读错误（细节仅打 console，避免暴露 OAuth 栈） */
function applyLoginErrorFromUrl(): void {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('error')
  if (!code) {
    return
  }
  const detail = params.get('detail')
  const labels: Record<string, string> = {
    no_token: t('login.error.noToken'),
    session_error: t('login.error.sessionError'),
    auth_error: t('login.error.authError'),
    oauth_error: t('login.error.oauthError')
  }
  const label = labels[code] || t('login.error.generic')
  if (detail) {
    console.warn('[login]', code, detail)
  }
  flashError(label)
}

function onTurnstileToken(token: string | null): void {
  captchaToken.value = token
  botCheck.value = reduceBotCheck(botCheck.value, { type: 'token', present: Boolean(token) })
  if (token) {
    clearTokenWaiter(token)
  }
}

async function mountTurnstileOnce(): Promise<boolean> {
  if (!turnstileEnabled) {
    botCheck.value = reduceBotCheck(botCheck.value, { type: 'skip_unconfigured' })
    return false
  }
  botCheck.value = reduceBotCheck(botCheck.value, { type: 'load_start' })
  captchaToken.value = null
  await nextTick()
  const host = turnstileHost.value
  if (!host) {
    botCheck.value = reduceBotCheck(botCheck.value, { type: 'load_fail' })
    console.warn('[LoginForm] Turnstile host missing', { reasonCode: 'turnstile_host_missing' })
    return false
  }
  try {
    turnstileHandle?.remove()
    turnstileHandle = await renderTurnstile(host, onTurnstileToken)
    botCheck.value = reduceBotCheck(botCheck.value, { type: 'load_ok' })
    // 已有静默 token 时立即兑现
    const existing = captchaToken.value
    if (existing) {
      clearTokenWaiter(existing)
    }
    return true
  } catch (e: unknown) {
    botCheck.value = reduceBotCheck(botCheck.value, { type: 'load_fail' })
    captchaToken.value = null
    const detail = e instanceof Error ? e.message : String(e || '')
    console.warn('[LoginForm] Turnstile load failed', {
      reasonCode: 'turnstile_load_failed',
      detail,
      loadAttempts: botCheck.value.loadAttempts
    })
    return false
  }
}

/** 加载失败自动重试至上限；多次失败 → exhausted。 */
async function mountTurnstileWithAutoRetry(): Promise<boolean> {
  while (true) {
    const ok = await mountTurnstileOnce()
    if (ok) return true
    if (shouldGuideOAuthAfterBotCheck(botCheck.value)) return false
    if (!shouldAutoRetryBotCheckLoad(botCheck.value)) return false
    // failed → 立刻再试
  }
}

function resetTurnstile(): void {
  captchaToken.value = null
  turnstileHandle?.reset()
  botCheck.value = reduceBotCheck(botCheck.value, { type: 'reset_after_send' })
}

/** Turnstile 失败后的显式恢复路径（不阻塞 OAuth）。 */
function retryTurnstile(): void {
  if (oauthOrConnectBusy.value) return
  botCheck.value = reduceBotCheck(botCheck.value, { type: 'manual_retry' })
  void mountTurnstileWithAutoRetry()
}

/**
 * 点击发码/重发：触发或等待 Turnstile；粘性 toast；秒过直接拿 token。
 * @returns captcha token；失败返回 null（已 toast）
 */
async function ensureCaptchaTokenForSend(): Promise<string | null> {
  clearStickyErrorToasts()
  if (!turnstileEnabled) {
    botCheck.value = reduceBotCheck(botCheck.value, { type: 'skip_unconfigured' })
    flashError(t('login.error.turnstileNotConfigured'))
    return null
  }
  if (shouldGuideOAuthAfterBotCheck(botCheck.value)) {
    flashError(t('login.error.botCheckExhausted'))
    return null
  }
  if (captchaToken.value) {
    return captchaToken.value
  }

  botCheckBusy.value = true
  botCheck.value = reduceBotCheck(botCheck.value, { type: 'click_send' })
  dismissWaitToast()
  pendingWaitToastId = toast.info(t('login.toast.botCheckPending'), 0)

  try {
    const needMount =
      !turnstileHandle ||
      botCheck.value.phase === 'idle' ||
      botCheck.value.phase === 'failed' ||
      botCheck.value.phase === 'checking'

    if (needMount && !captchaToken.value) {
      const mounted = await mountTurnstileWithAutoRetry()
      if (!mounted) {
        failWaitToast(
          shouldGuideOAuthAfterBotCheck(botCheck.value)
            ? t('login.error.botCheckExhausted')
            : t('login.error.turnstileLoadFailed')
        )
        return null
      }
    }

    if (captchaToken.value) {
      dismissWaitToast()
      return captchaToken.value
    }

    // interaction-only：等用户交互或静默 callback
    const token = await new Promise<string | null>(resolve => {
      clearTokenWaiter(null)
      const timerId = window.setTimeout(() => {
        if (tokenWaiter?.timerId === timerId) {
          tokenWaiter = null
          resolve(null)
        }
      }, 120_000)
      tokenWaiter = { resolve, timerId }
      if (captchaToken.value) {
        clearTokenWaiter(captchaToken.value)
      }
    })

    if (!token) {
      failWaitToast(t('login.error.botCheckPending'))
      return null
    }
    dismissWaitToast()
    return token
  } finally {
    botCheckBusy.value = false
  }
}

function onEmailBlur(): void {
  emailFieldTouched.value = true
}

/** sessionStorage 有意图而 URL 缺参时 replaceState 拼回；不覆盖 error / extension_connected。 */
function restoreIntentQueryFromSession(): void {
  const pending = peekAuthReturn()
  const extensionId = getPendingExtensionId()
  const plan = planLoginUrlIntentRestore({
    search: window.location.search,
    next: pending.next,
    intent: pending.intent,
    connectExtensionId: extensionId
  })
  if (plan.action !== 'replace') return
  const url = new URL(window.location.href)
  window.history.replaceState({}, '', `${url.pathname}${plan.search}${url.hash}`)
}

/**
 * 工具页：有 Connect / Subscribe 意图才出表单；无意图仅引导。
 * `?extension_connected=1`：OAuth 回调带回的接通完成态（并 signOut）。
 */
onMounted(async () => {
  window.addEventListener('pageshow', onPageShow)
  // 下一帧再开入场，避免首帧闪「已到位」
  requestAnimationFrame(() => {
    motionReady.value = true
  })
  resolveInstallCta()

  const arrivalSearch = window.location.search
  /** 参数残缺：针对性提示回扩展重试，不出接通表单 */
  if (isIncompleteConnectQuery(arrivalSearch)) {
    flashError(t('login.error.connectParamsIncomplete'))
    clearExtensionConnectParams()
    const cleaned = stripIncompleteConnectQuery(arrivalSearch)
    const url = new URL(window.location.href)
    window.history.replaceState({}, '', `${url.pathname}${cleaned}${url.hash}`)
    hasLoginIntent.value = false
    applyLoginErrorFromUrl()
    return
  }

  const arrivalParamsEarly = new URLSearchParams(arrivalSearch)
  const urlHasFreshConnect =
    arrivalParamsEarly.get('connect_extension') === '1' &&
    Boolean(arrivalParamsEarly.get('extension_id')?.trim())
  const urlHasReturnIntent =
    arrivalParamsEarly.get('intent') === 'subscribe' ||
    arrivalParamsEarly.get('intent') === 'portal' ||
    Boolean(arrivalParamsEarly.get('next')?.trim()?.startsWith('/'))

  // 过期探测：capture 前看旧键；capture 会用 URL 刷新 TTL
  const hadStaleConnectHint = sessionStorage.getItem('yiveno_connect_extension') === '1'
  const hadStaleReturnHint =
    Boolean(sessionStorage.getItem('yiveno.auth.next')) ||
    Boolean(sessionStorage.getItem('yiveno.auth.intent'))

  captureExtensionConnectParamsFromUrl()
  captureAuthReturnFromUrl()

  const pendingExt = getPendingExtensionId()
  const pendingReturn = peekAuthReturn()

  if (hadStaleConnectHint && !pendingExt && !urlHasFreshConnect) {
    flashError(t('login.error.intentExpired'))
  } else if (
    hadStaleReturnHint &&
    !pendingReturn.next &&
    !pendingReturn.intent &&
    !urlHasReturnIntent
  ) {
    flashError(t('login.error.intentExpired'))
  }

  restoreIntentQueryFromSession()

  fromExtension.value = Boolean(pendingExt)
  fromSubscribe.value = pendingReturn.intent === 'subscribe'
  fromPortal.value = pendingReturn.intent === 'portal'
  applyLoginErrorFromUrl()

  const arrivalParams = new URLSearchParams(window.location.search)
  const connectedFlag = arrivalParams.get('extension_connected')
  /** Connect 失败回跳：已展示错误；禁止自动 finish 再兑 handoff */
  const connectFailedArrival = connectedFlag === '0'
  if (connectFailedArrival) {
    hasLoginIntent.value = true
    const err = arrivalParams.get('connect_error')
    flashError(t(connectFailureMessageKey(err)))
    clearExtensionConnectedQuery()
  } else if (connectedFlag === '1') {
    await showConnectComplete()
  }

  hasLoginIntent.value =
    connectComplete.value ||
    fromExtension.value ||
    fromSubscribe.value ||
    fromPortal.value ||
    Boolean(peekAuthReturn().next)

  if (!hasLoginIntent.value) {
    // 无意图：清残余 session，不出表单；Turnstile 等点击再挂
    try {
      if (await getSession()) {
        await signOut()
        console.warn('[LoginForm] 无意图直访，已清残余 session')
      }
    } catch (e: unknown) {
      if (e instanceof Error) {
        console.warn('[LoginForm] 清残余 session', e.message)
      }
    }
    return
  }

  // Turnstile 懒挂载：主按钮只按邮箱高亮，点击后再触发
  if (connectFailedArrival) {
    restoreOtpResendFromStorage()
    return
  }
  try {
    const session = await getSession()
    if (!session) {
      restoreOtpResendFromStorage()
      return
    }
    if (connectComplete.value) {
      return
    }
    await finishSignedInOnLoginPage()
  } catch (e: unknown) {
    if (e instanceof Error) {
      console.warn('[LoginForm] check session', e.message)
    }
    flashError(t('login.error.checkSession'))
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pageshow', onPageShow)
  clearResendTimer()
  clearTokenWaiter(null)
  dismissWaitToast()
  turnstileHandle?.remove()
  turnstileHandle = null
})

function captureIntentFlags(): void {
  captureExtensionConnectParamsFromUrl()
  captureAuthReturnFromUrl()
  fromExtension.value = Boolean(getPendingExtensionId())
  fromSubscribe.value = peekAuthReturn().intent === 'subscribe'
  fromPortal.value = peekAuthReturn().intent === 'portal'
  hasLoginIntent.value =
    fromExtension.value || fromSubscribe.value || fromPortal.value || Boolean(peekAuthReturn().next)
}

/**
 * 扩展 connect 且已有官网会话 → 直接 mint；否则清会话准备换号（非 connect）。
 * @returns true = 已完成收尾，调用方勿再发 OTP/OAuth
 */
async function tryConnectExistingOrPrepareFreshSignIn(): Promise<boolean> {
  if (getPendingExtensionId()) {
    const session = await getSession()
    if (session?.access_token && session.user?.id) {
      await finishSignedInOnLoginPage()
      return true
    }
    return false
  }
  if (await getSession()) {
    await signOut()
  }
  return false
}

async function login(provider: 'google' | 'microsoft') {
  if (oauthOrConnectBusy.value) {
    return
  }
  clearStickyErrorToasts()
  loadingProvider.value = provider
  try {
    captureIntentFlags()
    if (await tryConnectExistingOrPrepareFreshSignIn()) {
      loadingProvider.value = null
      return
    }
    await signInWithOAuth(provider)
    // 正常会离开本页；未跳走或用户立刻后退时由 pageshow 复位，这里再兜底
    scheduleClearLoadingIfStillHere()
  } catch (e: unknown) {
    flashAuthError(e)
    loadingProvider.value = null
  }
}

async function sendEmailCode(): Promise<void> {
  if (oauthOrConnectBusy.value) return
  clearStickyErrorToasts()
  emailSubmitAttempted.value = true
  if (!isValidEmail(emailInput.value)) {
    flashError(t('login.error.invalidEmail'))
    return
  }
  const emailNorm = normalizeEmail(emailInput.value)
  const cooldownLeft = remainingOtpResendSecFor(emailNorm)
  if (cooldownLeft > 0) {
    pendingEmail.value = emailNorm
    emailInput.value = emailNorm
    emailStep.value = 'code'
    beginResendUiCountdown(cooldownLeft)
    toast.info(tFormat('login.toast.resendWait', { seconds: cooldownLeft }))
    focusOtpField()
    return
  }

  const tokenForRequest = await ensureCaptchaTokenForSend()
  if (!tokenForRequest) {
    return
  }

  emailBusy.value = true
  try {
    captureIntentFlags()
    if (await tryConnectExistingOrPrepareFreshSignIn()) {
      return
    }
    const { email } = await signInWithEmailOtp(emailInput.value, tokenForRequest)
    pendingEmail.value = email
    emailInput.value = email
    emailStep.value = 'code'
    otpInput.value = ''
    toast.success(tFormat('login.toast.codeSent', { email }))
    recordAndStartResendCooldown(email)
    focusOtpField()
  } catch (e: unknown) {
    flashAuthError(e, t('login.error.sendFailed'))
  } finally {
    emailBusy.value = false
    // token 已消耗；静默 reset 供重发（同路径再走 ensure）
    resetTurnstile()
  }
}

async function resendEmailCode(): Promise<void> {
  if (resendSecondsLeft.value > 0 || oauthOrConnectBusy.value) {
    return
  }
  clearStickyErrorToasts()
  // 重发前对齐当前邮箱框（与发信地址一致时才允许）
  if (!showOtpField.value) {
    await sendEmailCode()
    return
  }
  const cooldownLeft = remainingOtpResendSecFor(pendingEmail.value)
  if (cooldownLeft > 0) {
    beginResendUiCountdown(cooldownLeft)
    toast.info(tFormat('login.toast.resendWait', { seconds: cooldownLeft }))
    return
  }

  const tokenForRequest = await ensureCaptchaTokenForSend()
  if (!tokenForRequest) {
    return
  }

  emailBusy.value = true
  try {
    await signInWithEmailOtp(pendingEmail.value, tokenForRequest)
    toast.success(tFormat('login.toast.newCodeSent', { email: pendingEmail.value }))
    recordAndStartResendCooldown(pendingEmail.value)
    focusOtpField()
  } catch (e: unknown) {
    flashAuthError(e, t('login.error.resendFailed'))
  } finally {
    emailBusy.value = false
    resetTurnstile()
  }
}

async function verifyEmailCode(): Promise<void> {
  clearStickyErrorToasts()
  if (!canVerifyOtp.value) {
    if (!isCompleteOtpCode(otpInput.value)) {
      flashError(tFormat('login.error.otpIncomplete', { digits: EMAIL_OTP_LENGTH }))
    }
    return
  }
  emailBusy.value = true
  try {
    captureIntentFlags()
    await verifyEmailOtp(pendingEmail.value, otpInput.value)
    clearOtpResendCooldown()
    clearResendTimer()
    resendSecondsLeft.value = 0
    await finishSignedInOnLoginPage()
  } catch (e: unknown) {
    flashAuthError(e)
  } finally {
    emailBusy.value = false
  }
}

/** 单表单：未出码区则发信；已出码区则校验 */
function onEmailFormSubmit(): void {
  if (showOtpField.value) {
    void verifyEmailCode()
    return
  }
  void sendEmailCode()
}

function onOtpInput(event: Event): void {
  const target = event.target as HTMLInputElement
  otpInput.value = normalizeOtpCode(target.value)
}

/** OAuth 已发起但仍停在登录页时，避免 Redirecting… 永久卡住 */
function scheduleClearLoadingIfStillHere(): void {
  window.setTimeout(() => {
    if (loadingProvider.value == null) {
      return
    }
    if (document.visibilityState === 'visible') {
      loadingProvider.value = null
    }
  }, 2500)
}
</script>

<template>
  <div
    class="login-form page page--center"
    :class="{ 'login-form--ready': motionReady, 'login-form--leaving': leaving }"
  >
    <SoftToastHost />
    <img
      class="login-form__logo login-form__rise login-form__rise--1"
      src="/images/logo-mark.svg"
      alt=""
      width="48"
      height="48"
      decoding="async"
    />
    <h1 class="page__title login-form__rise login-form__rise--2">
      {{
        connectComplete
          ? t('login.connect_done.title')
          : hasLoginIntent
            ? t('login.title')
            : t('login.tool_guide.title')
      }}
    </h1>
    <p v-if="redirecting" class="hint login-form__rise login-form__rise--3">
      {{ t('login.hint.redirecting') }}
    </p>
    <template v-else-if="connectComplete">
      <p class="hint login-form__rise login-form__rise--3">
        {{ t('login.connect_done.lede') }}
      </p>
      <p class="hint login-form__rise login-form__rise--4">
        {{ t('login.connect_done.guide') }}
      </p>
      <p class="login-form__rise login-form__rise--5">
        <a class="ui-btn ui-btn--primary" href="/pricing">{{ t('login.connect_done.pricing') }}</a>
      </p>
    </template>
    <template v-else-if="!hasLoginIntent">
      <p class="hint login-form__rise login-form__rise--3">
        {{ t('login.tool_guide.lede') }}
      </p>
      <p class="hint login-form__rise login-form__rise--4">
        {{ t('login.tool_guide.connect') }}
      </p>
      <div class="login-form__actions login-form__rise login-form__rise--5">
        <a
          v-if="installHref"
          class="ui-btn ui-btn--primary"
          :href="installHref"
          rel="noopener noreferrer"
          target="_blank"
          >{{ t(installLabelKey) }}</a
        >
        <button v-else type="button" class="ui-btn ui-btn--primary" disabled>
          {{ t(installLabelKey) }}
        </button>
        <button type="button" class="ui-btn" @click="openPortalFromGuide">
          {{ t('login.tool_guide.portal') }}
        </button>
        <a class="ui-btn" href="/pricing">{{ t('login.tool_guide.pricing') }}</a>
        <a class="ui-btn" href="/">{{ t('login.tool_guide.home') }}</a>
      </div>
    </template>
    <template v-else>
      <!-- 入口取向说明（非操作反馈）仍可留在标题下；成功/失败一律 Toast -->
      <p v-if="fromSubscribe" class="hint login-form__rise login-form__rise--3">
        {{ t('login.hint.subscribe') }}
      </p>
      <p v-else-if="fromPortal" class="hint login-form__rise login-form__rise--3">
        {{ t('login.hint.portal') }}
      </p>
      <p v-else-if="fromExtension" class="hint login-form__rise login-form__rise--3">
        {{ t('login.hint.extension') }}
      </p>
      <p v-else class="hint login-form__rise login-form__rise--3">
        {{ t('login.hint.default') }}
      </p>

      <form
        class="login-form__email login-form__rise login-form__rise--4"
        @submit.prevent="onEmailFormSubmit"
      >
        <label class="login-form__field-label" for="login-email">{{
          t('login.email.label')
        }}</label>
        <input
          id="login-email"
          ref="emailInputEl"
          v-model="emailInput"
          class="login-form__input"
          type="email"
          name="email"
          autocomplete="email"
          inputmode="email"
          :placeholder="t('login.email.placeholder')"
          :disabled="oauthOrConnectBusy"
          :readonly="showOtpField"
          required
          @blur="onEmailBlur"
        />

        <div
          ref="turnstileHost"
          class="login-form__turnstile"
          :aria-label="t('login.turnstile.aria')"
        />
        <button
          v-if="showTurnstileRetry"
          type="button"
          class="login-form__text-link login-form__turnstile-retry"
          :disabled="oauthOrConnectBusy"
          @click="retryTurnstile"
        >
          {{ t('login.error.turnstileRetry') }}
        </button>

        <!-- 发码后插在主按钮上方；位数 = EMAIL_OTP_LENGTH + 重发送尾拼接（勿拆成多格，伤 autofill） -->
        <Transition name="login-otp">
          <div v-if="showOtpField" class="login-form__otp-block">
            <label class="login-form__field-label" for="login-otp">{{
              t('login.otp.label')
            }}</label>
            <div class="login-form__otp-row">
              <input
                id="login-otp"
                ref="otpInputEl"
                class="login-form__input login-form__input--otp"
                type="text"
                name="otp"
                inputmode="numeric"
                autocomplete="one-time-code"
                pattern="[0-9]*"
                :maxlength="EMAIL_OTP_LENGTH"
                :placeholder="'•'.repeat(EMAIL_OTP_LENGTH)"
                :value="otpInput"
                :disabled="oauthOrConnectBusy"
                required
                @input="onOtpInput"
              />
              <button
                type="button"
                class="login-form__otp-resend"
                :title="t('login.resend.aria')"
                :aria-label="t('login.resend.aria')"
                :disabled="oauthOrConnectBusy || resendSecondsLeft > 0"
                @click="resendEmailCode"
              >
                <svg
                  class="login-form__otp-resend-icon"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                  <path d="M21 3v5h-5" />
                  <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                  <path d="M8 16H3v5" />
                </svg>
                <template v-if="resendSecondsLeft > 0">
                  {{ t('login.resend.beforeSeconds') }}
                  <span :key="resendSecondsLeft" class="login-form__resend-sec">{{
                    resendSecondsLeft
                  }}</span>
                  {{ t('login.resend.afterSeconds') }}
                </template>
                <template v-else-if="botCheckBusy">{{ t('login.cta.checking') }}</template>
                <template v-else>{{ t('login.resend.idle') }}</template>
              </button>
            </div>
            <button
              type="button"
              class="login-form__text-link"
              :disabled="oauthOrConnectBusy"
              @click="useDifferentEmail"
            >
              {{ t('login.useDifferentEmail') }}
            </button>
          </div>
        </Transition>

        <button
          type="submit"
          class="ui-btn ui-btn--primary login-form__email-submit"
          :disabled="primaryCtaDisabled"
          :aria-describedby="primaryCtaDisabledHint ? 'login-primary-cta-hint' : undefined"
        >
          {{ primaryCtaLabel }}
        </button>
        <p
          v-if="primaryCtaDisabledHint"
          id="login-primary-cta-hint"
          class="login-form__cta-hint"
          role="status"
        >
          {{ primaryCtaDisabledHint }}
        </p>
      </form>

      <div class="login-form__divider login-form__rise login-form__rise--5" role="separator">
        <span class="login-form__divider-label">{{ t('login.divider.or') }}</span>
      </div>

      <div
        class="login-form__oauth-row login-form__rise login-form__rise--6"
        role="group"
        :aria-label="t('login.oauth.groupAria')"
      >
        <button
          type="button"
          :disabled="oauthOrConnectBusy"
          class="ui-btn login-form__oauth"
          :class="{ 'login-form__oauth--busy': loadingProvider === 'google' }"
          :title="t('login.oauth.google')"
          :aria-label="t('login.oauth.google')"
          :aria-busy="loadingProvider === 'google'"
          @click="login('google')"
        >
          <svg
            class="login-form__icon"
            width="20"
            height="20"
            viewBox="0 0 18 18"
            aria-hidden="true"
          >
            <path
              fill="#4285F4"
              d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
            />
            <path
              fill="#34A853"
              d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
            />
            <path
              fill="#FBBC05"
              d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
            />
            <path
              fill="#EA4335"
              d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
            />
          </svg>
          <span class="ui-visually-hidden visually-hidden" aria-live="polite">
            {{ loadingProvider === 'google' ? t('login.oauth.redirecting') : '' }}
          </span>
        </button>
        <button
          type="button"
          :disabled="oauthOrConnectBusy"
          class="ui-btn login-form__oauth"
          :class="{ 'login-form__oauth--busy': loadingProvider === 'microsoft' }"
          :title="t('login.oauth.microsoft')"
          :aria-label="t('login.oauth.microsoft')"
          :aria-busy="loadingProvider === 'microsoft'"
          @click="login('microsoft')"
        >
          <svg
            class="login-form__icon"
            width="20"
            height="20"
            viewBox="0 0 18 18"
            aria-hidden="true"
          >
            <path fill="#F25022" d="M0 0h8.5v8.5H0z" />
            <path fill="#7FBA00" d="M9.5 0H18v8.5H9.5z" />
            <path fill="#00A4EF" d="M0 9.5h8.5V18H0z" />
            <path fill="#FFB900" d="M9.5 9.5H18V18H9.5z" />
          </svg>
          <span class="ui-visually-hidden visually-hidden" aria-live="polite">
            {{ loadingProvider === 'microsoft' ? t('login.oauth.redirecting') : '' }}
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.login-form.page {
  /*
   * 内容列 ≈24rem；水平 padding 用紧凑值覆盖 .page 的 --pad-x，
   * 避免「24rem 含大侧垫」把标题挤成两行。
   */
  box-sizing: border-box;
  width: min(100%, 26.5rem);
  max-width: 26.5rem;
  margin-inline: auto;
  padding: clamp(var(--space-xl), 6vh, var(--space-3xl)) var(--space-lg)
    clamp(var(--space-section), 8vh, var(--space-hero-md)) var(--space-lg);
  transition: opacity var(--motion-duration-medium) var(--motion-easing-standard);
}

.login-form--leaving {
  opacity: 0;
  pointer-events: none;
}

/* ① 首屏阶梯入场（仅 --ready 后播；入场允许短位移） */
.login-form__rise {
  opacity: 0;
  transform: translateY(10px);
}

.login-form--ready .login-form__rise {
  animation: login-rise var(--motion-duration-medium) var(--motion-easing-emphasized) forwards;
}

.login-form--ready .login-form__rise--1 {
  animation-delay: 0ms;
}

.login-form--ready .login-form__rise--2 {
  animation-delay: calc(var(--motion-duration-fast) / 2);
}

.login-form--ready .login-form__rise--3 {
  animation-delay: var(--motion-duration-fast);
}

.login-form--ready .login-form__rise--4 {
  animation-delay: var(--motion-duration-short);
}

.login-form--ready .login-form__rise--5 {
  animation-delay: calc(var(--motion-stagger-step) * 5);
}

.login-form--ready .login-form__rise--6 {
  animation-delay: var(--motion-duration-medium);
}

@keyframes login-rise {
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.login-form .page__title {
  font-size: clamp(var(--text-display), 4vw, var(--text-fluid-36));

  /* 标题组内紧：标题下缘贴近说明 */
  margin: 0 0 var(--space-xs);
  max-width: 100%;

  /* 不用 balance：短标题会被刻意拆成两行；窄屏仍按词自然折 */
  text-wrap: wrap;
}

.login-form__logo {
  display: block;
  width: 48px;
  height: 48px;
  margin: 0 auto var(--space-sm);
  object-fit: contain;
  opacity: 0.92;
}

.login-form__email {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  max-width: none;

  /* 标题组 ↔ 表单：分组间距 */
  margin: var(--space-lg) auto 0;
  gap: var(--space-xs);
  text-align: left;
}

.login-form__field-label {
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  color: var(--on-surface);
}

.login-form__input {
  display: block;
  width: 100%;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0 var(--space-sm);
  border: 1px solid color-mix(in srgb, var(--border) 70%, var(--ink));
  border-radius: var(--radius-sm);
  background: var(--surface-raised);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);

  /* ⑥ 焦点环 / 边框；③ 禁用 opacity — 禁止 hover 几何变换 */
  transition:
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    box-shadow var(--motion-duration-short) var(--motion-easing-standard),
    background-color var(--motion-duration-short) var(--motion-easing-standard),
    opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__input::placeholder {
  color: var(--on-surface-muted);
}

.login-form__input:focus-visible {
  border-color: var(--focus-ring, var(--accent));
  outline: none;
  outline-offset: 0;
  box-shadow: inset 0 0 0 1px var(--focus-ring, var(--accent));
}

.login-form__input:disabled {
  filter: var(--disabled-filter);
}

.login-form__input:read-only {
  /* 码区态锁邮箱：可读、可选，勿做成禁用灰 */
  color: var(--ink);
  cursor: default;
  background: color-mix(in srgb, var(--surface) 88%, var(--border));
}

/* 盖掉 Chrome 自动填充浅蓝底（inset 阴影压过 UA 背景） */
.login-form__input:autofill,
.login-form__input:-webkit-autofill,
.login-form__input:autofill:hover,
.login-form__input:autofill:focus,
.login-form__input:-webkit-autofill:hover,
.login-form__input:-webkit-autofill:focus,
.login-form__input:-webkit-autofill:active {
  -webkit-text-fill-color: var(--ink);
  caret-color: var(--ink);
  box-shadow: 0 0 0 1000px var(--surface-raised) inset;
  transition: background-color 99999s var(--motion-easing-emphasized) 0s;
}

.login-form__input:read-only:autofill,
.login-form__input:read-only:-webkit-autofill,
.login-form__input:read-only:-webkit-autofill:hover,
.login-form__input:read-only:-webkit-autofill:focus {
  box-shadow: 0 0 0 1000px color-mix(in srgb, var(--surface) 88%, var(--border)) inset;
}

.login-form__turnstile {
  /* interaction-only：静默过关时高度≈0；需交互时由部件自行撑开 */
  min-height: 0;
  margin-top: var(--space-3xs);
}

.login-form__turnstile-retry {
  margin-top: var(--space-3xs);
}

.login-form__otp-block {
  display: flex;
  flex-direction: column;

  /* label→输入 8px；输入→换邮箱 / 块内节奏对齐表单 gap */
  gap: var(--space-xs);
  margin-top: var(--space-3xs);
}

/* 单框 OTP + 重发尾段拼接；焦点环落在整行 */
.login-form__otp-row {
  display: flex;
  align-items: stretch;
  min-height: 44px;
  border: 1px solid color-mix(in srgb, var(--border) 70%, var(--ink));
  border-radius: var(--radius-sm);
  background: var(--surface-raised);
  overflow: hidden;
  transition:
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    box-shadow var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__otp-row:focus-within {
  border-color: var(--focus-ring, var(--accent));
  outline: none;
  outline-offset: 0;
  box-shadow: inset 0 0 0 1px var(--focus-ring, var(--accent));
}

/* ② 码区进出 */
.login-otp-enter-active,
.login-otp-leave-active {
  transition:
    opacity var(--motion-duration-medium) var(--motion-easing-standard),
    transform var(--motion-duration-medium) var(--motion-easing-emphasized);
}

.login-otp-enter-from,
.login-otp-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.login-otp-enter-to,
.login-otp-leave-from {
  opacity: 1;
  transform: translateY(0);
}

.login-form__input--otp {
  flex: 1 1 auto;
  min-width: 0;
  border: none;
  border-radius: 0;

  /* ≥16px：避免 iOS 聚焦自动缩放（故意不并入 --text-body=14px） */
  font-size: var(--text-fluid-16);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.28em;
}

.login-form__input--otp:focus-visible {
  outline: none;
}

.login-form__otp-resend {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-2xs);
  max-width: 46%;
  padding: 0 var(--space-sm);
  border: none;
  border-left: 1px solid var(--border);
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition:
    color var(--motion-duration-short) var(--motion-easing-standard),
    background-color var(--motion-duration-short) var(--motion-easing-standard),
    opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__otp-resend-icon {
  flex-shrink: 0;
}

/* ⑤ 倒计时秒数轻闪 */
.login-form__resend-sec {
  display: inline-block;
  min-width: 1.35em;
  font-variant-numeric: tabular-nums;
  text-align: center;
  animation: login-tick var(--motion-duration-short) var(--motion-easing-standard) both;
}

@keyframes login-tick {
  from {
    opacity: 0.35;
  }

  to {
    opacity: 1;
  }
}

.login-form__otp-resend:hover,
.login-form__otp-resend:focus-visible {
  color: var(--accent-hover);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}

.login-form__otp-resend:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.login-form__otp-resend:disabled {
  filter: var(--disabled-filter);
  cursor: default;
  background: transparent;
}

.login-form__text-link {
  align-self: flex-start;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  cursor: pointer;
  text-decoration: none;
  transition:
    color var(--motion-duration-short) var(--motion-easing-standard),
    opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__text-link:hover,
.login-form__text-link:focus-visible {
  color: var(--accent-hover);
}

.login-form__text-link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.login-form__text-link:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.login-form__email-submit {
  width: 100%;

  /* 表单 gap 0.5rem + 本边距 ≈ 16–20px，字段组与主 CTA 标准呼吸距 */
  margin-top: var(--space-sm);

  /* 与 OAuth 按钮同策略：文案切换不改宽高 */
  min-height: 44px;
  letter-spacing: 0.01em;

  /* ③ 与 pages.css ui-btn 对齐；禁用态 opacity 跟手 */
  transition:
    background var(--motion-duration-short) var(--motion-easing-standard),
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    color var(--motion-duration-short) var(--motion-easing-standard),
    opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  justify-content: center;
  margin: 0;
}

.login-form__cta-hint {
  margin: var(--space-xs) 0 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.login-form__divider {
  display: flex;
  align-items: center;
  width: 100%;
  margin: var(--space-lg) auto;
  gap: var(--space-sm);
  color: var(--on-surface-muted);
}

.login-form__divider::before,
.login-form__divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--border);
}

.login-form__divider-label {
  font-size: var(--text-caption);
  font-weight: var(--font-weight-regular);
  text-transform: lowercase;
}

.login-form__oauth-row {
  display: flex;
  flex-flow: row wrap;
  justify-content: center;
  align-items: center;

  /* 原 5rem 过散；两枚图标钮用 lg 间距即可 */
  gap: var(--space-lg);
  width: 100%;
  margin: 0 auto;
}

.login-form__oauth {
  position: relative;
  justify-content: center;
  box-sizing: border-box;
  width: 3rem;
  height: 3rem;
  min-width: 3rem;
  padding: 0;
  gap: 0;
  background: var(--surface-raised);
  border-color: color-mix(in srgb, var(--border) 70%, var(--ink));
  transition:
    background var(--motion-duration-short) var(--motion-easing-standard),
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.login-form__oauth:hover,
.login-form__oauth:focus-visible {
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-raised));
}

.login-form__oauth--busy {
  opacity: 0.72;
}

.login-form__icon {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
}

.hint {
  max-width: 22rem;
  margin: 0 auto;
  color: var(--on-surface-muted);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);
}

@media (width <= 480px) {
  .login-form.page {
    padding-top: clamp(var(--space-lg), 4vh, var(--space-section));
    padding-bottom: clamp(var(--space-xl), 6vh, var(--space-3xl));
  }

  .login-form__oauth-row {
    gap: var(--space-lg);
  }
}

/* ④ reduced-motion：入场/码区/倒计时/离场瞬时或仅 opacity */
@media (prefers-reduced-motion: reduce) {
  .login-form.page {
    transition: none;
  }

  .login-form--leaving {
    opacity: 1;
  }

  .login-form__rise {
    opacity: 1;
    transform: none;
  }

  .login-form--ready .login-form__rise {
    animation: none;
  }

  .login-otp-enter-active,
  .login-otp-leave-active {
    transition: none;
  }

  .login-otp-enter-from,
  .login-otp-leave-to {
    opacity: 1;
    transform: none;
  }

  .login-form__resend-sec {
    animation: none;
  }

  .login-form__input,
  .login-form__otp-row,
  .login-form__otp-resend,
  .login-form__email-submit,
  .login-form__oauth,
  .login-form__text-link {
    transition: none;
  }
}
</style>
