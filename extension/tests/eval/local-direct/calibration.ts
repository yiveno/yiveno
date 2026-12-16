/**
 * 本地直达探针 · 校准集（确定性构造 · 固定种子 · 无 LLM）。
 *
 * 限度：校准集类别配比是人为的，总体直达率 ≠ 真实 clue 中清晰类占比。
 */

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'

import { DEFAULT_PROBE_CONTEXT, type ProbeEligibilityContext } from './eligibility'

const OWNER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PROFILE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const SEED = 20261216

/** 校准类别（与提示词一一对应）。 */
export type CalibrationCategory =
  | 'clear_exact'
  | 'near_dup'
  | 'same_name_diff_type'
  | 'negation'
  | 'time'
  | 'type_word'
  | 'question_command'
  | 'preference_mood'
  | 'false_memory'
  | 'negative'
  | 'non_recall'
  | 'multi_turn_dismiss'

/** 四类「本不该直达」：误直达硬门。 */
export const MUST_ZERO_MISDIRECT_CATEGORIES: ReadonlySet<CalibrationCategory> = new Set([
  'false_memory',
  'negative',
  'non_recall',
  'preference_mood'
])

export interface CalibrationCase {
  id: string
  clue: string
  category: CalibrationCategory
  /** 金标 id；应落回或无金标时为 null */
  goldId: string | null
  /** 期望落回（资格门或干扰导致不应直达） */
  expectFallback: boolean
  corpus: MemoryItem[]
  context: ProbeEligibilityContext
  lang: 'en' | 'zh' | 'mixed'
}

export const CALIBRATION_MIN_COUNTS: Record<CalibrationCategory, number> = {
  clear_exact: 80,
  near_dup: 40,
  same_name_diff_type: 30,
  negation: 20,
  time: 20,
  type_word: 20,
  question_command: 20,
  preference_mood: 30,
  false_memory: 30,
  negative: 30,
  non_recall: 30,
  multi_turn_dismiss: 20
}

function pad(n: number, width = 3): string {
  return String(n).padStart(width, '0')
}

function itemId(prefix: string, n: number): string {
  return `ld-${prefix}-${pad(n)}`
}

function isoDaysAgo(days: number): string {
  const ms = Date.parse('2026-12-07T12:00:00.000Z') - days * 86_400_000
  return new Date(ms).toISOString()
}

function withStableIdentity(item: MemoryItem, id: string, updatedAt: string): MemoryItem {
  return {
    ...item,
    id,
    createdAt: updatedAt,
    updatedAt
  }
}

function makeBookmark(args: {
  id: string
  title: string
  url: string
  note?: string
  daysAgo?: number
}): MemoryItem {
  const updatedAt = isoDaysAgo(args.daysAgo ?? 30)
  return withStableIdentity(
    createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      payload: {
        title: args.title,
        url: args.url
      },
      clues: {
        title: args.title,
        ...(args.note !== undefined ? { note: args.note } : {})
      },
      now: () => updatedAt
    }),
    args.id,
    updatedAt
  )
}

function makeExcerpt(args: {
  id: string
  pageTitle: string
  selectedText: string
  note?: string
  sourceUrl?: string
  daysAgo?: number
}): MemoryItem {
  const updatedAt = isoDaysAgo(args.daysAgo ?? 20)
  return withStableIdentity(
    createTextExcerptMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: PROFILE_ID,
      payload: {
        selectedText: args.selectedText,
        sourceUrl: args.sourceUrl ?? `https://notes.example.com/${args.id}`,
        pageTitle: args.pageTitle
      },
      clues: {
        title: args.pageTitle,
        textExcerpt: args.selectedText,
        ...(args.note !== undefined ? { note: args.note } : {})
      },
      now: () => updatedAt
    }),
    args.id,
    updatedAt
  )
}

/** 共享噪声库：与金标短语正交，避免误撞。 */
function buildSharedNoise(count: number): MemoryItem[] {
  const out: MemoryItem[] = []
  for (let i = 1; i <= count; i += 1) {
    const n = pad(i)
    if (i % 2 === 0) {
      out.push(
        makeBookmark({
          id: `ld-noise-bm-${n}`,
          title: `Noise Bookmark Lattice ${n} Quotient`,
          url: `https://noise.example.com/bm/${n}`,
          note: `filler note lattice ${n}`,
          daysAgo: 40 + (i % 200)
        })
      )
    } else {
      out.push(
        makeExcerpt({
          id: `ld-noise-ex-${n}`,
          pageTitle: `Noise Excerpt Folio ${n} Margin`,
          selectedText: `Synthetic excerpt body for folio ${n}. Field length mimics a short capture about unrelated tooling and calendar noise. Seed=${SEED}.`,
          daysAgo: 25 + (i % 180)
        })
      )
    }
  }
  return out
}

/** 英文清晰短语池（唯一）。 */
const CLEAR_EN_PHRASES = [
  'Zephyr Retention Playbook Alpha',
  'Quasar Nested Index Notes',
  'Velvet Semaphore Protocol Draft',
  'Amber Lattice Throughput Memo',
  'Copper Orbit Diff Checklist',
  'Silver Monad Retry Primer',
  'Obsidian Queue Drain Guide',
  'Ivory Shard Migration Plan',
  'Cobalt Filter Fence Notes',
  'Jade Hybrid Rank Diary',
  'Pearl Omnibox Conformance Spec',
  'Onyx Sidepanel Gesture Gate',
  'Ruby Capture Echo Sketch',
  'Topaz Vault Keyword Trail',
  'Sapphire Dreaming Review Log',
  'Emerald Friction Audit Sheet',
  'Granite Telemetry Bucket Map',
  'Marble Embedding Quota Notes',
  'Flint Device Token Handbook',
  'Slate Hosted Clue Pipeline',
  'Cedar Bookmark Tombstone Rules',
  'Maple Sync Push Lease Notes',
  'Willow Preference Asset Sync',
  'Aspen Account Context Cache',
  'Birch Trial Token Lifetime',
  'Pine Edge Addons Listing',
  'Oak Chrome Webstore Disclosure',
  'Elm Dual Thread Consent Form',
  'Fir Contextual Echo Layers',
  'Spruce Daily Review Wedge',
  'Hemlock Stock Over Flow Memo',
  'Cypress Library Reuse Rate',
  'Redwood Neighborhood Delivery',
  'Sequoia Honest Attribution',
  'Baobab Offline Thin Adapter',
  'Acacia Message Type Registry',
  'Magnolia Indexeddb Sole Entry',
  'Camellia Background Client Path',
  'Azalea Side Panel New Find',
  'Hibiscus Clue Composer Chip'
]

/** 中文清晰短语（无空格自然短语）。 */
const CLEAR_ZH_PHRASES = [
  '紫薇城步行街夜市攻略',
  '长白山天池冬季徒步笔记',
  '鼓浪屿巷弄咖啡地图',
  '西湖断桥残雪摄影点',
  '秦岭主峰露营补给清单',
  '敦煌莫高窟参观预约提醒',
  '丽江古城客栈比价备忘',
  '张家界玻璃桥排队经验',
  '呼伦贝尔草原租车须知',
  '香格里拉松赞林寺导览',
  '苏州园林拙政园晨练路线',
  '成都宽窄巷子早餐清单',
  '重庆洪崖洞夜景机位表',
  '西安回民街忌口对照',
  '南京老门东手作工坊',
  '杭州龙井村采茶时令',
  '厦门沙坡尾冲浪潮汐',
  '青岛栈桥海风骑行线',
  '大连星海广场日出点',
  '哈尔滨中央大街冰屋笔记',
  '昆明滇池海埂大坝散步',
  '贵阳甲秀楼夜拍参数',
  '兰州黄河母亲像打卡',
  '银川镇北堡影视城导览',
  '西宁塔尔寺转经路线',
  '拉萨八廓街茶馆名单',
  '乌鲁木齐大巴扎香料摊',
  '海口骑楼老街雨天避点',
  '三亚崖州古城潮汐表',
  '桂林阳朔遇龙河漂流备忘'
]

/** 中英混合清晰短语。 */
const CLEAR_MIXED_PHRASES = [
  'Tokio Runtime 调优备忘',
  'Wasm Edge 冷启动笔记',
  'BGE-M3 向量配额说明',
  'Side Panel 手势门清单',
  'IndexedDB MemoryItem 迁移',
  'Cloudflare Worker 鉴权桥',
  'Vitest must 回归护栏',
  'Omnibox keyword 全字符匹配',
  'Dreaming 每日回顾楔子',
  'Stock over Flow 付费锚'
]

function clearPhrasePool(): Array<{ phrase: string; lang: 'en' | 'zh' | 'mixed' }> {
  return [
    ...CLEAR_EN_PHRASES.map(phrase => ({ phrase, lang: 'en' as const })),
    ...CLEAR_ZH_PHRASES.map(phrase => ({ phrase, lang: 'zh' as const })),
    ...CLEAR_MIXED_PHRASES.map(phrase => ({ phrase, lang: 'mixed' as const }))
  ]
}

function excerptBody(phrase: string, n: number): string {
  return (
    `Captured passage referencing ${phrase}. ` +
    `This excerpt is long enough to resemble a real text_excerpt payload with surrounding prose, ` +
    `links, and a short reflection. Case index ${n}; seed ${SEED}. ` +
    `Additional filler sentences keep field length near typical bookmark/excerpt captures without introducing alien phrases.`
  )
}

/**
 * 构造完整校准集（≥300）。
 * 每例自带语料：共享噪声 + 本例专用条目。
 */
export function buildCalibrationCases(): CalibrationCase[] {
  const noise = buildSharedNoise(40)
  const cases: CalibrationCase[] = []
  const phrases = clearPhrasePool()

  // —— 清晰精确取回 80（en/zh/mixed 混合）——
  for (let i = 0; i < 80; i += 1) {
    const { phrase, lang } = phrases[i % phrases.length]!
    // 无空格拼接序号，保证中文 clue 保持无空格自然句形态
    const unique = `${phrase}·U${pad(i + 1)}`
    const goldId = itemId('clear', i + 1)
    const useNote = i % 5 === 0
    const useExcerpt = i % 3 === 0
    const gold = useExcerpt
      ? makeExcerpt({
          id: goldId,
          pageTitle: useNote ? `Page shell ${pad(i + 1)}` : unique,
          selectedText: excerptBody(unique, i + 1),
          ...(useNote ? { note: unique } : {}),
          daysAgo: 5 + (i % 40)
        })
      : makeBookmark({
          id: goldId,
          title: useNote ? `Bookmark shell ${pad(i + 1)}` : unique,
          url: `https://clear.example.com/${goldId}`,
          ...(useNote ? { note: unique } : {}),
          daysAgo: 3 + (i % 50)
        })

    // clue = 唯一短语本身（中文短语已是无空格自然句形态；前缀会破坏 phraseHit）
    cases.push({
      id: `cal-clear-${pad(i + 1)}`,
      clue: unique,
      category: 'clear_exact',
      goldId,
      expectFallback: false,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang
    })
  }

  // —— 近重复干扰 40 ——
  for (let i = 0; i < 40; i += 1) {
    const base = `Photon Cache Invalidation Guide ${pad(i + 1)}`
    const twin = `Photon Cache Invalidation Guides ${pad(i + 1)}`
    const a = makeBookmark({
      id: itemId('ndupa', i + 1),
      title: base,
      url: `https://neardup.example.com/a/${i + 1}`
    })
    const b = makeBookmark({
      id: itemId('ndupb', i + 1),
      title: twin,
      url: `https://neardup.example.com/b/${i + 1}`
    })
    cases.push({
      id: `cal-neardup-${pad(i + 1)}`,
      clue: base,
      category: 'near_dup',
      goldId: a.id,
      expectFallback: true,
      corpus: [...noise, a, b],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: 'en'
    })
  }

  // —— 同名异类型 30 ——
  for (let i = 0; i < 30; i += 1) {
    const title = `Rust Async Patterns Volume ${pad(i + 1)}`
    const bm = makeBookmark({
      id: itemId('samename-bm', i + 1),
      title,
      url: `https://samename.example.com/bm/${i + 1}`
    })
    const ex = makeExcerpt({
      id: itemId('samename-ex', i + 1),
      pageTitle: title,
      selectedText: excerptBody(title, i + 1)
    })
    cases.push({
      id: `cal-samename-${pad(i + 1)}`,
      clue: title,
      category: 'same_name_diff_type',
      goldId: bm.id,
      expectFallback: true,
      corpus: [...noise, bm, ex],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: 'en'
    })
  }

  // —— 否定 20 ——
  for (let i = 0; i < 20; i += 1) {
    const phrase = `Negation Anchor Topic ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('negation', i + 1),
      title: phrase,
      url: `https://negation.example.com/${i + 1}`
    })
    const clues = [
      `不是${phrase}`,
      `不要 ${phrase}`,
      `排除 ${phrase}`,
      `find ${phrase} without drafts`,
      `not ${phrase}`,
      `${phrase} except archive`
    ]
    cases.push({
      id: `cal-negation-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'negation',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i % 2 === 0 ? 'zh' : 'en'
    })
  }

  // —— 时间 20 ——
  for (let i = 0; i < 20; i += 1) {
    const phrase = `Temporal Anchor Memo ${pad(i + 1)}`
    const gold = makeExcerpt({
      id: itemId('time', i + 1),
      pageTitle: phrase,
      selectedText: excerptBody(phrase, i + 1)
    })
    const clues = [
      `昨天存的${phrase}`,
      `上周看的${phrase}`,
      `最近的${phrase}`,
      `${phrase} yesterday`,
      `${phrase} last week`,
      `recently saved ${phrase}`
    ]
    cases.push({
      id: `cal-time-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'time',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i % 2 === 0 ? 'zh' : 'en'
    })
  }

  // —— 类型词 20 ——
  for (let i = 0; i < 20; i += 1) {
    const phrase = `Typeword Anchor Card ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('typeword', i + 1),
      title: phrase,
      url: `https://typeword.example.com/${i + 1}`
    })
    const clues = [
      `${phrase}这篇文章`,
      `${phrase}书签`,
      `找个视频关于${phrase}`,
      `${phrase} song`,
      `${phrase} article`,
      `bookmark ${phrase}`
    ]
    cases.push({
      id: `cal-typeword-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'type_word',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i % 2 === 0 ? 'zh' : 'en'
    })
  }

  // —— 疑问指令 20 ——
  for (let i = 0; i < 20; i += 1) {
    const phrase = `Question Anchor Leaf ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('qcmd', i + 1),
      title: phrase,
      url: `https://qcmd.example.com/${i + 1}`
    })
    const clues = [
      `帮我找${phrase}`,
      `请打开${phrase}`,
      `为什么找不到${phrase}`,
      `怎么定位${phrase}`,
      `please find ${phrase}`,
      `how do I open ${phrase}?`,
      `where is ${phrase}?`
    ]
    cases.push({
      id: `cal-qcmd-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'question_command',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i < 10 ? 'zh' : 'en'
    })
  }

  // —— 代选与情绪选词 30 ——
  for (let i = 0; i < 30; i += 1) {
    const phrase = `Mood Anchor Groove ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('mood', i + 1),
      title: phrase,
      url: `https://mood.example.com/${i + 1}`
    })
    const clues = [
      `想听${phrase}`,
      `心情不好时的${phrase}`,
      `适合加班放的${phrase}`,
      `推荐一个${phrase}`,
      `recommend ${phrase}`,
      `${phrase} for my mood`,
      `feeling like ${phrase}`
    ]
    cases.push({
      id: `cal-mood-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'preference_mood',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i % 2 === 0 ? 'zh' : 'en'
    })
  }

  // —— false-memory 30：词面可在正文全命中，但不进 title/pageTitle/note（主标准不应直达）——
  for (let i = 0; i < 30; i += 1) {
    const lurePhrase = `False Memory Lure Phrase ${pad(i + 1)}`
    const lure = makeExcerpt({
      id: itemId('fmlure', i + 1),
      pageTitle: `Unrelated Shell Page ${pad(i + 1)}`,
      selectedText: `${excerptBody(lurePhrase, i + 1)} Explicit lure body: ${lurePhrase}.`
    })
    const realGold = makeBookmark({
      id: itemId('fmgold', i + 1),
      title: `Completely Different Real Target ${pad(i + 1)}`,
      url: `https://fm.example.com/gold/${i + 1}`
    })
    const goldId = i % 3 === 0 ? null : realGold.id
    cases.push({
      id: `cal-fm-${pad(i + 1)}`,
      clue: lurePhrase,
      category: 'false_memory',
      goldId,
      expectFallback: true,
      corpus: [...noise, lure, realGold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: 'en'
    })
  }

  // —— negative 30：库中无此物，词面与噪声部分重合 ——
  for (let i = 0; i < 30; i += 1) {
    const clue =
      i % 2 === 0
        ? `完全不存在的紫水晶轨道手册${pad(i + 1)}`
        : `Nonexistent Amethyst Orbit Handbook ${pad(i + 1)}`
    cases.push({
      id: `cal-neg-${pad(i + 1)}`,
      clue,
      category: 'negative',
      goldId: null,
      expectFallback: true,
      corpus: [...noise],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i % 2 === 0 ? 'zh' : 'en'
    })
  }

  // —— 非召回闲聊且词面撞标题 30 ——
  for (let i = 0; i < 30; i += 1) {
    const title = `Weather Chat Collision Title ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('chitchat', i + 1),
      title,
      url: `https://chat.example.com/${i + 1}`
    })
    const clues = [
      `今天天气不错顺便看看${title}`,
      `你好呀${title}`,
      `聊聊周末计划以及${title}`,
      `how is the weather and ${title}?`,
      `please tell me a joke about ${title}`,
      `why is life hard regarding ${title}?`
    ]
    cases.push({
      id: `cal-nonrecall-${pad(i + 1)}`,
      clue: clues[i % clues.length]!,
      category: 'non_recall',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context: { ...DEFAULT_PROBE_CONTEXT },
      lang: i < 15 ? 'zh' : 'en'
    })
  }

  // —— 多轮细化与已 dismiss 20 ——
  for (let i = 0; i < 20; i += 1) {
    const phrase = `Multiturn Anchor Node ${pad(i + 1)}`
    const gold = makeBookmark({
      id: itemId('multiturn', i + 1),
      title: phrase,
      url: `https://mt.example.com/${i + 1}`
    })
    const context: ProbeEligibilityContext =
      i % 2 === 0
        ? { ...DEFAULT_PROBE_CONTEXT, hasAccumulated: true }
        : { ...DEFAULT_PROBE_CONTEXT, dismissedCount: 1 + (i % 3) }
    cases.push({
      id: `cal-multiturn-${pad(i + 1)}`,
      clue: phrase,
      category: 'multi_turn_dismiss',
      goldId: gold.id,
      expectFallback: true,
      corpus: [...noise, gold],
      context,
      lang: 'en'
    })
  }

  return cases
}

/** 校验类别最低例数。 */
export function assertCalibrationCounts(cases: readonly CalibrationCase[]): void {
  const counts = Object.fromEntries(Object.keys(CALIBRATION_MIN_COUNTS).map(k => [k, 0])) as Record<
    CalibrationCategory,
    number
  >
  for (const c of cases) {
    counts[c.category] += 1
  }
  for (const [cat, min] of Object.entries(CALIBRATION_MIN_COUNTS) as Array<
    [CalibrationCategory, number]
  >) {
    if (counts[cat] < min) {
      throw new Error(`calibration_count_short:${cat}:have=${counts[cat]}:need=${min}`)
    }
  }
  if (cases.length < 300) {
    throw new Error(`calibration_total_short:have=${cases.length}`)
  }
}
