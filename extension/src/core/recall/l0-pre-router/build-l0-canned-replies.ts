/**
 * L0 canned 文案：寒暄/操作 2–3 变体；身份/危机单版本。
 * 每条 ≤ 两句且带下一步出口；口语；禁 Search / 搜索。
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import type { L0ActionExit } from '@/core/recall/l0-pre-router/detect-action-input'
import {
  nextL0VariantTurnIndex,
  pickL0CannedVariant
} from '@/core/recall/l0-pre-router/l0-variant-picker'

/** 寒暄变体 key（每语言 3 条）。 */
export const L0_GREETING_VARIANT_KEYS = [
  'popup_reply_l0_greeting_1',
  'popup_reply_l0_greeting_2',
  'popup_reply_l0_greeting_3'
] as const satisfies readonly MessageKey[]

/** 操作变体：每出口 2 条。 */
const ACTION_VARIANT_KEYS: Record<L0ActionExit, readonly [MessageKey, MessageKey]> = {
  settings: ['popup_reply_l0_action_settings_1', 'popup_reply_l0_action_settings_2'],
  export: ['popup_reply_l0_action_export_1', 'popup_reply_l0_action_export_2'],
  billing: ['popup_reply_l0_action_billing_1', 'popup_reply_l0_action_billing_2'],
  vault: ['popup_reply_l0_action_vault_1', 'popup_reply_l0_action_vault_2'],
  delete_refused: [
    'popup_reply_l0_action_delete_refused_1',
    'popup_reply_l0_action_delete_refused_2'
  ]
}

/** 寒暄 canned（变体轮换）。 */
export function buildGreetingCannedReply(
  translate: TranslateFn,
  turnIndex: number = nextL0VariantTurnIndex('greeting')
): string {
  const key = pickL0CannedVariant(L0_GREETING_VARIANT_KEYS, turnIndex)
  return translate(key)
}

/** 身份 canned（单版本）。 */
export function buildIdentityCannedReply(translate: TranslateFn): string {
  return translate('popup_reply_l0_identity')
}

/** 操作 canned（变体轮换 + 出口）。 */
export function buildActionCannedReply(
  exit: L0ActionExit,
  translate: TranslateFn,
  turnIndex: number = nextL0VariantTurnIndex('action')
): string {
  const keys = ACTION_VARIANT_KEYS[exit]
  const key = pickL0CannedVariant(keys, turnIndex)
  return translate(key)
}

/** 导出操作出口表（测试断言存在性）。 */
export function listL0ActionExits(): readonly L0ActionExit[] {
  return ['settings', 'export', 'billing', 'vault', 'delete_refused']
}
