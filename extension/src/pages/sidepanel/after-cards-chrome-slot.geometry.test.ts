/**
 * CLS after-cards / chrome-reserve：纯函数门控 + 源码契约。
 * 假组件 getBoundingClientRect 0===0 几何测已删（见 cls-chrome-slot-source.assertions）。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import {
  assertAfterCardsTrioBoxSource,
  assertRecallConversationChromeSlotSource
} from '@/pages/cls-chrome-slot-source.assertions'

const here = dirname(fileURLToPath(import.meta.url))

function readConv(): string {
  return readFileSync(join(here, 'components/RecallConversation.vue'), 'utf8')
}

/** 与 RecallConversation.shouldMountAfterCardsChrome 目标语义对齐。 */
function shouldMountAfterCardsChrome(
  turn: Pick<
    AssistantTurn,
    | 'primaryCard'
    | 'relatedGuessCard'
    | 'candidateCards'
    | 'saneFusionPending'
    | 'sanePlaceholderCount'
    | 'saneGeometryRetain'
  >
): boolean {
  if (turn.primaryCard) return true
  if (turn.relatedGuessCard) return true
  if ((turn.candidateCards?.length ?? 0) > 0) return true
  if (turn.saneFusionPending) return true
  if ((turn.sanePlaceholderCount ?? 0) > 0) return true
  return false
}

function usesSaneCandidateGeometryLock(
  turn: Pick<
    AssistantTurn,
    'saneFusionPending' | 'saneGeometryRetain' | 'candidateCards' | 'visibleCount'
  >
): boolean {
  if (turn.saneFusionPending) return false
  if (!turn.saneGeometryRetain) return false
  const n = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  return n > 0 && n <= 1
}

function usesSaneCandidateGeometryFloor(
  turn: Pick<
    AssistantTurn,
    'saneFusionPending' | 'saneGeometryRetain' | 'candidateCards' | 'visibleCount'
  >
): boolean {
  if (turn.saneFusionPending) return false
  if (!turn.saneGeometryRetain) return false
  const n = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  return n > 1
}

function candidatesReserveCount(
  turn: Pick<
    AssistantTurn,
    | 'saneFusionPending'
    | 'saneGeometryRetain'
    | 'candidateCards'
    | 'visibleCount'
    | 'sanePlaceholderCount'
  >
): number {
  const visible = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  const filled = visible + (turn.sanePlaceholderCount ?? 0)
  if (turn.saneFusionPending || turn.saneGeometryRetain) {
    return Math.max(filled, RECALL_RESULT_PAGE_SIZE)
  }
  return filled
}

function usesCandidatesChromeReserve(
  turn: Pick<
    AssistantTurn,
    | 'primaryCard'
    | 'relatedGuessCard'
    | 'candidateCards'
    | 'saneFusionPending'
    | 'sanePlaceholderCount'
    | 'saneGeometryRetain'
    | 'visibleCount'
  >,
  settled = false
): boolean {
  if (settled) return false
  if (!shouldMountAfterCardsChrome(turn)) return false
  if (!(turn.saneFusionPending || turn.saneGeometryRetain)) return false
  return candidatesReserveCount(turn) > 0
}

describe('H22 残余 · 挂载门', () => {
  it('pending / 占位亦挂；无结果终态不挂', () => {
    expect(
      shouldMountAfterCardsChrome({
        saneFusionPending: true,
        sanePlaceholderCount: 5,
        candidateCards: []
      })
    ).toBe(true)
    expect(
      shouldMountAfterCardsChrome({
        saneGeometryRetain: true,
        saneFusionPending: false,
        sanePlaceholderCount: 0,
        candidateCards: []
      })
    ).toBe(false)
  })

  it('源码：shouldMountAfterCardsChrome 含 pending/占位，禁仅 hasAssistantResultCards', () => {
    const conv = readConv()
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending/
    )
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?sanePlaceholderCount/
    )
    expect(conv).not.toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{\s*return hasAssistantResultCards\(turn\)\s*\}/
    )
  })
})

describe('H22 残余 · chrome-reserve 源码契约', () => {
  it('源码五轮+六轮：共用后释放 chrome-reserve；邻域同门；三槽锚定', () => {
    const conv = readConv()
    const sidePanel = readFileSync(join(here, 'sidepanel-shell.css'), 'utf8')
    assertRecallConversationChromeSlotSource(conv, sidePanel)
  })

  it('源码：直达 ready 不挂 reserve；仅 SANE pending/retain；释放门完整', () => {
    const conv = readConv()
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?chromeReserveReleasedIds\.value\.has\(turn\.id\)/
    )
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
    )
    expect(conv).toMatch(/markChromeReserveReleased/)
    expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
    expect(conv).toMatch(/!turn\.saneGeometryRetain/)
    expect(conv).toMatch(/align-content:\s*start/)
    expect(
      usesCandidatesChromeReserve({
        saneFusionPending: false,
        saneGeometryRetain: false,
        candidateCards: [] as never[]
      })
    ).toBe(false)
    expect(
      usesSaneCandidateGeometryLock({
        saneFusionPending: true,
        saneGeometryRetain: true,
        candidateCards: [{ id: '1' } as never],
        visibleCount: 1
      })
    ).toBe(false)
    expect(
      usesSaneCandidateGeometryFloor({
        saneFusionPending: false,
        saneGeometryRetain: true,
        candidateCards: [{ id: '1' } as never, { id: '2' } as never],
        visibleCount: 2
      })
    ).toBe(true)
  })

  it('源码：三件套 box-sizing + min/max 同高 + contain:size；after-cards 覆盖 pre-wrap', () => {
    assertAfterCardsTrioBoxSource(readConv())
  })
})
