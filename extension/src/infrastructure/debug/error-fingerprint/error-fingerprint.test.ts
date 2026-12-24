/**
 * error/warn-fingerprint：模板命中、未知剥离、栈脱敏、环境族、白名单丢弃。
 */
import { describe, expect, it } from 'vitest'

import { buildErrorFingerprintSample } from '@/infrastructure/debug/error-fingerprint/build-sample'
import {
  extractSanitizedStackTopFrame,
  sanitizeStackFrame
} from '@/infrastructure/debug/error-fingerprint/sanitize-stack'
import { matchErrorTemplate } from '@/infrastructure/debug/error-fingerprint/templates'
import { ingestProbeSample } from '@/infrastructure/debug/metric-probe/aggregator'
import { createEmptyAggregatorState } from '@/infrastructure/debug/metric-probe/types'
import { whitelistProbeSample } from '@/infrastructure/debug/metric-probe/whitelist'

describe('error-fingerprint · 栈脱敏', () => {
  it('剥扩展 id 与本机路径', () => {
    // Chrome 扩展 id 仅 a–p；测真实形态
    const extId = 'abcdefghijklmnopabcdefghijklmnop'
    const frame = `at foo (chrome-extension://${extId}/background.js:10:2)`
    const out = sanitizeStackFrame(frame)
    expect(out).not.toContain(extId)
    expect(out).toContain('chrome-extension://<ext>')
  })

  it('extractSanitizedStackTopFrame 取首帧并脱敏', () => {
    const err = new Error('secret user clue about WWII')
    err.stack = `Error: secret user clue about WWII
    at run (/Users/cqw/Documents/github/yiveno/extension/src/foo.ts:1:1)`
    const top = extractSanitizedStackTopFrame(err)
    expect(top).toContain('<path>')
    expect(top).not.toContain('/Users/cqw')
    expect(top).not.toContain('secret user clue')
  })
})

describe('error-fingerprint · 模板命中', () => {
  it('storage_set 命中模板且样本无 message', () => {
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'ChromeStorageLocal',
      message: 'MUST_NOT_APPEAR in payload — user note',
      storageOp: 'storage_set',
      errorOverride: Object.assign(new Error('storage_set_failed'), { name: 'QuotaExceededError' })
    })
    expect(sample.probeId).toBe('error-fingerprint')
    expect(sample.templateId).toBe('storage.local_set_failed')
    expect(sample.storageOp).toBe('storage_set')
    expect(JSON.stringify(sample)).not.toContain('MUST_NOT_APPEAR')
    expect(JSON.stringify(sample)).not.toContain('user note')
  })

  it('idb_tx 命中模板', () => {
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Memory',
      message: 'IndexedDB 事务失败 with title X',
      storageOp: 'idb_tx',
      errorOverride: Object.assign(new Error('idb'), { name: 'AbortError' })
    })
    expect(sample.templateId).toBe('idb.write_failed')
    expect(sample.storageOp).toBe('idb_tx')
    expect(JSON.stringify(sample)).not.toContain('title X')
  })

  it('HTTP 状态码保留在槽位', () => {
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Embed',
      message: 'embed failed',
      data: { errorCode: 'upstream_5xx', status: 502 }
    })
    expect(sample.templateId).toBe('fetch.error_code_status')
    expect(sample.httpStatus).toBe(502)
    expect(sample.errorCode).toBe('upstream_5xx')
  })
})

describe('error-fingerprint · 未知剥离', () => {
  it('未知错误只含 level+scope+errorName+stackTopFrame，无 message 原文', () => {
    const err = new Error('clue was: find my bookmark about Li Bai')
    err.name = 'TypeError'
    const extId = 'abcdefghijklmnopabcdefghijklmnop'
    err.stack = `TypeError: clue was: find my bookmark about Li Bai
    at handler (chrome-extension://${extId}/page.js:3:1)`
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'Recall',
      message: 'clue was: find my bookmark about Li Bai',
      data: err,
      errorOverride: err
    })
    expect(sample.templateId).toBeUndefined()
    expect(sample.errorName).toBe('TypeError')
    expect(sample.stackTopFrame).toBeTruthy()
    expect(sample.stackTopFrame).not.toContain(extId)
    const json = JSON.stringify(sample)
    expect(json).not.toContain('Li Bai')
    expect(json).not.toContain('find my bookmark')
    expect(json).not.toContain('clue was')
    expect((sample as { message?: string }).message).toBeUndefined()
  })
})

describe('error-fingerprint · 环境族条件绑定', () => {
  it('localhost + device_probe_timeout → 环境族模板 P2', () => {
    const hit = matchErrorTemplate({
      level: 'warn',
      scope: 'Auth',
      message: 'revalidate device session：瞬时失败',
      data: { reason: 'device_probe_timeout', url: 'http://localhost:8787/api/device/probe' },
      host: 'localhost',
      errorName: 'Error'
    })
    expect(hit?.templateId).toBe('auth.device_probe_timeout.localhost')
    expect(hit?.severity).toBe('P2')
  })

  it('非 localhost 不命中环境族（不静默，走未知）', () => {
    const hit = matchErrorTemplate({
      level: 'warn',
      scope: 'Auth',
      message: 'revalidate device session：瞬时失败',
      data: { reason: 'device_probe_timeout', url: 'https://api.yiveno.com/api/device/probe' },
      host: 'api.yiveno.com',
      errorName: 'Error'
    })
    expect(hit).toBeNull()
  })

  it('buildSample 环境族写入 severity P2', () => {
    const sample = buildErrorFingerprintSample({
      level: 'warn',
      scope: 'Auth',
      message: 'revalidate device session：瞬时失败，保留登录态',
      data: { reason: 'device_probe_timeout', url: 'http://localhost:8787/x' }
    })
    expect(sample.templateId).toBe('auth.device_probe_timeout.localhost')
    expect(sample.severity).toBe('P2')
    expect(sample.host).toBe('localhost')
  })
})

describe('error-fingerprint · 白名单字段丢弃', () => {
  it('丢弃 clue/title/url/message 等未声明字段', () => {
    const r = whitelistProbeSample({
      probeId: 'error-fingerprint',
      value: 1,
      level: 'error',
      scope: 'Recall',
      errorName: 'TypeError',
      stackTopFrame: 'at x (<ext>)',
      clue: 'MUST_NOT_LEAK',
      title: 'secret title',
      url: 'https://example.com/note',
      message: 'full dynamic message',
      note: 'user note'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBeGreaterThanOrEqual(4)
    const json = JSON.stringify(r.sample)
    expect(json).not.toContain('MUST_NOT_LEAK')
    expect(json).not.toContain('secret title')
    expect(json).not.toContain('example.com')
    expect(json).not.toContain('full dynamic message')
    expect(json).not.toContain('user note')
    expect(r.sample.errorName).toBe('TypeError')
  })
})

describe('error-fingerprint · 聚合与上报载荷', () => {
  it('首报事件无 message；聚合键含 template 或 errorName', () => {
    const sample = buildErrorFingerprintSample({
      level: 'error',
      scope: 'ChromeStorageLocal',
      message: 'should not enter event',
      storageOp: 'storage_set',
      errorOverride: Object.assign(new Error('x'), { name: 'Error' })
    })
    const result = ingestProbeSample(createEmptyAggregatorState(), sample, 1_000, 'test-build')
    expect(result.events.length).toBeGreaterThanOrEqual(1)
    const first = result.events.find(e => e.kind === 'first')
    expect(first).toBeTruthy()
    expect(first!.probeId).toBe('error-fingerprint')
    expect(first!.aggregateKey).toContain('tpl:storage.local_set_failed')
    expect(JSON.stringify(first)).not.toContain('should not enter event')
  })
})

describe('error-fingerprint · 全局捕获三宿主（源码契约）', () => {
  it('SW runtime 静态安装；页/offscreen/content 为 DEV 动态 import', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const runtime = readFileSync(resolve(import.meta.dirname, '../metric-probe/runtime.ts'), 'utf8')
    expect(runtime).toMatch(
      /import\s+\{\s*installErrorFingerprintProbe\s*\}\s+from\s+'@\/infrastructure\/debug\/error-fingerprint\/install-error-fingerprint-probe'/
    )
    expect(runtime).toContain("installErrorFingerprintProbe({ hostScope: 'Background' })")
    // SW 禁止对本模块动态 import
    expect(runtime).not.toMatch(/import\('@\/infrastructure\/debug\/error-fingerprint/)
    expect(runtime).not.toMatch(/import\('@\/dev\/error-fingerprint/)

    const boot = readFileSync(
      resolve(import.meta.dirname, '../../../pages/shared/bootstrap-extension-ui.ts'),
      'utf8'
    )
    expect(boot).toMatch(
      /import\('@\/infrastructure\/debug\/error-fingerprint\/install-error-fingerprint-probe'\)/
    )
    expect(boot).toMatch(/installErrorFingerprintProbe\(\)/)
    expect(boot).not.toContain("hostScope: 'SidePanel'")

    const offscreen = readFileSync(
      resolve(import.meta.dirname, '../../../offscreen/main.ts'),
      'utf8'
    )
    expect(offscreen).toMatch(
      /import\('@\/infrastructure\/debug\/error-fingerprint\/install-error-fingerprint-probe'\)/
    )

    const contentMain = readFileSync(
      resolve(import.meta.dirname, '../../../content/selection-toolbar/main.ts'),
      'utf8'
    )
    const contentProbe = readFileSync(
      resolve(import.meta.dirname, '../../../content/selection-toolbar/content-error-probe.ts'),
      'utf8'
    )
    // content：极薄内联 sendMessage，禁止 import error-fingerprint（包体积门）
    expect(contentMain).not.toMatch(/error-fingerprint\/install/)
    expect(contentMain).not.toMatch(/from\s+['"]@\/infrastructure\/debug\/error-fingerprint/)
    expect(contentMain).not.toMatch(/from\s+['"]@\/infrastructure\/debug\/metric-probe/)
    expect(contentMain).not.toMatch(/from\s+['"]@\/dev\/error-fingerprint/)
    expect(contentMain).not.toMatch(/from\s+['"]@\/dev\/metric-probe/)
    expect(contentProbe).toContain("type: 'DEV_PROBE_SAMPLE'")
    expect(contentProbe).toContain("probeId: 'error-fingerprint'")
    expect(contentProbe).toContain('shouldRegisterContentErrorListeners')
    expect(contentProbe).toContain('shouldSkipHostWorldContentError')
    expect(contentProbe).toContain('.catch(() => {})')
  })

  it('登记 content.global_error 模板（Capture 闭集 cause）', () => {
    const hit = matchErrorTemplate({
      level: 'error',
      scope: 'Capture',
      message: 'content.global_error',
      host: '',
      errorName: 'TypeError',
      reasonKind: 'error',
      data: { errorCode: 'ext_script_error' }
    })
    expect(hit?.templateId).toBe('content.global_error')
    expect(hit?.slots.errorCode).toBe('ext_script_error')
    expect(hit?.slots.reasonKind).toBe('error')
  })
})
