import { describe, expect, it } from 'vitest'

import {
  isCloudMediaPullInFlight,
  isSourceMediaFetchInFlight,
  resolveExcerptMediaRepairBarSurface
} from '@/core/memory/excerpt-media-repair-prompt-visibility'
import { countDueCloudDownloadRefs } from '@/application/sync/count-due-cloud-download-refs'

describe('excerpt-media-repair-prompt-visibility', () => {
  it('拉回在途 + 本机缺图 → 不显示手动存本机（cloud_pulling）', () => {
    const due = countDueCloudDownloadRefs([
      {
        status: 'cloud_pending',
        deletedAt: null,
        blobSha256: 'abc',
        nextRetryAt: null
      }
    ])
    expect(due).toBe(1)
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: false,
      dueCloudDownloadCount: due,
      excerptCount: 4
    })
    expect(inFlight).toBe(true)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 4,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('cloud_pulling')
  })

  it('同步 running 且盘点仍见缺口（refs 尚未 cloud_pending）→ cloud_pulling', () => {
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: true,
      dueCloudDownloadCount: 0,
      excerptCount: 4
    })
    expect(inFlight).toBe(true)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 4,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('cloud_pulling')
  })

  it('保存后源站 pending：源站抓取在途 → source_fetching，不显示存本机', () => {
    expect(
      isSourceMediaFetchInFlight({ sourceFetchQueueRemaining: 5, dueSourceFetchCount: 5 })
    ).toBe(true)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 0,
        cloudMediaPullInFlight: false,
        sourceMediaFetchInFlight: true
      })
    ).toBe('source_fetching')
  })

  it('拉回排空 + 真缺口 → 显示手动存本机', () => {
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: false,
      dueCloudDownloadCount: 0,
      excerptCount: 2
    })
    expect(inFlight).toBe(false)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 2,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('manual')
  })

  it('拉回排空 + 无缺口 → 不显示', () => {
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: false,
      dueCloudDownloadCount: 0,
      excerptCount: 0
    })
    expect(inFlight).toBe(false)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 0,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('hidden')
  })

  it('拉回失败（sync 非 running、队列排空）→ 仍有缺口则恢复手动提示', () => {
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: false,
      dueCloudDownloadCount: 0,
      excerptCount: 3
    })
    expect(inFlight).toBe(false)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 3,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('manual')
  })

  it('同步 running 但无缺口且无云下拉 → 不占槽（避免每次同步闪条）', () => {
    const inFlight = isCloudMediaPullInFlight({
      syncRuntimeRunningFresh: true,
      dueCloudDownloadCount: 0,
      excerptCount: 0
    })
    expect(inFlight).toBe(false)
    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: 0,
        cloudMediaPullInFlight: inFlight,
        sourceMediaFetchInFlight: false
      })
    ).toBe('hidden')
  })
})
