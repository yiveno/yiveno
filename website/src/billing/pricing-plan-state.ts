/**
 * 定价页套餐呈现状态：纯函数，组件只负责取数与渲染。
 * 不变量：未知绝不猜 Free/Pro；未登录绝不标当前套餐；checkout pending 未验 Pro 前不标。
 */

export type PricingBillingCycle = 'month' | 'year'

/** 结账回跳提示：禁止把 URL success 当授 Pro */
export type PricingCheckoutHint = 'pending' | 'failed' | null

/**
 * 鉴权 / 订阅读取阶段（组件侧 settle 后写入）。
 * - unknown：session 或订阅尚未 settle
 * - signed_out：已 settle 且无 session
 * - signed_in：已 settle 且有 session（订阅结果另见 subscription）
 * - error：session 读取失败或订阅拉取失败
 */
export type PricingAuthPhase = 'unknown' | 'signed_out' | 'signed_in' | 'error'

/** 已登录时的订阅对账结果 */
export type PricingSubscriptionResult =
  | { status: 'ok'; isPro: boolean; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null }
  | { status: 'error' }
  | { status: 'pending' }

export type PricingPlanMark = 'free' | 'pro' | null

/** Free 卡 CTA 区 */
export type PricingFreeCta =
  | { kind: 'skeleton' } // 同尺寸禁用占位
  | { kind: 'sign_in' } // 登录使用 Free
  | { kind: 'current_status' } // 正在使用 Free
  | { kind: 'included_in_pro' } // 已包含在 Pro 中
  | { kind: 'plan_unknown' } // 暂时无法确认套餐

/** Pro 卡 CTA 区 */
export type PricingProCta =
  | { kind: 'skeleton' }
  | { kind: 'sign_in_subscribe' } // 登录后升级 Pro
  | { kind: 'subscribe' } // 升级到 Pro
  | { kind: 'manage_note' } // 扩展内管理说明（无按钮）
  | { kind: 'confirming' } // 正在确认订阅
  | { kind: 'retry' } // 重新确认

export interface ResolvePricingPlanStateInput {
  authPhase: PricingAuthPhase
  /** 仅 signed_in 有意义；其它阶段忽略 */
  subscription: PricingSubscriptionResult
  checkoutHint: PricingCheckoutHint
}

export interface PricingPlanState {
  /** 当前套餐标记；null = 两卡均不标 */
  currentPlan: PricingPlanMark
  freeCta: PricingFreeCta
  proCta: PricingProCta
  /**
   * Pro 且 cancelAtPeriodEnd 时，合法 ISO 周期结束日；非法/缺失为 null（不编造）。
   * 展示层再按界面语言格式化。
   */
  proUntilFreeIso: string | null
}

/** ISO 日期是否可解析为有限时间戳（展示层用）。 */
export function isValidPeriodEndIso(raw: string | null | undefined): raw is string {
  if (!raw || typeof raw !== 'string') return false
  const ms = Date.parse(raw)
  return Number.isFinite(ms)
}

/**
 * 判定定价页套餐呈现。
 * checkout pending 且尚未确认 Pro → 优先于真实 Free 标记（避免付款中闪 Free）。
 * checkout failed 仅作横幅；本函数按真实套餐状态输出。
 */
export function resolvePricingPlanState(input: ResolvePricingPlanStateInput): PricingPlanState {
  const { authPhase, subscription, checkoutHint } = input

  if (authPhase === 'unknown') {
    return {
      currentPlan: null,
      freeCta: { kind: 'skeleton' },
      proCta: { kind: 'skeleton' },
      proUntilFreeIso: null
    }
  }

  if (authPhase === 'error') {
    return {
      currentPlan: null,
      freeCta: { kind: 'plan_unknown' },
      proCta: { kind: 'retry' },
      proUntilFreeIso: null
    }
  }

  if (authPhase === 'signed_out') {
    return {
      currentPlan: null,
      freeCta: { kind: 'sign_in' },
      proCta: { kind: 'sign_in_subscribe' },
      proUntilFreeIso: null
    }
  }

  // signed_in
  if (subscription.status === 'pending') {
    return {
      currentPlan: null,
      freeCta: { kind: 'skeleton' },
      proCta: { kind: 'skeleton' },
      proUntilFreeIso: null
    }
  }

  if (subscription.status === 'error') {
    return {
      currentPlan: null,
      freeCta: { kind: 'plan_unknown' },
      proCta: { kind: 'retry' },
      proUntilFreeIso: null
    }
  }

  const confirmedPro = subscription.isPro
  const checkoutPendingUnverified = checkoutHint === 'pending' && !confirmedPro

  if (checkoutPendingUnverified) {
    return {
      currentPlan: null,
      freeCta: { kind: 'skeleton' },
      proCta: { kind: 'confirming' },
      proUntilFreeIso: null
    }
  }

  if (confirmedPro) {
    const until =
      subscription.cancelAtPeriodEnd && isValidPeriodEndIso(subscription.currentPeriodEnd)
        ? subscription.currentPeriodEnd
        : null
    return {
      currentPlan: 'pro',
      freeCta: { kind: 'included_in_pro' },
      proCta: { kind: 'manage_note' },
      proUntilFreeIso: until
    }
  }

  return {
    currentPlan: 'free',
    freeCta: { kind: 'current_status' },
    proCta: { kind: 'subscribe' },
    proUntilFreeIso: null
  }
}

/** URL / query 中的 cycle：非法一律回落 month。 */
export function sanitizePricingCycle(raw: string | null | undefined): PricingBillingCycle {
  return raw === 'year' ? 'year' : 'month'
}

/** 登录回跳用的定价 next（带 cycle，便于恢复月/年选择）。 */
export function buildPricingNextPath(cycle: PricingBillingCycle): string {
  return `/pricing?cycle=${cycle}`
}
