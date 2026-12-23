/**
 * 树保活：形态切换（平铺↔树）不重挂 BookmarkVaultTree。
 */

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import VaultResultContent from '@/pages/vault/VaultResultContent.vue'
import { deriveVaultResultView } from '@/pages/vault/vault-result-view'

vi.mock('@/pages/vault/BookmarkVaultTree.vue', () => ({
  default: {
    name: 'BookmarkVaultTree',
    props: ['index', 'query'],
    setup() {
      return () => h('div', { 'data-testid': 'mock-bookmark-tree' }, 'tree')
    }
  }
}))

vi.mock('@/pages/vault/ExcerptVaultList.vue', () => ({
  default: {
    name: 'ExcerptVaultList',
    props: ['rows'],
    setup() {
      return () => h('div', { 'data-testid': 'mock-excerpt-list' }, 'list')
    }
  }
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  getExcerptMediaRepairInventory: vi.fn(async () => ({
    ok: true as const,
    excerptCount: 0,
    imageCount: 0,
    fromCache: true,
    vaultRevision: 0
  })),
  getExcerptMediaRepairProgress: vi.fn(async () => ({
    ok: true as const,
    jobId: null,
    status: 'idle' as const,
    total: 0,
    completed: 0,
    failed: 0,
    remaining: 0,
    failureBuckets: [],
    goneCount: 0,
    authRequiredCount: 0
  })),
  startExcerptMediaRepair: vi.fn(),
  cancelExcerptMediaRepair: vi.fn()
}))

function stubIndex(): BookmarkVaultIndex {
  return {
    version: 2,
    rootIds: ['1'],
    nodes: [
      {
        chromeId: '1',
        parentId: null,
        kind: 'bookmark',
        title: 'Example',
        url: 'https://example.com',
        hasNote: false,
        childIds: []
      }
    ],
    bookmarkCount: 1
  }
}

type MountResult = { app: App; root: HTMLElement }

describe('VaultResultContent 树保活', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('进过树后切到平铺：宿主仍挂载树节点（v-show 隐藏，不重挂）', async () => {
    const index = stubIndex()
    const resultRef = ref(
      deriveVaultResultView({
        loadState: 'ready',
        errorMessage: '',
        showingBookmarkTreeBrowse: true,
        listRows: [],
        listTotal: 1,
        hasActiveVaultQuery: false,
        emptyTitle: 'e',
        emptyBody: 'b',
        emptyShowBookmarkSyncCta: false,
        emptyReserveBookmarkActionSlot: false,
        listRefreshing: false,
        bookmarkIndex: index,
        showBookmarkImportWaiting: false,
        showBookmarkImportFailedEmpty: false,
        showBookmarkImportProgress: false,
        showBookmarkImportFailedBanner: false,
        bookmarkImportDetailLine: '',
        bookmarkImportPercent: undefined,
        bookmarkImportFailedReason: '',
        bookmarkSyncReady: true,
        bookmarkImportStatusSettled: true
      })
    )

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(VaultResultContent, {
            result: resultRef.value,
            treeKeepaliveIndex: index,
            treeBrowseSessionEntered: true,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            autoExtractIndex: new Map(),
            bookmarkNodeById: null,
            bookmarkSyncReady: true,
            retryingBookmarkImport: false,
            loadingMoreExcerpts: false
          })
      }
    })
    app.mount(root)
    mounts.push({ app, root })

    await nextTick()
    const treeBefore = root.querySelector('[data-testid="mock-bookmark-tree"]')
    expect(treeBefore).toBeTruthy()
    const host = root.querySelector('[data-testid="vault-bookmark-tree-host"]')
    expect(host).toBeTruthy()
    expect((host as HTMLElement).style.display).not.toBe('none')

    resultRef.value = deriveVaultResultView({
      loadState: 'ready',
      errorMessage: '',
      showingBookmarkTreeBrowse: false,
      listRows: [
        {
          id: 'x',
          kind: 'text_excerpt',
          title: 't',
          subtitle: 's',
          excerpt: null,
          note: null,
          href: 'https://example.com',
          savedAt: '2026-01-01T00:00:00.000Z',
          savedAtLabel: 's',
          savedAtTitle: 's',
          updatedAt: '2026-01-01T00:00:00.000Z'
        }
      ],
      listTotal: 1,
      hasActiveVaultQuery: true,
      emptyTitle: 'e',
      emptyBody: 'b',
      emptyShowBookmarkSyncCta: false,
      emptyReserveBookmarkActionSlot: false,
      listRefreshing: false,
      bookmarkIndex: index,
      showBookmarkImportWaiting: false,
      showBookmarkImportFailedEmpty: false,
      showBookmarkImportProgress: false,
      showBookmarkImportFailedBanner: false,
      bookmarkImportDetailLine: '',
      bookmarkImportPercent: undefined,
      bookmarkImportFailedReason: '',
      bookmarkSyncReady: true,
      bookmarkImportStatusSettled: true
    })
    await nextTick()

    const treeAfter = root.querySelector('[data-testid="mock-bookmark-tree"]')
    expect(treeAfter).toBe(treeBefore)
    expect((host as HTMLElement).style.display).toBe('none')
  })
})
