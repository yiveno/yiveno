/**
 * Batch E：划词 content 源码契约——首帧不静态拖 Zod / resolve-capture-echo。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const implSources = readdirSync(dir)
  .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map(f => readFileSync(join(dir, f), 'utf8'))
const mainSource = implSources.join('\n')
const contentMessages = readFileSync(join(dir, '../../core/messaging/content-messages.ts'), 'utf8')

describe('content-selection-toolbar Batch E 瘦身契约', () => {
  it('实现域不静态引 Zod / user-settings / resolve-capture-echo / t.ts', () => {
    expect(mainSource).not.toMatch(/from ['"]zod['"]/)
    expect(mainSource).not.toContain('@/core/settings/user-settings')
    expect(mainSource).not.toContain('@/core/recall/resolve-capture-echo')
    expect(mainSource).not.toContain('@/core/recall/capture-echo-presentation')
    expect(mainSource).not.toContain('@/infrastructure/i18n/t')
    expect(mainSource).not.toContain('@/infrastructure/analytics/capture-echo-telemetry')
    expect(mainSource).toContain('resolveCaptureEchoViaBackground')
    expect(mainSource).toContain('content-script-i18n')
  })

  it('content-messages 解析器无 Zod', () => {
    expect(contentMessages).not.toMatch(/from ['"]zod['"]/)
    expect(contentMessages).toContain('parseContentSelectionCommandMessage')
  })
})
