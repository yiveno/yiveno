/**
 * useVaultItemHoverDetail：interest 写字段；loseinterest / dismiss 清层。
 * Esc 由 popover=hint UA 处理，不再手写捕获监听。
 */
import { createApp, defineComponent, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  useVaultItemHoverDetail,
  vaultHoverDetailAnchorName
} from '@/pages/vault/use-vault-item-hover-detail'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'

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
  primaryTimeTitle: 'Jan 1, 2026',
  updatedTimeValue: null,
  updatedTimeTitle: null,
  regionPreviewMemoryItemId: null
}

describe('useVaultItemHoverDetail interest', () => {
  let app: App | null = null
  let host: HTMLElement | null = null
  let api: ReturnType<typeof useVaultItemHoverDetail> | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    const mountPoint = document.createElement('div')
    host.appendChild(mountPoint)
    app = createApp(
      defineComponent({
        setup() {
          api = useVaultItemHoverDetail({ isDisabled: () => false })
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

  it('interest 写入字段与实例锚名；loseinterest 清层', async () => {
    await nextTick()
    api!.onCardInterest('c1', SAMPLE_FIELDS)
    expect(api?.hoverVisible.value).toBe(true)
    expect(api?.hoverActiveCardId.value).toBe('c1')
    expect(api?.hoverFields.value?.contentText).toBe('hello')
    expect(api?.hoverAnchorName.value).toBe(vaultHoverDetailAnchorName('c1'))

    api!.onCardLoseInterest('c1')
    expect(api?.hoverVisible.value).toBe(false)
    expect(api?.hoverFields.value).toBeNull()
  })

  it('dismissHover 清层', async () => {
    await nextTick()
    api!.onCardInterest('c1', SAMPLE_FIELDS)
    api!.dismissHover()
    expect(api?.hoverVisible.value).toBe(false)
    expect(api?.hoverActiveCardId.value).toBeNull()
  })

  it('异卡 loseinterest 不误清当前卡', async () => {
    await nextTick()
    api!.onCardInterest('c1', SAMPLE_FIELDS)
    api!.onCardLoseInterest('other')
    expect(api?.hoverVisible.value).toBe(true)
    expect(api?.hoverActiveCardId.value).toBe('c1')
  })
})

describe('vaultHoverDetailAnchorName', () => {
  it('同 id 稳定；异 id 不撞', () => {
    expect(vaultHoverDetailAnchorName('a/b')).toBe(vaultHoverDetailAnchorName('a/b'))
    expect(vaultHoverDetailAnchorName('a/b')).not.toBe(vaultHoverDetailAnchorName('a/c'))
    expect(vaultHoverDetailAnchorName('x')).toMatch(/^--vault-hover-/)
  })
})
