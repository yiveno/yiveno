<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { billingCycleAriaPressed } from '../billing/billing-cycle-pressed'
import {
  buildPricingNextPath,
  resolvePricingPlanState,
  sanitizePricingCycle,
  type PricingAuthPhase,
  type PricingBillingCycle,
  type PricingCheckoutHint,
  type PricingSubscriptionResult
} from '../billing/pricing-plan-state'
import { getPaidTiers, type Tier } from '../billing/tiers'
import { isCnMarketHost } from '../geo/resolve-geo-domain-redirect'
import { getWebsiteEffectiveUiLocale } from '../i18n/locale'
import { t, tFormat } from '../i18n/t'
import { buildLoginHref } from '../services/auth-return'
import { createCheckoutSession, verifyCheckoutSubscription } from '../services/billing'
import {
  captureExtensionConnectParamsFromUrl,
  getPendingExtensionId
} from '../services/extension-auth-handoff'
import { runExtensionConnectFromWebsite } from '../services/run-extension-connect'
import { getSupabase } from '../services/supabase'
import { loadUserSubscription } from '../services/subscription'
import { writeNavIsProCacheOnVerified } from '../services/nav-pro-badge-cache'

defineOptions({ name: 'PricingPage' })

const proTier = ref<Tier | null>(getPaidTiers()[0] ?? null)
const cycle = ref<PricingBillingCycle>('month')
const checkoutBusy = ref(false)
const checkoutError = ref('')
const checkoutReturnHint = ref<PricingCheckoutHint>(null)
const customerUserId = ref<string | null>(null)
const accessToken = ref<string | null>(null)
const isPro = ref(false)
const cancelAtPeriodEnd = ref(false)
const currentPeriodEnd = ref<string | null>(null)
/**
 * session +（已登录时）订阅对账 settle 前未知；禁止先显登录态 CTA 再换 Pro。
 * 未 settle：CTA 用同尺寸禁用占位。
 */
const authSettled = ref(false)
/** session 读取或订阅拉取失败：不得当 Free */
const loadFailed = ref(false)
/** 大陆市场域名：展示换汇旁注（仍只标 USD 锚点） */
const showFxNote = ref(false)
let checkoutPollTimer: ReturnType<typeof setTimeout> | null = null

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

const subscriptionResult = computed<PricingSubscriptionResult>(() => {
  if (!authSettled.value) return { status: 'pending' }
  if (loadFailed.value && customerUserId.value) return { status: 'error' }
  if (!customerUserId.value) return { status: 'pending' }
  return {
    status: 'ok',
    isPro: isPro.value,
    cancelAtPeriodEnd: cancelAtPeriodEnd.value,
    currentPeriodEnd: currentPeriodEnd.value
  }
})

const planState = computed(() =>
  resolvePricingPlanState({
    authPhase: authPhase.value,
    subscription: subscriptionResult.value,
    checkoutHint: checkoutReturnHint.value
  })
)

const proUntilFreeText = computed(() => {
  const iso = planState.value.proUntilFreeIso
  if (!iso) return ''
  const locale = getWebsiteEffectiveUiLocale()
  const formatted = new Intl.DateTimeFormat(locale === 'zh_CN' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(new Date(iso))
  return tFormat('pricing.pro.until_free', { date: formatted })
})

/** Free 登录链：纯 href（不在模板里调 buildLoginHref，避免重复写 sessionStorage） */
const freeSignInHref = computed(() => `/login?next=${encodeURIComponent('/pricing')}`)

function proDisplayTotal(): string {
  const usd = proTier.value?.displayUsd[cycle.value]
  return usd ? `$${usd}` : '—'
}

function currentPlanId(): 'pro_monthly' | 'pro_annual' | null {
  return proTier.value ? proTier.value.planId[cycle.value] : null
}

function applySubscriptionOk(result: {
  isPro: boolean
  subscription: {
    cancelAtPeriodEnd?: boolean
    currentPeriodEnd?: string
  }
}): void {
  isPro.value = result.isPro
  cancelAtPeriodEnd.value = result.subscription.cancelAtPeriodEnd === true
  currentPeriodEnd.value =
    typeof result.subscription.currentPeriodEnd === 'string'
      ? result.subscription.currentPeriodEnd
      : null
  writeNavIsProCacheOnVerified(result.isPro)
}

/** 对账后刷新 isPro；失败时保持原值且不写 nav 假 Free。 */
async function refreshProFlag(): Promise<boolean> {
  if (!accessToken.value) return false
  const result = await loadUserSubscription(accessToken.value)
  if (result.status === 'ok') {
    applySubscriptionOk(result)
    return result.isPro
  }
  console.warn('[Pricing] subscription load failed', result.errorCode)
  return isPro.value
}

/**
 * 未登录不得开 checkout：否则缺 yiveno_user_id → 孤立付款。
 * 已登录先对账：有效 Pro 不再开新 checkout。
 * unknown / error / confirming 不得开 checkout。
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
    const alreadyPro = await refreshProFlag()
    if (alreadyPro) {
      console.warn('[Pricing] 已是有效 Pro，跳过 checkout')
      checkoutError.value = t('pricing.error.already_pro')
      return
    }

    const result = await createCheckoutSession(accessToken.value, plan)
    if (result.status === 'already_subscribed') {
      isPro.value = true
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
  if (isPro.value || loadFailed.value) {
    console.warn('[Pricing] 已是 Pro 或套餐未知，跳过自动 checkout')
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
  return ''
})

function dismissCheckoutReturnHint(): void {
  checkoutReturnHint.value = null
}

/** 从 URL 恢复月/年展示选择（非法回落 month）。 */
function restoreCycleFromUrl(): void {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('cycle')) return
  cycle.value = sanitizePricingCycle(params.get('cycle'))
}

/**
 * 加载 session + 订阅；失败标 loadFailed，禁止当 Free。
 * 可重试（error CTA）。
 */
async function loadAccountPlanState(options?: {
  fromCheckout?: boolean
  dodoStatus?: string | null
  subscriptionId?: string | null
}): Promise<void> {
  const fromCheckout = options?.fromCheckout === true
  const dodoStatus = options?.dodoStatus ?? null
  const subscriptionId = options?.subscriptionId ?? null
  loadFailed.value = false

  try {
    const supabase = await getSupabase()
    const { data } = await supabase.auth.getSession()
    customerUserId.value = data.session?.user.id ?? null
    accessToken.value = data.session?.access_token ?? null

    if (!data.session?.user && fromCheckout) {
      const next = new URLSearchParams()
      next.set('cycle', cycle.value)
      next.set('checkout', 'return')
      if (isFailedCheckoutStatus(dodoStatus)) next.set('status', 'failed')
      if (subscriptionId) next.set('subscription_id', subscriptionId)
      // 结账回跳未登录：保留 cycle，登录后再回定价核对
      window.location.replace(buildLoginHref(`/pricing?${next.toString()}`))
      return
    }

    if (data.session?.access_token) {
      if (fromCheckout && subscriptionId && checkoutReturnHint.value === 'pending') {
        const verified = await verifyCheckoutSubscription(data.session.access_token, subscriptionId)
        if (verified.status === 'failed') {
          console.warn('[Pricing] checkout verify failed', { subscriptionId })
          checkoutReturnHint.value = 'failed'
        }
      }
      const result = await loadUserSubscription(data.session.access_token)
      if (result.status === 'ok') {
        applySubscriptionOk(result)
        if (result.isPro && checkoutReturnHint.value === 'pending') {
          checkoutReturnHint.value = null
        }
      } else {
        console.warn('[Pricing] subscription load failed', result.errorCode)
        loadFailed.value = true
      }
      if (
        fromCheckout &&
        !isPro.value &&
        checkoutReturnHint.value === 'pending' &&
        !loadFailed.value
      ) {
        checkoutPollTimer = setTimeout(() => {
          checkoutPollTimer = null
          void loadUserSubscription(data.session!.access_token).then(again => {
            if (again.status === 'ok' && again.isPro && checkoutReturnHint.value === 'pending') {
              applySubscriptionOk(again)
              checkoutReturnHint.value = null
            }
          })
        }, 2500)
      }
    }
  } catch (err) {
    console.warn('[Pricing] session load failed', err)
    loadFailed.value = true
    customerUserId.value = null
    accessToken.value = null
  } finally {
    authSettled.value = true
  }
}

async function retryLoadAccountPlan(): Promise<void> {
  authSettled.value = false
  checkoutError.value = ''
  await loadAccountPlanState()
}

onMounted(async () => {
  showFxNote.value = isCnMarketHost(window.location.hostname)
  restoreCycleFromUrl()
  captureExtensionConnectParamsFromUrl()
  const { fromCheckout, dodoStatus, subscriptionId } = consumeCheckoutReturnParams()
  if (fromCheckout) {
    checkoutReturnHint.value = isFailedCheckoutStatus(dodoStatus) ? 'failed' : 'pending'
  }

  await loadAccountPlanState({ fromCheckout, dodoStatus, subscriptionId })

  // 结账回跳顺带 Connect：有 pending 扩展 id 则原地正向接通（不挡定价 CTA）
  const pendingExt = getPendingExtensionId()
  if (pendingExt && customerUserId.value) {
    void runExtensionConnectFromWebsite(pendingExt, { announceViaBridge: true })
  }

  await resumeSubscribeIntentIfNeeded()
})

onUnmounted(() => {
  if (checkoutPollTimer) {
    clearTimeout(checkoutPollTimer)
    checkoutPollTimer = null
  }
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

    <div class="plans">
      <section
        class="plan"
        :class="{ 'plan--current': planState.currentPlan === 'free' }"
        aria-labelledby="plan-free"
        :aria-current="planState.currentPlan === 'free' ? true : undefined"
      >
        <div class="plan__head">
          <p id="plan-free" class="plan__tier">{{ t('pricing.free.tier') }}</p>
          <div class="plan__badge-slot">
            <span v-if="planState.currentPlan === 'free'" class="plan__badge plan__badge--free">
              <svg
                class="plan__badge-check"
                viewBox="0 0 16 16"
                width="12"
                height="12"
                aria-hidden="true"
                focusable="false"
              >
                <path fill="currentColor" d="M6.4 11.6 2.8 8l1.2-1.2 2.4 2.4 5.2-5.2L12.8 5.2z" />
              </svg>
              {{ t('pricing.current_plan') }}
            </span>
          </div>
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
          <button
            v-if="planState.freeCta.kind === 'skeleton'"
            class="ui-btn ui-btn--block plan__cta-skel"
            type="button"
            disabled
            aria-busy="true"
            :aria-label="t('pricing.free.cta')"
          >
            <span class="plan__cta-skel-bar" aria-hidden="true" />
          </button>
          <a
            v-else-if="planState.freeCta.kind === 'sign_in'"
            class="ui-btn ui-btn--block"
            :href="freeSignInHref"
          >
            {{ t('pricing.free.cta') }}
          </a>
          <p v-else-if="planState.freeCta.kind === 'current_status'" class="plan__status-line">
            {{ t('pricing.free.current_status') }}
          </p>
          <p v-else-if="planState.freeCta.kind === 'included_in_pro'" class="plan__status-line">
            {{ t('pricing.free.included_in_pro') }}
          </p>
          <p v-else-if="planState.freeCta.kind === 'plan_unknown'" class="plan__status-line">
            {{ t('pricing.plan.unknown') }}
          </p>
        </div>
      </section>

      <section
        class="plan plan--pro"
        :class="{ 'plan--current': planState.currentPlan === 'pro' }"
        aria-labelledby="plan-pro"
        :aria-current="planState.currentPlan === 'pro' ? true : undefined"
      >
        <div class="plan__head">
          <p id="plan-pro" class="plan__tier">{{ t('pricing.pro.tier') }}</p>
          <div class="plan__badge-slot">
            <span v-if="planState.currentPlan === 'pro'" class="plan__badge plan__badge--pro">
              <svg
                class="plan__badge-check"
                viewBox="0 0 16 16"
                width="12"
                height="12"
                aria-hidden="true"
                focusable="false"
              >
                <path fill="currentColor" d="M6.4 11.6 2.8 8l1.2-1.2 2.4 2.4 5.2-5.2L12.8 5.2z" />
              </svg>
              {{ t('pricing.current_plan') }}
            </span>
          </div>
        </div>
        <p class="plan__price">
          {{ proDisplayTotal() }}<span class="plan__interval">{{ intervalLabel }}</span>
        </p>
        <p class="plan__desc">{{ t('pricing.pro.desc') }}</p>
        <ul class="plan__features">
          <li v-for="feature in proFeatures" :key="feature">{{ feature }}</li>
        </ul>
        <p v-if="proUntilFreeText" class="plan__until-free">{{ proUntilFreeText }}</p>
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
          <p
            v-else-if="planState.proCta.kind === 'manage_note'"
            class="plan__manage-note plan__status-line"
          >
            {{ t('pricing.pro.manage_in_extension') }}
          </p>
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
            @click="retryLoadAccountPlan"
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

/* 当前套餐：淡内描边为辅；文字标记为主信号 */
.plan--current:not(.plan--pro) {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sage) 55%, transparent);
}

.plan--pro.plan--current {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hero-fg) 45%, transparent);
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

/* 标记槽固定高度：无标记时不塌陷 */
.plan__badge-slot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: 1.5rem;
  min-width: 5.5rem;
}

.plan__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: var(--space-3xs) var(--space-xs);
  border-radius: var(--radius-full);
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  line-height: 1.2;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

.plan__badge-check {
  flex-shrink: 0;
}

/* Free 卡：浅鼠尾草底 + 深绿字 */
.plan__badge--free {
  background: color-mix(in srgb, var(--sage) 22%, var(--paper));
  color: var(--sage-dark);
}

/* Pro 卡：米白底 + 深绿字 */
.plan__badge--pro {
  background: color-mix(in srgb, var(--paper) 92%, var(--surface-white));
  color: var(--sage-dark);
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

.plan__until-free {
  margin: 0 0 var(--space-md);
  font-size: var(--text-meta);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: color-mix(in srgb, var(--hero-fg) 88%, transparent);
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

/* 状态行与按钮同高居中，避免两卡 CTA 基线漂移 */
.plan__status-line {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  min-height: 44px;
  padding: 0 var(--space-sm);
  font-size: var(--text-body);
  line-height: 1.35;
  text-align: center;
  color: var(--muted);
  box-sizing: border-box;
}

/* sage 底上的管理说明：提高对比，清晰可读 */
.plan--pro .plan__manage-note,
.plan--pro .plan__status-line {
  color: color-mix(in srgb, var(--on-sage-bright) 92%, transparent);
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
  animation: plan-cta-skel var(--motion-duration-skel) ease-in-out infinite;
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

.plan--pro :deep(.ui-btn:not(.ui-btn--primary)) {
  border-color: color-mix(in srgb, var(--hero-fg) 25%, transparent);
  background: color-mix(in srgb, var(--hero-fg) 9%, transparent);
  color: color-mix(in srgb, var(--hero-fg) 90%, transparent);
}

.plan--pro :deep(.ui-btn:not(.ui-btn--primary):hover),
.plan--pro :deep(.ui-btn:not(.ui-btn--primary):focus-visible) {
  background: color-mix(in srgb, var(--hero-fg) 15%, transparent);
}

.plan--pro :deep(.ui-btn--primary) {
  background: color-mix(in srgb, var(--hero-fg) 14%, transparent);
  border-color: color-mix(in srgb, var(--hero-fg) 30%, transparent);
  color: var(--on-ink);
}

.plan--pro :deep(.ui-btn--primary):hover,
.plan--pro :deep(.ui-btn--primary):focus-visible {
  background: color-mix(in srgb, var(--hero-fg) 22%, transparent);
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
</style>
