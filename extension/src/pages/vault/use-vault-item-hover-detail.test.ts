/**
 * AUD-14：悬浮详情 Esc 关浮层、不挪焦点、捕获阶段拦截外层。
 * @vitest-environment happy-dom
 */
import { createApp, defineComponent, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useVaultItemHoverDetail } from '@/pages/vault/use-vault-item-hover-detail'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'

vi.mock('@/pages/vault/vault-item-hover-detail', async importOriginal => {
  const actual = await importOriginal<typeof import('@/pages/vault/vault-item-hover-detail')>()
  return {
    ...actual,
    placeVaultHoverDetailCard: () => ({
      side: 'below' as const,
      left: 10,
      top: 20,
      width: 280,
      maxHeight: 200,
      arrowOffsetX: 24
    }),
    bindVaultHoverDetailScrollDismiss: () => () => undefined,
    resolveVaultHoverDetailScrollRoot: () => null,
    createVaultHoverDetailController: () => ({
      enter: (_id: string, show: () => void) => {
        show()
      },
      leave: (_id: string, hide: () => void) => {
        hide()
      },
      cancelAll: (hide: () => void) => {
        hide()
      }
    })
  }
})

const SAMPLE_FIELDS: VaultHoverDetailFields = {
  kind: 'text_excerpt',
  contentText: 'hello',
  contentTruncated: false,
  note: null,
  sourceTitle: null,
  domain: null,
  url: null,
  folderPath: null,
  primaryTimeLabelKey: 'vault_hover_label_saved_at',
  primaryTimeValue: 'Jan 1',
  updatedTimeValue: null,
  regionPreviewMemoryItemId: null
}

describe('useVaultItemHoverDetail Esc', () => {
  let app: App | null = null
  let host: HTMLElement | null = null
  let api: ReturnType<typeof useVaultItemHoverDetail> | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    const anchor = document.createElement('button')
    anchor.type = 'button'
    anchor.textContent = 'card'
    host.appendChild(anchor)
    const mountPoint = document.createElement('div')
    host.appendChild(mountPoint)
    app = createApp(
      defineComponent({
        setup() {
          api = useVaultItemHoverDetail({ isDisabled: () => false })
          api.onCardPointerEnter('c1', anchor, SAMPLE_FIELDS)
          return () => null
        }
      })
    )
    app.mount(mountPoint)
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
    api = null
  })

  it('Esc 关闭可见浮层且 stopPropagation，焦点不变', async () => {
    await nextTick()
    expect(api?.hoverVisible.value).toBe(true)
    const focusTarget = host!.querySelector('button')
    expect(focusTarget).toBeTruthy()
    focusTarget!.focus()
    expect(document.activeElement).toBe(focusTarget)

    const outer = vi.fn()
    document.addEventListener('keydown', outer)
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    })
    document.dispatchEvent(event)
    await nextTick()

    expect(api?.hoverVisible.value).toBe(false)
    expect(document.activeElement).toBe(focusTarget)
    // 捕获阶段已 stopPropagation → 冒泡监听不应收到
    expect(outer).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outer)
  })
})
