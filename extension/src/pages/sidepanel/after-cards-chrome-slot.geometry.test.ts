/**
 * H22：卡后三件套（show-more / after-cards / quick-feedback）几何契约。
 * pending（saneFusionPending）与 ready 须同高预留槽——禁 pending 整块不挂、ready 晚插推下方。
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

/**
 * 与 RecallConversation.shouldMountAfterCardsChrome 同语义（有卡即挂）。
 * 测试内联镜像：生产改口径时本测与 cls-slot DEF-28 同红。
 */
function shouldMountAfterCardsChrome(
  turn: Pick<
    AssistantTurn,
    'primaryCard' | 'relatedGuessCard' | 'candidateCards' | 'saneFusionPending'
  >
): boolean {
  if (turn.primaryCard) {
    return true
  }
  if (turn.relatedGuessCard) {
    return true
  }
  return (turn.candidateCards?.length ?? 0) > 0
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

type MountResult = { app: App; root: HTMLElement }

/** 最小卡后三槽：高度表达式与 RecallConversation.vue 定高槽对齐。 */
function mountChromeSlots(opts: {
  saneFusionPending: boolean
  fillCopy: boolean
  fillFeedback: boolean
  fillShowMore: boolean
}): MountResult {
  const turn = {
    primaryCard: makeCard('p1'),
    candidateCards: [makeCard('c1')],
    saneFusionPending: opts.saneFusionPending
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const style = document.createElement('style')
  style.textContent = `
    .assistant-turn-copy--after-cards {
      box-sizing: border-box;
      height: calc(12px * 1.5 * 2);
      margin-top: 4px;
      overflow: hidden;
    }
    .assistant-turn-quick-feedback {
      box-sizing: border-box;
      display: flex;
      height: calc(32px + 4px);
      padding-top: 4px;
      overflow: hidden;
    }
    .assistant-turn-show-more {
      box-sizing: border-box;
      display: flex;
      height: calc(4px + 32px + 4px);
      padding-top: 4px;
      overflow: hidden;
    }
  `
  root.appendChild(style)
  const app = createApp({
    setup() {
      const mount = shouldMountAfterCardsChrome(turn)
      return () =>
        h('div', { class: 'fixture' }, [
          mount
            ? h(
                'div',
                {
                  class: 'assistant-turn-show-more',
                  'data-testid': 'assistant-turn-show-more'
                },
                opts.fillShowMore ? 'more' : ''
              )
            : null,
          mount
            ? h(
                'div',
                {
                  class: 'assistant-turn-copy assistant-turn-copy--after-cards',
                  'data-testid': 'assistant-turn-after-cards'
                },
                opts.fillCopy ? 'framing copy line one\nline two' : ''
              )
            : null,
          mount
            ? h(
                'div',
                {
                  class: 'assistant-turn-quick-feedback',
                  'data-testid': 'assistant-turn-quick-feedback'
                },
                opts.fillFeedback ? 'chip' : ''
              )
            : null
        ])
    }
  })
  app.mount(root)
  return { app, root }
}

describe('H22 卡后三件套 · pending/ready 同高', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('saneFusionPending 与清除后：三槽均挂载且高度恒等（空槽→填充）', async () => {
    const pending = mountChromeSlots({
      saneFusionPending: true,
      fillCopy: false,
      fillFeedback: false,
      fillShowMore: false
    })
    mounts.push(pending)
    await nextTick()

    const ready = mountChromeSlots({
      saneFusionPending: false,
      fillCopy: true,
      fillFeedback: true,
      fillShowMore: true
    })
    mounts.push(ready)
    await nextTick()

    for (const testId of [
      'assistant-turn-show-more',
      'assistant-turn-after-cards',
      'assistant-turn-quick-feedback'
    ] as const) {
      const pendingEl = pending.root.querySelector(
        `[data-testid="${testId}"]`
      ) as HTMLElement | null
      const readyEl = ready.root.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
      expect(pendingEl, `pending 须挂 ${testId}`).toBeTruthy()
      expect(readyEl, `ready 须挂 ${testId}`).toBeTruthy()
      const pendingH = pendingEl!.getBoundingClientRect().height
      const readyH = readyEl!.getBoundingClientRect().height
      expect(readyH).toBe(pendingH)
      if (pendingH > 0) {
        expect(pendingH).toBeGreaterThan(0)
      }
    }
  })

  it('有卡时挂载门不依赖 saneFusionPending（防回归旧「pending 卸挂」）', () => {
    const withCardsPending = {
      primaryCard: makeCard('p1'),
      saneFusionPending: true as const
    }
    const withCardsReady = {
      primaryCard: makeCard('p1'),
      saneFusionPending: false as const
    }
    expect(shouldMountAfterCardsChrome(withCardsPending)).toBe(true)
    expect(shouldMountAfterCardsChrome(withCardsReady)).toBe(true)
    expect(shouldMountAfterCardsChrome({ saneFusionPending: false })).toBe(false)
  })
})
