/**
 * 库内条目类型示意：全部 / 摘录 / 书签 → AppIcon 登记名（见 icon-paths 顶注释）。
 */

import type { AppIconName } from '@/ui/icons/icon-paths'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import type { VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 类型示意 icon 统一 16px（Vault tab / 角标 / Detail / Recall）。 */
export const MEMORY_TYPE_ICON_SIZE = '16px' as const

export type MemoryItemKindIconTarget = SupportedMemoryItemType

export type MemoryTypeFilterIconTarget = VaultTypeFilter

/** 定版登记名（见 icon-paths 顶注释；勿改用 format_quote / stacks 等别名）。 */
export const MEMORY_TYPE_ICON_NAMES = {
  all: 'layers',
  text_excerpt: 'highlighter',
  bookmark: 'bookmark'
} as const satisfies Record<MemoryTypeFilterIconTarget, AppIconName>

export function resolveMemoryItemKindIcon(kind: MemoryItemKindIconTarget): AppIconName {
  return MEMORY_TYPE_ICON_NAMES[kind]
}

export function resolveMemoryTypeFilterIcon(filter: MemoryTypeFilterIconTarget): AppIconName {
  return MEMORY_TYPE_ICON_NAMES[filter]
}

/** 保存回响 tier：2=静默书签，其余按摘录。 */
export function resolveCaptureEchoTierIcon(tier: 0 | 1 | 2): AppIconName {
  return tier === 2 ? MEMORY_TYPE_ICON_NAMES.bookmark : MEMORY_TYPE_ICON_NAMES.text_excerpt
}
