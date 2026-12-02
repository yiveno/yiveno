/**
 * DEV：种库后轻量断言（纯判定；无 Chrome / IDB / Recall）。
 * 结果仅供 Probe Console；不作产品证据。
 */

import { buildClusterBookmarkSeeds, buildClusterExcerptSeeds } from './corpus/clusters'
import type { RecallProbePersonaId, ResolvedProbeGenParams } from './corpus/index'
import { resolveProbeCorpora } from './corpus/index'

/** 单项断言 id（展示顺序固定）。 */
export type ProbeSeedAssertionId =
  | 'counts' // 计数对齐
  | 'mapping-integrity' // 映射无重复 / 无悬空
  | 'curated-spot-check' // 精选抽检
  | 'negatives' // 负例抽检
  | 'genparams-recorded' // genParams 已记录

export type ProbeSeedAssertionItem = {
  id: ProbeSeedAssertionId
  label: string
  pass: boolean
  detail: string
}

export type ProbeSeedAssertionResult = {
  pass: boolean
  items: ProbeSeedAssertionItem[]
  /** 种库 seedContext.corpusVersion；无上下文或旧映射为 null */
  corpusVersion: string | null
}

/** 映射 entries 按层分类计数（书签 / 摘录拆开）。 */
export type ProbeSeedAssertionEntryCounts = {
  curatedBookmark: number
  curatedExcerpt: number
  diversityBookmark: number
  diversityExcerpt: number
  noiseBookmark: number
  noiseExcerpt: number
  clusterBookmark: number
  clusterExcerpt: number
}

/** 预计算 case 结果（SW 跑 recall 后传入）。 */
export type ProbeSeedAssertionCaseResult = {
  key: string
  pass: boolean
  topPickTitle?: string
}

/** seedContext 最小面（与扩展 ProbeSeedContext 对齐）。 */
export type ProbeSeedAssertionSeedContext = {
  personas: readonly RecallProbePersonaId[]
  fillerSeed: number
  diversityBookmarkCount: number
  diversityExcerptCount: number
  noiseBookmarkCount: number
  noiseExcerptCount: number
  clusterBookmarkCount?: number
  clusterExcerptCount?: number
  genParams?: ResolvedProbeGenParams
  /** 语料版本；旧映射可缺 */
  corpusVersion?: string
}

export type ProbeSeedAssertionInput = {
  /** 映射为空 / 未播种时为 true → 五项全 fail */
  mapEmpty?: boolean
  seedContext: ProbeSeedAssertionSeedContext | null
  /** 已按 key 前缀分类的映射计数 */
  entryCounts: ProbeSeedAssertionEntryCounts
  /** key → memoryItemId */
  entries: Record<string, string>
  /** 当前库快照中的 MemoryItem id 集合 */
  libraryIds: ReadonlySet<string>
  curatedCaseResults: readonly ProbeSeedAssertionCaseResult[]
  negativeCaseResults: readonly ProbeSeedAssertionCaseResult[]
}

const ASSERTION_ORDER: readonly {
  id: ProbeSeedAssertionId
  label: string
}[] = [
  { id: 'counts', label: '计数对齐' },
  { id: 'mapping-integrity', label: '映射完整性' },
  { id: 'curated-spot-check', label: '精选抽检' },
  { id: 'negatives', label: '负例抽检' },
  { id: 'genparams-recorded', label: 'genParams 已记录' }
] as const

const GEN_PARAM_KEYS: readonly (keyof ResolvedProbeGenParams)[] = [
  'weakTitleRateBookmark',
  'weakTitleRateExcerpt',
  'noteRateBookmark',
  'noteRateExcerpt',
  'excerptSegments',
  'subjectConcentration'
] as const

/** 未播种时的五项全 fail。 */
export function emptyProbeSeedAssertionResult(detail = '尚未播种'): ProbeSeedAssertionResult {
  return {
    pass: false,
    items: ASSERTION_ORDER.map(({ id, label }) => ({
      id,
      label,
      pass: false,
      detail
    })),
    corpusVersion: null
  }
}

/**
 * 按 key 前缀（及精选语料键表）分类映射计数。
 * 前缀：noise-* / div-* / clu-*；其余对 personas 精选键表拆书签/摘录。
 */
export function countProbeMapEntriesByLayer(
  entries: Record<string, string>,
  personas: readonly RecallProbePersonaId[]
): ProbeSeedAssertionEntryCounts {
  const curatedKind = buildCuratedKeyKindMap(personas)
  const counts: ProbeSeedAssertionEntryCounts = {
    curatedBookmark: 0,
    curatedExcerpt: 0,
    diversityBookmark: 0,
    diversityExcerpt: 0,
    noiseBookmark: 0,
    noiseExcerpt: 0,
    clusterBookmark: 0,
    clusterExcerpt: 0
  }

  for (const key of Object.keys(entries)) {
    // user-sim 导入映射不计入任一层，避免污染种库断言 counts
    if (key.startsWith('usersim:')) {
      continue
    }
    if (key.startsWith('noise-bm-')) {
      counts.noiseBookmark += 1
      continue
    }
    if (key.startsWith('noise-ex-')) {
      counts.noiseExcerpt += 1
      continue
    }
    if (key.startsWith('div-bm-')) {
      counts.diversityBookmark += 1
      continue
    }
    if (key.startsWith('div-ex-')) {
      counts.diversityExcerpt += 1
      continue
    }
    if (key.startsWith('clu-bm-')) {
      counts.clusterBookmark += 1
      continue
    }
    if (key.startsWith('clu-ex-')) {
      counts.clusterExcerpt += 1
      continue
    }
    const kind = curatedKind.get(key)
    if (kind === 'excerpt') {
      counts.curatedExcerpt += 1
    } else {
      // 精选书签，或未识别键（并入书签侧便于暴露差值）
      counts.curatedBookmark += 1
    }
  }
  return counts
}

/** 从 seedContext 推导期望计数（cluster 按同 seed 重生成员数）。 */
export function expectedCountsFromSeedContext(
  seedContext: ProbeSeedAssertionSeedContext
): ProbeSeedAssertionEntryCounts {
  const curated = countCuratedFromPersonas(seedContext.personas)
  const clusterBookmarkCount = seedContext.clusterBookmarkCount ?? 0
  const clusterExcerptCount = seedContext.clusterExcerptCount ?? 0
  let clusterBookmark = 0
  let clusterExcerpt = 0
  for (const persona of seedContext.personas) {
    clusterBookmark += buildClusterBookmarkSeeds(persona, clusterBookmarkCount, {
      seed: seedContext.fillerSeed
    }).length
    clusterExcerpt += buildClusterExcerptSeeds(persona, clusterExcerptCount, {
      seed: seedContext.fillerSeed
    }).length
  }
  return {
    curatedBookmark: curated.bookmarks,
    curatedExcerpt: curated.excerpts,
    diversityBookmark: seedContext.diversityBookmarkCount,
    diversityExcerpt: seedContext.diversityExcerptCount,
    noiseBookmark: seedContext.noiseBookmarkCount,
    noiseExcerpt: seedContext.noiseExcerptCount,
    clusterBookmark,
    clusterExcerpt
  }
}

/**
 * 评估种库断言五项。
 * SW 只负责取数 / 跑 recall；判定分支全在此。
 */
export function evaluateProbeSeedAssertions(
  input: ProbeSeedAssertionInput
): ProbeSeedAssertionResult {
  if (input.mapEmpty || Object.keys(input.entries).length === 0) {
    return emptyProbeSeedAssertionResult('尚未播种')
  }

  const countsItem = evaluateCounts(input)
  const mappingItem = evaluateMappingIntegrity(input)
  const curatedItem = evaluateCuratedSpotCheck(input.curatedCaseResults)
  const negativesItem = evaluateNegatives(input.negativeCaseResults)
  const genParamsItem = evaluateGenParams(input.seedContext)

  const items = [countsItem, mappingItem, curatedItem, negativesItem, genParamsItem]
  return {
    pass: items.every(item => item.pass),
    items,
    corpusVersion: input.seedContext?.corpusVersion ?? null
  }
}

function evaluateCounts(input: ProbeSeedAssertionInput): ProbeSeedAssertionItem {
  const meta = ASSERTION_ORDER[0]!
  if (!input.seedContext) {
    return {
      id: meta.id,
      label: meta.label,
      pass: false,
      detail: '无 seedContext，无法对账计数'
    }
  }
  const expected = expectedCountsFromSeedContext(input.seedContext)
  const actual = input.entryCounts
  const diffs: string[] = []
  const fields: Array<keyof ProbeSeedAssertionEntryCounts> = [
    'curatedBookmark',
    'curatedExcerpt',
    'diversityBookmark',
    'diversityExcerpt',
    'noiseBookmark',
    'noiseExcerpt',
    'clusterBookmark',
    'clusterExcerpt'
  ]
  for (const field of fields) {
    if (expected[field] !== actual[field]) {
      diffs.push(`${field} 期望 ${expected[field]} / 实际 ${actual[field]}`)
    }
  }
  if (diffs.length === 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: true,
      detail: 'seedContext 与映射分类计数一致'
    }
  }
  return {
    id: meta.id,
    label: meta.label,
    pass: false,
    detail: diffs.join('；')
  }
}

function evaluateMappingIntegrity(input: ProbeSeedAssertionInput): ProbeSeedAssertionItem {
  const meta = ASSERTION_ORDER[1]!
  const seen = new Map<string, number>()
  let duplicateIds = 0
  let dangling = 0
  for (const memoryId of Object.values(input.entries)) {
    const next = (seen.get(memoryId) ?? 0) + 1
    seen.set(memoryId, next)
    if (next === 2) {
      duplicateIds += 1
    }
    if (!input.libraryIds.has(memoryId)) {
      dangling += 1
    }
  }
  const pass = duplicateIds === 0 && dangling === 0
  return {
    id: meta.id,
    label: meta.label,
    pass,
    detail: pass
      ? `映射 ${Object.keys(input.entries).length} 条，无重复、无悬空`
      : `重复 memoryItemId ${duplicateIds}；悬空 ${dangling}`
  }
}

function evaluateCuratedSpotCheck(
  results: readonly ProbeSeedAssertionCaseResult[]
): ProbeSeedAssertionItem {
  const meta = ASSERTION_ORDER[2]!
  if (results.length === 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: false,
      detail: '无精选抽检 case'
    }
  }
  const failed = results.filter(row => !row.pass)
  if (failed.length === 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: true,
      detail: `${results.length}/${results.length} 通过`
    }
  }
  const parts = failed.map(row => {
    const title = row.topPickTitle?.trim()
    return title ? `${row.key}（topPick: ${title}）` : row.key
  })
  return {
    id: meta.id,
    label: meta.label,
    pass: false,
    detail: `失败 ${failed.length}/${results.length}：${parts.join('；')}`
  }
}

function evaluateNegatives(
  results: readonly ProbeSeedAssertionCaseResult[]
): ProbeSeedAssertionItem {
  const meta = ASSERTION_ORDER[3]!
  if (results.length === 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: false,
      detail: '无负例抽检 case'
    }
  }
  const failed = results.filter(row => !row.pass)
  if (failed.length === 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: true,
      detail: `${results.length}/${results.length} 通过`
    }
  }
  const parts = failed.map(row => {
    const title = row.topPickTitle?.trim()
    return title ? `${row.key}（topPick: ${title}）` : row.key
  })
  return {
    id: meta.id,
    label: meta.label,
    pass: false,
    detail: `未通过：${parts.join('；')}`
  }
}

function evaluateGenParams(
  seedContext: ProbeSeedAssertionSeedContext | null
): ProbeSeedAssertionItem {
  const meta = ASSERTION_ORDER[4]!
  if (!seedContext?.genParams) {
    return {
      id: meta.id,
      label: meta.label,
      pass: false,
      detail: '旧种库，重新播种后可验'
    }
  }
  const params = seedContext.genParams
  const missing = GEN_PARAM_KEYS.filter(key => params[key] === undefined)
  if (missing.length > 0) {
    return {
      id: meta.id,
      label: meta.label,
      pass: false,
      detail: `缺字段：${missing.join(', ')}`
    }
  }
  const summary = GEN_PARAM_KEYS.map(key => `${key}=${params[key]}`).join(', ')
  return {
    id: meta.id,
    label: meta.label,
    pass: true,
    detail: summary
  }
}

function buildCuratedKeyKindMap(
  personas: readonly RecallProbePersonaId[]
): Map<string, 'bookmark' | 'excerpt'> {
  const map = new Map<string, 'bookmark' | 'excerpt'>()
  for (const corpus of resolveProbeCorpora([...personas])) {
    for (const bm of corpus.bookmarks) {
      map.set(bm.key, 'bookmark')
    }
    for (const ex of corpus.excerpts) {
      map.set(ex.key, 'excerpt')
    }
  }
  return map
}

function countCuratedFromPersonas(personas: readonly RecallProbePersonaId[]): {
  bookmarks: number
  excerpts: number
} {
  let bookmarks = 0
  let excerpts = 0
  for (const corpus of resolveProbeCorpora([...personas])) {
    bookmarks += corpus.bookmarks.length
    excerpts += corpus.excerpts.length
  }
  return { bookmarks, excerpts }
}
