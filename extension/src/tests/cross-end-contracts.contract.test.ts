/**
 * 跨端契约：两侧引用同一常量集；生产源码无路由 / 桥消息裸字符串副本。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  BRIDGE_MESSAGE_TYPE_VALUES,
  HOSTED_QUOTA_TIERS,
  STORAGE_KEY_INVENTORY,
  SUBSCRIPTION_TIERS,
  WORKER_ERROR_CODE_VALUES,
  WORKER_ROUTE_PATHS,
  WORKER_ROUTES,
  YIVENO_AUTH_DEVICE_HANDOFF,
  YIVENO_EXTENSION_AUTH_STATUS_PROBE
} from '@yiveno/types'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(HERE, '../../..')

const SCAN_ROOTS = [
  join(REPO_ROOT, 'extension/src'),
  join(REPO_ROOT, 'worker/src'),
  join(REPO_ROOT, 'website/src')
]

/** 允许保留裸路径的动态前缀拼接（helper + ${path}） */
const ALLOWED_BARE_PATH_PREFIXES = new Set([
  '/api/memory/sync',
  '/api/media',
  '/api/research',
  '/api/health'
])

function collectTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue
      out.push(...collectTsFiles(full))
      continue
    }
    if (!name.endsWith('.ts') && !name.endsWith('.vue')) continue
    if (name.includes('.test.') || name.includes('.spec.') || name.includes('.contract.')) continue
    out.push(full)
  }
  return out
}

describe('packages/types 跨端契约单点', () => {
  it('WORKER_ROUTES 闭集非空且含关键路径', () => {
    expect(WORKER_ROUTE_PATHS.length).toBeGreaterThan(20)
    expect(WORKER_ROUTES.AI_HOSTED_COMPLETE).toBe('/api/ai/hosted/complete')
    expect(WORKER_ROUTES.ACCOUNT_CONTEXT).toBe('/api/account/context')
  })

  it('桥消息名与历史字面一致', () => {
    expect(YIVENO_AUTH_DEVICE_HANDOFF).toBe('YIVENO_AUTH_DEVICE_HANDOFF')
    expect(YIVENO_EXTENSION_AUTH_STATUS_PROBE).toBe('YIVENO_EXTENSION_AUTH_STATUS_PROBE')
    expect(BRIDGE_MESSAGE_TYPE_VALUES).toContain(YIVENO_AUTH_DEVICE_HANDOFF)
  })

  it('tier 枚举闭集', () => {
    expect([...SUBSCRIPTION_TIERS]).toEqual(['free', 'pro', 'premium'])
    expect([...HOSTED_QUOTA_TIERS]).toEqual(['free', 'pro', 'anonymous', 'trial'])
  })

  it('错误码闭集含鉴权关键码', () => {
    expect(WORKER_ERROR_CODE_VALUES).toContain('anonymous_not_allowed')
    expect(WORKER_ERROR_CODE_VALUES).toContain('invalid_token')
    expect(WORKER_ERROR_CODE_VALUES).toContain('quota_exceeded')
  })

  it('storage key 清单本批只建表（含 clearOnSignOut 标记）', () => {
    expect(STORAGE_KEY_INVENTORY.length).toBeGreaterThan(10)
    expect(STORAGE_KEY_INVENTORY.some(e => e.clearOnSignOut)).toBe(true)
    expect(STORAGE_KEY_INVENTORY.some(e => e.prefix)).toBe(true)
  })

  it('生产源码无完整 Worker 路由裸字符串副本（动态前缀除外）', () => {
    const bare: string[] = []
    const re = /['"`](\/api\/[a-zA-Z0-9/_-]+)['"`]/g
    for (const root of SCAN_ROOTS) {
      for (const file of collectTsFiles(root)) {
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(re)) {
          const path = (match[1] ?? '').replace(/\/$/, '')
          if (!path) continue
          if (ALLOWED_BARE_PATH_PREFIXES.has(path)) continue
          if (WORKER_ROUTE_PATHS.includes(path as (typeof WORKER_ROUTE_PATHS)[number])) {
            bare.push(`${relative(REPO_ROOT, file)}:${path}`)
          }
        }
      }
    }
    expect(bare, `仍有裸路由字符串:\n${bare.join('\n')}`).toEqual([])
  })

  it('生产源码无 YIVENO_ 桥消息裸字符串副本', () => {
    const bare: string[] = []
    const re = /['"`](YIVENO_(?:AUTH_DEVICE_HANDOFF|EXTENSION_AUTH_STATUS_PROBE))['"`]/g
    for (const root of SCAN_ROOTS) {
      for (const file of collectTsFiles(root)) {
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(re)) {
          bare.push(`${relative(REPO_ROOT, file)}:${match[1]}`)
        }
      }
    }
    expect(bare, `仍有桥消息裸字符串:\n${bare.join('\n')}`).toEqual([])
  })
})
