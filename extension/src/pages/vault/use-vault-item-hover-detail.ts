/**
 * Vault 列表共用：interestfor 出详情卡；字段在兴趣发生时写入。
 * 摆放 / 延迟 / Esc / 滚动收起改 UA（popover=hint + CSS anchor + interest-delay）。
 * 导出模式关闭：卸 interest 目标并清字段。
 */
import { shallowRef, useId, type Ref, type ShallowRef } from 'vue'

import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'
import { VAULT_HOVER_DETAIL_SHOW_DELAY_MS } from '@/pages/vault/vault-item-hover-detail'

/** 为条目生成唯一 CSS anchor-name（dashed-ident），防同页抢锚。 */
export function vaultHoverDetailAnchorName(cardId: string): string {
  const safe = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
  return `--vault-hover-${safe}`
}

export function useVaultItemHoverDetail(options: {
  /** 多选导出时关闭悬浮详情 */
  isDisabled: () => boolean
}): {
  /** 共享气泡 id（各卡 interestfor 直绑） */
  hoverPreviewId: string
  /** interest-delay 与常量同源（ms 字符串，供壳 style） */
  hoverInterestDelay: string
  hoverVisible: Ref<boolean>
  /** 详情卡当前锚定的条目 id；换卡时连续更新、不经 null，供列表降对比不闪。 */
  hoverActiveCardId: Ref<string | null>
  hoverFields: ShallowRef<VaultHoverDetailFields | null>
  /** 当前 position-anchor 实例名 */
  hoverAnchorName: Ref<string>
  onCardInterest: (cardId: string, fields: VaultHoverDetailFields) => void
  onCardLoseInterest: (cardId: string) => void
  dismissHover: () => void
} {
  const hoverPreviewId = useId()
  const hoverInterestDelay = `${VAULT_HOVER_DETAIL_SHOW_DELAY_MS}ms`
  const hoverVisible = shallowRef(false)
  const hoverActiveCardId = shallowRef<string | null>(null)
  const hoverFields = shallowRef<VaultHoverDetailFields | null>(null)
  const hoverAnchorName = shallowRef('--vault-hover-idle')

  function hideLayer(): void {
    hoverVisible.value = false
    hoverActiveCardId.value = null
    hoverFields.value = null
    hoverAnchorName.value = '--vault-hover-idle'
  }

  function dismissHover(): void {
    hideLayer()
  }

  function onCardInterest(cardId: string, fields: VaultHoverDetailFields): void {
    if (options.isDisabled()) {
      dismissHover()
      return
    }
    hoverActiveCardId.value = cardId
    hoverFields.value = fields
    hoverAnchorName.value = vaultHoverDetailAnchorName(cardId)
    hoverVisible.value = true
  }

  function onCardLoseInterest(cardId: string): void {
    if (hoverActiveCardId.value !== cardId) {
      return
    }
    hideLayer()
  }

  return {
    hoverPreviewId,
    hoverInterestDelay,
    hoverVisible,
    hoverActiveCardId,
    hoverFields,
    hoverAnchorName,
    onCardInterest,
    onCardLoseInterest,
    dismissHover
  }
}
