/**
 * 资源 catalog 契约：未登记资源不得新增远端 fetch 目标；force reason 闭集。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  DATA_RESOURCE_CATALOG,
  DATA_RESOURCE_STORAGE_KEYS,
  listCatalogWorkerPaths
} from '@/core/data-service/resource-catalog'
import { FORCE_FRESH_REASONS, isForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { clearCacheEnvelope } from '@/infrastructure/data-service/cache-envelope-storage'
import { readPageSnapshotEnvelope } from '@/infrastructure/data-service/page-snapshot-reader'
import type { AccountContextIdentity } from '@/core/data-service/account-context'

const SRC_ROOT = join(import.meta.dirname, '../..')

function listTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist' || name === 'dev') continue
      listTsFiles(full, out)
    } else if (
      /\.(ts|vue)$/.test(name) &&
      !name.includes('.test.') &&
      !name.includes('.contract.')
    ) {
      out.push(full)
    }
  }
  return out
}

describe('data-resource-catalog 契约', () => {
  it('本批登记 account.context / subscription / preferred_name / ai.hosted_quota', () => {
    const keys = DATA_RESOURCE_CATALOG.map(e => e.resourceKey).sort()
    expect(keys).toEqual(
      [
        'account.context',
        'account.preferred_name',
        'account.subscription',
        'ai.hosted_quota'
      ].sort()
    )
    expect(DATA_RESOURCE_STORAGE_KEYS).toEqual(
      expect.arrayContaining([
        'yiveno.data.account.context',
        'yiveno.data.account.subscription',
        'yiveno.data.account.preferred_name',
        'yiveno.data.ai.hosted_quota'
      ])
    )
    const identity: AccountContextIdentity = { valid: true }
    expect(identity.valid).toBe(true)
    expect(typeof clearCacheEnvelope).toBe('function')
    expect(typeof readPageSnapshotEnvelope).toBe('function')
    const quota = DATA_RESOURCE_CATALOG.find(e => e.resourceKey === 'ai.hosted_quota')
    expect(quota?.freshTtlMs).toBe(3 * 60 * 1000)
    expect(quota?.maxStaleMs).toBe(30 * 60 * 1000)
    expect(quota?.requestBudget).toEqual({
      hotSnapshotRefresh: 0,
      staleRefreshMax: 1,
      hiddenOrTabSwitchFresh: 0
    })
  })

  it('带 Worker 路径的登记项含 account.context 与 ai.hosted_quota', () => {
    expect([...listCatalogWorkerPaths()].sort()).toEqual(
      ['/api/account/context', '/api/ai/hosted/quota'].sort()
    )
  })

  it('force reason 闭集成员均可解析', () => {
    for (const reason of FORCE_FRESH_REASONS) {
      expect(isForceFreshReason(reason)).toBe(true)
    }
    expect(isForceFreshReason('not_a_reason')).toBe(false)
  })

  it('生产源码不得新增 catalog 外的 /api/account/* 数据读路径（除既有 subscription/mcp/delete）', () => {
    const allowed = new Set([
      '/api/account/context',
      '/api/account/subscription',
      '/api/account/mcp',
      '/api/account/delete'
    ])
    const pathRe = /\/api\/account\/[a-z0-9_-]+/g
    const offenders: string[] = []
    for (const file of listTsFiles(SRC_ROOT)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(pathRe)) {
        const path = match[0]
        if (!allowed.has(path)) {
          offenders.push(`${file}:${path}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('forceReason 字面量须在闭集内（源码扫描）', () => {
    const reasonRe = /forceReason:\s*['"]([a-z0-9_]+)['"]/g
    const offenders: string[] = []
    for (const file of listTsFiles(SRC_ROOT)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(reasonRe)) {
        const reason = match[1]
        if (!isForceFreshReason(reason)) {
          offenders.push(`${file}:${reason}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
