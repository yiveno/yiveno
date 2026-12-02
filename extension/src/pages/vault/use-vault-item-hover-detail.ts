/**
 * Vault 列表共用：悬浮 / 聚焦出详情卡；滚动收起；导出模式关闭。
 * 显示时现读锚点 getBoundingClientRect 摆放（悬停与键盘同路径）。
 */
import { onUnmounted, shallowRef, type Ref, type ShallowRef } from 'vue'

import type {
  VaultHoverDetailFields,
  VaultHoverDetailPlacement
} from '@/pages/vault/vault-item-hover-detail'
import {
  bindVaultHoverDetailScrollDismiss,
  createVaultHoverDetailController,
  placeVaultHoverDetailCard,
  resolveVaultHoverDetailScrollRoot
} from '@/pages/vault/vault-item-hover-detail'

export function useVaultItemHoverDetail(options: {
  /** 多选导出时关闭悬浮详情 */
  isDisabled: () => boolean
}): {
  hoverVisible: Ref<boolean>
  hoverFields: ShallowRef<VaultHoverDetailFields | null>
  hoverPlacement: ShallowRef<VaultHoverDetailPlacement | null>
  onCardPointerEnter: (
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ) => void
  onCardPointerLeave: (cardId: string) => void
  onCardFocusIn: (
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ) => void
  onCardFocusOut: (
    cardId: string,
    relatedTarget: EventTarget | null,
    cardRoot: Element | null
  ) => void
  dismissHover: () => void
} {
  const hoverVisible = shallowRef(false)
  const hoverFields = shallowRef<VaultHoverDetailFields | null>(null)
  const hoverPlacement = shallowRef<VaultHoverDetailPlacement | null>(null)

  const controller = createVaultHoverDetailController()
  let stopScrollDismiss: (() => void) | undefined

  function detachScrollDismiss(): void {
    stopScrollDismiss?.()
    stopScrollDismiss = undefined
  }

  function hideLayer(): void {
    hoverVisible.value = false
    hoverFields.value = null
    hoverPlacement.value = null
  }

  function dismissHover(): void {
    detachScrollDismiss()
    controller.cancelAll(() => {
      hideLayer()
    })
    hideLayer()
  }

  function readViewportRect(): DOMRect {
    return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
  }

  function showFor(anchorEl: HTMLElement | null, fields: VaultHoverDetailFields): void {
    if (options.isDisabled()) {
      return
    }
    if (!anchorEl) {
      return
    }
    const placement = placeVaultHoverDetailCard({
      viewport: readViewportRect(),
      anchor: anchorEl.getBoundingClientRect()
    })
    hoverFields.value = fields
    hoverPlacement.value = placement
    hoverVisible.value = true

    detachScrollDismiss()
    stopScrollDismiss = bindVaultHoverDetailScrollDismiss(
      resolveVaultHoverDetailScrollRoot(anchorEl),
      () => {
        dismissHover()
      }
    )
  }

  function scheduleShow(
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ): void {
    if (options.isDisabled()) {
      dismissHover()
      return
    }
    controller.enter(cardId, () => {
      showFor(anchorEl, fields)
    })
  }

  function scheduleHide(cardId: string): void {
    controller.leave(cardId, () => {
      detachScrollDismiss()
      hideLayer()
    })
  }

  function onCardPointerEnter(
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ): void {
    scheduleShow(cardId, anchorEl, fields)
  }

  function onCardPointerLeave(cardId: string): void {
    scheduleHide(cardId)
  }

  function onCardFocusIn(
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ): void {
    scheduleShow(cardId, anchorEl, fields)
  }

  function onCardFocusOut(
    cardId: string,
    relatedTarget: EventTarget | null,
    cardRoot: Element | null
  ): void {
    if (relatedTarget instanceof Node && cardRoot && cardRoot.contains(relatedTarget)) {
      return
    }
    scheduleHide(cardId)
  }

  onUnmounted(() => {
    dismissHover()
  })

  return {
    hoverVisible,
    hoverFields,
    hoverPlacement,
    onCardPointerEnter,
    onCardPointerLeave,
    onCardFocusIn,
    onCardFocusOut,
    dismissHover
  }
}
