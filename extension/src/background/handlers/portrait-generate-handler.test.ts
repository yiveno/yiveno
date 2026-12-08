/**
 * 画像聚类 / 叙事 SW handler。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const clustersMock = vi.hoisted(() => vi.fn())
const narrativeMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/portrait/generate-portrait-clusters', () => ({
  generatePortraitClusters: clustersMock
}))

vi.mock('@/application/portrait/generate-portrait-narrative', () => ({
  generatePortraitNarrative: narrativeMock
}))

vi.mock('@/application/portrait/resolve-portrait-inspect', () => ({
  loadPortraitSummary: vi.fn()
}))

vi.mock('@/application/portrait/promote-portrait-facts', () => ({
  approvePortraitFact: vi.fn(),
  declinePortraitFact: vi.fn(),
  promotePortraitOnConfirm: vi.fn(),
  refutePortraitOnDismiss: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  handleGeneratePortraitClusters,
  handleGeneratePortraitNarrative
} from '@/background/handlers/portrait-handler'

const emptyView = {
  empty: false,
  emptyText: '',
  introText: 'intro',
  summaryText: 'summary',
  groups: [],
  pendingNarrative: '',
  clusters: [],
  hiddenPendingItems: [],
  hiddenPendingCount: 0,
  factSignature: 'sig'
}

describe('handleGeneratePortraitClusters', () => {
  beforeEach(() => {
    clustersMock.mockReset()
  })

  it('成功 → ok + clusters', async () => {
    clustersMock.mockResolvedValue({
      clusters: [{ label: 'L', items: ['a'] }],
      source: 'cooccurrence',
      signature: 's'
    })
    const response = await handleGeneratePortraitClusters({
      items: [],
      locale: 'en'
    })
    expect(response).toEqual({
      ok: true,
      clusters: [{ label: 'L', items: ['a'] }],
      source: 'cooccurrence',
      signature: 's'
    })
  })

  it('抛错 → PORTRAIT_FAILED', async () => {
    clustersMock.mockRejectedValue(new Error('boom'))
    const response = await handleGeneratePortraitClusters({
      items: [],
      locale: 'en'
    })
    expect(response.ok).toBe(false)
    if (response.ok) {
      return
    }
    expect(response.errorCode).toBe('PORTRAIT_FAILED')
  })
})

describe('handleGeneratePortraitNarrative', () => {
  beforeEach(() => {
    narrativeMock.mockReset()
  })

  it('成功 → ok + text', async () => {
    narrativeMock.mockResolvedValue({ text: 'hello', source: 'llm' })
    const response = await handleGeneratePortraitNarrative({
      view: emptyView,
      locale: 'en'
    })
    expect(response).toEqual({ ok: true, text: 'hello', source: 'llm' })
  })
})
