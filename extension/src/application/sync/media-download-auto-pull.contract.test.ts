/**
 * 自动拉回契约：隐私 ack 后须 pull refs；下拉排水前复位 stale cloud_fetching；
 * wait 计数含 cloud_fetching。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const privacyKick = readFileSync(resolve(import.meta.dirname, 'privacy-ack-media-kick.ts'), 'utf8')
const downloadQueue = readFileSync(resolve(import.meta.dirname, 'media-download-queue.ts'), 'utf8')
const waitMedia = readFileSync(
  resolve(import.meta.dirname, 'wait-media-queues-for-sync.ts'),
  'utf8'
)
const dueCount = readFileSync(
  resolve(import.meta.dirname, 'count-due-cloud-download-refs.ts'),
  'utf8'
)
const download = readFileSync(resolve(import.meta.dirname, 'media-byte-download.ts'), 'utf8')

describe('media-download-auto-pull 契约', () => {
  it('隐私 ack 踢脚含 runMediaRefPullRound', () => {
    expect(privacyKick).toContain('runMediaRefPullRound')
    expect(privacyKick).toContain('kickMediaDownloadQueue')
  })

  it('下拉排水前 resetStaleFetchingToPending', () => {
    expect(downloadQueue).toContain('resetStaleFetchingToPending')
  })

  it('门禁软退 releaseCloudFetchingToPending', () => {
    expect(download).toContain('releaseCloudFetchingToPending')
    expect(download).toContain('softGateRetry')
  })

  it('wait 剩余计数含 cloud_fetching（共用 countDueCloudDownloadRefs）', () => {
    expect(waitMedia).toContain('countDueCloudDownloadRefs')
    expect(waitMedia).toContain('media_download_retry')
    expect(dueCount).toContain("ref.status === 'cloud_fetching'")
  })
})
