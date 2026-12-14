import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useRecallOutcomeSession } from '@/pages/sidepanel/use-recall-outcome-session'
import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'

const REJECTED_NOISE_COPY =
  "That didn't look like a memory clue. Try describing what you remember — what it was about, or when you saw it."

describe('resolveMissAssistantCopy · rejected_noise', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      popup_reply_miss_rejected_noise: { message: REJECTED_NOISE_COPY },
      popup_empty_vault_empty_title: { message: 'Nothing saved yet' },
      popup_empty_vault_empty_body_prefix: { message: 'Your vault is empty. ' },
      popup_empty_vault_empty_body_suffix: {
        message: ' or save an excerpt first, then try again in your own words.'
      },
      popup_empty_import_bookmarks: { message: 'Follow Chrome bookmarks' },
      popup_empty_import_bookmarks_aria: {
        message: 'Open Settings to turn on following Chrome bookmarks'
      },
      popup_reply_miss: { message: 'Nothing close enough turned up.' }
    })
  })

  it('空库 + rejected_noise：专属文案，不回显 clue', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const clue = 'asdfg aksdjhaksjhd'
    const copy = resolveMissAssistantCopy({
      emptyKind: 'rejected_noise',
      hasRelatedGuess: false,
      vault: 'empty',
      clue
    })

    expect(copy.text).toBe(REJECTED_NOISE_COPY)
    expect(copy.text).not.toContain(clue)
    expect(copy.textSegments).toBeUndefined()
  })
})

describe('resolveMissAssistantCopy · chitchat', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      popup_reply_miss_rejected_noise: { message: REJECTED_NOISE_COPY },
      popup_empty_vault_empty_title: { message: 'Nothing saved yet' },
      popup_empty_vault_empty_body_prefix: { message: 'Your vault is empty. ' },
      popup_empty_vault_empty_body_suffix: {
        message: ' or save an excerpt first, then try again in your own words.'
      },
      popup_empty_import_bookmarks: { message: 'Follow Chrome bookmarks' },
      popup_empty_import_bookmarks_aria: {
        message: 'Open Settings to turn on following Chrome bookmarks'
      },
      popup_reply_miss: { message: 'Nothing close enough turned up.' }
    })
  })

  it('chitchat + 有 assistantReply → 返回该回复原文，不回显 clue', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const clue = '今天天气不错'
    const reply = '天气不错——有想找的东西吗？'
    const copy = resolveMissAssistantCopy({
      emptyKind: 'chitchat',
      hasRelatedGuess: false,
      vault: 'ready',
      clue,
      assistantReply: reply
    })

    expect(copy.text).toBe(reply)
    expect(copy.text).not.toContain(clue)
    expect(copy.textSegments).toBeUndefined()
  })

  it('chitchat + 无 assistantReply → 回落通用 miss 文案（不 crash）', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'chitchat',
      hasRelatedGuess: false,
      vault: 'ready',
      clue: '今天天气不错'
    })

    expect(copy.text).toBe('Nothing close enough turned up.')
  })
})

describe('resolveMissAssistantCopy · missing_topic', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      popup_reply_miss_rejected_noise: { message: REJECTED_NOISE_COPY },
      popup_empty_vault_empty_title: { message: 'Nothing saved yet' },
      popup_empty_vault_empty_body_prefix: { message: 'Your vault is empty. ' },
      popup_empty_vault_empty_body_suffix: {
        message: ' or save an excerpt first, then try again in your own words.'
      },
      popup_empty_import_bookmarks: { message: 'Follow Chrome bookmarks' },
      popup_empty_import_bookmarks_aria: {
        message: 'Open Settings to turn on following Chrome bookmarks'
      },
      popup_reply_miss: { message: 'Nothing close enough turned up.' },
      popup_reply_miss_missing_topic: {
        message:
          "I don't know what to look for yet. What's this about? Tell me a topic or a name, and I'll look for it."
      }
    })
  })

  it('missing_topic + 库 ready → 专属文案，不回显 clue', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const clue = 'that thingy'
    const copy = resolveMissAssistantCopy({
      emptyKind: 'missing_topic',
      hasRelatedGuess: false,
      vault: 'ready',
      clue
    })

    expect(copy.text).toBe(
      "I don't know what to look for yet. What's this about? Tell me a topic or a name, and I'll look for it."
    )
    expect(copy.text).not.toContain(clue)
    expect(copy.textSegments).toBeUndefined()
  })

  it('missing_topic + usedRulesFallback → 仍走专属文案（不回落 after_simpler_pass）', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'missing_topic',
      hasRelatedGuess: false,
      vault: 'ready',
      clue: 'that thingy',
      usedRulesFallback: true
    })

    expect(copy.text).toContain("What's this about?")
  })

  it('missing_topic + 空库 → 仍走专属文案（不走空库文案）', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'missing_topic',
      hasRelatedGuess: false,
      vault: 'empty',
      clue: 'that thingy'
    })

    expect(copy.text).toContain("What's this about?")
    expect(copy.text).not.toContain('Nothing saved yet')
  })
})

describe('resolveMissAssistantCopy · vault_empty', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      popup_empty_vault_empty_title: { message: 'Nothing saved yet' },
      popup_empty_vault_empty_body_prefix: { message: 'Your vault is empty. ' },
      popup_empty_vault_empty_body_suffix: {
        message: ' or save an excerpt first, then try again in your own words.'
      },
      popup_empty_import_bookmarks: { message: 'Follow Chrome bookmarks' },
      popup_empty_import_bookmarks_aria: {
        message: 'Open Settings to turn on following Chrome bookmarks'
      },
      popup_reply_miss: { message: 'Nothing close enough turned up.' }
    })
  })

  it('emptyKind=vault_empty：即使 UI vault=ready 也走空库文案且含同步链接片段', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'vault_empty',
      hasRelatedGuess: false,
      vault: 'ready',
      clue: 'tech related bookmarks'
    })

    expect(copy.text).toContain('Nothing saved yet')
    expect(copy.text).toContain('Follow Chrome bookmarks')
    expect(copy.textSegments?.some(s => s.kind === 'open_bookmark_sync_settings')).toBe(true)
    expect(copy.text).not.toBe('Nothing close enough turned up.')
  })
})

describe('resolveMissAssistantCopy · constrained_none 类型空深链', () => {
  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      framing_object_song: { message: 'songs' },
      popup_followup_miss_type_empty: { message: 'Nothing related to that $1 in your vault.' },
      popup_followup_miss_type_empty_exit_change_type: { message: 'Try another type' },
      popup_followup_miss_type_empty_exit_browse_all: { message: 'Browse everything you saved' },
      popup_followup_miss_constrained_empty: {
        message: 'Nothing in your vault matches that time and type.'
      }
    })
  })

  it('仅类型硬门空 → 可点换类型 / 看全部收藏深链', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'constrained_none',
      hasRelatedGuess: false,
      vault: 'ready',
      clue: 'a song',
      typeAnchor: 'song',
      hasTimeConstraint: false
    })

    expect(copy.text).toContain('songs')
    expect(copy.textSegments?.some(s => s.kind === 'clear_type_retry')).toBe(true)
    expect(copy.textSegments?.some(s => s.kind === 'open_vault')).toBe(true)
  })
})

describe('resolveMissAssistantCopy · low_relevance_abstain', () => {
  const ABSTAIN =
    'A few saves share some of those words, but none match the topic you mean. Try naming what it was about — a title, a site, or the main idea.'

  beforeEach(() => {
    setUiLocaleCatalogForTests('en', {
      popup_reply_miss_rejected_noise: { message: REJECTED_NOISE_COPY },
      popup_reply_miss: { message: 'Nothing close enough turned up.' },
      popup_followup_miss_constrained_empty: {
        message: 'Nothing in your vault matches that time and type.'
      },
      popup_reply_miss_low_relevance_abstain: { message: ABSTAIN }
    })
  })

  it('独立 emptyKind 文案，不复用 constrained_none', () => {
    const { resolveMissAssistantCopy } = useRecallOutcomeSession({
      bookmarkFuel: ref('sync_off'),
      bookmarkCount: ref(null),
      unsyncedBookmarkCount: ref(null),
      recallTelemetry: {
        recordUserConfirmed: vi.fn()
      } as never,
      onCompleteNewFindSession: vi.fn()
    })

    const copy = resolveMissAssistantCopy({
      emptyKind: 'low_relevance_abstain',
      hasRelatedGuess: false,
      vault: 'ready',
      clue: 'calming songs'
    })

    expect(copy.text).toBe(ABSTAIN)
    expect(copy.text).not.toContain('time and type')
  })
})
