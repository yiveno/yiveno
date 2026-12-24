/**
 * Probe Console 发出的 DEV_PROBE_* 消息类型 ↔ SW dispatch 路由对账。
 * 新增消息类型未注册进 message-handler / debug-dev-handler / registry 即红。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/** 自 infrastructure/debug/metric-probe 上溯到仓库根 / extension/src */
const REPO_ROOT = resolve(import.meta.dirname, '../../../../../')
const EXT_SRC = resolve(import.meta.dirname, '../../..')

/** Probe Console client 发出的 metric-probe 相关 DEV 消息（闭集） */
const PROBE_CONSOLE_METRIC_TYPES = [
  'DEV_PROBE_SET_WRITE_TOKEN',
  'DEV_PROBE_CLEAR_WRITE_TOKEN',
  'DEV_PROBE_HAS_WRITE_TOKEN',
  'DEV_PROBE_TRIGGER_SYNTHETIC',
  'DEV_PROBE_GET_FLUSH_STATUS',
  'DEV_PROBE_GET_ENRICHMENT_BACKFILL_STATUS',
  'DEV_PROBE_RESET_BASELINE'
] as const

function parseRegistryTypes(): string[] {
  const text = readFileSync(
    resolve(REPO_ROOT, 'docs/engineering/background-message-types.registry'),
    'utf8'
  )
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
}

function extractCaseTypes(source: string): Set<string> {
  const out = new Set<string>()
  const re = /case\s+'([A-Z0-9_]+)'/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) != null) {
    out.add(m[1]!)
  }
  return out
}

function extractMessageMapTypes(source: string): Set<string> {
  const out = new Set<string>()
  const re = /^\s*([A-Z][A-Z0-9_]*)\s*:\s*entry\(/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) != null) {
    out.add(m[1]!)
  }
  return out
}

describe('DEV_PROBE dispatch 路由契约', () => {
  const registry = parseRegistryTypes()
  const messageMap = readFileSync(resolve(EXT_SRC, 'background/message-map.ts'), 'utf8')
  const debugHandler = readFileSync(
    resolve(EXT_SRC, 'infrastructure/debug/probe/debug-dev-handler.ts'),
    'utf8'
  )
  const probeClient = readFileSync(
    resolve(REPO_ROOT, 'packages/yiveno-probe/src/console/probe-console-client.ts'),
    'utf8'
  )
  const mapTypes = extractMessageMapTypes(messageMap)
  const dhCases = extractCaseTypes(debugHandler)

  it('Probe Console metric 消息均在 registry', () => {
    for (const type of PROBE_CONSOLE_METRIC_TYPES) {
      expect(registry, `${type} 未进 registry`).toContain(type)
    }
  })

  it('Probe Console metric 消息均在 message-map', () => {
    for (const type of PROBE_CONSOLE_METRIC_TYPES) {
      expect(mapTypes.has(type), `${type} 未进 message-map`).toBe(true)
    }
  })

  it('Probe Console metric 消息均在 debug-dev-handler switch', () => {
    for (const type of PROBE_CONSOLE_METRIC_TYPES) {
      expect(dhCases.has(type), `${type} 未进 debug-dev-handler`).toBe(true)
    }
  })

  it('probe-console-client 字面量 type 均在 PROBE_CONSOLE_METRIC_TYPES 或其它已注册 DEV_PROBE_*', () => {
    const sent = new Set<string>()
    const re = /type:\s*'(DEV_PROBE_[A-Z0-9_]+)'/g
    let m: RegExpExecArray | null
    while ((m = re.exec(probeClient)) != null) {
      sent.add(m[1]!)
    }
    expect(sent.size).toBeGreaterThan(0)
    for (const type of sent) {
      expect(registry, `client 发出 ${type} 未进 registry`).toContain(type)
      expect(mapTypes.has(type), `client 发出 ${type} 未进 message-map`).toBe(true)
      expect(dhCases.has(type), `client 发出 ${type} 未进 debug-dev-handler`).toBe(true)
    }
  })

  it('ingest.ts 禁止动态 import（SW 会抛 → MESSAGE_HANDLER_FAILED）', () => {
    const ingest = readFileSync(resolve(import.meta.dirname, 'ingest.ts'), 'utf8')
    expect(ingest).not.toMatch(/await\s+import\s*\(/)
    expect(ingest).toMatch(/flushProbeReportQueue/)
    expect(ingest).toMatch(/from\s+'@\/infrastructure\/debug\/metric-probe\/reporter'/)
  })
})
