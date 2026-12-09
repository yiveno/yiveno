import { describe, expect, it } from 'vitest'

import {
  CAPTURE_ECHO_COOLDOWN_MS,
  isCaptureEchoOnCooldown,
  pruneCaptureEchoCooldownBag
} from '@/infrastructure/storage/capture-echo-cooldown-storage'

describe('capture-echo-cooldown-storage', () => {
  it('冷却期内同 id 为 true；过期或缺失为 false', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z')
    const recent = new Date(now - 60_000).toISOString()
    const old = new Date(now - CAPTURE_ECHO_COOLDOWN_MS - 1).toISOString()
    const bag = { byId: { keep: recent, stale: old } }

    expect(isCaptureEchoOnCooldown(bag, 'keep', now)).toBe(true)
    expect(isCaptureEchoOnCooldown(bag, 'stale', now)).toBe(false)
    expect(isCaptureEchoOnCooldown(bag, 'missing', now)).toBe(false)
  })

  it('prune 去掉过期项、保留窗内项', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z')
    const pruned = pruneCaptureEchoCooldownBag(
      {
        byId: {
          a: new Date(now - 1000).toISOString(),
          b: new Date(now - CAPTURE_ECHO_COOLDOWN_MS - 5).toISOString()
        }
      },
      now
    )
    expect(Object.keys(pruned.byId)).toEqual(['a'])
  })
})
