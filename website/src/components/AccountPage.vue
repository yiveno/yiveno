<script setup lang="ts">
import type { User } from '@supabase/supabase-js'
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { getSupabase } from '../services/supabase'
import {
  isActiveProSnapshot,
  loadUserSubscription,
  type UserSubscription
} from '../services/subscription'
import { subscriptionStatusMessageKey } from '../services/subscription-status-label'
import { bindModalFocusTrap } from '../composables/use-modal-focus-trap'
import { formatDate, formatDateTime } from '../services/date'
import {
  captureExtensionConnectParamsFromUrl,
  clearExtensionConnectParams,
  consumeFromExtensionSignInArrival,
  extractProfileFromUserMetadata,
  probeExtensionAuthStatus,
  rememberConnectedExtensionId,
  resolveExtensionHandoffTargetId
} from '../services/extension-auth-handoff'
import SoftToastHost from './SoftToastHost.vue'
import { useSoftToast } from '../composables/use-soft-toast'
import { runExtensionConnectFromWebsite } from '../services/run-extension-connect'
import {
  listAccountDevices,
  renameAccountDevice,
  revokeAccountDevice,
  type AccountDevice
} from '../services/account-devices'
import {
  buildDeviceMetaSegments,
  buildRevokeConfirmSummary,
  deviceEnvUnknownSuffix,
  formatDeviceLastSeenDisplay,
  resolveDeviceEnvKind,
  sortDevicesForAccountDisplay
} from '../services/account-device-display'
import {
  decideDeviceListReload,
  decideProbedDevicePresence,
  shouldReloadDevicesOnExtensionAuth
} from '../services/account-device-list-reload'
import {
  createCheckoutSession,
  createPortalSession,
  verifyCheckoutSubscription
} from '../services/billing'
import {
  startWebsiteAuthLiveness,
  type WebsiteAuthLivenessStop
} from '../services/auth-session-liveness'
import { clearNavIsProCache, writeNavIsProCacheOnVerified } from '../services/nav-pro-badge-cache'
import {
  ensureUiBridgeConnected,
  publishWebsiteAuthChanged,
  subscribeExtensionAuthChanged,
  type ExtensionAuthChangedPayload
} from '../services/ui-bridge'
import { buildLoginHref } from '../services/auth-return'
import { t, tFormat } from '../i18n/t'

defineOptions({ name: 'AccountPage' })

/**
 * 账户页范围：身份 · 权益 · 付费与管理 · 设备 · 结束会话。
 * 扩展 handoff 仍后台执行，不在本页展示。
 */

const user = ref<User | null>(null)
const profileAvatarUrl = ref('')
const profileDisplayName = ref('')
const subscription = ref<UserSubscription | null>(null)
const accessToken = ref<string | null>(null)
/** Worker 对账成功后才为 true；失败时不得把 unknown 当 Free。 */
const subscriptionVerified = ref(false)
const subscriptionLoadError = ref<string | null>(null)
/** 仅挡「未拿到 session」；不因 Dodo 对账堵整页。 */
const pageLoading = ref(true)
/** 订阅区单独转圈（含 Worker→Dodo 对账）。 */
const subscriptionLoading = ref(false)

const isPro = computed(() => isActiveProSnapshot(subscription.value))
const showConfirmedFree = computed(() => subscriptionVerified.value && !isPro.value)
const showVerifyError = computed(
  () => Boolean(subscriptionLoadError.value) && !subscriptionVerified.value && !isPro.value
)

const signInProvider = computed(() => {
  const raw = user.value?.app_metadata?.provider
  if (typeof raw !== 'string' || !raw.trim()) return t('account.provider.unknown')
  const p = raw.trim().toLowerCase()
  if (p === 'google') return t('account.provider.google')
  if (p === 'azure' || p === 'microsoft') return t('account.provider.microsoft')
  if (p === 'email') return t('account.provider.email')
  return raw
})

const checkoutBusy = ref(false)
const checkoutError = ref('')
const portalBusy = ref(false)
const portalError = ref('')

/** 设备列表（D 方案；官网 JWT 调 Worker） */
const devices = ref<AccountDevice[]>([])
const devicesLoading = ref(false)
const devicesError = ref('')
const deviceActionId = ref<string | null>(null)
/** 本机扩展 probe 命中的 deviceId；探测失败则为 null（不标当前设备） */
const currentDeviceId = ref<string | null>(null)
/** 撤销确认弹窗：点「撤销」打开；确认前不调 Worker */
const pendingRevokeDevice = ref<AccountDevice | null>(null)
const renamingDeviceId = ref<string | null>(null)
const renameDraft = ref('')
const renameError = ref('')
/** 重命名输入框；打开时聚焦 */
const renameInputRef = ref<HTMLInputElement | null>(null)
/** 打开重命名前的触发按钮，取消后还原焦点 */
const renameTriggerEl = ref<HTMLElement | null>(null)

/** 三个确认弹窗卡片 + 标题/描述 id（UIUX-21） */
const signOutDialogRef = ref<HTMLElement | null>(null)
const revokeDialogRef = ref<HTMLElement | null>(null)
const switchDialogRef = ref<HTMLElement | null>(null)
const signOutTitleId = useId()
const signOutDescId = useId()
const revokeTitleId = useId()
const revokeDescId = useId()
const switchTitleId = useId()
const switchDescId = useId()
let releaseSignOutTrap: (() => void) | null = null
let releaseRevokeTrap: (() => void) | null = null
let releaseSwitchTrap: (() => void) | null = null

/** 展示序：当前设备置顶，其余 lastSeenAt 倒序 */
const displayDevices = computed(() =>
  sortDevicesForAccountDisplay(devices.value, currentDeviceId.value)
)
/**
 * 结账回跳提示：中性 `?checkout=return` + Dodo 追加的 `status`。
 * 禁止把 URL 里的 success 字样当成「已付款」；授 Pro 只信投影。
 */
type CheckoutReturnHint = 'pending' | 'failed'
const checkoutReturnHint = ref<CheckoutReturnHint | null>(null)
let checkoutPollTimer: ReturnType<typeof setTimeout> | null = null

/** Dodo return_url 上的 status → 失败提示（订阅多为 failed；亦覆盖 expired） */
function isFailedCheckoutStatus(status: string | null): boolean {
  if (!status) return false
  return status === 'failed' || status === 'expired'
}

/**
 * 消费结账回跳 query（含 Dodo 追加的 id/status），避免刷新重复提示。
 * 兼容旧 `checkout=success`（历史 return_url / `/welcome` 301）。
 * 返回的 subscriptionId 供回跳复核；绝不把 URL 本身当授 Pro 依据。
 */
function consumeCheckoutReturnParams(): {
  fromCheckout: boolean
  dodoStatus: string | null
  subscriptionId: string | null
} {
  const params = new URLSearchParams(window.location.search)
  const checkout = params.get('checkout')
  const fromMarker = checkout === 'return' || checkout === 'success'
  const hasDodoIds = params.has('payment_id') || params.has('subscription_id')
  const dodoStatus = params.get('status')?.trim().toLowerCase() || null
  const subscriptionId = params.get('subscription_id')?.trim() || null
  if (!fromMarker && !hasDodoIds) {
    return { fromCheckout: false, dodoStatus: null, subscriptionId: null }
  }
  const clean = new URL(window.location.href)
  for (const key of [
    'checkout',
    'payment_id',
    'subscription_id',
    'status',
    'email',
    'license_key'
  ]) {
    clean.searchParams.delete(key)
  }
  window.history.replaceState({}, '', clean.pathname + clean.search)
  return { fromCheckout: true, dodoStatus, subscriptionId }
}

function dismissCheckoutReturnHint(): void {
  checkoutReturnHint.value = null
}

const checkoutReturnHintText = computed(() => {
  if (checkoutReturnHint.value === 'failed') {
    return t('account.checkout.failed')
  }
  if (checkoutReturnHint.value === 'pending') {
    return t('account.checkout.pending')
  }
  return ''
})

/** 订阅周期文案：续订中用日期；已取消续订用本地到期时刻。 */
const periodLabel = computed(() => {
  const end = subscription.value?.currentPeriodEnd
  if (!end) return ''
  if (subscription.value?.cancelAtPeriodEnd) {
    return tFormat('account.plan.pro_until', { datetime: formatDateTime(end) })
  }
  return tFormat('account.plan.renews', { date: formatDate(end) })
})

/** 订阅 status 本地化（禁止裸露枚举字面量）。 */
const subscriptionStatusLabel = computed(() => {
  const status = subscription.value?.status
  if (!status) return ''
  return t(subscriptionStatusMessageKey(status))
})

/** 无 displayName 时 h1 已用邮箱，meta 不再重复同一邮箱（只留登录方式）。 */
const showIdentityEmailInMeta = computed(() => Boolean(profileDisplayName.value.trim()))

/** 退出确认弹窗（点退出按钮后打开；确认前不改登录态）。 */
const showSignOutConfirm = ref(false)
/** 扩展账号切换确认（from-extension 带回 extension_switch）。 */
const showExtensionSwitchConfirm = ref(false)
const pendingExtensionSwitchId = ref('')
const pendingExtensionDisplayName = ref('')
const pendingExtensionEmail = ref('')

const extensionSwitchLabel = computed(() => {
  return (
    pendingExtensionDisplayName.value ||
    pendingExtensionEmail.value ||
    t('from_extension.anonymous_extension')
  )
})

type ChromeRuntimeMessenger = {
  sendMessage: (
    extensionId: string,
    message: unknown,
    responseCallback?: (response: unknown) => void
  ) => void
  lastError?: { message?: string }
}

function getChromeRuntime(): ChromeRuntimeMessenger | null {
  const chromeApi = (globalThis as { chrome?: { runtime?: ChromeRuntimeMessenger } }).chrome
  return chromeApi?.runtime ?? null
}

function sendToExtension(extensionId: string, message: unknown): Promise<unknown> {
  const runtime = getChromeRuntime()
  if (!runtime?.sendMessage) {
    return Promise.resolve(null)
  }
  return new Promise(resolve => {
    try {
      runtime.sendMessage(extensionId, message, response => {
        void runtime.lastError
        resolve(response ?? null)
      })
    } catch {
      resolve(null)
    }
  })
}

function readProbeUser(probe: unknown): {
  signedIn: boolean
  userId: string
  email: string
  displayName: string
  isAnonymous: boolean
} {
  if (typeof probe !== 'object' || probe === null || (probe as { ok?: unknown }).ok !== true) {
    return { signedIn: false, userId: '', email: '', displayName: '', isAnonymous: false }
  }
  const row = probe as {
    signedIn?: unknown
    userId?: unknown
    email?: unknown
    displayName?: unknown
    isAnonymous?: unknown
  }
  return {
    signedIn: row.signedIn === true,
    userId: typeof row.userId === 'string' ? row.userId.trim() : '',
    email: typeof row.email === 'string' ? row.email.trim() : '',
    displayName: typeof row.displayName === 'string' ? row.displayName.trim() : '',
    isAnonymous: row.isAnonymous === true
  }
}

function clearExtensionSwitchParams(): void {
  const clean = new URL(window.location.href)
  clean.searchParams.delete('extension_switch')
  clean.searchParams.delete('extension_id')
  window.history.replaceState({}, '', clean.pathname + clean.search)
}

function openSignOutConfirm(): void {
  showSignOutConfirm.value = true
}

function closeSignOutConfirm(): void {
  showSignOutConfirm.value = false
}

function confirmSignOut(): void {
  showSignOutConfirm.value = false
  void handleSignOut()
}

function keepWebsiteAccountOnExtensionSwitch(): void {
  showExtensionSwitchConfirm.value = false
  pendingExtensionSwitchId.value = ''
  pendingExtensionDisplayName.value = ''
  pendingExtensionEmail.value = ''
  clearExtensionSwitchParams()
}

function switchToExtensionAccount(): void {
  const extensionId = pendingExtensionSwitchId.value.trim()
  if (!extensionId) return
  const next = encodeURIComponent('/account')
  window.location.assign(
    `/auth/from-extension/?extension_id=${encodeURIComponent(extensionId)}&next=${next}&confirm=1`
  )
}

function onAccountDialogKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (showSignOutConfirm.value) {
    closeSignOutConfirm()
    return
  }
  if (pendingRevokeDevice.value) {
    closeRevokeConfirm()
    return
  }
  if (showExtensionSwitchConfirm.value) {
    keepWebsiteAccountOnExtensionSwitch()
    return
  }
  if (renamingDeviceId.value) {
    event.preventDefault()
    cancelRename()
  }
}

watch(showSignOutConfirm, open => {
  releaseSignOutTrap?.()
  releaseSignOutTrap = null
  if (!open) return
  void nextTick(() => {
    if (signOutDialogRef.value) {
      releaseSignOutTrap = bindModalFocusTrap(signOutDialogRef.value)
    }
  })
})

watch(pendingRevokeDevice, device => {
  releaseRevokeTrap?.()
  releaseRevokeTrap = null
  if (!device) return
  void nextTick(() => {
    if (revokeDialogRef.value) {
      releaseRevokeTrap = bindModalFocusTrap(revokeDialogRef.value)
    }
  })
})

watch(showExtensionSwitchConfirm, open => {
  releaseSwitchTrap?.()
  releaseSwitchTrap = null
  if (!open) return
  void nextTick(() => {
    if (switchDialogRef.value) {
      releaseSwitchTrap = bindModalFocusTrap(switchDialogRef.value)
    }
  })
})

/**
 * URL 带 extension_switch=1 时探测扩展账号；真实异账号则弹确认。
 * 扩展匿名占位不当异账号：清参数后直接用官网会话接通。
 */
async function maybePromptExtensionSwitch(websiteUserId: string): Promise<void> {
  const params = new URLSearchParams(window.location.search)
  if (params.get('extension_switch') !== '1') return
  const extensionId = params.get('extension_id')?.trim() ?? ''
  if (!extensionId) {
    clearExtensionSwitchParams()
    return
  }

  const probe = await sendToExtension(extensionId, {
    type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE',
    payload: {}
  })
  const extension = readProbeUser(probe)
  if (!extension.signedIn || !extension.userId) {
    clearExtensionSwitchParams()
    return
  }

  // 匿名占位：不弹切换确认，直接接通
  if (extension.isAnonymous) {
    clearExtensionSwitchParams()
    const connectStatus = await runExtensionConnectFromWebsite(extensionId)
    if (connectStatus === 'ok') {
      void loadDevices()
    }
    return
  }

  if (extension.userId === websiteUserId) {
    clearExtensionSwitchParams()
    return
  }

  pendingExtensionSwitchId.value = extensionId
  pendingExtensionDisplayName.value = extension.displayName
  pendingExtensionEmail.value = extension.email
  showExtensionSwitchConfirm.value = true
}

/**
 * 拉订阅（Worker 内强制对账，约数秒）。
 * @param silent 已有快照时后台刷新，不把订阅区打回全量 Loading。
 */
async function loadSubscription(options: { silent?: boolean } = {}): Promise<boolean> {
  if (!accessToken.value) return false
  const silent = Boolean(options.silent && subscription.value)
  if (!silent) {
    subscriptionLoading.value = true
  }
  try {
    const result = await loadUserSubscription(accessToken.value)
    if (result.status === 'ok') {
      subscription.value = result.subscription
      subscriptionVerified.value = true
      subscriptionLoadError.value = null
      writeNavIsProCacheOnVerified(result.isPro)
      return result.isPro
    }
    subscriptionLoadError.value = result.errorCode
    console.warn('[Account] subscription load failed', result.errorCode)
    return isPro.value
  } finally {
    subscriptionLoading.value = false
  }
}

function refreshSubscriptionOnVisible(): void {
  if (document.visibilityState !== 'visible') return
  void loadSubscription({ silent: true })
}

/** 经门禁的设备列表重载：上次实际发起时间（epoch ms）；0 = 尚未经门禁发起 */
let lastDeviceListReloadAt = 0
/** 本会话已为「探测缺失」触发过一次重载的 deviceId */
let alreadyReloadedForMissingDeviceId: string | null = null
let unsubscribeExtensionAuth: (() => void) | null = null
/** 防抖尾随重试定时器（合并，不叠加） */
let deviceListReloadTrailingTimer: ReturnType<typeof setTimeout> | null = null

function clearDeviceListReloadTrailing(): void {
  if (deviceListReloadTrailingTimer) {
    clearTimeout(deviceListReloadTrailingTimer)
    deviceListReloadTrailingTimer = null
  }
}

/**
 * 扩展 Connect / 可见性 / focus 共用：防抖尾随合并，操作中跳过。
 */
function scheduleDeviceListReload(): void {
  const decision = decideDeviceListReload({
    signedIn: Boolean(accessToken.value?.trim() && user.value),
    devicesLoading: devicesLoading.value,
    deviceActionId: deviceActionId.value,
    msSinceLastReload: lastDeviceListReloadAt === 0 ? null : Date.now() - lastDeviceListReloadAt,
    hasPendingTrailing: deviceListReloadTrailingTimer !== null
  })
  if (decision.action === 'reload') {
    clearDeviceListReloadTrailing()
    lastDeviceListReloadAt = Date.now()
    void loadDevices()
    return
  }
  if (decision.action === 'schedule_trailing') {
    deviceListReloadTrailingTimer = setTimeout(() => {
      deviceListReloadTrailingTimer = null
      // 到期后再过同一门禁（可能仍 loading / action → skip）
      scheduleDeviceListReload()
    }, decision.delayMs)
  }
  // skip：loading / action_in_progress / trailing_pending / not_signed_in — 不另排尾随
}

function onExtensionAuthChanged(payload: ExtensionAuthChangedPayload): void {
  if (!shouldReloadDevicesOnExtensionAuth(payload)) return
  scheduleDeviceListReload()
}

/** 回前台：订阅静默刷新 + 设备列表重载 */
function onDocumentVisibilityChange(): void {
  refreshSubscriptionOnVisible()
  if (document.visibilityState === 'visible') {
    scheduleDeviceListReload()
  }
}

function onWindowFocus(): void {
  scheduleDeviceListReload()
}

async function startMonthlyCheckout(): Promise<void> {
  if (!accessToken.value) return
  checkoutError.value = ''
  checkoutBusy.value = true
  try {
    const proNow = await loadSubscription({ silent: true })
    if (proNow) {
      console.warn('[Account] 已是有效 Pro，跳过 checkout')
      checkoutError.value = t('pricing.error.already_pro')
      return
    }
    const result = await createCheckoutSession(accessToken.value, 'pro_monthly')
    if (result.status === 'already_subscribed') {
      await loadSubscription({ silent: true })
      console.warn('[Account] Worker 判定已是 Pro，拒绝新 checkout')
      checkoutError.value = t('pricing.error.already_pro')
      return
    }
    if (result.status !== 'ok') {
      checkoutError.value = t('account.checkout.error')
      return
    }
    window.location.assign(result.checkoutUrl)
  } finally {
    checkoutBusy.value = false
  }
}

async function openPortal(): Promise<void> {
  if (!accessToken.value) return
  portalError.value = ''
  portalBusy.value = true
  try {
    const url = await createPortalSession(accessToken.value)
    if (!url) {
      console.warn('[Account] portal-session refused')
      portalError.value = t('account.error.portal_refused')
      return
    }
    window.location.assign(url)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error('[Account] portal-session network/failed', detail)
    portalError.value = t('account.error.portal_network')
  } finally {
    portalBusy.value = false
  }
}

let stopAuthLiveness: WebsiteAuthLivenessStop | null = null

onMounted(async () => {
  captureExtensionConnectParamsFromUrl()
  const { fromCheckout, dodoStatus, subscriptionId } = consumeCheckoutReturnParams()
  if (fromCheckout) {
    checkoutReturnHint.value = isFailedCheckoutStatus(dodoStatus) ? 'failed' : 'pending'
  }
  const params = new URLSearchParams(window.location.search)
  const extensionId = params.get('extension_id')?.trim()
  const wantConnect = params.get('connect_extension') === '1'
  // 无 connect 意图：只记退出目标，禁止误 mint
  if (extensionId && !wantConnect) {
    rememberConnectedExtensionId(extensionId)
  }
  // URL 无 connect_extension：清残留 pending，避免误把看账户当成 Connect
  if (!wantConnect) {
    clearExtensionConnectParams()
  }

  const supabase = await getSupabase()
  const { data } = await supabase.auth.getSession()
  if (!data?.session?.user) {
    // Connect 意图但未登录 → 带参去登录页
    if (wantConnect && extensionId) {
      const login = new URLSearchParams()
      login.set('connect_extension', '1')
      login.set('extension_id', extensionId)
      window.location.replace(`/login?${login.toString()}`)
      return
    }
    // 结账回跳丢会话：带回中性 checkout 标记（保留 subscription_id 供复核），登完仍落到账户页
    if (fromCheckout) {
      const next = new URLSearchParams()
      next.set('checkout', 'return')
      if (isFailedCheckoutStatus(dodoStatus)) next.set('status', 'failed')
      if (subscriptionId) next.set('subscription_id', subscriptionId)
      window.location.replace(buildLoginHref(`/account?${next.toString()}`))
      return
    }
    window.location.replace('/login')
    return
  }
  user.value = data.session.user
  accessToken.value = data.session.access_token
  const profile = extractProfileFromUserMetadata(
    data.session.user.user_metadata as Record<string, unknown> | undefined
  )
  profileAvatarUrl.value = profile.avatarUrl ?? ''
  // 仅真实 displayName；无则 h1 用 email，meta 不重复邮箱（UIUX-22）
  profileDisplayName.value = profile.displayName ?? ''
  pageLoading.value = false
  const fromExtensionLabel = consumeFromExtensionSignInArrival()
  if (fromExtensionLabel) {
    useSoftToast().success(
      tFormat('from_extension.signed_in_via_extension', { account: fromExtensionLabel })
    )
  }
  void maybePromptExtensionSwitch(data.session.user.id)
  document.addEventListener('keydown', onAccountDialogKeydown)
  document.addEventListener('visibilitychange', onDocumentVisibilityChange)
  window.addEventListener('focus', onWindowFocus)
  // 订阅前后显式建 Port；失败静默，不挡账户页
  void ensureUiBridgeConnected().catch(error => {
    console.warn('[AccountPage] ui-bridge connect (before subscribe) failed', error)
  })
  unsubscribeExtensionAuth = subscribeExtensionAuthChanged(onExtensionAuthChanged)
  void ensureUiBridgeConnected().catch(error => {
    console.warn('[AccountPage] ui-bridge connect (after subscribe) failed', error)
  })
  // 回跳带 subscription_id：先经 Dodo API 复核投影（dev 无 webhook 时开通 Pro）；再拉订阅
  if (
    fromCheckout &&
    subscriptionId &&
    accessToken.value &&
    checkoutReturnHint.value === 'pending'
  ) {
    const verified = await verifyCheckoutSubscription(accessToken.value, subscriptionId)
    if (verified.status === 'failed') {
      console.warn('[Account] checkout verify failed', { subscriptionId })
      checkoutReturnHint.value = 'failed'
    }
  }
  const becamePro = await loadSubscription()
  // 已是 Pro：不必再挂「核对中」；失败提示保留到用户 Dismiss
  if (becamePro && checkoutReturnHint.value === 'pending') {
    checkoutReturnHint.value = null
  }
  // webhook / 复核可能晚几秒：仅非失败回跳再对账一次
  if (fromCheckout && !becamePro && checkoutReturnHint.value === 'pending') {
    checkoutPollTimer = setTimeout(() => {
      checkoutPollTimer = null
      void loadSubscription({ silent: true }).then(isProNow => {
        if (isProNow && checkoutReturnHint.value === 'pending') {
          checkoutReturnHint.value = null
        }
      })
    }, 2500)
  }
  // 本浏览器官网会话作废时尽快回登录页（扩展挤掉不踢官网）
  stopAuthLiveness = await startWebsiteAuthLiveness(() => {
    clearNavIsProCache()
    window.location.replace('/login')
  })

  void loadDevices()

  // Connect 回退路径：账户页原地 device-register（不进登录壳）；与 UI 桥零导航共用 runExtensionConnect
  if (wantConnect && extensionId) {
    void runExtensionConnectFromWebsite(extensionId, { announceViaBridge: true }).then(status => {
      if (
        status === 'ok' ||
        status === 'account_mismatch' ||
        status === 'failed' ||
        status === 'device_token_rejected'
      ) {
        const clean = new URL(window.location.href)
        clean.searchParams.delete('connect_extension')
        clean.searchParams.delete('extension_id')
        window.history.replaceState({}, '', clean.pathname + clean.search)
      }
      if (status === 'ok') {
        void loadDevices()
      }
    })
  }
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onDocumentVisibilityChange)
  window.removeEventListener('focus', onWindowFocus)
  document.removeEventListener('keydown', onAccountDialogKeydown)
  releaseSignOutTrap?.()
  releaseSignOutTrap = null
  releaseRevokeTrap?.()
  releaseRevokeTrap = null
  releaseSwitchTrap?.()
  releaseSwitchTrap = null
  unsubscribeExtensionAuth?.()
  unsubscribeExtensionAuth = null
  clearDeviceListReloadTrailing()
  if (checkoutPollTimer) {
    clearTimeout(checkoutPollTimer)
    checkoutPollTimer = null
  }
  stopAuthLiveness?.()
  stopAuthLiveness = null
})

async function handleSignOut() {
  const supabase = await getSupabase()
  // 只清本浏览器官网会话；不踢本机扩展（与 Connect 显式接通对称）
  await supabase.auth.signOut({ scope: 'local' })
  clearNavIsProCache()
  // UI 桥：扩展 Connect 条可消失；扩展登录态仍由扩展自己管
  try {
    await ensureUiBridgeConnected()
    publishWebsiteAuthChanged({ signedIn: false })
  } catch (error) {
    console.warn('[AccountPage] ui-bridge auth publish failed', error)
  }
  window.location.href = '/login'
}

type ResolveCurrentDeviceResult = {
  currentDeviceId: string | null
  /** 探到 id 不在列表：本轮结束后再拉一次（仅一次） */
  chainReloadForMissing: boolean
}

/**
 * 对 handoff 目标扩展探测本机会话；同账号且 deviceId 在列表 → 标当前设备。
 * extensionId 取 resolveExtensionHandoffTargetId（pending 优先）；为 null 则跳过。
 * 探到但不在列表 → 链式重载一次；已重载过仍不在 → 放弃。
 */
async function resolveCurrentDeviceId(
  listed: AccountDevice[],
  websiteUserId: string
): Promise<ResolveCurrentDeviceResult> {
  const expectedUserId = websiteUserId.trim()
  if (!expectedUserId) {
    return { currentDeviceId: null, chainReloadForMissing: false }
  }
  const extensionId = resolveExtensionHandoffTargetId()
  if (!extensionId) {
    return { currentDeviceId: null, chainReloadForMissing: false }
  }
  const listedIds = listed.map(d => d.deviceId)
  try {
    const probe = await probeExtensionAuthStatus(extensionId, expectedUserId)
    if (probe.kind === 'same_account' && probe.deviceId?.trim()) {
      const presence = decideProbedDevicePresence({
        probedDeviceId: probe.deviceId,
        listedDeviceIds: listedIds,
        alreadyReloadedForMissingDeviceId
      })
      if (!presence) {
        return { currentDeviceId: null, chainReloadForMissing: false }
      }
      if (presence.kind === 'present') {
        return { currentDeviceId: presence.deviceId, chainReloadForMissing: false }
      }
      if (presence.kind === 'missing_reload') {
        alreadyReloadedForMissingDeviceId = presence.deviceId
        return { currentDeviceId: null, chainReloadForMissing: true }
      }
      // missing_give_up：不循环
      return { currentDeviceId: null, chainReloadForMissing: false }
    }
  } catch {
    // 探测失败不挡列表
  }
  return { currentDeviceId: null, chainReloadForMissing: false }
}

async function loadDevices(): Promise<void> {
  const token = accessToken.value?.trim()
  if (!token) return
  devicesLoading.value = true
  devicesError.value = ''
  let chainReloadForMissing = false
  try {
    const result = await listAccountDevices(token)
    if (result.status === 'ok') {
      devices.value = result.devices
      const websiteUserId = user.value?.id?.trim() ?? ''
      const resolved = await resolveCurrentDeviceId(result.devices, websiteUserId)
      currentDeviceId.value = resolved.currentDeviceId
      chainReloadForMissing = resolved.chainReloadForMissing
      return
    }
    if (result.status === 'unauthorized') {
      window.location.replace('/login')
      return
    }
    devicesError.value = t('account.devices_load_error')
  } finally {
    devicesLoading.value = false
  }
  // 探测到 deviceId 却不在本轮列表：结束后再拉一次（alreadyReloaded 防循环）
  if (chainReloadForMissing) {
    void loadDevices()
  }
}

function beginRename(device: AccountDevice, event?: Event): void {
  const trigger = event?.currentTarget
  renameTriggerEl.value = trigger instanceof HTMLElement ? trigger : null
  renamingDeviceId.value = device.deviceId
  renameDraft.value = device.name
  renameError.value = ''
  void nextTick(() => {
    renameInputRef.value?.focus()
  })
}

function cancelRename(): void {
  renamingDeviceId.value = null
  renameDraft.value = ''
  renameError.value = ''
  const trigger = renameTriggerEl.value
  renameTriggerEl.value = null
  void nextTick(() => {
    trigger?.focus()
  })
}

async function saveRename(deviceId: string): Promise<void> {
  const token = accessToken.value?.trim()
  if (!token) return
  const name = renameDraft.value.trim()
  if (!name || name.length > 64) {
    renameError.value = t('account.devices_rename_invalid')
    return
  }
  deviceActionId.value = deviceId
  renameError.value = ''
  try {
    const result = await renameAccountDevice(token, deviceId, name)
    if (result.status === 'ok') {
      if (result.device) {
        devices.value = devices.value.map(d => (d.deviceId === deviceId ? result.device! : d))
      } else {
        devices.value = devices.value.map(d => (d.deviceId === deviceId ? { ...d, name } : d))
      }
      cancelRename()
      return
    }
    if (result.status === 'invalid_name') {
      renameError.value = t('account.devices_rename_invalid')
      return
    }
    if (result.status === 'unauthorized') {
      window.location.replace('/login')
      return
    }
    renameError.value = t('account.devices_load_error')
  } finally {
    deviceActionId.value = null
  }
}

function openRevokeConfirm(device: AccountDevice): void {
  pendingRevokeDevice.value = device
}

function closeRevokeConfirm(): void {
  pendingRevokeDevice.value = null
}

async function confirmRevokeDevice(): Promise<void> {
  const device = pendingRevokeDevice.value
  const token = accessToken.value?.trim()
  if (!device || !token) return
  pendingRevokeDevice.value = null
  deviceActionId.value = device.deviceId
  devicesError.value = ''
  try {
    const result = await revokeAccountDevice(token, device.deviceId)
    if (result.status === 'ok' || result.status === 'not_found') {
      devices.value = devices.value.filter(d => d.deviceId !== device.deviceId)
      if (currentDeviceId.value === device.deviceId) {
        currentDeviceId.value = null
      }
      return
    }
    if (result.status === 'unauthorized') {
      window.location.replace('/login')
      return
    }
    devicesError.value = t('account.devices_revoke_error')
  } finally {
    deviceActionId.value = null
  }
}

/** 设备时间：日期 + 时分 */
function formatDeviceTime(iso: string): string {
  return formatDateTime(iso)
}

function formatDeviceLastSeen(iso: string): string {
  return formatDeviceLastSeenDisplay(iso, Date.now(), formatDeviceTime, {
    justNow: t('account.time.just_now'),
    minutesAgo: n => tFormat('account.time.minutes_ago', { count: n }),
    hoursAgo: n => tFormat('account.time.hours_ago', { count: n }),
    daysAgo: n => tFormat('account.time.days_ago', { count: n })
  })
}

function isCurrentDevice(deviceId: string): boolean {
  return Boolean(currentDeviceId.value && currentDeviceId.value === deviceId)
}

function deviceEnvBadgeLabel(extensionId: string | null | undefined): string | null {
  const kind = resolveDeviceEnvKind(extensionId)
  if (kind === 'dev') return t('account.devices_env_dev')
  if (kind === 'prod') return t('account.devices_env_prod')
  if (kind === 'unknown' && extensionId?.trim()) {
    return tFormat('account.devices_env_unknown', {
      suffix: deviceEnvUnknownSuffix(extensionId)
    })
  }
  return null
}

function deviceMetaLine(device: AccountDevice): string {
  return buildDeviceMetaSegments({
    platform: device.platform,
    name: device.name,
    browserVersion: device.browserVersion,
    deviceId: device.deviceId,
    lastSeenLabel: formatDeviceLastSeen(device.lastSeenAt),
    createdLabel: formatDeviceTime(device.createdAt),
    lastSeenPrefix: t('account.devices_last_seen'),
    createdPrefix: t('account.devices_created')
  }).join(' · ')
}

function revokeConfirmSummary(device: AccountDevice): string {
  return buildRevokeConfirmSummary({
    name: device.name,
    deviceId: device.deviceId,
    createdLabel: formatDeviceTime(device.createdAt)
  })
}
</script>

<template>
  <!-- 首帧：与真实页同几何骨架；无可见加载文案（aria 保留） -->
  <div
    v-if="pageLoading"
    class="account page"
    role="status"
    aria-live="polite"
    :aria-label="t('account.loading')"
  >
    <header class="account__identity" aria-hidden="true">
      <div class="account__who">
        <div class="account__skel account__skel--avatar" />
        <div class="account__who-text">
          <div class="account__skel account__skel--name" />
          <div class="account__skel account__skel--line account__skel--short" />
        </div>
      </div>
      <div class="account__sign-out-wrap">
        <div class="account__skel account__skel--btn" />
      </div>
    </header>

    <section class="account__plan" aria-hidden="true">
      <h2 class="account__section-label">{{ t('account.plan_heading') }}</h2>
      <div class="account__plan-panel account__plan-panel--loading">
        <div class="account__skel account__skel--title" />
        <div class="account__skel account__skel--line" />
        <div class="account__skel account__skel--line account__skel--short" />
      </div>
    </section>

    <section class="account__devices" aria-hidden="true">
      <h2 class="account__section-label">{{ t('account.devices_heading') }}</h2>
      <ul class="account__device-list">
        <li v-for="n in 2" :key="n" class="account__device-row account__device-row--skel">
          <div class="account__skel account__skel--line" />
          <div class="account__skel account__skel--line account__skel--short" />
          <div class="account__skel account__skel--actions" />
        </li>
      </ul>
    </section>
  </div>

  <div v-else-if="user" class="account page">
    <p
      v-if="checkoutReturnHint"
      class="account__checkout-hint"
      :class="{ 'account__checkout-hint--failed': checkoutReturnHint === 'failed' }"
      :role="checkoutReturnHint === 'failed' ? 'alert' : 'status'"
      aria-live="polite"
    >
      <span>{{ checkoutReturnHintText }}</span>
      <button
        type="button"
        class="account__checkout-hint-dismiss"
        @click="dismissCheckoutReturnHint"
      >
        {{ t('account.dismiss') }}
      </button>
    </p>

    <!-- 1. 身份 -->
    <header class="account__identity">
      <div class="account__who">
        <img
          v-if="profileAvatarUrl"
          class="account__avatar"
          :src="profileAvatarUrl"
          alt=""
          width="56"
          height="56"
          decoding="async"
        />
        <!-- 无 OAuth 头像：品牌标，禁止邮箱首字符（数字/符号无意义） -->
        <img
          v-else
          class="account__avatar account__avatar--brand"
          src="/images/logo-mark.svg"
          alt=""
          width="56"
          height="56"
          decoding="async"
        />
        <div class="account__who-text">
          <h1 class="account__name">{{ profileDisplayName || user.email }}</h1>
          <p class="account__meta">
            <template v-if="showIdentityEmailInMeta">
              <span class="account__meta-email">{{ user.email }}</span>
              <span class="account__dot" aria-hidden="true">·</span>
            </template>
            <span class="account__meta-provider">{{ signInProvider }}</span>
          </p>
        </div>
      </div>
      <!-- 4. 结束会话（仅本浏览器官网；不联动扩展） -->
      <div class="account__sign-out-wrap">
        <button type="button" class="account__sign-out" @click="openSignOutConfirm">
          {{ t('account.sign_out') }}
        </button>
      </div>
    </header>

    <!-- 2. 权益 + 3. 付费与管理 -->
    <section class="account__plan" aria-labelledby="account-plan-heading">
      <h2 id="account-plan-heading" class="account__section-label">
        {{ t('account.plan_heading') }}
      </h2>

      <div
        v-if="subscriptionLoading && !subscription"
        class="account__plan-panel account__plan-panel--loading"
        role="status"
        aria-live="polite"
        :aria-label="t('account.checking_plan')"
      >
        <div class="account__skel account__skel--title" />
        <div class="account__skel account__skel--line" />
        <div class="account__skel account__skel--line account__skel--short" />
      </div>

      <div v-else class="account__plan-panel" :class="{ 'account__plan-panel--pro': isPro }">
        <div class="account__plan-top">
          <p class="account__plan-name">
            {{
              isPro
                ? t('account.plan.pro')
                : showVerifyError
                  ? t('account.plan.load_failed')
                  : t('account.plan.free')
            }}
          </p>
          <p v-if="subscriptionLoading" class="account__plan-updating" role="status">
            {{ t('account.plan.updating') }}
          </p>
        </div>
        <p v-if="showVerifyError" class="account__plan-renew" role="alert">
          {{ t('account.plan.verify_error') }}
        </p>
        <p v-else-if="isPro && subscription?.status" class="account__plan-renew">
          <span class="account__plan-status">{{ subscriptionStatusLabel }}</span>
          <template v-if="subscription.currentPeriodEnd"> · {{ periodLabel }} </template>
        </p>
        <div class="account__plan-actions">
          <button
            v-if="showVerifyError"
            type="button"
            class="ui-btn ui-btn--primary"
            :disabled="subscriptionLoading"
            @click="loadSubscription()"
          >
            {{ t('account.retry') }}
          </button>
          <button
            v-if="showConfirmedFree"
            type="button"
            class="ui-btn ui-btn--primary"
            :disabled="checkoutBusy || subscriptionLoading"
            @click="startMonthlyCheckout"
          >
            {{ checkoutBusy ? t('account.opening') : t('account.upgrade') }}
          </button>
          <button
            v-if="isPro"
            type="button"
            class="ui-btn"
            :disabled="subscriptionLoading || portalBusy"
            @click="openPortal"
          >
            {{ portalBusy ? t('account.opening') : t('account.manage') }}
          </button>
          <a class="ui-btn ui-btn--ghost" href="/pricing">{{ t('account.view_pricing') }}</a>
        </div>
        <p v-if="checkoutError || portalError" class="account__error" role="alert">
          {{ checkoutError || portalError }}
        </p>
      </div>
    </section>

    <!-- 设备列表（扩展 device token） -->
    <section class="account__devices" aria-labelledby="account-devices-heading">
      <h2 id="account-devices-heading" class="account__section-label">
        {{ t('account.devices_heading') }}
      </h2>
      <!-- 首轮无列表时骨架；已有内容时刷新不回骨架 -->
      <ul
        v-if="devicesLoading && displayDevices.length === 0"
        class="account__device-list"
        role="status"
        aria-live="polite"
        :aria-label="t('account.devices_loading')"
      >
        <li
          v-for="n in 2"
          :key="n"
          class="account__device-row account__device-row--skel"
          aria-hidden="true"
        >
          <div class="account__skel account__skel--line" />
          <div class="account__skel account__skel--line account__skel--short" />
          <div class="account__skel account__skel--actions" />
        </li>
      </ul>
      <p v-else-if="devicesError" class="account__error" role="alert">{{ devicesError }}</p>
      <p v-else-if="displayDevices.length === 0" class="account__devices-status">
        {{ t('account.devices_empty') }}
      </p>
      <ul v-else class="account__device-list">
        <li v-for="device in displayDevices" :key="device.deviceId" class="account__device-row">
          <div class="account__device-main">
            <template v-if="renamingDeviceId === device.deviceId">
              <label class="account__device-rename">
                <span class="visually-hidden">{{ t('account.devices_name') }}</span>
                <input
                  ref="renameInputRef"
                  v-model="renameDraft"
                  type="text"
                  maxlength="64"
                  class="account__device-rename-input"
                  :disabled="deviceActionId === device.deviceId"
                  :aria-label="tFormat('account.devices_rename_aria', { name: device.name })"
                />
              </label>
              <p v-if="renameError" class="account__error" role="alert">{{ renameError }}</p>
              <div class="account__device-actions">
                <button
                  type="button"
                  class="ui-btn ui-btn--primary"
                  :disabled="deviceActionId === device.deviceId"
                  @click="saveRename(device.deviceId)"
                >
                  {{ t('account.devices_rename_save') }}
                </button>
                <button
                  type="button"
                  class="ui-btn ui-btn--ghost"
                  :disabled="deviceActionId === device.deviceId"
                  @click="cancelRename"
                >
                  {{ t('account.devices_rename_cancel') }}
                </button>
              </div>
            </template>
            <template v-else>
              <div class="account__device-title">
                <p class="account__device-name">{{ device.name }}</p>
                <span
                  v-if="isCurrentDevice(device.deviceId)"
                  class="account__device-badge account__device-badge--current"
                >
                  {{ t('account.devices_current') }}
                </span>
                <span v-if="deviceEnvBadgeLabel(device.extensionId)" class="account__device-badge">
                  {{ deviceEnvBadgeLabel(device.extensionId) }}
                </span>
              </div>
              <p class="account__device-meta">{{ deviceMetaLine(device) }}</p>
              <div class="account__device-actions">
                <button
                  type="button"
                  class="ui-btn ui-btn--ghost"
                  :disabled="deviceActionId === device.deviceId"
                  :aria-label="tFormat('account.devices_rename_aria', { name: device.name })"
                  @click="beginRename(device, $event)"
                >
                  {{ t('account.devices_rename') }}
                </button>
                <button
                  type="button"
                  class="ui-btn ui-btn--danger"
                  :disabled="deviceActionId === device.deviceId"
                  :aria-label="tFormat('account.devices_revoke_aria', { name: device.name })"
                  @click="openRevokeConfirm(device)"
                >
                  {{
                    deviceActionId === device.deviceId
                      ? t('account.devices_revoke_busy')
                      : t('account.devices_revoke')
                  }}
                </button>
              </div>
            </template>
          </div>
        </li>
      </ul>
    </section>
  </div>

  <!-- 退出确认：打开时不改登录态；确认才调 handleSignOut -->
  <div v-if="showSignOutConfirm" class="account__dialog-overlay" @click.self="closeSignOutConfirm">
    <div
      ref="signOutDialogRef"
      class="account__dialog-card"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="signOutTitleId"
      :aria-describedby="signOutDescId"
      tabindex="-1"
    >
      <h2 :id="signOutTitleId" class="account__dialog-title">{{ t('account.sign_out') }}</h2>
      <p :id="signOutDescId" class="account__dialog-body">{{ t('account.sign_out_scope_hint') }}</p>
      <div class="account__dialog-actions">
        <button type="button" class="ui-btn ui-btn--ghost" @click="closeSignOutConfirm">
          {{ t('account.cancel') }}
        </button>
        <button type="button" class="ui-btn ui-btn--primary" @click="confirmSignOut">
          {{ t('account.sign_out') }}
        </button>
      </div>
    </div>
  </div>

  <!-- 撤销设备确认：与退出弹窗共用 overlay/card；确认才调 Worker -->
  <div v-if="pendingRevokeDevice" class="account__dialog-overlay" @click.self="closeRevokeConfirm">
    <div
      ref="revokeDialogRef"
      class="account__dialog-card"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="revokeTitleId"
      :aria-describedby="revokeDescId"
      tabindex="-1"
    >
      <h2 :id="revokeTitleId" class="account__dialog-title">{{ t('account.devices_revoke') }}</h2>
      <p :id="revokeDescId" class="account__dialog-body">
        {{ t('account.devices_revoke_confirm') }}
      </p>
      <p class="account__dialog-body">{{ revokeConfirmSummary(pendingRevokeDevice) }}</p>
      <p
        v-if="isCurrentDevice(pendingRevokeDevice.deviceId)"
        class="account__dialog-body account__dialog-body--warn"
      >
        {{ t('account.devices_revoke_confirm_current') }}
      </p>
      <div class="account__dialog-actions">
        <button type="button" class="ui-btn ui-btn--ghost" @click="closeRevokeConfirm">
          {{ t('account.cancel') }}
        </button>
        <button type="button" class="ui-btn ui-btn--primary" @click="confirmRevokeDevice">
          {{ t('account.devices_revoke') }}
        </button>
      </div>
    </div>
  </div>

  <!-- 扩展异账号切换确认（与退出弹窗共用 overlay/card） -->
  <div
    v-if="showExtensionSwitchConfirm"
    class="account__dialog-overlay"
    @click.self="keepWebsiteAccountOnExtensionSwitch"
  >
    <div
      ref="switchDialogRef"
      class="account__dialog-card"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="switchTitleId"
      :aria-describedby="switchDescId"
      tabindex="-1"
    >
      <h2 :id="switchTitleId" class="account__dialog-title">{{ t('from_extension.title') }}</h2>
      <p :id="switchDescId" class="account__dialog-body">{{ t('from_extension.copy_switch') }}</p>
      <p class="account__dialog-body">{{ t('from_extension.switch_warn') }}</p>
      <dl class="account__dialog-accounts">
        <div>
          <dt>{{ t('from_extension.extension_account') }}</dt>
          <dd>{{ extensionSwitchLabel }}</dd>
        </div>
        <div>
          <dt>{{ t('from_extension.website_account') }}</dt>
          <dd>{{ user?.email || t('from_extension.unknown_account') }}</dd>
        </div>
      </dl>
      <div class="account__dialog-actions">
        <button
          type="button"
          class="ui-btn ui-btn--ghost"
          @click="keepWebsiteAccountOnExtensionSwitch"
        >
          {{ t('from_extension.keep_current') }}
        </button>
        <button type="button" class="ui-btn ui-btn--primary" @click="switchToExtensionAccount">
          {{ t('from_extension.continue') }}
        </button>
      </div>
    </div>
  </div>

  <SoftToastHost />
</template>

<style scoped>
.account {
  max-width: 720px;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.account__devices {
  margin-top: clamp(var(--space-xl), 4vw, var(--space-section));
  padding-top: clamp(var(--space-lg), 3vw, var(--space-xl));
  border-top: 1px solid var(--border);
}

.account__devices-status {
  margin: 0;
  font-size: var(--text-body);
  color: var(--muted);
}

.account__device-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.account__device-row {
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--paper-dim) 55%, transparent);
}

.account__device-row--skel {
  min-height: 5.5rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-xs);
}

.account__device-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
}

.account__device-name {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  color: var(--ink);
}

.account__device-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px calc(var(--space-2xs) + 2px); /* ≈0.1em 0.45em */
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--text-meta);
  font-weight: var(--font-weight-regular);
  line-height: 1.3;
  color: var(--muted);
  background: color-mix(in srgb, var(--paper-dim) 70%, transparent);
}

.account__device-badge--current {
  border-color: color-mix(in srgb, var(--sage) 35%, var(--border));
  color: var(--charcoal);
  background: color-mix(in srgb, var(--sage) 12%, var(--paper));
}

.account__device-meta {
  margin: var(--space-xs) 0 0;
  font-size: var(--text-meta);
  color: var(--muted);
  line-height: var(--leading-relaxed);
}

.account__device-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
}

.account__device-rename-input {
  width: min(100%, 20rem);
  padding: var(--space-xs) var(--space-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font: inherit;
  background: var(--paper);
  color: var(--ink);
}

.account__checkout-hint {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-sm) var(--space-md);
  margin: 0 0 clamp(var(--space-lg), 3vw, var(--space-xl));
  padding: var(--space-sm) var(--space-md);
  border: 1px solid color-mix(in srgb, var(--sage) 28%, var(--border));
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--sage) 8%, var(--paper));
  font-size: var(--text-body);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-relaxed);
  color: var(--charcoal);
}

.account__checkout-hint--failed {
  border-color: color-mix(in srgb, var(--danger) 35%, var(--border));
  background: color-mix(in srgb, var(--danger) 8%, var(--paper));
}

.account__checkout-hint-dismiss {
  flex-shrink: 0;
  margin: 0;
  padding: 2px var(--space-xs);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  font: inherit;
  font-size: var(--text-meta);
  color: var(--muted);
  cursor: pointer;
}

.account__checkout-hint-dismiss:hover {
  background: color-mix(in srgb, var(--paper-dim) 80%, transparent);
  color: var(--charcoal);
}

.account__checkout-hint-dismiss:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.account__identity {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-lg);
  margin-bottom: clamp(var(--space-xl), 4vw, var(--space-section));
  padding-bottom: clamp(var(--space-lg), 3vw, var(--space-xl));
  border-bottom: 1px solid var(--border);
}

.account__who {
  display: flex;
  align-items: center;
  flex: 1;
  gap: var(--space-md);
  min-width: 0;
}

.account__avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--paper-dim);
}

.account__avatar--brand {
  box-sizing: border-box;
  padding: var(--space-xs);
  object-fit: contain;
  background: var(--paper-dim);
  border: 1px solid var(--border);
}

.account__who-text {
  min-width: 0;
}

.account__name {
  margin: 0;
  font-family: var(--font-display);
  font-weight: var(--font-weight-regular);
  font-size: clamp(var(--text-fluid-24), 3.2vw, var(--text-fluid-30));
  letter-spacing: -0.025em;
  line-height: var(--leading-tight);
  color: var(--ink);
  overflow-wrap: anywhere;
}

.account__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px var(--space-2xs);
  margin: var(--space-xs) 0 0;
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-snug);

  /* sage-muted 对 paper 仅 2.73:1；muted 约 5.26:1（UIUX-23） */
  color: var(--muted);
}

.account__meta-email {
  min-width: 0;

  /* 仅邮箱可断；勿用 anywhere，避免把 Google 拆成 Googl / e */
  overflow-wrap: break-word;
}

.account__meta-provider {
  flex-shrink: 0;
  white-space: nowrap;
}

.account__dot {
  flex-shrink: 0;
  opacity: 0.7;
}

.account__sign-out-wrap {
  flex-shrink: 0;
  margin-top: var(--space-2xs);
}

.account__sign-out {
  padding: var(--space-xs) var(--space-xs);
  border: none;
  border-radius: var(--radius);
  background: transparent;
  font: inherit;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-regular);
  color: var(--muted);
  cursor: pointer;
}

.account__sign-out:hover {
  background: color-mix(in srgb, var(--paper-dim) 80%, transparent);
  color: var(--charcoal);
}

.account__sign-out:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.account__dialog-overlay {
  position: fixed;
  inset: 0;

  /* 高于 --z-nav(60)，避免顶栏穿透可点（UIUX-21） */
  z-index: calc(var(--z-nav) + 10);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-md);
  background: var(--overlay-scrim);
}

.account__dialog-card {
  width: min(100%, 26rem);
  padding: clamp(var(--space-lg), 3vw, var(--space-xl));
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--paper);
  box-shadow: 0 12px 40px color-mix(in srgb, var(--ink) 12%, transparent);
  outline: none;
}

.account__dialog-title {
  margin: 0 0 var(--space-sm);
  font-family: var(--font-display);
  font-size: clamp(var(--text-title), 2.5vw, var(--text-fluid-24));
  font-weight: var(--font-weight-regular);
  letter-spacing: -0.02em;
  color: var(--ink);
}

.account__dialog-body {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--charcoal);
}

.account__dialog-body--warn {
  color: var(--ink);
}

.account__dialog-accounts {
  display: grid;
  gap: var(--space-sm);
  margin: 0 0 var(--space-md);
}

.account__dialog-accounts dt {
  font-size: var(--text-caption);
  color: var(--muted);
}

.account__dialog-accounts dd {
  margin: 2px 0 0;
  font-weight: var(--font-weight-medium);
  overflow-wrap: break-word;
  color: var(--ink);
}

.account__dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-xs);
  margin-top: var(--space-md);
}

.account__section-label {
  margin: 0 0 var(--space-sm);
  font-family: var(--font-body);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.06em;
  text-transform: uppercase;

  /* 与 .account__meta 同：≥4.5:1（UIUX-23） */
  color: var(--muted);
}

.account__plan {
  margin-bottom: 0;
}

.account__plan-panel {
  padding: clamp(var(--space-lg), 3vw, var(--space-xl));
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--paper) 72%, white);
}

.account__plan-panel--pro {
  border-color: color-mix(in srgb, var(--sage) 28%, var(--border));
  background: color-mix(in srgb, var(--sage) 8%, var(--paper));
}

.account__plan-panel--loading {
  min-height: 120px;
}

.account__plan-top {
  display: flex;
  align-items: baseline;
  gap: var(--space-xs);
  flex-wrap: wrap;
}

.account__plan-name {
  margin: 0;
  font-family: var(--font-display);
  font-weight: var(--font-weight-regular);
  font-size: clamp(var(--text-fluid-26), 3.5vw, var(--text-fluid-32));
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--ink);
}

.account__plan-updating {
  margin: 0;
  font-size: var(--text-meta);
  font-weight: 300;
  color: var(--on-surface-muted);
}

.account__plan-renew {
  margin: var(--space-xs) 0 0;
  font-size: var(--text-body);
  font-weight: 300;
  color: var(--muted);
}

.account__plan-status {
  text-transform: capitalize;
}

.account__plan-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-lg);
}

.account__error {
  margin: var(--space-sm) 0 0;
  font-size: var(--text-meta);
  color: var(--danger);
}

.account__skel {
  height: 12px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--border) 70%, var(--paper));
  opacity: 0.85;
  animation: account-skel 1.2s ease-in-out infinite;
}

.account__skel--avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  flex-shrink: 0;
}

.account__skel--name {
  width: 42%;
  height: 28px;
  margin-bottom: var(--space-xs);
}

.account__skel--btn {
  width: 4.5rem;
  height: 1.75rem;
}

.account__skel--title {
  width: 28%;
  height: 28px;
  margin-bottom: var(--space-md);
}

.account__skel--line {
  width: 88%;
  margin-bottom: var(--space-xs);
}

.account__skel--short {
  width: 54%;
}

.account__skel--actions {
  width: 40%;
  height: 2rem;
  margin-top: var(--space-xs);
  margin-bottom: 0;
}

@keyframes account-skel {
  0%,
  100% {
    opacity: 0.55;
  }

  50% {
    opacity: 0.95;
  }
}

@media (prefers-reduced-motion: reduce) {
  .account__skel {
    animation: none;
  }
}

/* 窄于 md：身份区纵向（官网断点闭集 · 640） */
@media (width < 640px) {
  .account__identity {
    flex-direction: column;
    align-items: stretch;
  }

  .account__sign-out {
    align-self: flex-start;
    margin-top: 0;
    padding-left: 0;
  }
}
</style>
