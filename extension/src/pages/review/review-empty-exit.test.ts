/**
 * Review 空态须有动作出口（AUD-11）：开金库或登录，禁死胡同。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const reviewPagePath = join(dirname(fileURLToPath(import.meta.url)), 'ReviewPage.vue')

describe('ReviewPage 空态出口（AUD-11）', () => {
  const source = readFileSync(reviewPagePath, 'utf8')

  it('Dreaming 关 / 零命题走 AppEmptyState，并带开金库或登录动作', () => {
    expect(source).toContain('AppEmptyState')
    expect(source).toMatch(
      /showDreamingOff[\s\S]*?data-testid="review-dreaming-off-open-vault"[\s\S]*?@click="handleOpenVault"/
    )
    expect(source).toMatch(
      /showNoNotes[\s\S]*?data-testid="review-no-notes-open-vault"[\s\S]*?@click="handleOpenVault"/
    )
    expect(source).toMatch(
      /compileBlockedReason === 'not_signed_in'[\s\S]*?data-testid="review-no-notes-sign-in"[\s\S]*?@click="handleOpenSettings"/
    )
  })

  it('加载失败空态带重试', () => {
    expect(source).toMatch(/loadState === 'error'[\s\S]*?@click="loadReview"/)
    expect(source).toContain("t('review_retry')")
  })
})
