import {
  isSubscriptionSnapshotFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'

/**
 * 账号入口可见身份态（中性状态签用）。
 * - trial：匿名账号试用，或安装级试用令牌（无 userId）
 * - free：已登录非匿名且非有效 Pro
 * - pro：有效 Pro（新鲜快照 + active + tier pro + 周期未过）
 * - unknown：登录态或订阅快照尚不足以判定
 */
export type AccountIdentityState = 'trial' | 'free' | 'pro' | 'unknown'

/** `resolveAccountIdentityState` 输入（未就绪字段用 null，勿猜）。 */
export type ResolveAccountIdentityStateInput = {
  /** 是否已登录；null = 尚未获知 */
  signedIn: boolean | null
  /** 是否匿名试用；null = 尚未获知 */
  isAnonymous: boolean | null
  /** 订阅快照；null = 尚未获知 */
  snapshot: SubscriptionSnapshot | null
  /**
   * 是否持有安装级试用令牌（无账号路径）。
   * null = 尚未获知；仅在未登录时参与判定。
   */
  hasInstallTrialToken?: boolean | null
  /** 判定「现在」的毫秒时间戳（可测） */
  nowMs?: number
}

/**
 * 由登录态 + 订阅快照（+ 可选试用令牌）解析账号身份签。
 * 规则顺序：未登录且有试用令牌 → trial；未登录 → unknown；匿名 → trial；
 * 匿名位未知 → unknown；无快照 / 不新鲜 → unknown；有效 Pro → pro；其余 → free。
 */
export function resolveAccountIdentityState(
  input: ResolveAccountIdentityStateInput
): AccountIdentityState {
  const nowMs = input.nowMs ?? Date.now()

  // auth 未就绪（signedIn=null）→ 不猜；仅「已知未登录」才看试用令牌
  if (input.signedIn == null) {
    return 'unknown'
  }
  if (input.signedIn === false) {
    // 安装级试用令牌不是账号，但仍呈现 trial 档（额度 + 登录引导）
    if (input.hasInstallTrialToken === true) {
      return 'trial'
    }
    return 'unknown'
  }
  if (input.isAnonymous === true) {
    return 'trial'
  }
  if (input.isAnonymous !== false) {
    return 'unknown'
  }
  if (input.snapshot === null) {
    return 'unknown'
  }
  if (!isSubscriptionSnapshotFresh(input.snapshot, nowMs)) {
    return 'unknown'
  }

  const { snapshot } = input
  const periodOk =
    snapshot.currentPeriodEnd === null || Date.parse(snapshot.currentPeriodEnd) > nowMs

  if (snapshot.isPro && snapshot.tier === 'pro' && snapshot.status === 'active' && periodOk) {
    return 'pro'
  }

  return 'free'
}
