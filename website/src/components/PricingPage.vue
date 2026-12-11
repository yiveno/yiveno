<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { billingCycleAriaPressed } from '../billing/billing-cycle-pressed'
import { getPaidTiers, type Tier } from '../billing/tiers'
import { isCnMarketHost } from '../geo/resolve-geo-domain-redirect'
import { t } from '../i18n/t'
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

type BillingCycle = 'month' | 'year'
/** 结账回跳提示：禁止把 URL success 当授 Pro */
type CheckoutReturnHint = 'pending' | 'failed'

const proTier = ref<Tier | null>(getPaidTiers()[0] ?? null)
const cycle = ref<BillingCycle>('month')
const checkoutBusy = ref(false)
const checkoutError = ref('')
const checkoutReturnHint = ref<CheckoutReturnHint | null>(null)
const customerUserId = ref<string | null>(null)
const accessToken = ref<string | null>(null)
const isPro = ref(false)
/**
 * session +（已登录时）订阅对账 settle 前未知；禁止先显登录态 CTA 再换 Pro。
 * 未 settle：CTA 用同尺寸禁用占位。
 */
const authSettled = ref(false)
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

function proDisplayTotal(): string {
  const usd = proTier.value?.displayUsd[cycle.value]
  return usd ? `$${usd}` : '—'
}

function currentPlanId(): 'pro_monthly' | 'pro_annual' | null {
  return proTier.value ? proTier.value.planId[cycle.value] : null
}

/** 对账后刷新 isPro；失败时保持原值且不写 nav 假 Free。 */
async function refreshProFlag(): Promise<boolean> {
  if (!accessToken.value) return false
  const result = await loadUserSubscription(accessToken.value)
  if (result.status === 'ok') {
    isPro.value = result.isPro
    writeNavIsProCacheOnVerified(result.isPro)
    return result.isPro
  }
  console.warn('[Pricing] subscription load failed', result.errorCode)
  return isPro.value
}

/**
 * 未登录不得开 checkout：否则缺 yiveno_user_id → 孤立付款。
 * 已登录先对账：有效 Pro 改走 Portal，不再跳 Dodo checkout。
 */
async function subscribePro(): Promise<void> {
  if (!customerUserId.value || !accessToken.value) {
    console.warn('[Pricing] Subscribe 需先登录，跳转 /login')
    window.location.assign(buildLoginHref('/pricing', 'subscribe'))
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

/** 登录回跳带 intent=subscribe 时自动续开 checkout，并清掉 query 避免刷新重复弹 */
async function resumeSubscribeIntentIfNeeded(): Promise<void> {
  const params = new URLSearchParams(window.location.search)
  if (params.get('intent') !== 'subscribe') return
  params.delete('intent')
  const clean = `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`
  window.history.replaceState({}, '', clean)

  if (!customerUserId.value) {
    console.warn('[Pricing] intent=subscribe 但无 session，再送登录')
    window.location.assign(buildLoginHref('/pricing', 'subscribe'))
    return
  }
  if (isPro.value) {
    console.warn('[Pricing] 已是 Pro，跳过自动 checkout')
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

onMounted(async () => {
  showFxNote.value = isCnMarketHost(window.location.hostname)
  captureExtensionConnectParamsFromUrl()
  const { fromCheckout, dodoStatus, subscriptionId } = consumeCheckoutReturnParams()
  if (fromCheckout) {
    checkoutReturnHint.value = isFailedCheckoutStatus(dodoStatus) ? 'failed' : 'pending'
  }

  try {
    const supabase = await getSupabase()
    const { data } = await supabase.auth.getSession()
    customerUserId.value = data.session?.user.id ?? null
    accessToken.value = data.session?.access_token ?? null

    if (!data.session?.user && fromCheckout) {
      const next = new URLSearchParams()
      next.set('checkout', 'return')
      if (isFailedCheckoutStatus(dodoStatus)) next.set('status', 'failed')
      if (subscriptionId) next.set('subscription_id', subscriptionId)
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
        isPro.value = result.isPro
        writeNavIsProCacheOnVerified(result.isPro)
        if (result.isPro && checkoutReturnHint.value === 'pending') {
          checkoutReturnHint.value = null
        }
      }
      if (fromCheckout && !isPro.value && checkoutReturnHint.value === 'pending') {
        checkoutPollTimer = setTimeout(() => {
          checkoutPollTimer = null
          void loadUserSubscription(data.session!.access_token).then(again => {
            if (again.status === 'ok' && again.isPro && checkoutReturnHint.value === 'pending') {
              isPro.value = true
              writeNavIsProCacheOnVerified(true)
              checkoutReturnHint.value = null
            }
          })
        }, 2500)
      }
    }
  } catch (err) {
    console.warn('[Pricing] session load skipped', err)
  } finally {
    // 无论对账成败：customerUserId / isPro 已定稿，一次切到真实 CTA
    authSettled.value = true
  }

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
      <button type="button" class="ui-banner__dismiss" @click="dismissCheckoutReturnHint">
        {{ t('pricing.checkout.dismiss') }}
      </button>
    </p>
    <p v-if="checkoutError" class="ui-banner" role="alert">
      {{ checkoutError }}
    </p>

    <div class="plans">
      <section class="plan" aria-labelledby="plan-free">
        <p id="plan-free" class="plan__tier">{{ t('pricing.free.tier') }}</p>
        <p class="plan__price">$0</p>
        <p class="plan__desc">{{ t('pricing.free.desc') }}</p>
        <ul class="plan__features">
          <li>{{ t('pricing.free.f1') }}</li>
          <li>{{ t('pricing.free.f2') }}</li>
          <li>{{ t('pricing.free.f3') }}</li>
          <li>{{ t('pricing.free.f4') }}</li>
        </ul>
        <div class="plan__cta">
          <a class="ui-btn ui-btn--block" href="/login">{{ t('pricing.free.cta') }}</a>
        </div>
      </section>

      <section class="plan plan--pro" aria-labelledby="plan-pro">
        <p id="plan-pro" class="plan__tier">{{ t('pricing.pro.tier') }}</p>
        <p class="plan__price">
          {{ proDisplayTotal() }}<span class="plan__interval">{{ intervalLabel }}</span>
        </p>
        <p class="plan__desc">{{ t('pricing.pro.desc') }}</p>
        <ul class="plan__features">
          <li v-for="feature in proFeatures" :key="feature">{{ feature }}</li>
        </ul>
        <div class="plan__cta">
          <!-- auth 未 settle：同尺寸禁用占位，避免先登录态再换 Pro -->
          <button
            v-if="!authSettled"
            class="ui-btn ui-btn--primary ui-btn--block plan__cta-skel"
            type="button"
            disabled
            aria-busy="true"
            :aria-label="t('pricing.pro.subscribe')"
          >
            <span class="plan__cta-skel-bar" aria-hidden="true" />
          </button>
          <p v-else-if="isPro" class="plan__manage-note">
            {{ t('pricing.pro.manage_in_extension') }}
          </p>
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
                : customerUserId
                  ? t('pricing.pro.subscribe')
                  : t('pricing.pro.sign_in_subscribe')
            }}
          </button>
        </div>
      </section>
    </div>

    <p class="pricing-page__footnote">{{ t('pricing.footnote') }}</p>
  </div>
</template>

<style scoped>
.plan__manage-note {
  margin: 0;
  font-size: var(--text-body);
  line-height: 1.45;
  color: var(--muted);
  text-align: center;
}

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
}

.plan--pro {
  background: var(--sage);
  border-color: var(--sage);
  color: var(--on-ink);
}

.plan__tier {
  margin: 0 0 var(--space-md);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--on-surface-muted);
}

.plan--pro .plan__tier {
  color: rgb(196 224 210 / 70%);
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
  color: rgb(196 224 210 / 65%);
}

.plan__desc {
  margin: 0 0 var(--space-xl);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: var(--leading-relaxed);
  color: var(--muted);
}

.plan--pro .plan__desc {
  color: rgb(196 224 210 / 75%);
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
  color: rgb(196 224 210 / 85%);
}

.plan__cta {
  margin-top: auto;
}

.plan__cta-skel {
  pointer-events: none;
}

.plan__cta-skel-bar {
  display: block;
  width: 42%;
  height: 12px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, currentcolor 28%, transparent);
  opacity: 0.75;
  animation: plan-cta-skel 1.2s ease-in-out infinite;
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
  border-color: rgb(220 232 222 / 25%);
  background: rgb(220 232 222 / 9%);
  color: rgb(220 232 222 / 90%);
}

.plan--pro :deep(.ui-btn:not(.ui-btn--primary):hover),
.plan--pro :deep(.ui-btn:not(.ui-btn--primary):focus-visible) {
  background: rgb(220 232 222 / 15%);
}

.plan--pro :deep(.ui-btn--primary) {
  background: rgb(220 232 222 / 14%);
  border-color: rgb(220 232 222 / 30%);
  color: var(--on-ink);
}

.plan--pro :deep(.ui-btn--primary):hover,
.plan--pro :deep(.ui-btn--primary):focus-visible {
  background: rgb(220 232 222 / 22%);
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
