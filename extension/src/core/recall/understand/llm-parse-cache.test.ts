import { afterEach, describe, expect, it } from 'vitest'

import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'
import {
  awaitLlmParseCacheSessionPersistForTests,
  buildLlmParseCacheKey,
  clearLlmParseCache,
  clearLlmParsePromptVersionMemo,
  configureLlmParseCacheSessionPersist,
  getCachedLlmParse,
  getLlmParseCacheSize,
  getLlmParsePromptVersion,
  hashLlmParsePromptVersion,
  hydrateLlmParseCacheFromSession,
  LLM_PARSE_CACHE_MAX_ENTRIES,
  LLM_PARSE_CACHE_TTL_MS,
  resetLlmParseCacheMemoryForTests,
  setCachedLlmParse,
  type LlmParseCachePersisted,
  type LlmParseCacheSessionPersist
} from '@/core/recall/understand/llm-parse-cache'

const baseProposal = {
  timeLabel: null,
  objectTypes: null,
  contentTerms: ['cloudflare', 'workers'],
  intent: 'recall' as const,
  confidence: 'high' as const
}

function makeMemorySessionPersist(): LlmParseCacheSessionPersist & {
  bag: Map<string, LlmParseCachePersisted>
} {
  const bag = new Map<string, LlmParseCachePersisted>()
  return {
    bag,
    async read() {
      return bag.get('v') ?? null
    },
    async write(value) {
      bag.set('v', value)
    },
    async remove() {
      bag.delete('v')
    }
  }
}

describe('llm-parse-cache', () => {
  afterEach(async () => {
    clearLlmParseCache()
    await awaitLlmParseCacheSessionPersistForTests()
    configureLlmParseCacheSessionPersist(null)
    clearLlmParsePromptVersionMemo()
  })

  it('normalize：trim + lowercase 后命中', () => {
    setCachedLlmParse('  Cloudflare Workers  ', baseProposal, { nowMs: 1000 })
    expect(getCachedLlmParse('cloudflare workers', { nowMs: 1001 })).toEqual(baseProposal)
    expect(getCachedLlmParse('CLOUDFLARE WORKERS', { nowMs: 1001 })).toEqual(baseProposal)
  })

  it('miss：未写入返回 null', () => {
    expect(getCachedLlmParse('not cached', { nowMs: 1000 })).toBeNull()
  })

  it('miss：空字符串不入也不取', () => {
    setCachedLlmParse('   ', baseProposal, { nowMs: 1000 })
    expect(getLlmParseCacheSize()).toBe(0)
    expect(getCachedLlmParse('', { nowMs: 1000 })).toBeNull()
  })

  it('TTL：过期后 miss（默认 15min，可缩）', () => {
    expect(LLM_PARSE_CACHE_TTL_MS).toBe(15 * 60 * 1000)
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000 })
    expect(getCachedLlmParse('cloudflare', { nowMs: 1000 + 60_000 })).toEqual(baseProposal)
    // 缩到 30s：61s 已过期
    expect(getCachedLlmParse('cloudflare', { nowMs: 1000 + 61_000, ttlMs: 30_000 })).toBeNull()
  })

  it('LRU：同 clue 再次写入刷新 insertedAt，且不挤掉自身', () => {
    setCachedLlmParse('a', baseProposal, { nowMs: 1000 })
    setCachedLlmParse('b', baseProposal, { nowMs: 1000 })
    expect(getLlmParseCacheSize()).toBe(2)
    // 再写 a：插入顺序移到尾部
    setCachedLlmParse('a', baseProposal, { nowMs: 5000 })
    expect(getLlmParseCacheSize()).toBe(2)
    // a 用新时间戳命中（证明 refreshed）
    expect(getCachedLlmParse('a', { nowMs: 5001 })).toEqual(baseProposal)
  })

  it('LRU 容量：满时丢最旧', () => {
    // 写满 max
    for (let i = 0; i < LLM_PARSE_CACHE_MAX_ENTRIES; i++) {
      setCachedLlmParse(`clue-${i}`, baseProposal, { nowMs: 1000 + i })
    }
    expect(getLlmParseCacheSize()).toBe(LLM_PARSE_CACHE_MAX_ENTRIES)
    // 再写一条：丢最旧（clue-0）
    setCachedLlmParse('clue-new', baseProposal, { nowMs: 9999 })
    expect(getLlmParseCacheSize()).toBe(LLM_PARSE_CACHE_MAX_ENTRIES)
    expect(getCachedLlmParse('clue-0', { nowMs: 2000 })).toBeNull()
    expect(getCachedLlmParse('clue-new', { nowMs: 2000 })).toEqual(baseProposal)
  })

  it('同 clue 大小写不敏感 + 复用：第二次走 cache 不再写', () => {
    setCachedLlmParse('Cloudflare', baseProposal, { nowMs: 1000 })
    expect(getCachedLlmParse('CLOUDFLARE', { nowMs: 1001 })).toEqual(baseProposal)
    // 写入是 idempotent：写同 clue 不增容量
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1002 })
    expect(getLlmParseCacheSize()).toBe(1)
  })

  it('clearLlmParseCache：清空后全部 miss', () => {
    setCachedLlmParse('a', baseProposal, { nowMs: 1000 })
    setCachedLlmParse('b', baseProposal, { nowMs: 1000 })
    expect(getLlmParseCacheSize()).toBe(2)
    clearLlmParseCache()
    expect(getLlmParseCacheSize()).toBe(0)
    expect(getCachedLlmParse('a', { nowMs: 1001 })).toBeNull()
  })

  it('换模：同 clue 先后写 A、B 后，A 条目 get 为 miss', () => {
    setCachedLlmParse('same clue', baseProposal, { nowMs: 1000, model: 'model-a' })
    setCachedLlmParse('other clue', baseProposal, { nowMs: 1001, model: 'model-b' })
    // lastWrittenModel=B → 同 clue 的 A 条目作废
    expect(getCachedLlmParse('same clue', { nowMs: 1002 })).toBeNull()
  })

  it('同模型连续写入与读取 → hit', () => {
    setCachedLlmParse('same clue', baseProposal, { nowMs: 1000, model: 'model-a' })
    setCachedLlmParse('same clue', baseProposal, { nowMs: 1001, model: 'model-a' })
    expect(getCachedLlmParse('same clue', { nowMs: 1002 })).toEqual(baseProposal)
  })

  it('unknown 写入后被已知模型写入作废', () => {
    setCachedLlmParse('same clue', baseProposal, { nowMs: 1000 })
    setCachedLlmParse('other', baseProposal, { nowMs: 1001, model: 'model-b' })
    expect(getCachedLlmParse('same clue', { nowMs: 1002 })).toBeNull()
  })

  it('prompt 版本：system 文案变化 → 版本哈希不同；相同文案 → 相同', () => {
    const a = hashLlmParsePromptVersion('system-a')
    const b = hashLlmParsePromptVersion('system-b')
    const a2 = hashLlmParsePromptVersion('system-a')
    expect(a).toBe(a2)
    expect(a).not.toBe(b)
  })

  it('prompt 版本：不同版本键互不命中；同版本命中', () => {
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000, promptVersion: 'v1' })
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001, promptVersion: 'v1' })).toEqual(
      baseProposal
    )
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001, promptVersion: 'v2' })).toBeNull()
  })

  it('buildLlmParseCacheKey：含版本段+priorHash；空 clue → null', () => {
    expect(buildLlmParseCacheKey('  Hello ', 'abcd1234')).toBe('abcd1234:en:none:hello')
    expect(buildLlmParseCacheKey('  Hello ', 'abcd1234', 'zh')).toBe('abcd1234:zh:none:hello')
    expect(buildLlmParseCacheKey('  Hello ', 'abcd1234', 'en', 'priorabc')).toBe(
      'abcd1234:en:priorabc:hello'
    )
    expect(buildLlmParseCacheKey('   ', 'abcd1234')).toBeNull()
  })

  it('priorHash 不同 → 缓存键不串', () => {
    const a = buildLlmParseCacheKey('记错了是 vue', 'v1', 'zh', 'hashA')
    const b = buildLlmParseCacheKey('记错了是 vue', 'v1', 'zh', 'hashB')
    const none = buildLlmParseCacheKey('记错了是 vue', 'v1', 'zh', 'none')
    expect(a).not.toBe(b)
    expect(a).not.toBe(none)
  })

  it('getLlmParsePromptVersion：与当前 parse system 哈希一致', () => {
    const system = buildLlmParseClueMessages('').find(m => m.role === 'system')?.content ?? ''
    expect(getLlmParsePromptVersion()).toBe(hashLlmParsePromptVersion(system))
  })

  it('write-through 后模拟 SW 重启（清内存再 hydrate）命中', async () => {
    const persist = makeMemorySessionPersist()
    configureLlmParseCacheSessionPersist(persist)
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000, model: 'model-a' })
    await awaitLlmParseCacheSessionPersistForTests()
    expect(persist.bag.size).toBe(1)

    resetLlmParseCacheMemoryForTests()
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001 })).toBeNull()

    await hydrateLlmParseCacheFromSession({ nowMs: 1001 })
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001 })).toEqual(baseProposal)
  })

  it('hydrate：过期条目不灌回', async () => {
    const persist = makeMemorySessionPersist()
    configureLlmParseCacheSessionPersist(persist)
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000, model: 'model-a' })
    await awaitLlmParseCacheSessionPersistForTests()

    resetLlmParseCacheMemoryForTests()
    await hydrateLlmParseCacheFromSession({
      nowMs: 1000 + LLM_PARSE_CACHE_TTL_MS + 1
    })
    expect(getLlmParseCacheSize()).toBe(0)
    expect(getCachedLlmParse('cloudflare', { nowMs: 1000 + LLM_PARSE_CACHE_TTL_MS + 1 })).toBeNull()
  })

  it('clear 后 session 键删除', async () => {
    const persist = makeMemorySessionPersist()
    configureLlmParseCacheSessionPersist(persist)
    setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000 })
    await awaitLlmParseCacheSessionPersistForTests()
    expect(persist.bag.size).toBe(1)

    clearLlmParseCache()
    await awaitLlmParseCacheSessionPersistForTests()
    expect(persist.bag.size).toBe(0)
    expect(getLlmParseCacheSize()).toBe(0)
  })

  it('storage 不可用 / 读写抛错时不抛', async () => {
    const broken: LlmParseCacheSessionPersist = {
      async read() {
        throw new Error('session unavailable')
      },
      async write() {
        throw new Error('session unavailable')
      },
      async remove() {
        throw new Error('session unavailable')
      }
    }
    configureLlmParseCacheSessionPersist(broken)
    expect(() => setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000 })).not.toThrow()
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001 })).toEqual(baseProposal)
    await expect(awaitLlmParseCacheSessionPersistForTests()).resolves.toBeUndefined()
    await expect(hydrateLlmParseCacheFromSession({ nowMs: 1001 })).resolves.toBeUndefined()
    expect(() => clearLlmParseCache()).not.toThrow()
    await expect(awaitLlmParseCacheSessionPersistForTests()).resolves.toBeUndefined()
  })

  it('hydrate：坏 proposal 条目丢弃', async () => {
    const persist = makeMemorySessionPersist()
    configureLlmParseCacheSessionPersist(persist)
    await persist.write({
      lastWrittenModel: 'model-a',
      entries: [
        {
          cacheKey: 'v1:en:none:bad',
          normalizedClue: 'bad',
          // contentTerms 缺 → Zod 失败丢弃
          proposal: { intent: 'recall', confidence: 'high' } as never,
          insertedAt: 1000,
          model: 'model-a'
        },
        {
          cacheKey: 'v1:en:none:good',
          normalizedClue: 'good',
          proposal: baseProposal,
          insertedAt: 1000,
          model: 'model-a'
        }
      ]
    })
    await hydrateLlmParseCacheFromSession({ nowMs: 1001 })
    expect(getLlmParseCacheSize()).toBe(1)
    expect(getCachedLlmParse('good', { nowMs: 1001, promptVersion: 'v1' })).toEqual(baseProposal)
    expect(getCachedLlmParse('bad', { nowMs: 1001, promptVersion: 'v1' })).toBeNull()
  })

  it('未接线 persist 时纯内存、不抛', () => {
    configureLlmParseCacheSessionPersist(null)
    expect(() => setCachedLlmParse('cloudflare', baseProposal, { nowMs: 1000 })).not.toThrow()
    expect(getCachedLlmParse('cloudflare', { nowMs: 1001 })).toEqual(baseProposal)
    expect(() => clearLlmParseCache()).not.toThrow()
  })
})
