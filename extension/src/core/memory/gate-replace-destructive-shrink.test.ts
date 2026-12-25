import { describe, expect, it } from 'vitest'

import { gateReplaceDestructiveShrink } from '@/core/memory/gate-replace-destructive-shrink'

describe('gateReplaceDestructiveShrink', () => {
  it('replace 前条数与 pull 不一致 → remote_count_raced', () => {
    expect(
      gateReplaceDestructiveShrink({
        remoteCountAtPull: 10,
        remoteCountBeforeReplace: 11,
        outboundCount: 8
      })
    ).toEqual({ proceed: false, reason: 'remote_count_raced' })
  })

  it('条数一致且出站更少 → 受控 allowDestructiveShrink', () => {
    expect(
      gateReplaceDestructiveShrink({
        remoteCountAtPull: 10,
        remoteCountBeforeReplace: 10,
        outboundCount: 5
      })
    ).toEqual({ proceed: true, allowDestructiveShrink: true })
  })

  it('条数一致且出站不减 → 不传缩量', () => {
    expect(
      gateReplaceDestructiveShrink({
        remoteCountAtPull: 5,
        remoteCountBeforeReplace: 5,
        outboundCount: 5
      })
    ).toEqual({ proceed: true, allowDestructiveShrink: false })
  })
})
