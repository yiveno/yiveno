/**
 * MessageMap 双向漂移契约：
 * 注册表型集 = BackgroundMessage 型集 = callBackground 可调用集；
 * 有 payload 的型均挂 Zod（非 noPayloadSchema）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  MESSAGE_MAP,
  MESSAGE_MAP_TYPES,
  messageMapPayloadSchemaTypes,
  noPayloadSchema
} from '@/background/message-map'

const ROOT = join(import.meta.dirname, '../../..')

function loadRegistryTypes(): string[] {
  return readFileSync(join(ROOT, 'docs/engineering/background-message-types.registry'), 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .sort()
}

function extractBackgroundMessageTypesFromSchemaFiles(): string[] {
  const files = [
    'extension/src/core/messaging/background-messages.ts',
    'extension/src/core/messaging/memory-messages.ts',
    'extension/src/core/messaging/recall-messages.ts',
    'extension/src/core/messaging/import-messages.ts',
    'extension/src/core/messaging/settings-messages.ts',
    'extension/src/core/messaging/dual-thread-messages.ts',
    'extension/src/core/messaging/daily-review-messages.ts',
    'extension/src/core/messaging/commands-messages.ts',
    'extension/src/core/messaging/account-sync-messages.ts',
    'extension/src/core/messaging/mcp-messages.ts',
    'extension/src/core/messaging/debug-messages.ts',
    'extension/src/core/messaging/preference-messages.ts'
  ]
  const types = new Set<string>()
  const re = /type:\s*'([A-Z][A-Z0-9_]+)'/g
  for (const rel of files) {
    const source = readFileSync(join(ROOT, rel), 'utf8')
    for (const match of source.matchAll(re)) {
      const typeName = match[1]
      if (typeName !== undefined) types.add(typeName)
    }
  }
  return [...types].sort()
}

function extractCallBackgroundCallableTypes(): string[] {
  const source = readFileSync(
    join(ROOT, 'extension/src/infrastructure/messaging/background-client.ts'),
    'utf8'
  )
  // MessageType = BackgroundMessageType；可调用集 = BackgroundMessage['type']
  // 用 schema 字面量作权威；另断言 client 导出 callBackground + MessageType
  expect(source).toMatch(/export async function callBackground/)
  expect(source).toMatch(/export type MessageType = BackgroundMessageType/)
  return extractBackgroundMessageTypesFromSchemaFiles()
}

function diff(a: string[], b: string[]): { onlyA: string[]; onlyB: string[] } {
  const sa = new Set(a)
  const sb = new Set(b)
  return {
    onlyA: a.filter(x => !sb.has(x)),
    onlyB: b.filter(x => !sa.has(x))
  }
}

describe('message-map contract', () => {
  it('注册表型集 = background-messages 型集 = client 可调用集（差集为空）', () => {
    const mapTypes = [...MESSAGE_MAP_TYPES].sort()
    const registry = loadRegistryTypes()
    const schemaTypes = extractBackgroundMessageTypesFromSchemaFiles()
    const clientTypes = extractCallBackgroundCallableTypes()

    expect(mapTypes).toEqual(registry)
    expect(mapTypes).toEqual(schemaTypes)
    expect(mapTypes).toEqual(clientTypes)

    const d1 = diff(mapTypes, registry)
    const d2 = diff(mapTypes, schemaTypes)
    const d3 = diff(mapTypes, clientTypes)
    expect(d1.onlyA).toEqual([])
    expect(d1.onlyB).toEqual([])
    expect(d2.onlyA).toEqual([])
    expect(d2.onlyB).toEqual([])
    expect(d3.onlyA).toEqual([])
    expect(d3.onlyB).toEqual([])
  })

  it('有 payload 的型均挂 Zod（非 noPayloadSchema）；覆盖数 > 3', () => {
    const withPayload = messageMapPayloadSchemaTypes()
    expect(withPayload.length).toBeGreaterThan(3)
    for (const type of withPayload) {
      const entry = MESSAGE_MAP[type]
      expect(entry, type).toBeDefined()
      expect(entry?.requestSchema).not.toBe(noPayloadSchema)
    }
    // 无 payload 行确为 noPayloadSchema
    for (const type of MESSAGE_MAP_TYPES) {
      if (withPayload.includes(type)) continue
      expect(MESSAGE_MAP[type]?.requestSchema).toBe(noPayloadSchema)
    }
  })

  it('红探针：故意删一型注册 → 型集差集非空（验后还原）', () => {
    const victim = 'PING'
    const before = new Set(MESSAGE_MAP_TYPES)
    expect(before.has(victim)).toBe(true)

    const removed = { ...MESSAGE_MAP }
     
    delete removed[victim]
    const afterTypes = Object.keys(removed).sort()
    const onlyInSchema = extractBackgroundMessageTypesFromSchemaFiles().filter(
      t => !afterTypes.includes(t)
    )
    expect(onlyInSchema).toContain(victim)

    // 还原断言：原表仍完整
    expect(MESSAGE_MAP_TYPES).toContain(victim)
    expect(MESSAGE_MAP[victim]).toBeDefined()
  })
})
