/**
 * CLS 卡后三槽 / chrome-reserve 源码断言（cls-slot 与 after-cards 几何契约共读）。
 */

import { expect } from 'vitest'

/** 断言 RecallConversation 源码含 chrome-reserve / 三槽定高 / overflow-anchor 口径。 */
export function assertRecallConversationChromeSlotSource(conv: string, sidePanelCss: string): void {
  expect(conv).toMatch(/function candidatesReserveCount\(turn: AssistantTurn\): number/)
  expect(conv).toMatch(/Math\.max\(filled,\s*RECALL_RESULT_PAGE_SIZE\)/)
  expect(conv).toMatch(
    /function usesSaneCandidateGeometryLock\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending[\s\S]*?return false/
  )
  expect(conv).not.toMatch(
    /\.assistant-turn-candidates--sane-geometry\s*\{[\s\S]*?height:\s*calc\(\s*4\.5rem\s*\*\s*5/
  )
  expect(conv).not.toMatch(
    /\.assistant-turn-candidates--sane-geometry-floor\s*\{[\s\S]*?min-height:\s*calc\(\s*4\.5rem\s*\*\s*5/
  )
  expect(conv).toMatch(/usesSaneCandidateGeometryFloor/)
  expect(conv).toMatch(/assistant-turn-candidates--sane-screening/)
  expect(conv).toMatch(
    /\.assistant-turn-candidates--sane-screening\s*>\s*li[\s\S]*?max-height:\s*4\.5rem/
  )
  expect(conv).toMatch(
    /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
  )
  expect(conv).not.toMatch(
    /v-if="hasAssistantResultCards\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
  )

  expect(conv).toMatch(/data-testid="assistant-turn-leading"/)
  const leadingBlock = conv.match(/\.assistant-turn-leading\s*\{[^}]*\}/)?.[0]
  expect(leadingBlock).toBeTruthy()
  expect(leadingBlock).toMatch(
    /min-height:\s*calc\(\s*var\(--echo-chip-row\)\s*\+\s*var\(--space-2xs\)\s*\+\s*var\(--echo-count-row\)\s*\)/
  )
  expect(leadingBlock).not.toMatch(/contain:\s*size/)
  expect(conv).not.toMatch(/\.conversation-turn\s*\{[\s\S]*?content-visibility:\s*auto/)
  expect(conv).not.toMatch(/contain-intrinsic-size:\s*auto\s+120px/)

  const bodyBlock = sidePanelCss.match(/\.recall-body\s*\{[\s\S]*?\n\}/)?.[0]
  expect(bodyBlock).toBeTruthy()
  expect(bodyBlock).not.toMatch(/^\s*overflow-anchor:\s*none\s*;/m)

  expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
  expect(conv).toMatch(/scheduleChromeReserveRelease/)
  expect(conv).toMatch(/chromeReserveReleasedIds/)
  expect(conv).toMatch(/data-cls-chrome-anchor/)
  expect(conv).toMatch(/\.assistant-turn-candidates\s*\{[\s\S]*?align-content:\s*start/)
  expect(conv).toMatch(/usesCandidatesChromeReserve/)
  expect(conv).toMatch(
    /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
  )
  expect(conv).toMatch(/assistant-turn-candidates--chrome-reserve/)
  expect(conv).toMatch(
    /--recall-candidate-slot-top:\s*calc\([\s\S]*?var\(--text-body\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*4/
  )
  expect(conv).toMatch(
    /--recall-candidate-slot-compact:\s*calc\([\s\S]*?var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*2/
  )
  expect(conv).toMatch(/--recall-candidate-residual-note-top/)
  expect(conv).toMatch(/--recall-candidate-residual-open-source/)
  expect(conv).toMatch(/data-cls-chrome-reserve/)

  const reserveBlock = conv.match(
    /\.assistant-turn-candidates--chrome-reserve\s*\{[\s\S]*?\n\}/
  )?.[0]
  expect(reserveBlock).toBeTruthy()
  expect(reserveBlock).toMatch(/\bheight:\s*calc\(/)
  expect(reserveBlock).toMatch(/overflow:\s*hidden/)
  expect(reserveBlock).toMatch(/align-content:\s*start/)
  expect(reserveBlock).toMatch(/overflow-anchor:\s*none/)
  expect(reserveBlock).not.toMatch(/^\s*min-height:\s*calc\(/m)

  expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?overflow-anchor:\s*auto/)
  expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?overflow-anchor:\s*auto/)
  expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?overflow-anchor:\s*auto/)
  expect(conv).not.toMatch(/--recall-candidate-slot-top,\s*9rem/)
  expect(conv).toMatch(/--recall-candidates-n/)
}

/** 三件套 box-sizing + min/max + contain；after-cards white-space。 */
export function assertAfterCardsTrioBoxSource(conv: string): void {
  for (const sel of [
    '\\.assistant-turn-copy--after-cards',
    '\\.assistant-turn-quick-feedback',
    '\\.assistant-turn-show-more'
  ]) {
    expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?box-sizing:\\s*border-box`))
    expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?min-height:\\s*calc`))
    expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?max-height:\\s*calc`))
    expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?contain:\\s*size\\s+layout`))
  }
  expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?white-space:\s*normal/)
}
