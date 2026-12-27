<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { billingCycleAriaPressed } from '../billing/billing-cycle-pressed'
import {
  nextCheckoutConfirmDelayMs,
  reduceCheckoutVerifyAttempt
} from '../billing/checkout-verify-flow'
import {
  buildPricingNextPath,
  resolvePricingPlanState,
  sanitizePricingCycle,
  type PricingAuthPhase,
  type PricingBillingCycle,
  type PricingCheckoutHint
} from '../billing/pricing-plan-state'
import { getPaidTiers, type Tier } from '../billing/tiers'
import { isCnMarketHost } from '../geo/resolve-geo-domain-redirect'
import { t } from '../i18n/t'
import type { WebsiteMessageKey } from '../i18n/t'
import { resolvePrimaryInstallCta } from '../install/store-links'
import { buildLoginHref } from '../services/auth-return'
import { createCheckoutSession, verifyCheckoutSubscription } from '../services/billing'
import {
  captureExtensionConnectParamsFromUrl,
  getPendingExtensionId
} from '../services/extension-auth-handoff'
import { runExtensionConnectFromWebsite } from '../services/run-extension-connect'
import { getSupabase } from '../services/supabase'
import { loadUserSubscription } from '../services/subscription'
import { signOut } from '../services/auth'

defineOptions({ name: 'PricingPage' })

const proTier = ref<Tier | null>(getPaidTiers()[0] ?? null)
const cycle = ref<PricingBillingCycle>('month')
const checkoutBusy = ref(false)
const checkoutError = ref('')
const checkoutReturnHint = ref<PricingCheckoutHint>(null)
/** 账单门户回跳 / 失败轻提示（与结账 hint 互不抢） */
const portalHint = ref<string>('')
const customerUserId = ref<string | null>(null)
const accessToken = ref<string | null>(null)
/** session settle 前未知；Pro CTA 用同尺寸禁用占位。 */
const authSettled = ref(false)
/** session 读取失败 */
const loadFailed = ref(false)
/** 大陆市场域名：展示换汇旁注（仍只标 USD 锚点） */
const showFxNote = ref(false)
/** Free 卡安装主 CTA */
const installHref = ref<string | null>(null)
const installLabelKey = ref<WebsiteMessageKey>('home.install.chrome_soon')
let checkoutPollTimer: ReturnType<typeof setTimeout> | null = null
/** 结账回跳 subscription_id：异常 / 瞬态重试须保留，禁止因 catch 清空 */
let checkoutSubscriptionId: string | null = null
/** 已完成的 verify/确认次数（含首次） */
let checkoutConfirmAttempts = 0

const intervalLabel = computed(() =>
  cycle.value === 'month' ? t('pricing.interval.month') : t('pricing.interval.year')
)
const fxNote = computed(() => t('pricing.fx_note'))
const proFeatures = computed(() => [
  t('pricing.pro.f1'),
  t('pricing.pro.f2'),
  t('pricing.pro.f3'),
  t('pricing.pro.f4')
])

const authPhase = computed<PricingAuthPhase>(() => {
  if (!authSettled.value) return 'unknown'
  if (loadFailed.value) return 'error'
  if (!customerUserId.value) return 'signed_out'
  return 'signed_in'
})

const planState = computed(() =>
  resolvePricingPlanState({
    authPhase: authPhase.value,
    checkoutHint: checkoutReturnHint.value
  })
)

function proDisplayTotal(): string {
  const usd = proTier.value?.displayUsd[cycle.value]
  return usd ? `$${usd}` : '—'
}

function currentPlanId(): 'pro_monthly' | 'pro_annual' | null {
  return proTier.value ? proTier.value.planId[cycle.value] : null
}

function resolveInstallCta(): void {
  const cta = resolvePrimaryInstallCta(window.location.hostname)
  installHref.value = cta.href
  if (cta.store === 'edge') {
    installLabelKey.value = cta.href ? 'home.install.edge' : 'home.install.edge_soon'
  } else {
    installLabelKey.value = cta.href ? 'home.install.chrome' : 'home.install.chrome_soon'
  }
}

/**
 * 未登录不得开 checkout：否则缺 yiveno_user_id → 孤立付款。
 * 已登录：购买前对账一次（非挂载订阅读）；有效 Pro 不再开新 checkout。
 */
async function subscribePro(): Promise<void> {
  if (
    planState.value.proCta.kind !== 'subscribe' &&
    planState.value.proCta.kind !== 'sign_in_subscribe'
  ) {
    console.warn('[Pricing] 当前 CTA 不允许 checkout', planState.value.proCta.kind)
    return
  }

  if (!customerUserId.value || !accessToken.value) {
    console.warn('[Pricing] Subscribe 需先登录，跳转 /login（保留 cycle）')
    window.location.assign(buildLoginHref(buildPricingNextPath(cycle.value), 'subscribe'))
    return
  }

  const plan = currentPlanId()
  if (!plan) return

  checkoutError.value = ''
  checkoutBusy.value = true
  try {
    const sub = await loadUserSubscription(accessToken.value)
    if (sub.status === 'ok' && sub.isPro) {
      console.warn('[Pricing] 已是有效 Pro，跳过 checkout')
      checkoutError.value = t('pricing.error.already_pro')
      return
    }

    const result = await createCheckoutSession(accessToken.value, plan)
    if (result.status === 'already_subscribed') {
      console.warn('[Pricing] Worker 判定已是 Pro，拒绝新 checkout')
      checkoutError.value = t('pricing.error.already_pro')
      return
    }
    if (result.status !== 'ok') {
      checkoutError.value = t('pricing.error.checkout_failed')
      return
    }
    window.location.assign(result.checkoutUrl)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error('[Pricing] checkout-session failed', detail)
    checkoutError.value = t('pricing.error.checkout_failed')
  } finally {
    checkoutBusy.value = false
  }
}

/** 消费 intent + cycle query，避免刷新重复开 checkout / 重复恢复。 */
function consumeSubscribeIntentQuery(): boolean {
  const params = new URLSearchParams(window.location.search)
  const hasIntent = params.get('intent') === 'subscribe'
  if (!hasIntent) return false
  params.delete('intent')
  params.delete('cycle')
  const clean = `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`
  window.history.replaceState({}, '', clean)
  return true
}

/** 登录回跳带 intent=subscribe 时自动续开 checkout（先恢复 cycle）。 */
async function resumeSubscribeIntentIfNeeded(): Promise<void> {
  const hadIntent = consumeSubscribeIntentQuery()
  if (!hadIntent) return

  if (!customerUserId.value) {
    console.warn('[Pricing] intent=subscribe 但无 session，再送登录')
    window.location.assign(buildLoginHref(buildPricingNextPath(cycle.value), 'subscribe'))
    return
  }
  console.warn('[Pricing] 登录回跳，自动打开 checkout')
  await subscribePro()
}

function isFailedCheckoutStatus(status: string | null): boolean {
  if (!status) return false
  return status === 'failed' || status === 'expired'
}

/**
 * 消费结账回跳 query（含 Dodo 追加的 id/status），避免刷新重复提示。
 * 兼容旧 `checkout=success`（历史 return_url / `/welcome` 301）。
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
  // 保留 cycle / intent 给后续恢复逻辑
  window.history.replaceState({}, '', clean.pathname + clean.search)
  return { fromCheckout: true, dodoStatus, subscriptionId }
}

const checkoutReturnHintText = computed(() => {
  if (checkoutReturnHint.value === 'failed') {
    return t('pricing.checkout.failed')
  }
  if (checkoutReturnHint.value === 'pending') {
    return t('pricing.checkout.pending')
  }
  if (checkoutReturnHint.value === 'need_session') {
    return t('pricing.checkout.need_session')
  }
  return ''
})

function dismissCheckoutReturnHint(): void {
  checkoutReturnHint.value = null
}

function dismissPortalHint(): void {
  portalHint.value = ''
}

/** 定价页底部：未装扩展时的账单门户一次性登录入口 */
function openPortalLogin(): void {
  window.location.assign(buildLoginHref('/pricing', 'portal'))
}

/**
 * 消费 portal 回跳 / 失败 query，避免刷新重复提示。
 */
function consumePortalBillingParams(): void {
  const params = new URLSearchParams(window.location.search)
  const billing = params.get('billing')
  if (billing !== 'portal_return' && billing !== 'portal_failed') return

  if (billing === 'portal_return') {
    portalHint.value = t('pricing.portal_return')
  } else {
    const reason = params.get('reason')
    if (reason === 'not_pro') {
      portalHint.value = t('pricing.error.portal_not_pro')
    } else if (reason === 'no_customer') {
      portalHint.value = t('pricing.error.portal_no_customer')
    } else {
      portalHint.value = t('pricing.error.portal_failed')
    }
  }

  const clean = new URL(window.location.href)
  clean.searchParams.delete('billing')
  clean.searchParams.delete('reason')
  window.history.replaceState({}, '', clean.pathname + clean.search + clean.hash)
}

/** 从 URL 恢复月/年展示选择（非法回落 month）。 */
function restoreCycleFromUrl(): void {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('cycle')) return
  cycle.value = sanitizePricingCycle(params.get('cycle'))
}

/** 结账 verify 成功后清本页会话（工具页终态）。 */
async function signOutAfterCheckoutTerminal(): Promise<void> {
  try {
    await signOut()
    customerUserId.value = null
    accessToken.value = null
    console.warn('[Pricing] 结账终态已 local signOut')
  } catch (err) {
    console.warn('[Pricing] 结账终态 signOut 失败', err)
  }
}

function clearCheckoutPollTimer(): void {
  if (checkoutPollTimer) {
    clearTimeout(checkoutPollTimer)
    checkoutPollTimer = null
  }
}

function scheduleCheckoutConfirmRetry(delayMs: number): void {
  clearCheckoutPollTimer()
  checkoutPollTimer = setTimeout(() => {
    checkoutPollTimer = null
    void runCheckoutConfirmAttempt()
  }, delayMs)
}

/**
 * 结账 verify + 订阅读确认一轮。瞬态不报 failed；超限诚实 failed；保留 subscription_id。
 */
async function runCheckoutConfirmAttempt(): Promise<void> {
  const subscriptionId = checkoutSubscriptionId
  const token = accessToken.value
  if (!subscriptionId || !token) return

  let outcome: 'ok' | 'failed' | 'transient'
  try {
    const verified = await verifyCheckoutSubscription(token, subscriptionId)
    outcome = verified.status
  } catch (err) {
    // 异常保留 subscription_id，按瞬态退避
    console.warn('[Pricing] checkout verify 异常，按瞬态重试', { subscriptionId, err })
    outcome = 'transient'
  }

  checkoutConfirmAttempts += 1
  const reduced = reduceCheckoutVerifyAttempt({
    outcome,
    attemptCompleted: checkoutConfirmAttempts,
    subscriptionId
  })
  checkoutSubscriptionId = reduced.subscriptionId

  if (reduced.terminalFailed) {
    console.warn('[Pricing] checkout confirm 终态失败', {
      subscriptionId: reduced.subscriptionId,
      outcome,
      attempts: checkoutConfirmAttempts
    })
    checkoutReturnHint.value = 'failed'
    return
  }

  if (outcome === 'ok') {
    const sub = await loadUserSubscription(token)
    if (sub.status === 'ok' && sub.isPro) {
      checkoutReturnHint.value = null
      checkoutSubscriptionId = null
      clearCheckoutPollTimer()
      await signOutAfterCheckoutTerminal()
      return
    }
  }

  checkoutReturnHint.value = 'pending'
  if (reduced.nextDelayMs != null) {
    scheduleCheckoutConfirmRetry(reduced.nextDelayMs)
  } else {
    // 保险：reduce 未标 terminal 但无延迟 → 诚实失败
    checkoutReturnHint.value = 'failed'
  }
}

/**
 * 仅 getSession（不挂载订阅读）。结账回跳有 session 才 verify。
 * 无 session 回跳 → 柔性 need_session 提示，不踢登录。
 */
async function loadSessionOnly(options?: {
  fromCheckout?: boolean
  dodoStatus?: string | null
  subscriptionId?: string | null
}): Promise<void> {
  const fromCheckout = options?.fromCheckout === true
  const dodoStatus = options?.dodoStatus ?? null
  if (options?.subscriptionId) {
    checkoutSubscriptionId = options.subscriptionId
    checkoutConfirmAttempts = 0
  }
  loadFailed.value = false

  try {
    const supabase = await getSupabase()
    const { data } = await supabase.auth.getSession()
    customerUserId.value = data.session?.user.id ?? null
    accessToken.value = data.session?.access_token ?? null

    if (!data.session?.user && fromCheckout) {
      if (isFailedCheckoutStatus(dodoStatus)) {
        checkoutReturnHint.value = 'failed'
      } else {
        // 柔性提示：不踢 /login
        checkoutReturnHint.value = 'need_session'
        console.warn('[Pricing] 结账回跳无 session，柔性提示（不踢登录）')
      }
      return
    }

    if (data.session?.access_token && fromCheckout && checkoutSubscriptionId) {
      await runCheckoutConfirmAttempt()
    }
  } catch (err) {
    console.warn('[Pricing] session load failed', err)
    // 结账路径：保留 subscription_id；有 token 才按瞬态重试，勿清 id 冒充 failed
    if (fromCheckout && checkoutSubscriptionId) {
      if (!accessToken.value) {
        checkoutReturnHint.value = 'need_session'
        return
      }
      checkoutReturnHint.value = 'pending'
      checkoutConfirmAttempts += 1
      const delay = nextCheckoutConfirmDelayMs(checkoutConfirmAttempts)
      if (delay == null) {
        checkoutReturnHint.value = 'failed'
      } else {
        scheduleCheckoutConfirmRetry(delay)
      }
      return
    }
    loadFailed.value = true
    customerUserId.value = null
    accessToken.value = null
  } finally {
    authSettled.value = true
  }
}

async function retryLoadSession(): Promise<void> {
  authSettled.value = false
  checkoutError.value = ''
  await loadSessionOnly()
}

onMounted(async () => {
  showFxNote.value = isCnMarketHost(window.location.hostname)
  resolveInstallCta()
  restoreCycleFromUrl()
  captureExtensionConnectParamsFromUrl()
  consumePortalBillingParams()
  const { fromCheckout, dodoStatus, subscriptionId } = consumeCheckoutReturnParams()
  if (fromCheckout && !isFailedCheckoutStatus(dodoStatus)) {
    checkoutReturnHint.value = 'pending'
  } else if (fromCheckout && isFailedCheckoutStatus(dodoStatus)) {
    checkoutReturnHint.value = 'failed'
  }

  await loadSessionOnly({ fromCheckout, dodoStatus, subscriptionId })

  // 结账回跳顺带 Connect：有 pending 扩展 id 则原地正向接通（不挡定价 CTA）
  const pendingExt = getPendingExtensionId()
  if (pendingExt && customerUserId.value) {
    void runExtensionConnectFromWebsite(pendingExt)
  }

  await resumeSubscribeIntentIfNeeded()
})

onUnmounted(() => {
  clearCheckoutPollTimer()
})
</script>

<template>
  <div class="pricing-page page page--wide">
    <header class="pricing-page__hero">
      <h1 class="page__title">{{ t('pricing.title') }}</h1>
      <p class="page__lede">{{ t('pricing.lede') }}</p>

      <div class="billing-toggle" role="group" :aria-label="t('pricing.cycle.aria')">
        <button
          type="button"
          class="toggle-btn"
          :class="{ active: cycle === 'month' }"
          :aria-pressed="billingCycleAriaPressed(cycle, 'month')"
          @click="cycle = 'month'"
        >
          {{ t('pricing.cycle.month') }}
        </button>
        <button
          type="button"
          class="toggle-btn"
          :class="{ active: cycle === 'year' }"
          :aria-pressed="billingCycleAriaPressed(cycle, 'year')"
          @click="cycle = 'year'"
        >
          {{ t('pricing.cycle.year') }}
        </button>
      </div>

      <p v-if="showFxNote" class="pricing-page__fx-note">{{ fxNote }}</p>
    </header>

    <p v-if="checkoutReturnHintText" class="ui-banner" role="status">
      {{ checkoutReturnHintText }}
      <button
        type="button"
        class="ui-banner__dismiss"
        :title="t('pricing.checkout.dismiss')"
        :aria-label="t('pricing.checkout.dismiss')"
        @click="dismissCheckoutReturnHint"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </p>
    <p v-if="checkoutError" class="ui-banner" role="alert">
      {{ checkoutError }}
    </p>
    <p v-if="portalHint" class="ui-banner" role="status">
      {{ portalHint }}
      <button
        type="button"
        class="ui-banner__dismiss"
        :title="t('pricing.checkout.dismiss')"
        :aria-label="t('pricing.checkout.dismiss')"
        @click="dismissPortalHint"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </p>

    <div class="plans">
      <section class="plan" aria-labelledby="plan-free">
        <div class="plan__head">
          <p id="plan-free" class="plan__tier">{{ t('pricing.free.tier') }}</p>
          <div class="plan__badge-slot" aria-hidden="true" />
        </div>
        <p class="plan__price">$0</p>
        <p class="plan__desc">{{ t('pricing.free.desc') }}</p>
        <ul class="plan__features">
          <li>{{ t('pricing.free.f1') }}</li>
          <li>{{ t('pricing.free.f2') }}</li>
          <li>{{ t('pricing.free.f3') }}</li>
          <li>{{ t('pricing.free.f4') }}</li>
        </ul>
        <div class="plan__cta">
          <a v-if="installHref" class="ui-btn ui-btn--block" :href="installHref">
            {{ t(installLabelKey) }}
          </a>
          <span v-else class="ui-btn ui-btn--block" style="opacity: 0.72; pointer-events: none">
            {{ t(installLabelKey) }}
          </span>
        </div>
      </section>

      <section class="plan plan--pro" aria-labelledby="plan-pro">
        <div class="plan__head">
          <p id="plan-pro" class="plan__tier">{{ t('pricing.pro.tier') }}</p>
          <div class="plan__badge-slot" aria-hidden="true" />
        </div>
        <p class="plan__price">
          {{ proDisplayTotal() }}<span class="plan__interval">{{ intervalLabel }}</span>
        </p>
        <p class="plan__desc">{{ t('pricing.pro.desc') }}</p>
        <ul class="plan__features">
          <li v-for="feature in proFeatures" :key="feature">{{ feature }}</li>
        </ul>
        <div class="plan__cta">
          <button
            v-if="planState.proCta.kind === 'skeleton'"
            class="ui-btn ui-btn--primary ui-btn--block plan__cta-skel"
            type="button"
            disabled
            aria-busy="true"
            :aria-label="t('pricing.pro.subscribe')"
          >
            <span class="plan__cta-skel-bar" aria-hidden="true" />
          </button>
          <button
            v-else-if="planState.proCta.kind === 'confirming'"
            class="ui-btn ui-btn--primary ui-btn--block"
            type="button"
            disabled
            aria-busy="true"
          >
            {{ t('pricing.pro.confirming') }}
          </button>
          <button
            v-else-if="planState.proCta.kind === 'retry'"
            class="ui-btn ui-btn--primary ui-btn--block plan__cta-retry"
            type="button"
            :title="t('pricing.plan.retry')"
            :aria-label="t('pricing.plan.retry')"
            @click="retryLoadSession"
          >
            <svg
              class="plan__cta-retry-icon"
              width="16"
              height="16"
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
            {{ t('pricing.plan.retry') }}
          </button>
          <button
            v-else
            class="ui-btn ui-btn--primary ui-btn--block"
            type="button"
            :disabled="checkoutBusy"
            @click="subscribePro"
          >
            {{
              checkoutBusy
                ? t('pricing.pro.opening')
                : planState.proCta.kind === 'sign_in_subscribe'
                  ? t('pricing.pro.sign_in_subscribe')
                  : t('pricing.pro.subscribe')
            }}
          </button>
        </div>
      </section>
    </div>

    <p class="pricing-page__footnote">{{ t('pricing.footnote') }}</p>
    <p class="pricing-page__portal-entry">
      <button type="button" class="pricing-page__portal-link" @click="openPortalLogin">
        {{ t('pricing.portal_entry') }}
      </button>
    </p>
  </div>
</template>

<style scoped>
.pricing-page__hero {
  text-align: center;
  margin-bottom: clamp(var(--space-xl), 5vw, var(--space-2xl));
}

.pricing-page__hero .page__lede {
  margin-left: auto;
  margin-right: auto;
  max-width: 36rem;
}

.billing-toggle {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--paper-dim);
}

.toggle-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: var(--space-xs) calc(var(--space-md) + 2px); /* ≈0.55rem 1.1rem */
  font: inherit;
  font-size: var(--text-body);
  cursor: pointer;
  color: var(--muted);
  transition:
    background var(--motion-duration-short),
    color var(--motion-duration-short);
}

.toggle-btn.active {
  background: var(--sage);
  color: var(--sage-on);
}

.plans {
  display: grid;
  gap: clamp(var(--space-md), 2.5vw, var(--space-xl));
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
}

.plan {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: clamp(var(--space-lg), 3vw, var(--space-xl));
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  background: var(--paper-dim);
  text-align: left;
  box-shadow: inset 0 0 0 0 transparent;
}

.plan--pro {
  background: var(--sage);
  border-color: var(--sage);
  color: var(--on-ink);
}

.plan__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  min-height: 1.75rem;
  margin-bottom: var(--space-md);
}

.plan__tier {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--on-surface-muted);
}

.plan--pro .plan__tier {
  color: color-mix(in srgb, var(--on-sage-fg) 70%, transparent);
}

.plan__badge-slot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: 1.5rem;
  min-width: 5.5rem;
}

.plan__price {
  margin: 0 0 var(--space-xs);
  font-family: var(--font-display);
  font-weight: var(--font-weight-regular);
  font-size: clamp(var(--text-fluid-30), 3.5vw, var(--text-fluid-40));
  letter-spacing: -0.03em;
  color: var(--ink);
}

.plan--pro .plan__price {
  color: var(--on-ink);
}

.plan__interval {
  font-family: var(--font-body);
  font-size: var(--text-meta);
  font-weight: 300;
  color: var(--muted);
  margin-left: var(--space-2xs);
}

.plan--pro .plan__interval {
  color: color-mix(in srgb, var(--on-sage-fg) 65%, transparent);
}

.plan__desc {
  margin: 0 0 var(--space-xl);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: var(--muted);
}

.plan--pro .plan__desc {
  color: color-mix(in srgb, var(--on-sage-fg) 75%, transparent);
}

.plan__features {
  margin: 0 0 var(--space-xl);
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  flex: 1;
}

.plan__features li {
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: var(--muted);
  padding-left: 0;
}

.plan--pro .plan__features li {
  color: color-mix(in srgb, var(--on-sage-fg) 85%, transparent);
}

.plan__cta {
  margin-top: auto;
  display: flex;
  align-items: center;
  min-height: 44px;
}

.plan__cta > * {
  width: 100%;
}

.plan__cta-retry {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
}

.plan__cta-retry-icon {
  flex-shrink: 0;
}

.plan__cta-skel {
  pointer-events: none;
}

.plan__cta-skel-bar {
  display: block;
  width: 42%;
  height: 12px;
  margin: 0 auto;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, currentcolor 28%, transparent);
  opacity: 0.75;
  animation: plan-cta-skel var(--motion-duration-pulse) var(--motion-easing-symmetric) infinite;
}

@keyframes plan-cta-skel {
  0%,
  100% {
    opacity: 0.45;
  }

  50% {
    opacity: 0.9;
  }
}

@media (prefers-reduced-motion: reduce) {
  .plan__cta-skel-bar {
    animation: none;
  }
}

.plan--pro {
  --ui-btn-border-color: color-mix(in srgb, var(--hero-fg) 25%, transparent);
  --ui-btn-bg: color-mix(in srgb, var(--hero-fg) 9%, transparent);
  --ui-btn-fg: color-mix(in srgb, var(--hero-fg) 90%, transparent);
  --ui-btn-bg-hover: color-mix(in srgb, var(--hero-fg) 15%, transparent);
  --ui-btn-primary-bg: color-mix(in srgb, var(--hero-fg) 14%, transparent);
  --ui-btn-primary-border-color: color-mix(in srgb, var(--hero-fg) 30%, transparent);
  --ui-btn-primary-fg: var(--on-ink);
  --ui-btn-primary-bg-hover: color-mix(in srgb, var(--hero-fg) 22%, transparent);
  --ui-btn-primary-border-hover: color-mix(in srgb, var(--hero-fg) 30%, transparent);
}

.pricing-page__fx-note {
  margin: var(--space-md) auto 0;
  max-width: 32rem;
  font-size: var(--text-meta);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.pricing-page__footnote {
  margin-top: clamp(var(--space-xl), 4vw, var(--space-section));
  text-align: center;
  color: var(--on-surface-muted);
  font-size: var(--text-meta);
  font-weight: 300;
  line-height: var(--leading-relaxed);
}

.pricing-page__portal-entry {
  margin-top: var(--space-md);
  text-align: center;
}

.pricing-page__portal-link {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
  font-size: var(--text-meta);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  text-decoration: underline;
  text-underline-offset: 0.15em;
  cursor: pointer;
}

.pricing-page__portal-link:hover {
  color: var(--sage);
}
</style>
