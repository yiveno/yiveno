/**
 * 资源 catalog 契约：未登记资源不得新增远端 fetch 目标；force reason 闭集；
 * 读消息白名单；全部 /api 路径与 catalog∪非数据服务白名单求差。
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

/**
 * 既有非数据服务 Worker 路径（动作 / 鉴权 / 同步 / 账单等）。
 * 新增数据服务被动读路径须进 catalog.workerPath，不得只加本表。
 */
const NON_DATA_SERVICE_API_ALLOWLIST = new Set([
  // account 旁路（mcp 门禁 / 删号 / 旧订阅读兼容）
  '/api/account/subscription',
  '/api/account/mcp',
  '/api/account/delete',
  // AI 动作 / 专用 complete（非 snapshot 被动读）
  '/api/ai/embed',
  '/api/ai/hosted/complete',
  '/api/ai/clue/complete',
  '/api/ai/dreaming/complete',
  '/api/ai/enrichment/complete',
  '/api/ai/enrichment/title',
  '/api/ai/extract/complete',
  '/api/ai/gs-clue-samples/complete',
  '/api/ai/preference/parse',
  '/api/ai/preference/optimize',
  // auth
  '/api/auth/trial-token',
  '/api/auth/device-register',
  '/api/auth/device-revoke-self',
  '/api/auth/device-revoke',
  '/api/auth/device-rename',
  '/api/auth/devices',
  '/api/auth/profile',
  '/api/auth/extension-uninstall-revoke',
  // billing / memory / mcp / research
  '/api/billing/portal-session',
  '/api/media',
  '/api/memory/sync',
  '/api/mcp',
  '/api/research'
])

/** 页面侧允许走的数据读消息（经 SW 协调核；禁止另发明新 GET_* 数据读）。 */
const DATA_SERVICE_READ_MESSAGE_ALLOWLIST = new Set([
  'GET_SUBSCRIPTION_STATUS',
  'GET_AI_HOSTED_QUOTA',
  'GET_AUTH_STATE',
  'GET_PREFERRED_NAME'
])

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

  it('全部 /api 路径字面量 ⊆ catalog.workerPath ∪ 非数据服务白名单', () => {
    const allowed = new Set<string>([
      ...listCatalogWorkerPaths(),
      ...NON_DATA_SERVICE_API_ALLOWLIST
    ])
    // 覆盖 /api/foo、/api/foo/bar、带连字符段
    const pathRe = /\/api\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*/g
    const offenders: string[] = []
    const seen = new Set<string>()
    for (const file of listTsFiles(SRC_ROOT)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(pathRe)) {
        const path = match[0]
        // 注释里的示例 URL 仍计入；未知路径必须进白名单或 catalog
        if (!allowed.has(path) && !seen.has(`${file}:${path}`)) {
          seen.add(`${file}:${path}`)
          offenders.push(`${file}:${path}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('数据服务读消息字面量须在白名单内', () => {
    // 收紧：账号 / 配额 / 订阅相关 GET_* 读面
    const readRe =
      /type:\s*['"](GET_(?:SUBSCRIPTION_STATUS|AI_HOSTED_QUOTA|AUTH_STATE|PREFERRED_NAME|ACCOUNT_[A-Z0-9_]+|HOSTED_[A-Z0-9_]+))['"]/g
    const offenders: string[] = []
    for (const file of listTsFiles(SRC_ROOT)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(readRe)) {
        const type = match[1]
        if (!type || !DATA_SERVICE_READ_MESSAGE_ALLOWLIST.has(type)) {
          offenders.push(`${file}:${type ?? 'undefined'}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('forceReason 字面量须在闭集内（含连字符；变量传参不拦）', () => {
    // 字面量：'user_explicit_retry' / "post-checkout" 形态；变量 forceReason: foo 不匹配本正则
    const reasonRe = /forceReason:\s*['"]([a-z0-9_-]+)['"]/g
    const offenders: string[] = []
    for (const file of listTsFiles(SRC_ROOT)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(reasonRe)) {
        const reason = match[1]
        // 闭集成员用下划线；若出现连字符字面量一律不合格
        if (!isForceFreshReason(reason)) {
          offenders.push(`${file}:${reason}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
