/**
 * rejection reason 分类：禁止合成 Error；DOMException/string/object 分槽。
 */
import { describe, expect, it } from 'vitest'

import { classifyRejectionReason } from '@/infrastructure/debug/error-fingerprint/classify-rejection-reason'
import { buildErrorFingerprintSample } from '@/infrastructure/debug/error-fingerprint/build-sample'

describe('classifyRejectionReason', () => {
  it('Error → error + 真实栈对象', () => {
    const err = new TypeError('secret clue')
    const c = classifyRejectionReason(err)
    expect(c.reasonKind).toBe('error')
    expect(c.errorName).toBe('TypeError')
    expect(c.errorForStack).toBe(err)
  })

  it('DOMException → dom_exception', () => {
    const ex = new DOMException('AbortError', 'AbortError')
    const c = classifyRejectionReason(ex)
    expect(c.reasonKind).toBe('dom_exception')
    expect(c.errorName).toBe('AbortError')
    expect(c.errorForStack).toBe(ex)
  })

  it('字符串 / 普通对象 / other 无合成 Error', () => {
    expect(classifyRejectionReason('Receiving end does not exist')).toEqual({
      reasonKind: 'string',
      errorName: 'String',
      errorForStack: undefined
    })
    expect(classifyRejectionReason({ code: 'x' }).reasonKind).toBe('object')
    expect(classifyRejectionReason(undefined).reasonKind).toBe('other')
    expect(classifyRejectionReason(null).reasonKind).toBe('other')
  })
})

describe('buildErrorFingerprintSample · 非 Error rejection', () => {
  it('string reason → templateId + reasonKind，无 stackTopFrame、无原文', () => {
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Settings',
      message: 'unhandledrejection',
      data: { reasonKind: 'string' },
      reasonKind: 'string',
      errorOverride: undefined
    })
    expect(sample.scope).toBe('Settings')
    expect(sample.templateId).toBe('global.unhandledrejection')
    expect(sample.reasonKind).toBe('string')
    expect(sample.stackTopFrame).toBeUndefined()
    expect(JSON.stringify(sample)).not.toContain('Receiving end')
    expect((sample as { message?: string }).message).toBeUndefined()
  })

  it('object / dom_exception reasonKind 命中同一模板', () => {
    const obj = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Settings',
      message: 'unhandledrejection',
      reasonKind: 'object',
      data: { reasonKind: 'object' }
    })
    expect(obj.templateId).toBe('global.unhandledrejection')
    expect(obj.reasonKind).toBe('object')

    const dom = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Vault',
      message: 'unhandledrejection',
      reasonKind: 'dom_exception',
      data: { reasonKind: 'dom_exception' },
      errorOverride: new DOMException('AbortError', 'AbortError')
    })
    expect(dom.templateId).toBe('global.unhandledrejection')
    expect(dom.reasonKind).toBe('dom_exception')
  })
})
