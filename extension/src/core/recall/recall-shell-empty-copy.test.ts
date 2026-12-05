import { describe, expect, it } from 'vitest'

import { testTranslateEn } from '@/core/i18n/test-translate-en'
import {
  getRecallShellIdleEmptyCopy,
  getRecallShellNoMatchCopy,
  resolveRecallShellBookmarkFuel,
  shouldShowRecallEmptyImportCta,
  shouldShowRecallEmptyBookmarkSettingsCta
} from '@/core/recall/recall-shell-empty-copy'

/** Cold-start copy must not drift into assistant-style profiling. */
const FORBIDDEN =
  /get to know you|what you like|i['’]ll remember|assistant|decide for you|chat casually/i

describe('resolveRecallShellBookmarkFuel', () => {
  it('开关关 → ingest_off（忽略导入状态）', () => {
    expect(
      resolveRecallShellBookmarkFuel({
        bookmarkIngestEnabled: false,
        importStatus: 'running'
      })
    ).toBe('ingest_off')
  })

  it('开关开 + pending/running → importing', () => {
    expect(
      resolveRecallShellBookmarkFuel({
        bookmarkIngestEnabled: true,
        importStatus: 'pending'
      })
    ).toBe('importing')
    expect(
      resolveRecallShellBookmarkFuel({
        bookmarkIngestEnabled: true,
        importStatus: 'running'
      })
    ).toBe('importing')
  })

  it('开关开 + 终态/无状态 → ingest_on_empty', () => {
    expect(
      resolveRecallShellBookmarkFuel({
        bookmarkIngestEnabled: true,
        importStatus: 'completed'
      })
    ).toBe('ingest_on_empty')
    expect(
      resolveRecallShellBookmarkFuel({
        bookmarkIngestEnabled: true,
        importStatus: null
      })
    ).toBe('ingest_on_empty')
  })
})

describe('recall-shell-empty-copy', () => {
  it('empty vault idle · ingest_off: 双路径（书签或划存）+ 导入深链片段', () => {
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      bookmarkFuel: 'ingest_off'
    })
    expect(copy?.title).toBe('Nothing in your vault yet')
    expect(copy?.body).toMatch(/import.*bookmark|bookmark.*import/i)
    expect(copy?.body).toMatch(/highlight|save/i)
    expect(copy?.body).toMatch(/find/i)
    expect(copy?.body).not.toMatch(FORBIDDEN)
    expect(copy?.bodySegments?.some(s => s.kind === 'open_bookmark_ingest_settings')).toBe(true)
    // en 前缀为故意单空格；不得被 pushTextSegment 当「空白」丢弃
    expect(copy?.bodySegments?.[0]).toEqual({ kind: 'text', text: ' ' })
    expect(copy?.body.startsWith(' Import bookmarks')).toBe(true)
    expect(
      shouldShowRecallEmptyImportCta({
        vault: 'empty',
        firstSaveGuidance: false,
        bookmarkFuel: 'ingest_off'
      })
    ).toBe(true)
  })

  it('empty vault idle · importing: 导入中仍鼓励划存', () => {
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      bookmarkFuel: 'importing'
    })
    expect(copy?.title).toBe('Nothing in your vault yet')
    expect(copy?.body).toMatch(/importing/i)
    expect(copy?.body).not.toMatch(FORBIDDEN)
    expect(
      shouldShowRecallEmptyImportCta({
        vault: 'empty',
        firstSaveGuidance: false,
        bookmarkFuel: 'importing'
      })
    ).toBe(false)
  })

  it('empty vault idle · ingest_on_empty: 正文指向 Settings，不提 Getting Started', () => {
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      bookmarkFuel: 'ingest_on_empty'
    })
    expect(copy?.body).toMatch(/Settings/i)
    expect(copy?.body).not.toMatch(/Getting Started/i)
    expect(copy?.body).not.toMatch(FORBIDDEN)
    expect(
      shouldShowRecallEmptyBookmarkSettingsCta({
        vault: 'empty',
        firstSaveGuidance: false,
        bookmarkFuel: 'ingest_on_empty'
      })
    ).toBe(true)
  })

  it('ready vault idle does not show the empty-state block', () => {
    expect(getRecallShellIdleEmptyCopy('ready', testTranslateEn)).toBeNull()
  })

  it('unknown vault idle: 中性确认中文案，不承诺可以找', () => {
    const copy = getRecallShellIdleEmptyCopy('unknown', testTranslateEn)
    expect(copy?.title).toBe('Checking your vault…')
    expect(copy?.body).toMatch(/hang on|looking|vault/i)
    expect(copy?.body).not.toMatch(/what are you looking for|find it|ready/i)
    expect(copy?.body).not.toMatch(FORBIDDEN)
  })

  it('unknown + firstSaveGuidance：优先 unknown，不冒充首存引导', () => {
    const copy = getRecallShellIdleEmptyCopy('unknown', testTranslateEn, {
      firstSaveGuidance: true,
      greeting: "Hi Alex, how's your day going?"
    })
    expect(copy?.title).toBe(testTranslateEn('popup_vault_unknown_title'))
    expect(copy?.body).toBe(testTranslateEn('popup_vault_unknown_body'))
    expect(copy?.title).not.toBe("Hi Alex, how's your day going?")
    expect(copy?.body).not.toMatch(/Save a line|Help|start right here/i)
    expect(copy?.bodySegments).toBeUndefined()
  })

  it('unknown + firstSaveGuidance + gettingStartedOpen：仍返回 unknown', () => {
    const copy = getRecallShellIdleEmptyCopy('unknown', testTranslateEn, {
      firstSaveGuidance: true,
      gettingStartedOpen: true,
      greeting: 'Good evening'
    })
    expect(copy?.title).toBe(testTranslateEn('popup_vault_unknown_title'))
    expect(copy?.body).toBe(testTranslateEn('popup_vault_unknown_body'))
    expect(copy?.body).not.toMatch(/Getting Started|nothing here yet/i)
  })

  it('unknown + firstSaveGuidance + importing decision：机制变体仍锁 unknown', () => {
    const copy = getRecallShellIdleEmptyCopy('unknown', testTranslateEn, {
      firstSaveGuidance: true,
      bookmarkImportDecision: 'importing'
    })
    expect(copy?.title).toBe(testTranslateEn('popup_vault_unknown_title'))
    expect(copy?.body).toBe(testTranslateEn('popup_vault_unknown_body'))
    expect(copy?.body).not.toMatch(/importing/i)
  })

  it('unknown + firstDataEncouragement：组合变体仍锁 unknown，不抢鼓励文案', () => {
    const copy = getRecallShellIdleEmptyCopy('unknown', testTranslateEn, {
      firstSaveGuidance: true,
      firstDataEncouragement: true
    })
    expect(copy?.title).toBe(testTranslateEn('popup_vault_unknown_title'))
    expect(copy?.body).toBe(testTranslateEn('popup_vault_unknown_body'))
    expect(copy?.title).not.toBe(testTranslateEn('popup_first_data_title'))
  })

  it('首存引导（GS 关）：问候作标题 + 三段正文含帮助内联链；无 familiar / Close it', () => {
    const greeting = "Hi Alex, how's your day going?"
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      firstSaveGuidance: true,
      greeting
    })
    expect(copy?.title).toBe(greeting)
    const expectedBody =
      testTranslateEn('popup_first_save_body_prefix') +
      testTranslateEn('popup_first_save_help_link') +
      testTranslateEn('popup_first_save_body_suffix')
    expect(copy?.body).toBe(expectedBody)
    expect(copy?.body).toBe(
      "Let's start right here. Save a line first. If anything's unclear, check Help."
    )
    expect(copy?.bodySegments).toEqual([
      { kind: 'text', text: testTranslateEn('popup_first_save_body_prefix') },
      { kind: 'open_help_settings', text: testTranslateEn('popup_first_save_help_link') },
      { kind: 'text', text: testTranslateEn('popup_first_save_body_suffix') }
    ])
    expect(copy?.body).toMatch(/start right here|Save a line|Help/i)
    expect(copy?.body).not.toMatch(/familiar|already know|已熟悉/i)
    expect(copy?.body).not.toMatch(/Close it|关掉它/i)
    expect(copy?.body).not.toMatch(/\bSearch\b/)
    expect(copy?.body).not.toMatch(FORBIDDEN)
    expect(
      shouldShowRecallEmptyImportCta({
        vault: 'empty',
        firstSaveGuidance: true,
        bookmarkFuel: 'ingest_off'
      })
    ).toBe(false)
    expect(
      shouldShowRecallEmptyBookmarkSettingsCta({
        vault: 'empty',
        firstSaveGuidance: true,
        bookmarkFuel: 'ingest_on_empty'
      })
    ).toBe(false)
  })

  it('首存引导缺 greeting：回退既有 title key', () => {
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      firstSaveGuidance: true
    })
    expect(copy?.title).toBe(testTranslateEn('popup_first_save_title'))
  })

  it('首存引导 + GS 同屏：问候作标题 + 先看介绍正文；无关 GS / 已熟悉', async () => {
    const greeting = 'Good evening'
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      firstSaveGuidance: true,
      gettingStartedOpen: true,
      greeting
    })
    expect(copy?.title).toBe(greeting)
    expect(copy?.body).toBe(testTranslateEn('popup_getting_started_quiet_body'))
    expect(copy?.body).toMatch(/Getting Started|nothing here yet/i)
    expect(copy?.body).not.toMatch(/Close it|stay quiet|关掉它|开始使用页开着|familiar|已熟悉/i)
    expect(copy?.body).not.toMatch(/\bSearch\b/)
    expect(copy?.body).not.toMatch(FORBIDDEN)

    const zh = (await import('../../../public/_locales/zh_CN/messages.json')).default as {
      popup_getting_started_quiet_body: { message: string }
      popup_first_save_body_prefix: { message: string }
      popup_first_save_help_link: { message: string }
      popup_first_save_body_suffix: { message: string }
    }
    expect(zh.popup_getting_started_quiet_body.message).toBe(
      '这里还没有任何数据。先看看开始使用页的介绍吧，导入书签或存一句演示都可以。'
    )
    const zhFirstSaveBody =
      zh.popup_first_save_body_prefix.message +
      zh.popup_first_save_help_link.message +
      zh.popup_first_save_body_suffix.message
    expect(zhFirstSaveBody).toBe('好，我们直接开始。先保存一行试试。有不懂的，可以查看帮助。')
    expect(zh.popup_getting_started_quiet_body.message).not.toMatch(
      /关掉它|开始使用页开着|搜索|已熟悉/
    )
    expect(zhFirstSaveBody).not.toMatch(/搜索|已熟悉/)
  })

  it('首存引导 + decision importing：用 importing 纯文本，无 bodySegments', () => {
    const copy = getRecallShellIdleEmptyCopy('ready', testTranslateEn, {
      firstSaveGuidance: true,
      bookmarkImportDecision: 'importing'
    })
    expect(copy?.body).toBe(testTranslateEn('popup_first_save_body_importing'))
    expect(copy?.body).toMatch(/importing/i)
    expect(copy?.bodySegments).toBeUndefined()
  })

  it('首存引导 + fuel importing 但 decision 非 importing：三段帮助链，不用 importing 正文', () => {
    const copy = getRecallShellIdleEmptyCopy('ready', testTranslateEn, {
      firstSaveGuidance: true,
      bookmarkFuel: 'importing',
      bookmarkImportDecision: 'waiting'
    })
    const expectedBody =
      testTranslateEn('popup_first_save_body_prefix') +
      testTranslateEn('popup_first_save_help_link') +
      testTranslateEn('popup_first_save_body_suffix')
    expect(copy?.body).toBe(expectedBody)
    expect(copy?.bodySegments?.some(s => s.kind === 'open_help_settings')).toBe(true)
    expect(copy?.body).not.toMatch(/importing/i)
  })

  it('首存引导 + pending 燃料态：三段帮助链，不用 importing 正文', () => {
    const copy = getRecallShellIdleEmptyCopy('ready', testTranslateEn, {
      firstSaveGuidance: true,
      bookmarkFuel: 'importing',
      bookmarkImportDecision: 'not_chosen'
    })
    const expectedBody =
      testTranslateEn('popup_first_save_body_prefix') +
      testTranslateEn('popup_first_save_help_link') +
      testTranslateEn('popup_first_save_body_suffix')
    expect(copy?.body).toBe(expectedBody)
    expect(copy?.bodySegments?.some(s => s.kind === 'open_help_settings')).toBe(true)
  })

  it('首次有数据鼓励：ready + firstDataEncouragement 返回鼓励文案', () => {
    const copy = getRecallShellIdleEmptyCopy('ready', testTranslateEn, {
      firstDataEncouragement: true
    })
    expect(copy?.title).toBe(testTranslateEn('popup_first_data_title'))
    expect(copy?.body).toBe(testTranslateEn('popup_first_data_body'))
    expect(copy?.body).not.toMatch(/familiar|已熟悉|Close it|关掉它|\bSearch\b/)
    expect(copy?.body).not.toMatch(FORBIDDEN)
  })

  it('首次有数据鼓励：非 ready 不抢空库文案', () => {
    const copy = getRecallShellIdleEmptyCopy('empty', testTranslateEn, {
      firstDataEncouragement: true,
      bookmarkFuel: 'ingest_off'
    })
    expect(copy?.title).toBe(testTranslateEn('popup_empty_no_memory_title'))
  })

  it('empty vault no_match · ingest_off: 诚实空库 + 双路径 + 导入深链', () => {
    const copy = getRecallShellNoMatchCopy(
      {
        vault: 'empty',
        clue: 'the song I used to love',
        bookmarkFuel: 'ingest_off'
      },
      testTranslateEn
    )
    expect(copy.title).toBe('Nothing saved yet')
    expect(copy.body).toMatch(/empty|import|excerpt|bookmark/i)
    expect(copy.body).not.toMatch(FORBIDDEN)
    const link = copy.bodySegments?.find(s => s.kind === 'open_bookmark_ingest_settings')
    expect(link?.text).toBe('Import bookmarks')
    // 前缀尾空格须保留，否则链钮会贴上句号
    expect(copy.bodySegments?.[0]).toEqual({
      kind: 'text',
      text: 'Your vault is empty. '
    })
    expect(copy.body).toContain('empty. Import bookmarks or')
  })

  it('empty vault no_match · importing / ingest_on_empty 分流', () => {
    const importing = getRecallShellNoMatchCopy(
      { vault: 'empty', clue: 'x', bookmarkFuel: 'importing' },
      testTranslateEn
    )
    expect(importing.body).toMatch(/importing/i)

    const onEmpty = getRecallShellNoMatchCopy(
      { vault: 'empty', clue: 'x', bookmarkFuel: 'ingest_on_empty' },
      testTranslateEn
    )
    expect(onEmpty.body).toMatch(/highlight|save|empty/i)
  })

  it('ready vault no_match: 诚实终局，不暗示缩短再试；线索全文保留', () => {
    const clue = 'a very long clue about retention analysis for public archives'
    const copy = getRecallShellNoMatchCopy(
      {
        vault: 'ready',
        clue
      },
      testTranslateEn
    )
    expect(copy.title).toContain('No match')
    expect(copy.title).toContain(clue)
    expect(copy.title).not.toMatch(/…/)
    expect(copy.body).toMatch(/detail|stuck|trace|save/i)
    expect(copy.body).not.toMatch(/shorten|retry/i)
    expect(copy.body).not.toMatch(FORBIDDEN)
  })

  it('R1 welcome copy stays focused on recall, not assistance', () => {
    expect(testTranslateEn('popup_welcome_title')).toBe('What are you looking for?')
    expect(testTranslateEn('popup_welcome_body')).toMatch(/whatever|comes to mind|starter/i)
    expect(testTranslateEn('popup_welcome_body')).not.toMatch(FORBIDDEN)
  })
})
