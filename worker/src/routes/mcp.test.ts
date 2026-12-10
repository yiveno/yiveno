import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createApp } from '../app'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { mcpPreferenceKvKey } from '../services/mcp/mcp-preference-kv'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const PROFILE_ID = '22222222-2222-4222-8222-222222222222'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const SUPABASE_URL = 'https://example.supabase.co'

const originalFetch = globalThis.fetch

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value)
    },
    delete: async (key: string) => {
      store.delete(key)
    }
  }
}

type MemoryRowSeed = {
  id: string
  type: 'text_excerpt' | 'bookmark'
  keywords?: string[]
  note?: string
  deletedAt?: string | null
  updatedAt?: string
  selectedText?: string
  pageTitle?: string
  title?: string
  url?: string
}

function memoryRow(seed: MemoryRowSeed) {
  const createdAt = '2026-08-01T00:00:00.000Z'
  const updatedAt = seed.updatedAt ?? '2026-08-02T00:00:00.000Z'
  const base = {
    id: seed.id,
    owner_id: USER_ID,
    source_local_profile_id: PROFILE_ID,
    type: seed.type,
    clues: {
      keywords: seed.keywords ?? [],
      tags: [],
      entities: [],
      note: seed.note,
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: seed.deletedAt ?? null,
    rev: 1
  }
  if (seed.type === 'text_excerpt') {
    return {
      ...base,
      payload: {
        selectedText: seed.selectedText ?? 'Deploy checklist notes',
        sourceUrl: 'https://docs.example.com/deploy',
        pageTitle: seed.pageTitle ?? 'Deploy checklist',
        domain: 'docs.example.com'
      }
    }
  }
  return {
    ...base,
    payload: {
      title: seed.title ?? 'Deploy runbook',
      url: seed.url ?? 'https://wiki.example.com/runbook',
      domain: 'wiki.example.com'
    }
  }
}

function activeProSubscription() {
  return {
    user_id: USER_ID,
    status: 'active',
    tier: 'pro',
    current_period_start: '2026-08-01T00:00:00.000Z',
    current_period_end: '2099-09-01T00:00:00.000Z',
    provider_subscription_id: SUB_ID,
    verification_status: 'verified',
    last_verified_at: '2026-12-01T00:00:00.000Z'
  }
}

/** PostgREST 假行；与 memoryRow 返回形状对齐，允许测试手工造行 */
type MemoryRowJson = ReturnType<typeof memoryRow> | Record<string, unknown>

type FetchStubOptions = {
  /** null = 非 Pro（空订阅）；默认 active Pro */
  subscription?: Record<string, unknown> | null
  memoryRows?: MemoryRowJson[]
  authUserId?: string
}

/**
 * Stub 全局 fetch：PostgREST（subscriptions / memory_items）+ PUT 用的 /auth/v1/user。
 * 测试环境不放 DODO_PAYMENTS_API_KEY → Pro 只走投影。
 */
function installFetchStub(options: FetchStubOptions = {}) {
  const subscription =
    options.subscription === undefined ? activeProSubscription() : options.subscription
  const memoryRows = options.memoryRows ?? []
  const authUserId = options.authUserId ?? USER_ID

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.startsWith(`${SUPABASE_URL}/auth/v1/user`)) {
      return new Response(
        JSON.stringify({
          id: authUserId,
          email: 'pro@example.com',
          role: 'authenticated'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }

    if (url.includes('/rest/v1/subscriptions')) {
      const body = subscription ? [subscription] : []
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }

    if (url.includes('/rest/v1/memory_items')) {
      // pullMemoryItems：HEAD count（Content-Range */N）+ GET range（offset/limit）
      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'content-range': `*/${memoryRows.length}`
          }
        })
      }
      const parsedUrl = new URL(url)
      const offset = Number(parsedUrl.searchParams.get('offset') ?? '0')
      const limitRaw = parsedUrl.searchParams.get('limit')
      const limit = limitRaw == null ? memoryRows.length : Number(limitRaw)
      const slice = memoryRows.slice(offset, offset + limit)
      const end = slice.length === 0 ? offset : offset + slice.length - 1
      return new Response(JSON.stringify(slice), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'content-range': `${offset}-${end}/${memoryRows.length}`
        }
      })
    }

    return new Response(JSON.stringify({ error: 'unexpected_fetch', url, method }), {
      status: 500,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

function createBaseEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    // 显式清空：Pro 门禁仅投影；避免进程/其它用例 env 串扰
    DODO_PAYMENTS_API_KEY: '',
    ...overrides
  } as unknown as Env
}

function fakeJwtForUser(userId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      role: 'authenticated',
      email: 'pro@example.com',
      aud: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: Math.floor(Date.now() / 1000) + 3600
    })
  ).toString('base64url')
  return `${header}.${payload}.testsig`
}

async function seedAuthedEnv(options: {
  mcpEnabled?: boolean
  subscription?: Record<string, unknown> | null
  memoryRows?: MemoryRowJson[]
}): Promise<{ env: Env; deviceToken: string; kv: ReturnType<typeof createKvMock> }> {
  const kv = createKvMock()
  const env = createBaseEnv({ AI_USAGE_KV: kv })
  const issued = await issueDeviceToken(env, { userId: USER_ID, isAnonymous: false })
  expect(issued.ok).toBe(true)
  if (!issued.ok) {
    throw new Error('issueDeviceToken failed in test setup')
  }
  if (options.mcpEnabled !== false) {
    await kv.put(mcpPreferenceKvKey(USER_ID), '1')
  } else if (options.mcpEnabled === false) {
    await kv.put(mcpPreferenceKvKey(USER_ID), '0')
  }
  // exactOptionalPropertyTypes：勿把 undefined 传进可选字段
  const stub: FetchStubOptions = {}
  if (options.subscription !== undefined) stub.subscription = options.subscription
  if (options.memoryRows !== undefined) stub.memoryRows = options.memoryRows
  installFetchStub(stub)
  return { env, deviceToken: issued.deviceToken, kv }
}

beforeEach(async () => {
  // 用例级闭环：fetch stub / device-auth 缓存 / Pro 门禁模块（抵消其它文件 mock.module 残留）
  globalThis.fetch = originalFetch
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  await restoreRequireProUserModule()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  await restoreRequireProUserModule()
})

describe('只读 MCP 路由门禁', () => {
  test('GET /api/mcp/tools 缺少 Authorization → 401', async () => {
    const app = createApp()
    const response = await app.request('/api/mcp/tools', { method: 'GET' }, createBaseEnv())
    expect(response.status).toBe(401)
  })

  test('POST /api/mcp/tools/call 缺少 Authorization → 401', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'deploy' }
        })
      },
      createBaseEnv()
    )
    expect(response.status).toBe(401)
  })

  test('PUT /api/account/mcp 缺少 Authorization → 401', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: true })
      },
      createBaseEnv()
    )
    expect(response.status).toBe(401)
  })
})

describe('只读 MCP 成功路径', () => {
  test('GET /api/mcp/tools 授权成功 → 唯一工具 yiveno_recall_evidence（含 limit 1–5）', async () => {
    const { env, deviceToken } = await seedAuthedEnv({})
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools',
      { headers: { authorization: `Bearer ${deviceToken}` } },
      env
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      success: boolean
      data: {
        tools: Array<{
          name: string
          description: string
          inputSchema: { properties?: { limit?: { minimum?: number; maximum?: number } } }
        }>
      }
    }
    expect(body.success).toBe(true)
    expect(body.data.tools).toHaveLength(1)
    expect(body.data.tools[0]?.name).toBe('yiveno_recall_evidence')
    expect(body.data.tools[0]?.description).toContain('1–5')
    expect(body.data.tools[0]?.inputSchema.properties?.limit?.minimum).toBe(1)
    expect(body.data.tools[0]?.inputSchema.properties?.limit?.maximum).toBe(5)
  })

  test('POST /api/mcp/tools/call 英文线索命中 → pack + markdown + backend，条数=limit', async () => {
    const rows = [
      memoryRow({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        type: 'text_excerpt',
        keywords: ['deploy', 'checklist'],
        selectedText: 'First deploy note',
        updatedAt: '2026-08-05T00:00:00.000Z'
      }),
      memoryRow({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        type: 'bookmark',
        keywords: ['deploy'],
        title: 'Second deploy bookmark',
        updatedAt: '2026-08-04T00:00:00.000Z'
      }),
      memoryRow({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        type: 'text_excerpt',
        keywords: ['deploy'],
        selectedText: 'Third deploy note',
        updatedAt: '2026-08-03T00:00:00.000Z'
      })
    ]
    const { env, deviceToken } = await seedAuthedEnv({ memoryRows: rows })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'deploy checklist', limit: 2 }
        })
      },
      env
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      success: boolean
      data: {
        ok: boolean
        pack: { version: number; items: unknown[] }
        markdown: string
        backend: string
      }
    }
    expect(body.success).toBe(true)
    expect(body.data.ok).toBe(true)
    expect(body.data.backend).toBe('cloud_keyword')
    expect(body.data.pack.version).toBe(1)
    expect(body.data.pack.items).toHaveLength(2)
    expect(body.data.markdown).toContain('# Yiveno detail export')
    expect(body.data.markdown).toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
  })

  test('无来源手动摘录进 top-k → 200 且 pack 含该条', async () => {
    const { env, deviceToken } = await seedAuthedEnv({
      memoryRows: [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          owner_id: USER_ID,
          source_local_profile_id: PROFILE_ID,
          type: 'text_excerpt',
          payload: {
            selectedText: 'Sourceless manual excerpt about orchids',
            pageTitle: 'Untitled note'
            // 故意无 sourceUrl / domain（与存储模型可选字段对齐）
          },
          clues: {
            keywords: ['orchids', 'manual'],
            tags: ['note'],
            entities: [],
            summary: 'orchids note',
            openCount: 0,
            settledCount: 0,
            dismissCount: 0
          },
          created_at: '2026-08-01T00:00:00.000Z',
          updated_at: '2026-08-05T00:00:00.000Z',
          deleted_at: null,
          rev: 1
        }
      ]
    })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'orchids manual', limit: 3 }
        })
      },
      env
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      success: boolean
      data: {
        pack: {
          items: Array<{
            id: string
            type: string
            sourceUrl?: string
            domain?: string
            selectedText?: string
          }>
        }
        markdown: string
      }
    }
    expect(body.success).toBe(true)
    expect(body.data.pack.items).toHaveLength(1)
    const item = body.data.pack.items[0]!
    expect(item.id).toBe('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1')
    expect(item.type).toBe('text_excerpt')
    expect(item.sourceUrl).toBeUndefined()
    expect(item.domain).toBeUndefined()
    expect(item.selectedText).toBe('Sourceless manual excerpt about orchids')
    expect(body.data.markdown).not.toContain('undefined')
    expect(body.data.markdown).not.toContain('**Source:**')
  })

  test('混合 top-k（带来源 + 无来源）→ 200；markdown 无 undefined/编造 URL', async () => {
    const { env, deviceToken } = await seedAuthedEnv({
      memoryRows: [
        memoryRow({
          id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
          type: 'text_excerpt',
          keywords: ['hybrid', 'mix'],
          selectedText: 'Sourced hybrid excerpt',
          pageTitle: 'Hybrid docs',
          updatedAt: '2026-08-06T00:00:00.000Z'
        }),
        {
          id: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
          owner_id: USER_ID,
          source_local_profile_id: PROFILE_ID,
          type: 'text_excerpt',
          payload: {
            selectedText: 'Sourceless hybrid excerpt',
            pageTitle: 'Untitled hybrid'
          },
          clues: {
            keywords: ['hybrid', 'mix'],
            tags: [],
            entities: [],
            openCount: 0,
            settledCount: 0,
            dismissCount: 0
          },
          created_at: '2026-08-01T00:00:00.000Z',
          updated_at: '2026-08-04T00:00:00.000Z',
          deleted_at: null,
          rev: 1
        }
      ]
    })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'hybrid mix', limit: 5 }
        })
      },
      env
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: {
        pack: {
          items: Array<{
            id: string
            type: string
            sourceUrl?: string
            domain?: string
            pageTitle?: string
          }>
        }
        markdown: string
      }
    }
    expect(body.data.pack.items).toHaveLength(2)
    const byId = Object.fromEntries(body.data.pack.items.map(item => [item.id, item]))
    const sourced = byId['ffffffff-ffff-4fff-8fff-fffffffffff1']!
    const sourceless = byId['ffffffff-ffff-4fff-8fff-fffffffffff2']!
    expect(sourced.sourceUrl).toBe('https://docs.example.com/deploy')
    expect(sourced.domain).toBe('docs.example.com')
    expect(sourceless.sourceUrl).toBeUndefined()
    expect(sourceless.domain).toBeUndefined()

    const markdown = body.data.markdown
    expect(markdown).not.toContain('undefined')
    // 带来源项仍有 Source 行
    expect(markdown).toContain('[Hybrid docs](https://docs.example.com/deploy)')
    // 无来源项不得编造 URL（不得出现 Untitled hybrid 的 Source 链接）
    expect(markdown).not.toContain('[Untitled hybrid](')
    // 仅一条 Source（带来源那条）
    expect(markdown.match(/\*\*Source:\*\*/g)?.length).toBe(1)
  })

  test('无命中 → 404 mcp_no_match', async () => {
    // 手工造行：避开 memoryRow 默认 pageTitle/sourceUrl 里的 deploy 字面
    const { env, deviceToken } = await seedAuthedEnv({
      memoryRows: [
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          owner_id: USER_ID,
          source_local_profile_id: PROFILE_ID,
          type: 'text_excerpt',
          payload: {
            selectedText: 'gardening tips',
            sourceUrl: 'https://garden.example.com/weekend',
            pageTitle: 'Weekend gardening',
            domain: 'garden.example.com'
          },
          clues: {
            keywords: ['unrelated'],
            tags: [],
            entities: [],
            openCount: 0,
            settledCount: 0,
            dismissCount: 0
          },
          created_at: '2026-08-01T00:00:00.000Z',
          updated_at: '2026-08-02T00:00:00.000Z',
          deleted_at: null,
          rev: 1
        }
      ]
    })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'deploy checklist' }
        })
      },
      env
    )
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('mcp_no_match')
  })

  test('开关关 → 403 mcp_disabled', async () => {
    const { env, deviceToken } = await seedAuthedEnv({ mcpEnabled: false })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools',
      { headers: { authorization: `Bearer ${deviceToken}` } },
      env
    )
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('mcp_disabled')
  })

  test('非 Pro → 403 mcp_pro_required', async () => {
    const { env, deviceToken } = await seedAuthedEnv({ subscription: null })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools',
      { headers: { authorization: `Bearer ${deviceToken}` } },
      env
    )
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('mcp_pro_required')
  })

  test('KV 绑定缺失 → 503 kv_unavailable', async () => {
    // deviceAuth 在无 AI_USAGE_KV 时先回 kv_not_configured；
    // 要测 MCP 门禁的 kv_unavailable，须走 supabase JWT 鉴权（不依赖 KV）。
    installFetchStub()
    const env = createBaseEnv() // 无 AI_USAGE_KV
    const jwt = fakeJwtForUser(USER_ID)
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools',
      { headers: { authorization: `Bearer ${jwt}` } },
      env
    )
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('kv_unavailable')
  })

  test('参数非法与未知工具 → 400', async () => {
    const { env, deviceToken } = await seedAuthedEnv({})
    const app = createApp()
    const headers = {
      authorization: `Bearer ${deviceToken}`,
      'content-type': 'application/json'
    }

    const unknownTool = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'not_a_tool', arguments: { clue: 'deploy' } })
      },
      env
    )
    expect(unknownTool.status).toBe(400)
    expect(((await unknownTool.json()) as { error: string }).error).toBe('invalid_tool_call')

    const badArgs = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: '', limit: 99 }
        })
      },
      env
    )
    expect(badArgs.status).toBe(400)
    expect(((await badArgs.json()) as { error: string }).error).toBe('invalid_arguments')
  })

  test('limit 缺省为 3；上限截到 5；软删条目不入选', async () => {
    const rows = [
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-10T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-09T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-08T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-07T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc5',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-06T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc6',
        type: 'text_excerpt',
        keywords: ['deploy'],
        updatedAt: '2026-08-05T00:00:00.000Z'
      }),
      memoryRow({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc7',
        type: 'text_excerpt',
        keywords: ['deploy'],
        deletedAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-11T00:00:00.000Z'
      })
    ]
    const { env, deviceToken } = await seedAuthedEnv({ memoryRows: rows })
    const app = createApp()
    const headers = {
      authorization: `Bearer ${deviceToken}`,
      'content-type': 'application/json'
    }

    const defaultLimit = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'deploy' }
        })
      },
      env
    )
    expect(defaultLimit.status).toBe(200)
    const defaultBody = (await defaultLimit.json()) as { data: { pack: { items: unknown[] } } }
    expect(defaultBody.data.pack.items).toHaveLength(3)

    const maxLimit = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: 'deploy', limit: 5 }
        })
      },
      env
    )
    expect(maxLimit.status).toBe(200)
    const maxBody = (await maxLimit.json()) as {
      data: { pack: { items: Array<{ id: string }> } }
    }
    expect(maxBody.data.pack.items).toHaveLength(5)
    expect(maxBody.data.pack.items.map(item => item.id)).not.toContain(
      'cccccccc-cccc-4ccc-8ccc-ccccccccccc7'
    )
  })

  test('纯中文线索 → 404 mcp_no_match（已知缺陷：tokenize 仅保留拉丁 token，本批不修）', async () => {
    // 特征化现状：tokenizeMcpClue 用 [^a-z0-9]+ 分词，纯中文无 token → 永远无命中。
    // 库内即便有匹配中文关键词的条目，当前云端 MCP 也会 404。禁止在本批修 tokenize。
    const { env, deviceToken } = await seedAuthedEnv({
      memoryRows: [
        memoryRow({
          id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
          type: 'text_excerpt',
          keywords: ['部署'],
          selectedText: '部署清单',
          pageTitle: '部署清单'
        })
      ]
    })
    const app = createApp()
    const response = await app.request(
      '/api/mcp/tools/call',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          name: 'yiveno_recall_evidence',
          arguments: { clue: '部署清单' }
        })
      },
      env
    )
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('mcp_no_match')
  })

  test('PUT /api/account/mcp 写 KV 1/0；非法 body → 400', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    installFetchStub()
    const jwt = fakeJwtForUser(USER_ID)
    const app = createApp()

    const enable = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${jwt}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ enabled: true })
      },
      env
    )
    expect(enable.status).toBe(200)
    expect(await kv.get(mcpPreferenceKvKey(USER_ID))).toBe('1')
    const enableBody = (await enable.json()) as { success: boolean; data: { enabled: boolean } }
    expect(enableBody).toEqual({ success: true, data: { enabled: true } })

    const disable = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${jwt}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ enabled: false })
      },
      env
    )
    expect(disable.status).toBe(200)
    expect(await kv.get(mcpPreferenceKvKey(USER_ID))).toBe('0')

    const bad = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${jwt}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ enabled: 'yes' })
      },
      env
    )
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_body')
  })
})
