/**
 * H8：show-more 增量揭示 — 可见截取身份稳定 + 几何合同 token 化 + 路径区分。
 * 真机量测：窄 Side Panel / 全宽 tab 展开后 scrollTop 与锚点卡视口相对位（本文件不测布局像素）。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_PAGE_SIZE
} from '@/core/recall/build-recall-result'
import { resolveNextRecallVisibleCount } from '@/core/recall/recall-result-visible-count'
import { visibleCandidateCards } from '@/pages/sidepanel/recall-result-card-helpers'
import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

const here = dirname(fileURLToPath(import.meta.url))
const pagesRoot = join(here, '..')

function readSrc(relativeFromPages: string): string {
  return readFileSync(join(pagesRoot, relativeFromPages), 'utf8')
}

function makeCard(id: string): RecallCardModel {
  return {
    id,
    itemKind: 'text_excerpt',
    title: `T-${id}`,
    subtitle: '',
    url: `https://example.com/${id}`,
    typeLabel: 'excerpt',
    titleParts: [{ text: `T-${id}`, hit: false }],
    subtitleParts: [],
    excerptParts: [],
    noteParts: []
  }
}

function makeTurn(total: number, visibleCount: number): AssistantTurn {
  return {
    id: 'turn-1',
    role: 'assistant',
    tone: 'confident',
    text: 'list',
    candidateCards: Array.from({ length: total }, (_, i) => makeCard(`id-${i + 1}`)),
    visibleCount,
    rankedTotalCount: total,
    allowDismiss: true
  }
}

describe('show-more 增量揭示 · 行为与几何合同', () => {
  it('展开前可见卡 id 在 page/all 后保持前缀不变（DOM key 身份）', () => {
    const turn = makeTurn(15, RECALL_RESULT_PAGE_SIZE)
    const before = visibleCandidateCards(turn).map(card => card.id)
    expect(before).toEqual(['id-1', 'id-2', 'id-3', 'id-4', 'id-5'])

    const afterPage = visibleCandidateCards({
      ...turn,
      visibleCount: resolveNextRecallVisibleCount(turn.visibleCount ?? 0, 15, 'page')
    }).map(card => card.id)
    expect(afterPage.slice(0, before.length)).toEqual(before)
    expect(afterPage).toHaveLength(10)

    const afterAll = visibleCandidateCards({
      ...turn,
      visibleCount: resolveNextRecallVisibleCount(10, 15, 'all')
    }).map(card => card.id)
    expect(afterAll.slice(0, before.length)).toEqual(before)
    expect(afterAll).toHaveLength(15)
  })

  it('连续展开两次：5→10→15，前缀卡身份不变', () => {
    let visible = RECALL_RESULT_PAGE_SIZE
    const total = 15
    const firstPage = visibleCandidateCards(makeTurn(total, visible)).map(c => c.id)

    visible = resolveNextRecallVisibleCount(visible, total, 'page')
    const second = visibleCandidateCards(makeTurn(total, visible)).map(c => c.id)
    expect(second.slice(0, 5)).toEqual(firstPage)

    visible = resolveNextRecallVisibleCount(visible, total, 'page')
    const third = visibleCandidateCards(makeTurn(total, visible)).map(c => c.id)
    expect(third.slice(0, 5)).toEqual(firstPage)
    expect(third).toHaveLength(15)
  })

  it('条数不足一页：无增量；可见集不变', () => {
    const turn = makeTurn(3, RECALL_RESULT_PAGE_SIZE)
    const before = visibleCandidateCards(turn).map(c => c.id)
    const next = resolveNextRecallVisibleCount(3, 3, 'page')
    expect(next).toBe(3)
    expect(visibleCandidateCards({ ...turn, visibleCount: next }).map(c => c.id)).toEqual(before)
  })

  it('展开到 DOM 软顶：all 不超过 RECALL_RESULT_MAX_VISIBLE_DOM', () => {
    const total = RECALL_RESULT_MAX_VISIBLE_DOM + 40
    const next = resolveNextRecallVisibleCount(RECALL_RESULT_PAGE_SIZE, total, 'all')
    expect(next).toBe(RECALL_RESULT_MAX_VISIBLE_DOM)
  })

  it('候选 li 用 item.id 作 key（禁止 index key 导致展开重建）', () => {
    const conv = readSrc('sidepanel/components/RecallConversation.vue')
    expect(conv).toMatch(
      /v-for="\(item, index\) in visibleCandidateCards\(turn\)"\s*:key="item\.id"/
    )
    expect(conv).not.toMatch(
      /v-for="\(item, index\) in visibleCandidateCards\(turn\)"\s*:key="[^"]*index/
    )
  })

  it('几何合同：show-more 行 / 候选块 token 化；禁硬编码间距色值冒充定稿', () => {
    const conv = readSrc('sidepanel/components/RecallConversation.vue')
    // show-more：固定盒高 + token gap/padding
    expect(conv).toMatch(
      /\.assistant-turn-show-more\s*\{[\s\S]*?height:\s*calc\(\s*var\(--space-2xs\)\s*\+\s*var\(--space-xl\)\s*\+\s*var\(--space-2xs\)\s*\)/
    )
    expect(conv).toMatch(
      /\.assistant-turn-show-more\s*\{[\s\S]*?gap:\s*var\(--space-2xs\)\s+var\(--space-sm\)/
    )
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?padding-top:\s*var\(--space-2xs\)/)
    expect(conv).not.toMatch(/\.assistant-turn-show-more\s*\{[^}]*#(?:[0-9a-fA-F]{3,8})\b/)
    expect(conv).not.toMatch(/\.assistant-turn-show-more\s*\{[^}]*(?:36px|32px|24px)/)

    // 候选列表 gap token
    expect(conv).toMatch(/\.assistant-turn-candidates\s*\{[\s\S]*?gap:\s*var\(--space-/)
  })

  it('双态单入口：show-more / show-earlier 各一钮 + chevron 翻转；禁并排 AppButtonGroup', () => {
    const conv = readSrc('sidepanel/components/RecallConversation.vue')
    expect(conv).toContain('assistant-turn-show-more__toggle')
    expect(conv).toContain('conversation-show-earlier__toggle')
    expect(conv).toContain('ui-dual-toggle-chevron--expanded')
    expect(conv).toContain('aria-expanded')
    expect(conv).not.toContain('assistant-turn-show-more__actions')
    expect(conv).not.toMatch(/conversation-show-earlier[\s\S]*?<AppButtonGroup[\s\S]*?showEarlier/)
  })

  it('handleShowMoreMatches 只改 visibleCount，不换 turn.id（容器身份）', () => {
    const cards = readSrc('sidepanel/use-recall-result-cards.ts')
    const fnMatch = cards.match(/function handleShowMoreMatches\([\s\S]*?\n  function /)
    expect(fnMatch?.[0]).toBeTruthy()
    const fnBody = fnMatch?.[0] ?? ''
    expect(fnBody).toMatch(/visibleCount:\s*nextVisible/)
    expect(fnBody).toMatch(/return \{\s*\.\.\.turn,\s*visibleCount:\s*nextVisible/)
    // 禁止展开时生成新 turn id
    expect(fnBody).not.toMatch(/id:\s*nextTurnId\(/)
  })
})
