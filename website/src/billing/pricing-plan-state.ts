/**
 * 定价页套餐呈现状态：纯函数，组件只负责取数与渲染。
 * 去常驻登录态后：不标 Current plan；Free = 安装引导；Pro = 购买门（未登录先登录）。
 */

export type PricingBillingCycle = 'month' | 'year'

/** 结账回跳提示：禁止把 URL success 当授 Pro */
export type PricingCheckoutHint = 'pending' | 'failed' | 'need_session' | null

/**
 * 鉴权阶段（组件侧 getSession 后写入；不再挂载订阅读）。
 * - unknown：session 尚未 settle
 * - signed_out：已 settle 且无 session
 * - signed_in：已 settle 且有 session
 * - error：session 读取失败
 */
export type PricingAuthPhase = 'unknown' | 'signed_out' | 'signed_in' | 'error'

/** Free 卡 CTA：恒为安装引导（无 Current plan / 登录用 Free） */
type PricingFreeCta = { kind: 'install' }

/** Pro 卡 CTA 区 */
type PricingProCta =
  | { kind: 'skeleton' } // session 未 settle
  | { kind: 'sign_in_subscribe' } // 登录后升级 Pro
  | { kind: 'subscribe' } // 升级到 Pro
  | { kind: 'confirming' } // 正在确认订阅
  | { kind: 'retry' } // 重新确认 / 重试 session

export interface ResolvePricingPlanStateInput {
  authPhase: PricingAuthPhase
  checkoutHint: PricingCheckoutHint
}

export interface PricingPlanState {
  freeCta: PricingFreeCta
  proCta: PricingProCta
}

/**
 * 判定定价页套餐呈现。
 * checkout pending → Pro confirming；failed 只作横幅，CTA 按真实鉴权。
 */
export function resolvePricingPlanState(input: ResolvePricingPlanStateInput): PricingPlanState {
  const { authPhase, checkoutHint } = input
  const freeCta: PricingFreeCta = { kind: 'install' }

  if (authPhase === 'unknown') {
    return { freeCta, proCta: { kind: 'skeleton' } }
  }

  if (authPhase === 'error') {
    return { freeCta, proCta: { kind: 'retry' } }
  }

  if (checkoutHint === 'pending') {
    return { freeCta, proCta: { kind: 'confirming' } }
  }

  if (authPhase === 'signed_out') {
    return { freeCta, proCta: { kind: 'sign_in_subscribe' } }
  }

  return { freeCta, proCta: { kind: 'subscribe' } }
}

/** URL / query 中的 cycle：非法一律回落 month。 */
export function sanitizePricingCycle(raw: string | null | undefined): PricingBillingCycle {
  return raw === 'year' ? 'year' : 'month'
}

/** 登录回跳用的定价 next（带 cycle，便于恢复月/年选择）。 */
export function buildPricingNextPath(cycle: PricingBillingCycle): string {
  return `/pricing?cycle=${cycle}`
}
