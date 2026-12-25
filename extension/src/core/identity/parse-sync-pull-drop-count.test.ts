import { describe, expect, it } from 'vitest'

import { parseSyncPullDropCount } from '@/core/identity/parse-sync-pull-drop-count'

describe('parseSyncPullDropCount', () => {
  it('P2-06：pull_parse_dropped:N → parse + 计数', () => {
    expect(parseSyncPullDropCount('pull_parse_dropped:3')).toEqual({ kind: 'parse', count: 3 })
  })

  it('P2-06：pull_row_dropped:N → row + 计数', () => {
    expect(parseSyncPullDropCount('pull_row_dropped:12')).toEqual({ kind: 'row', count: 12 })
  })

  it('非丢行 / 零 / 空 → null', () => {
    expect(parseSyncPullDropCount(undefined)).toBeNull()
    expect(parseSyncPullDropCount('')).toBeNull()
    expect(parseSyncPullDropCount('pull_empty_mismatch')).toBeNull()
    expect(parseSyncPullDropCount('pull_parse_dropped:0')).toBeNull()
    expect(parseSyncPullDropCount('pull_parse_dropped:abc')).toBeNull()
  })
})
