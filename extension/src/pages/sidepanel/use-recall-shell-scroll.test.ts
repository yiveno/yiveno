/**
 * H8：show-more 增量展开不得触发「滚到邻域锚点顶」；
 * 仅 turns.length / isRecallRefreshing 变化才会话更新后滚动。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope, type Ref } from 'vue'

import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

const scheduleChildToStart = vi.fn()
const scheduleToBottom = vi.fn()

vi.mock('@/pages/sidepanel/recall-shell-scroll', async importOriginal => {
  const actual = await importOriginal<typeof import('@/pages/sidepanel/recall-shell-scroll')>()
  return {
    ...actual,
    scheduleRecallShellScrollChildToStart: (
      ...args: Parameters<typeof actual.scheduleRecallShellScrollChildToStart>
    ) => {
      scheduleChildToStart(...args)
    },
    scheduleRecallShellScrollToBottom: (
      ...args: Parameters<typeof actual.scheduleRecallShellScrollToBottom>
    ) => {
      scheduleToBottom(...args)
    }
  }
})

import { useRecallShellScroll } from '@/pages/sidepanel/use-recall-shell-scroll'

const here = dirname(fileURLToPath(import.meta.url))

function makeCard(id: string): RecallCardModel {
  return {
    id,
    itemKind: 'text_excerpt',
    title: `Title ${id}`,
    subtitle: '',
    url: `https://example.com/${id}`,
    typeLabel: 'excerpt',
    titleParts: [{ text: `Title ${id}`, hit: false }],
    subtitleParts: [],
    excerptParts: [],
    noteParts: []
  }
}

function makeAssistantTurn(cardCount: number, visibleCount: number): ConversationTurn {
  const candidateCards = Array.from({ length: cardCount }, (_, index) => makeCard(`c${index + 1}`))
  return {
    id: 'a1',
    role: 'assistant',
    tone: 'confident',
    text: 'list',
    candidateCards,
    visibleCount,
    rankedTotalCount: cardCount,
    allowDismiss: true
  }
}

type Harness = {
  scope: EffectScope
  conversationTurns: Ref<ConversationTurn[]>
  isRecallRefreshing: Ref<boolean>
  recallBodyRef: Ref<HTMLElement | null>
  api: ReturnType<typeof useRecallShellScroll>
}

function mountScroll(turns: ConversationTurn[]): Harness {
  const scope = effectScope()
  const conversationTurns = ref<ConversationTurn[]>(turns)
  const isRecallRefreshing = ref(false)
  const recallBodyRef = ref<HTMLElement | null>(null)
  const recallFloatDockRef = ref<HTMLElement | null>(null)
  const recallScrollRegionRef = ref<HTMLElement | null>(null)

  const api = scope.run(() =>
    useRecallShellScroll({
      recallBodyRef,
      recallFloatDockRef,
      recallScrollRegionRef,
      conversationTurns,
      isRecallRefreshing
    })
  )
  if (!api) {
    throw new Error('effectScope.run 未返回 useRecallShellScroll')
  }
  return { scope, conversationTurns, isRecallRefreshing, recallBodyRef, api }
}

async function flushWatchScroll(): Promise<void> {
  await nextTick()
  await nextTick()
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve())
  })
}

describe('useRecallShellScroll · show-more 滚动不变量', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    scheduleChildToStart.mockClear()
    scheduleToBottom.mockClear()
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
    document.body.replaceChildren()
  })

  it('源契约：watch 用多源浅比较 length / refreshing，禁止 () => [length, flag] 数组字面量', () => {
    const source = readFileSync(join(here, 'use-recall-shell-scroll.ts'), 'utf8')
    // 多源形式：同 length 的 map 替换不得误触发
    expect(source).toMatch(
      /watch\(\s*\[\s*\(\)\s*=>\s*conversationTurns\.value\.length\s*,\s*isRecallRefreshing\s*\]/
    )
    // 负例：数组字面量 getter（同值也因新数组引用误触发）
    expect(source).not.toMatch(
      /watch\(\s*\(\)\s*=>\s*\[\s*conversationTurns\.value\.length\s*,\s*isRecallRefreshing\.value\s*\]/
    )
  })

  it('show-more 同 length map 替换：不调用滚邻域顶 / 不黏底滚底', async () => {
    harness = mountScroll([makeAssistantTurn(15, 5)])
    const body = document.createElement('div')
    body.className = 'recall-body'
    const anchor = document.createElement('div')
    anchor.setAttribute('data-recall-neighborhood-anchor', '')
    body.appendChild(anchor)
    document.body.appendChild(body)
    harness.recallBodyRef.value = body

    await flushWatchScroll()
    scheduleChildToStart.mockClear()
    scheduleToBottom.mockClear()

    // 模拟 handleShowMoreMatches：原地 map，length 不变
    harness.conversationTurns.value = harness.conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant') {
        return turn
      }
      return { ...turn, visibleCount: 10 }
    })
    await flushWatchScroll()

    expect(scheduleChildToStart).not.toHaveBeenCalled()
    expect(scheduleToBottom).not.toHaveBeenCalled()
  })

  it('连续两次同 length 展开：仍不滚邻域顶', async () => {
    harness = mountScroll([makeAssistantTurn(15, 5)])
    const body = document.createElement('div')
    const anchor = document.createElement('div')
    anchor.setAttribute('data-recall-neighborhood-anchor', '')
    body.appendChild(anchor)
    document.body.appendChild(body)
    harness.recallBodyRef.value = body
    await flushWatchScroll()
    scheduleChildToStart.mockClear()

    for (const next of [10, 15]) {
      harness.conversationTurns.value = harness.conversationTurns.value.map(turn =>
        turn.role === 'assistant' ? { ...turn, visibleCount: next } : turn
      )
      await flushWatchScroll()
    }

    expect(scheduleChildToStart).not.toHaveBeenCalled()
  })

  it('新助手轮 length+1：有邻域卡时可滚邻域顶（新查询路径）', async () => {
    harness = mountScroll([{ id: 'u1', role: 'user', text: 'clue' }, makeAssistantTurn(5, 5)])
    const body = document.createElement('div')
    const anchor = document.createElement('div')
    anchor.setAttribute('data-recall-neighborhood-anchor', '')
    body.appendChild(anchor)
    document.body.appendChild(body)
    harness.recallBodyRef.value = body
    await flushWatchScroll()
    scheduleChildToStart.mockClear()

    harness.conversationTurns.value = [
      ...harness.conversationTurns.value,
      {
        id: 'u2',
        role: 'user',
        text: 'refine'
      },
      makeAssistantTurn(12, 5)
    ]
    await flushWatchScroll()

    expect(scheduleChildToStart).toHaveBeenCalled()
  })

  it('isRecallRefreshing 翻转：仍走会话更新后滚动（结果落地路径）', async () => {
    harness = mountScroll([makeAssistantTurn(8, 5)])
    const body = document.createElement('div')
    const anchor = document.createElement('div')
    anchor.setAttribute('data-recall-neighborhood-anchor', '')
    body.appendChild(anchor)
    document.body.appendChild(body)
    harness.recallBodyRef.value = body
    harness.isRecallRefreshing.value = true
    await flushWatchScroll()
    scheduleChildToStart.mockClear()
    scheduleToBottom.mockClear()

    harness.isRecallRefreshing.value = false
    await flushWatchScroll()

    expect(scheduleChildToStart).toHaveBeenCalled()
  })
})
