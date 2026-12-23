import { describe, expect, test } from 'bun:test'
import {
  createFeedbackEvent,
  FeedbackContextSchema,
  FeedbackEventSchema,
  normalizeUninstallReasons
} from './feedback-event'

describe('normalizeUninstallReasons', () => {
  test('保留输入顺序并去重（首次出现为准）', () => {
    expect(normalizeUninstallReasons(['bugs_or_slow', 'didnt_find', 'bugs_or_slow'])).toEqual([
      'bugs_or_slow',
      'didnt_find'
    ])
  })

  test('过滤闭集之外的非法值', () => {
    expect(normalizeUninstallReasons(['nope', 'privacy', ''])).toEqual(['privacy'])
  })

  test('legacy 单值追加在多选之后', () => {
    expect(normalizeUninstallReasons(['too_hard'], 'other')).toEqual(['too_hard', 'other'])
  })

  test('legacy 与多选重复时不重复计入', () => {
    expect(normalizeUninstallReasons(['other', 'too_hard'], 'other')).toEqual(['other', 'too_hard'])
  })

  test('空输入 / 全非法 → 空数组', () => {
    expect(normalizeUninstallReasons()).toEqual([])
    expect(normalizeUninstallReasons([])).toEqual([])
    expect(normalizeUninstallReasons(['nope'], 'also_nope')).toEqual([])
  })
})

describe('FeedbackContextSchema', () => {
  test('合法 context 通过且字段 trim', () => {
    const parsed = FeedbackContextSchema.parse({
      displayName: '  Ada  ',
      email: 'ada@example.com',
      language: 'en-US'
    })
    expect(parsed.displayName).toBe('Ada')
    expect(parsed.email).toBe('ada@example.com')
  })

  test('非法 email 拒绝', () => {
    expect(FeedbackContextSchema.safeParse({ email: 'not-an-email' }).success).toBe(false)
  })

  test('字段超长拒绝（userAgent 上限 512）', () => {
    expect(FeedbackContextSchema.safeParse({ userAgent: 'x'.repeat(513) }).success).toBe(false)
    expect(FeedbackContextSchema.safeParse({ userAgent: 'x'.repeat(512) }).success).toBe(true)
  })
})

describe('FeedbackEventSchema', () => {
  const base = {
    id: crypto.randomUUID(),
    source: 'uninstall',
    createdAt: '2026-12-24T00:00:00.000Z'
  }

  test('最小合法事件通过', () => {
    expect(FeedbackEventSchema.safeParse(base).success).toBe(true)
  })

  test('id 非 uuid / source 非闭集 拒绝', () => {
    expect(FeedbackEventSchema.safeParse({ ...base, id: 'not-a-uuid' }).success).toBe(false)
    expect(FeedbackEventSchema.safeParse({ ...base, source: 'twitter' }).success).toBe(false)
  })

  test('reasons 超过 7 条 / 含非法原因 拒绝', () => {
    const eight = [
      'didnt_find',
      'too_hard',
      'missing_feature',
      'privacy',
      'bugs_or_slow',
      'just_trying',
      'other',
      'other'
    ]
    expect(FeedbackEventSchema.safeParse({ ...base, reasons: eight }).success).toBe(false)
    expect(
      FeedbackEventSchema.safeParse({ ...base, reasons: ['didnt_find', 'nope'] }).success
    ).toBe(false)
  })

  test('note 超过 500 字 / createdAt 非 datetime 拒绝', () => {
    expect(FeedbackEventSchema.safeParse({ ...base, note: 'x'.repeat(501) }).success).toBe(false)
    expect(FeedbackEventSchema.safeParse({ ...base, createdAt: '2026-12-24' }).success).toBe(false)
  })
})

describe('createFeedbackEvent', () => {
  test('reasons 与 legacy reason 合并，首因 reason = reasons[0]', () => {
    const event = createFeedbackEvent({
      source: 'uninstall',
      reasons: ['didnt_find', 'bugs_or_slow'],
      reason: 'other'
    })
    expect(event.reasons).toEqual(['didnt_find', 'bugs_or_slow', 'other'])
    expect(event.reason).toBe('didnt_find')
  })

  test('无原因时不带 reasons / reason 键', () => {
    const event = createFeedbackEvent({ source: 'website' })
    expect(event.reasons).toBeUndefined()
    expect(event.reason).toBeUndefined()
    expect('reasons' in event).toBe(false)
    expect('reason' in event).toBe(false)
  })

  test('note trim 后保留；空白 note 整段省略', () => {
    expect(createFeedbackEvent({ source: 'uninstall', note: '  slow on open  ' }).note).toBe(
      'slow on open'
    )
    expect(createFeedbackEvent({ source: 'uninstall', note: '   ' }).note).toBeUndefined()
  })

  test('context 合法字段保留并 trim，空字段剔除', () => {
    const event = createFeedbackEvent({
      source: 'uninstall',
      context: { displayName: '  Ada  ', ip: '203.0.113.9', language: '  ' }
    })
    expect(event.context).toEqual({ displayName: 'Ada', ip: '203.0.113.9' })
  })

  test('context 全空或含非法字段 → 整段丢弃，不拖垮事件', () => {
    expect(
      createFeedbackEvent({ source: 'uninstall', context: { ip: '', language: '  ' } }).context
    ).toBeUndefined()
    expect(
      createFeedbackEvent({
        source: 'uninstall',
        context: { ip: '203.0.113.9', email: 'not-an-email' }
      }).context
    ).toBeUndefined()
  })

  test('id 为 uuid、createdAt 为当前时刻的 ISO datetime，两次调用 id 不同', () => {
    const before = Date.now()
    const a = createFeedbackEvent({ source: 'in_app' })
    const b = createFeedbackEvent({ source: 'in_app' })
    const after = Date.now()
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    expect(a.id).not.toBe(b.id)
    const created = Date.parse(a.createdAt)
    expect(created).toBeGreaterThanOrEqual(before)
    expect(created).toBeLessThanOrEqual(after)
  })
})
