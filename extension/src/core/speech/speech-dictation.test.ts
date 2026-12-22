import { describe, expect, it } from 'vitest'

import {
  composeSpeechDictationPreview,
  composeSpeechDictationWithCaretSuffix,
  mergeSpeechTranscriptIntoClue,
  resolveComposerSpeechSilenceStopMs,
  resolveSilenceStopTranscript,
  resolveVoiceShortcutReentryAction,
  resolveVoiceShortcutStartupFeedbackPhase,
  SPEECH_DICTATION_SILENCE_STOP_MS,
  speechRecognitionLangForUiLocale,
  voiceShortcutSilenceStartsAfterFirstResult,
  VOICE_SHORTCUT_LEADING_TIMEOUT_MS,
  VOICE_SHORTCUT_SILENCE_STOP_MS
} from '@/core/speech/speech-dictation'

describe('听写静默窗口常量', () => {
  it('手动点麦 12s；快捷键说完静默 2.5s；等首句 8s', () => {
    expect(SPEECH_DICTATION_SILENCE_STOP_MS).toBe(12_000)
    expect(VOICE_SHORTCUT_SILENCE_STOP_MS).toBe(2_500)
    expect(VOICE_SHORTCUT_LEADING_TIMEOUT_MS).toBe(8_000)
  })

  it('resolveComposerSpeechSilenceStopMs：自动提交用短窗，手动用长窗', () => {
    expect(resolveComposerSpeechSilenceStopMs(true)).toBe(VOICE_SHORTCUT_SILENCE_STOP_MS)
    expect(resolveComposerSpeechSilenceStopMs(false)).toBe(SPEECH_DICTATION_SILENCE_STOP_MS)
  })

  it('快捷键等首句后再开说完静默', () => {
    expect(voiceShortcutSilenceStartsAfterFirstResult(true)).toBe(true)
    expect(voiceShortcutSilenceStartsAfterFirstResult(false)).toBe(false)
  })
})

describe('静默提交终稿晋升', () => {
  it('定稿优先；仅 interim 时晋升，避免短句 no_speech', () => {
    expect(resolveSilenceStopTranscript('hello world', 'ignored')).toBe('hello world')
    expect(resolveSilenceStopTranscript('', 'short clue')).toBe('short clue')
    expect(resolveSilenceStopTranscript('  ', '  ')).toBe('')
  })
})

describe('语音快捷键重入与启动反馈态', () => {
  it('听写中再按 → cancel；空闲 → start', () => {
    expect(resolveVoiceShortcutReentryAction('idle')).toBe('start')
    expect(resolveVoiceShortcutReentryAction('listening')).toBe('cancel')
  })

  it('启动反馈：start→listening；cancel→cancelled', () => {
    expect(resolveVoiceShortcutStartupFeedbackPhase('start')).toBe('listening')
    expect(resolveVoiceShortcutStartupFeedbackPhase('cancel')).toBe('cancelled')
  })
})

describe('speechRecognitionLangForUiLocale', () => {
  it('en → en-US；zh_CN → zh-CN', () => {
    expect(speechRecognitionLangForUiLocale('en')).toBe('en-US')
    expect(speechRecognitionLangForUiLocale('zh_CN')).toBe('zh-CN')
  })
})

describe('mergeSpeechTranscriptIntoClue', () => {
  it('空底直接写入；有字补空格；空转写不变', () => {
    expect(mergeSpeechTranscriptIntoClue('', 'that article')).toBe('that article')
    expect(mergeSpeechTranscriptIntoClue('about AI', 'agents')).toBe('about AI agents')
    expect(mergeSpeechTranscriptIntoClue('about AI ', 'agents')).toBe('about AI agents')
    expect(mergeSpeechTranscriptIntoClue('hello', '  ')).toBe('hello')
  })
})

describe('composeSpeechDictationPreview', () => {
  it('定稿累加；interim 叠在定稿后', () => {
    const first = composeSpeechDictationPreview('', [
      { transcript: 'that article', isFinal: true },
      { transcript: 'about', isFinal: false }
    ])
    expect(first.nextCommittedPrefix).toBe('that article')
    expect(first.displayText).toBe('that article about')
    expect(first.interimText).toBe('about')
    expect(first.hasFinal).toBe(true)

    const second = composeSpeechDictationPreview(first.nextCommittedPrefix, [
      { transcript: 'about memory', isFinal: true }
    ])
    expect(second.nextCommittedPrefix).toBe('that article about memory')
    expect(second.displayText).toBe('that article about memory')
  })
})

describe('composeSpeechDictationWithCaretSuffix', () => {
  it('转写插在光标处，suffix 仍在后；边界补空格；caretEnd 在转写末', () => {
    // 原文只有 URL，光标在最前 → before="" suffix=URL
    const result = composeSpeechDictationWithCaretSuffix(
      '',
      [{ transcript: 'hello', isFinal: true }],
      'https://example.com/'
    )
    expect(result.displayText).toBe('hello https://example.com/')
    expect(result.caretEnd).toBe('hello'.length)
  })

  it('光标在中间：前缀保留，转写插入，后缀原样', () => {
    const before = 'https://example.com/ '
    const after = 'more'
    const result = composeSpeechDictationWithCaretSuffix(
      before,
      [{ transcript: '你好', isFinal: true }],
      after
    )
    expect(result.displayText).toBe('https://example.com/ 你好 more')
    expect(result.caretEnd).toBe('https://example.com/ 你好'.length)
  })
})
