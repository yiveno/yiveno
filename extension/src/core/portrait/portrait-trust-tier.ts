/**
 * 了解清单可信度四档：已确认 / 已佐证 / 未确认 / 有争议。
 * 映射现有五态；用户确认（亲写/导入）= 最高可信。
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { PortraitFactRecord, PortraitFactState } from '@/core/portrait/portrait-facts'

/** 产品面四档（invalid 不进清单）。 */
export type PortraitTrustTier =
  | 'confirmed' // 已确认（用户确认或已核实）
  | 'corroborated' // 已佐证
  | 'unconfirmed' // 未确认
  | 'contested' // 有争议

/** 亲写 / 导入 = 用户确认。 */
const USER_CONFIRMED_SOURCE_TYPES = new Set(['manual', 'imported'])

/**
 * 将事实映射为四档展示态。
 * **有争议优先于用户确认源**（亲写否定与芯片并存时诚实展示「有争议」）；
 * 否则用户确认源 → confirmed；再否则按 state：verified→confirmed，其余同名。
 */
export function resolvePortraitTrustTier(fact: PortraitFactRecord): PortraitTrustTier | null {
  if (fact.state === 'invalid') {
    return null
  }
  // contested 盖过 manual/imported：否则芯片源永远显示「已确认」，真机否定保存无效
  if (fact.state === 'contested') {
    return 'contested'
  }
  if (fact.sources.some(s => USER_CONFIRMED_SOURCE_TYPES.has(s.type))) {
    return 'confirmed'
  }
  return mapPortraitStateToTrustTier(fact.state)
}

/** 五态 → 四档（不含 invalid）。 */
export function mapPortraitStateToTrustTier(state: PortraitFactState): PortraitTrustTier | null {
  switch (state) {
    case 'verified':
      return 'confirmed'
    case 'corroborated':
      return 'corroborated'
    case 'unconfirmed':
      return 'unconfirmed'
    case 'contested':
      return 'contested'
    case 'invalid':
      return null
  }
}

const TRUST_TIER_MESSAGE_KEYS: Record<PortraitTrustTier, MessageKey> = {
  confirmed: 'settings_personalization_trust_confirmed',
  corroborated: 'settings_personalization_trust_corroborated',
  unconfirmed: 'settings_personalization_trust_unconfirmed',
  contested: 'settings_personalization_trust_contested'
}

/** i18n key：settings_personalization_trust_* */
export function portraitTrustTierMessageKey(tier: PortraitTrustTier): MessageKey {
  return TRUST_TIER_MESSAGE_KEYS[tier]
}
