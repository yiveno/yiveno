import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY,
  LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY,
  migrateBookmarkVaultTreeExpandedSessionKey,
  readBookmarkVaultTreeExpandedSession
} from '@/pages/vault/bookmark-vault-tree-expanded'

describe('bookmark-vault-tree-expanded 迁移', () => {
  const sessionStore = new Map<string, unknown>()

  beforeEach(() => {
    sessionStore.clear()
    vi.stubGlobal('chrome', {
      storage: {
        session: {
          get: vi.fn(async (key: string) => {
            const value = sessionStore.get(key)
            return value === undefined ? {} : { [key]: value }
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(items)) {
              sessionStore.set(k, v)
            }
          }),
          remove: vi.fn(async (key: string | string[]) => {
            for (const k of Array.isArray(key) ? key : [key]) {
              sessionStore.delete(k)
            }
          })
        }
      }
    })
  })

  it('仅有旧 key 时：读旧写新删旧', async () => {
    sessionStore.set(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY, {
      folderIds: ['a', 'b']
    })
    await migrateBookmarkVaultTreeExpandedSessionKey()
    expect(sessionStore.get(BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY)).toEqual({
      folderIds: ['a', 'b']
    })
    expect(sessionStore.has(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY)).toBe(false)
  })

  it('read 路径自动迁移', async () => {
    sessionStore.set(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY, {
      folderIds: ['root']
    })
    const ids = await readBookmarkVaultTreeExpandedSession()
    expect(ids).toEqual(new Set(['root']))
    expect(sessionStore.has(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY)).toBe(false)
  })
})
