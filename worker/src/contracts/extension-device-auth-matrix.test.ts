/**
 * 扩展 device token 鉴权矩阵契约：
 * 1) 声明表 ↔ 路由注册段中间件绑定
 * 2) 扩展调用点完整性：完整 `/api` 字面精确匹配；helper 实参↔resolvedPaths；
 *    `/api/…${` 动态前缀须登记
 * 3) 遍历声明表运行时：正式 token 无 invalid_token；匿名按策略 403/不 403
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createApp } from '../app'
import {
  EXTENSION_DEVICE_AUTH_MATRIX,
  EXTENSION_WORKER_API_DYNAMIC_TEMPLATES,
  EXTENSION_WORKER_API_EXEMPTIONS,
  type ExtensionDeviceAuthEndpoint
} from './extension-device-auth-matrix'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import { createTrialToken, putTrialTokenRecord } from '../services/auth/trial-token-kv'
import type { Env } from '../types/env'

const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = join(SRC_ROOT, '../..')
const EXTENSION_SRC = join(REPO_ROOT, 'extension/src')

const originalFetch = globalThis.fetch

function createKvMock() {
  const store = new Map<string, string>()
  return {
    async get(key: string): Promise<string | null> {
      return store.get(key) ?? null
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value)
    },
    async delete(key: string): Promise<void> {
      store.delete(key)
    },
    async list() {
      return { keys: [...store.keys()].map(name => ({ name })) }
    }
  }
}

function createBaseEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    AI_USAGE_KV: createKvMock(),
    ...overrides
  } as unknown as Env
}

/**
 * 禁止真实外网。
 * 一律 503 会使 supabase-js PostgREST 客户端挂起；须返回可解析的空结果。
 */
function installOfflineFetchStub(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (
      init?.method ??
      (typeof input === 'object' && 'method' in input ? input.method : 'GET') ??
      'GET'
    ).toUpperCase()

    // PostgREST：空表 / HEAD count，立刻结束
    if (url.includes('/rest/v1/')) {
      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'content-range': '*/0'
          }
        })
      }
      if (method === 'DELETE' || method === 'PATCH' || method === 'POST' || method === 'PUT') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json', 'content-range': '*/0' }
        })
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-range': '*/0' }
      })
    }

    if (url.includes('/auth/v1/')) {
      return new Response(JSON.stringify({ error: 'stubbed_auth' }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    }

    // 其它（Dodo / LLM / 未知）立刻失败，勿挂起
    return new Response(JSON.stringify({ error: 'stubbed_offline' }), {
      status: 502,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

function routeSource(endpoint: ExtensionDeviceAuthEndpoint): string {
  return readFileSync(join(SRC_ROOT, endpoint.routeFile), 'utf8')
}

/** 在源码中定位 method + path 的注册行（或含 path 的 use 段）。 */
function findRouteRegistrationLine(source: string, endpoint: ExtensionDeviceAuthEndpoint): string {
  const rel = endpoint.routePathLiteral
  const methodLower = endpoint.method.toLowerCase()
  const lines = source.split('\n')

  if (endpoint.middlewareMount === 'router_use_all') {
    const useLine = lines.find(
      line =>
        line.includes(`${endpoint.routerVar}.use(`) &&
        (line.includes(`'*'`) || line.includes(`"*"`))
    )
    expect(useLine, `${endpoint.path} 缺少 ${endpoint.routerVar}.use('*', …)`).toBeTruthy()
    return useLine ?? ''
  }

  if (endpoint.middlewareMount === 'none') {
    const pathLine = lines.find(line => {
      if (!(line.includes(`'${rel}'`) || line.includes(`"${rel}"`))) return false
      return (
        line.includes(`.${methodLower}(`) || line.includes(`${endpoint.routerVar}.${methodLower}(`)
      )
    })
    expect(pathLine, `${endpoint.method} ${rel} 注册行缺失`).toBeTruthy()
    return pathLine ?? ''
  }

  // per_route：同行须含 method、path、middleware
  const pathLine = lines.find(line => {
    if (!(line.includes(`'${rel}'`) || line.includes(`"${rel}"`))) return false
    return line.includes(`.${methodLower}(`)
  })
  expect(pathLine, `${endpoint.method} ${rel} 注册行缺失`).toBeTruthy()
  return pathLine ?? ''
}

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
    if (name.includes('.test.') || name.endsWith('.d.ts')) continue
    out.push(full)
  }
  return out
}

/** 从扩展生产源码提取完整 `/api/...` 字面量（去尾 `/`；不含模板拼接）。 */
function scanExtensionApiPathLiterals(): Set<string> {
  const paths = new Set<string>()
  const re = /['"`](\/api\/[a-zA-Z0-9/_-]+)['"`]/g
  for (const file of collectTsFiles(EXTENSION_SRC)) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(re)) {
      const p = match[1]
      if (p) paths.add(p.replace(/\/$/, ''))
    }
  }
  return paths
}

/**
 * 扫描扩展生产源码中「/api/… 后立即 ${」的动态模板前缀
 *（含 `${base}/api/foo${path}` 中的 `/api/foo`）。
 */
function scanExtensionDynamicApiPrefixes(): Set<string> {
  const prefixes = new Set<string>()
  const re = /\/api\/[a-zA-Z0-9/_-]*(?=\$\{)/g
  for (const file of collectTsFiles(EXTENSION_SRC)) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(re)) {
      const p = match[0]
      if (p) prefixes.add(p.replace(/\/$/, '') || p)
    }
  }
  return prefixes
}

/**
 * 从 client 源码提取 helper 调用第一实参字符串字面（集合去重）。
 * 支持 `helper('…')` / `helper<T>('…')` / 换行后首参。
 */
function extractHelperPathArgLiterals(source: string, helperName: string): Set<string> {
  const paths = new Set<string>()
  const escaped = helperName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped}(?:<[^>]*>)?\\s*\\(\\s*(['"\`])(\\/[^'"\`]*)\\1`, 'g')
  for (const match of source.matchAll(re)) {
    const arg = match[2]
    if (arg) paths.add(arg)
  }
  return paths
}

/** 相对 path 字面 + pathPrefix → 完整 Worker path。 */
function normalizeHelperPath(pathPrefix: string, pathArg: string): string {
  if (pathArg.startsWith(pathPrefix)) return pathArg
  if (pathArg.startsWith('/')) return `${pathPrefix}${pathArg}`
  return `${pathPrefix}/${pathArg}`
}

/**
 * 精确覆盖集合：声明表 path / extensionPathLiterals / resolvedPaths /
 * 动态 pathPrefix 本身 / 豁免 path 与字面。不得用前缀覆盖子路径。
 */
function coveredPathSet(): Set<string> {
  const set = new Set<string>()
  for (const ep of EXTENSION_DEVICE_AUTH_MATRIX) {
    set.add(ep.path)
    for (const lit of ep.extensionPathLiterals ?? []) set.add(lit)
  }
  for (const dyn of EXTENSION_WORKER_API_DYNAMIC_TEMPLATES) {
    for (const p of dyn.resolvedPaths) set.add(p)
    set.add(dyn.pathPrefix)
  }
  for (const ex of EXTENSION_WORKER_API_EXEMPTIONS) {
    set.add(ex.path)
    for (const lit of ex.extensionPathLiterals ?? []) set.add(lit)
  }
  return set
}

function isPathCovered(scanned: string, covered: Set<string>): boolean {
  return covered.has(scanned)
}

async function parseError(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.clone().json()) as { error?: unknown }
    return typeof body.error === 'string' ? body.error : undefined
  } catch {
    return undefined
  }
}

/** 单请求上限，避免业务层偶发挂起拖死整表遍历。 */
async function requestWithCap(
  app: ReturnType<typeof createApp>,
  path: string,
  init: RequestInit,
  env: Env,
  label: string,
  ms = 4000
): Promise<Response> {
  return await Promise.race([
    app.request(path, init, env),
    new Promise<Response>((_, reject) => {
      setTimeout(() => reject(new Error(`request_timeout:${label}`)), ms)
    })
  ])
}

function defaultBody(endpoint: ExtensionDeviceAuthEndpoint): string | undefined {
  if (endpoint.method === 'GET' || endpoint.method === 'DELETE') return undefined
  if (endpoint.path === '/api/account/mcp') return JSON.stringify({ enabled: true })
  if (endpoint.path.startsWith('/api/memory/sync/')) return JSON.stringify({ items: [] })
  if (endpoint.path.startsWith('/api/ai/')) {
    return JSON.stringify({
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' }
      ]
    })
  }
  if (endpoint.path.startsWith('/api/research/')) return JSON.stringify({})
  if (endpoint.path.startsWith('/api/auth/')) return JSON.stringify({})
  return '{}'
}

describe('声明表 ↔ 路由注册段中间件（逐端点绑定）', () => {
  test('每条：path 字面存在；中间件挂在本端点注册段或 router.use("*")', () => {
    for (const endpoint of EXTENSION_DEVICE_AUTH_MATRIX) {
      const source = routeSource(endpoint)
      const line = findRouteRegistrationLine(source, endpoint)

      if (endpoint.middlewareLiteral === 'none') {
        expect(line).not.toContain('deviceAuth')
        expect(line).not.toContain('supabaseAuth')
        continue
      }

      if (endpoint.middlewareMount === 'router_use_all') {
        expect(line).toContain(endpoint.middlewareLiteral)
        expect(line).not.toContain('supabaseAuth()')
      } else {
        expect(line).toContain(endpoint.middlewareLiteral)
      }

      if (endpoint.anonymous === 'forbid_403') {
        const rejectSource = endpoint.anonymousRejectFile
          ? readFileSync(join(SRC_ROOT, endpoint.anonymousRejectFile), 'utf8')
          : source
        // C2：匿名拒绝集中在 deviceAuth；路由/handler 可另挂 rejectIfAnonymous
        const deviceAuthSource = readFileSync(join(SRC_ROOT, 'middleware/device-auth.ts'), 'utf8')
        const hasReject =
          rejectSource.includes('rejectIfAnonymous') ||
          rejectSource.includes('anonymous_not_allowed') ||
          deviceAuthSource.includes('anonymous_not_allowed')
        expect(hasReject).toBe(true)
      }
    }
  })
})

describe('扩展调用点完整性守卫', () => {
  test('声明表每条可由动态模板或 extensionPathLiterals 覆盖', () => {
    const dynResolved = new Set(
      EXTENSION_WORKER_API_DYNAMIC_TEMPLATES.flatMap(t => [...t.resolvedPaths])
    )
    for (const ep of EXTENSION_DEVICE_AUTH_MATRIX) {
      const viaDyn = dynResolved.has(ep.path)
      const viaLit = (ep.extensionPathLiterals?.length ?? 0) > 0
      expect(viaDyn || viaLit, `${ep.path} 既无动态模板也无 extensionPathLiterals`).toBe(true)
    }
  })

  test('动态模板 resolvedPaths 必须落入声明表（防漏登记）', () => {
    const matrixPaths = new Set(EXTENSION_DEVICE_AUTH_MATRIX.map(ep => ep.path))
    const missing: string[] = []
    for (const dyn of EXTENSION_WORKER_API_DYNAMIC_TEMPLATES) {
      for (const p of dyn.resolvedPaths) {
        if (!matrixPaths.has(p)) missing.push(p)
      }
    }
    expect(missing, `动态模板路径未入声明表: ${missing.join(', ')}`).toEqual([])
  })

  test('扩展生产源码 /api 完整字面量均精确映射到声明表或豁免', () => {
    const scanned = scanExtensionApiPathLiterals()
    const covered = coveredPathSet()
    const uncovered: string[] = []
    for (const p of scanned) {
      if (!isPathCovered(p, covered)) uncovered.push(p)
    }
    expect(uncovered, `未登记扩展 Worker 路径: ${uncovered.join(', ')}`).toEqual([])
  })

  test('动态模板：helper 第一实参提取集合与 resolvedPaths 精确相等', () => {
    for (const dyn of EXTENSION_WORKER_API_DYNAMIC_TEMPLATES) {
      const abs = join(REPO_ROOT, dyn.clientFile)
      const text = readFileSync(abs, 'utf8')
      expect(relative(REPO_ROOT, abs).replace(/\\/g, '/')).toBe(dyn.clientFile)
      expect(text).toContain(dyn.pathPrefix)
      expect(text).toContain(dyn.helperName)

      const args = extractHelperPathArgLiterals(text, dyn.helperName)
      const extracted = [...args].map(arg => normalizeHelperPath(dyn.pathPrefix, arg)).sort()
      const expected = [...dyn.resolvedPaths].sort()
      expect(
        extracted,
        `${dyn.helperName} 提取≠resolvedPaths\n提取: ${extracted.join(', ')}\n登记: ${expected.join(', ')}`
      ).toEqual(expected)
    }
  })

  test('扩展源码 /api/…${ 动态前缀须精确对应已登记 pathPrefix 或豁免', () => {
    const scanned = scanExtensionDynamicApiPrefixes()
    const registeredPrefixes = new Set(
      EXTENSION_WORKER_API_DYNAMIC_TEMPLATES.map(t => t.pathPrefix)
    )
    const exemptionPaths = new Set(EXTENSION_WORKER_API_EXEMPTIONS.map(e => e.path))
    const uncovered: string[] = []
    for (const prefix of scanned) {
      if (registeredPrefixes.has(prefix) || exemptionPaths.has(prefix)) continue
      uncovered.push(prefix)
    }
    expect(uncovered, `未登记动态 API 前缀（须补动态模板或豁免）: ${uncovered.join(', ')}`).toEqual(
      []
    )
  })

  test('delete-all 必须在声明表（防漏登记回归）', () => {
    expect(EXTENSION_DEVICE_AUTH_MATRIX.some(ep => ep.path === '/api/memory/sync/delete-all')).toBe(
      true
    )
  })
})

describe('运行时遍历声明表：正式 / 匿名 device token', () => {
  beforeEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
    installOfflineFetchStub()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  test(
    '逐端点：正式 token 不得 invalid_token；匿名按策略',
    async () => {
      const formalUser = '11111111-1111-4111-8111-111111111111'
      const anonUser = '22222222-2222-4222-8222-222222222222'
      const kv = createKvMock()
      const env = createBaseEnv({ AI_USAGE_KV: kv })

      const app = createApp()

      for (const endpoint of EXTENSION_DEVICE_AUTH_MATRIX) {
        // 固定 installId 幂等换票；revoke-self 用一次性槽，避免撤掉主票后占满设备上限
        const isRevokeSelf = endpoint.path === '/api/auth/device-revoke-self'
        const formal = await issueDeviceToken(env, {
          userId: formalUser,
          installId: isRevokeSelf ? 'matrix-formal-revoke-once' : 'matrix-formal-install'
        })
        const anon = await issueDeviceToken(env, {
          userId: anonUser,
          installId: isRevokeSelf ? 'matrix-anon-revoke-once' : 'matrix-anon-install'
        })
        expect(formal.ok, `${endpoint.path} 签发正式 token`).toBe(true)
        expect(anon.ok, `${endpoint.path} 签发匿名 token`).toBe(true)
        if (!formal.ok || !anon.ok) continue
        // 矩阵「匿名」= 遗留 isAnonymousAtIssue（新签发不再写该字段）
        {
          const { getDeviceTokenRecord, putDeviceTokenRecord } =
            await import('../services/auth/device-token-kv')
          const rec = await getDeviceTokenRecord(env, anon.deviceToken)
          expect(rec, `${endpoint.path} anon record`).toBeTruthy()
          if (rec) {
            const put = await putDeviceTokenRecord(env, anon.deviceToken, {
              ...rec,
              isAnonymousAtIssue: true
            })
            expect(put.ok, `${endpoint.path} plant anon flag`).toBe(true)
          }
        }
        clearDeviceAuthCache()

        if (endpoint.middlewareLiteral === 'none' || endpoint.anonymous === 'n/a') {
          // 公开降级：不强制 device Bearer 运行时矩阵
          const openBody = defaultBody(endpoint)
          const openInit: RequestInit = {
            method: endpoint.method,
            headers: { 'content-type': 'application/json' }
          }
          if (openBody !== undefined) openInit.body = openBody
          const openRes = await requestWithCap(
            app,
            endpoint.path,
            openInit,
            env,
            `${endpoint.method} ${endpoint.path} open`
          )
          const openErr = await parseError(openRes)
          expect(openErr, `${endpoint.path} 公开路径不应 invalid_token`).not.toBe('invalid_token')
          continue
        }

        const reqBody = defaultBody(endpoint)
        const formalInit: RequestInit = {
          method: endpoint.method,
          headers: {
            authorization: `Bearer ${formal.deviceToken}`,
            'content-type': 'application/json'
          }
        }
        if (reqBody !== undefined) formalInit.body = reqBody
        const formalRes = await requestWithCap(
          app,
          endpoint.path,
          formalInit,
          env,
          `${endpoint.method} ${endpoint.path} formal`
        )
        const formalErr = await parseError(formalRes)
        expect(formalErr, `${endpoint.method} ${endpoint.path} 正式 token`).not.toBe(
          'invalid_token'
        )
        // 中间件错配时常 401 invalid_token；此处禁止该形态
        if (formalRes.status === 401) {
          expect(formalErr).not.toBe('invalid_token')
        }

        const anonInit: RequestInit = {
          method: endpoint.method,
          headers: {
            authorization: `Bearer ${anon.deviceToken}`,
            'content-type': 'application/json'
          }
        }
        if (reqBody !== undefined) anonInit.body = reqBody
        const anonRes = await requestWithCap(
          app,
          endpoint.path,
          anonInit,
          env,
          `${endpoint.method} ${endpoint.path} anon`
        )
        const anonErr = await parseError(anonRes)

        if (endpoint.anonymous === 'forbid_403') {
          expect(anonRes.status, `${endpoint.path} 匿名应 403`).toBe(403)
          expect(anonErr).toBe('anonymous_not_allowed')
        } else if (endpoint.anonymous === 'allow') {
          expect(anonErr, `${endpoint.path} 匿名 allow 不得 anonymous_not_allowed`).not.toBe(
            'anonymous_not_allowed'
          )
        }
      }
    },
    { timeout: 60_000 }
  )
})

describe('批 D 契约 d：试用令牌矩阵（device 拒 ytt_；放行面仅 AI 三端点）', () => {
  beforeEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
    installOfflineFetchStub()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  test('声明表：trial allow 闭集 = hosted/complete · hosted/quota · embed', () => {
    const allow = EXTENSION_DEVICE_AUTH_MATRIX.filter(
      ep => (ep.trialToken ?? 'forbid_403') === 'allow'
    )
      .map(ep => ep.path)
      .sort()
    expect(allow).toEqual(
      ['/api/ai/embed', '/api/ai/hosted/complete', '/api/ai/hosted/quota'].sort()
    )
    for (const ep of allow.map(p => EXTENSION_DEVICE_AUTH_MATRIX.find(e => e.path === p)!)) {
      expect(ep.middlewareLiteral).toBe('deviceAuthOrTrialAuth')
      expect(ep.allowedTokens).toContain('trial')
    }
  })

  test(
    '逐端点：ytt_ → allow 不得 trial_token_not_allowed；其余 device 门 403',
    async () => {
      const kv = createKvMock()
      const env = createBaseEnv({ AI_USAGE_KV: kv })
      const trialToken = createTrialToken()
      const put = await putTrialTokenRecord(env, trialToken, {
        installId: 'matrix-trial-install',
        createdAt: new Date().toISOString(),
        hostedUsed: 0,
        embedUsed: 0
      })
      expect(put.ok).toBe(true)

      const app = createApp()

      for (const endpoint of EXTENSION_DEVICE_AUTH_MATRIX) {
        if (endpoint.middlewareLiteral === 'none') continue

        const policy = endpoint.trialToken ?? 'forbid_403'
        const reqBody = defaultBody(endpoint)
        const init: RequestInit = {
          method: endpoint.method,
          headers: {
            authorization: `Bearer ${trialToken}`,
            'content-type': 'application/json'
          }
        }
        if (reqBody !== undefined) init.body = reqBody

        clearDeviceAuthCache()
        const res = await requestWithCap(
          app,
          endpoint.path,
          init,
          env,
          `${endpoint.method} ${endpoint.path} trial`
        )
        const err = await parseError(res)

        if (policy === 'allow') {
          expect(err, `${endpoint.path} 试用 allow`).not.toBe('trial_token_not_allowed')
          expect(err, `${endpoint.path} 试用 allow`).not.toBe('invalid_token')
        } else {
          expect(res.status, `${endpoint.path} 试用应 403`).toBe(403)
          expect(err).toBe('trial_token_not_allowed')
        }
      }
    },
    { timeout: 60_000 }
  )
})
