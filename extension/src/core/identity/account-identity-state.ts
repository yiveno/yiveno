import {
  isSubscriptionSnapshotFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'

/**
 * 账号入口可见身份态（中性状态签用）。
 * C2 两态：未登录试用（安装级试用令牌）/ 已登录（free|pro）；unknown = 未就绪。
 * - trial：安装级试用令牌（无 userId）
 * - free：已登录且非有效 Pro
 * - pro：有效 Pro（新鲜快照 + active + tier pro + 周期未过）
 * - unknown：登录态或订阅快照尚不足以判定
 */
export type AccountIdentityState = 'trial' | 'free' | 'pro' | 'unknown'

/** `resolveAccountIdentityState` 输入（未就绪字段用 null，勿猜）。 */
export type ResolveAccountIdentityStateInput = {
  /** 是否已登录；null = 尚未获知 */
  signedIn: boolean | null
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
 * 规则：未登录且有试用令牌 → trial；未登录 → unknown；
 * 已登录无快照/不新鲜 → unknown；有效 Pro → pro；其余 → free。
 */
export function resolveAccountIdentityState(
  input: ResolveAccountIdentityStateInput
): AccountIdentityState {
  const nowMs = input.nowMs ?? Date.now()

  if (input.signedIn == null) {
    return 'unknown'
  }
  if (input.signedIn === false) {
    if (input.hasInstallTrialToken === true) {
      return 'trial'
    }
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
