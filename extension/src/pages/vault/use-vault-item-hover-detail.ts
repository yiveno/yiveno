/**
 * Vault 列表共用：悬浮 / 聚焦出详情卡；滚动收起；导出模式关闭。
 * 显示时现读锚点 getBoundingClientRect 摆放（悬停与键盘同路径）。
 * Esc：单独关浮层，不挪焦点、不向外冒泡（AUD-14 · 避免触发查找框 Esc 等外层退出）。
 */
import { onMounted, onUnmounted, shallowRef, type Ref, type ShallowRef } from 'vue'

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
  /** 详情卡当前锚定的条目 id；换卡时连续更新、不经 null，供列表降对比不闪。 */
  hoverActiveCardId: Ref<string | null>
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
  const hoverActiveCardId = shallowRef<string | null>(null)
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
    hoverActiveCardId.value = null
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

  /** Esc 关浮层：捕获阶段优先于外层（如 Vault 查找 Esc），且不 blur 当前焦点。 */
  function onDocumentEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !hoverVisible.value) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    dismissHover()
  }

  onMounted(() => {
    document.addEventListener('keydown', onDocumentEscape, true)
  })

  function readViewportRect(): DOMRect {
    return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
  }

  function showFor(
    cardId: string,
    anchorEl: HTMLElement | null,
    fields: VaultHoverDetailFields
  ): void {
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
    hoverActiveCardId.value = cardId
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
      showFor(cardId, anchorEl, fields)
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
    document.removeEventListener('keydown', onDocumentEscape, true)
    dismissHover()
  })

  return {
    hoverVisible,
    hoverActiveCardId,
    hoverFields,
    hoverPlacement,
    onCardPointerEnter,
    onCardPointerLeave,
    onCardFocusIn,
    onCardFocusOut,
    dismissHover
  }
}
