<script setup lang="ts">
/**
 * DEV-only 测试工作台：写入测试数据 + 清理 + 批量探针跑分。
 * 禁止冒充 §5.9。
 */

import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import {
  DEFAULT_PROBE_GEN_PARAMS,
  RECALL_PROBE_PERSONA_ORDER,
  type RecallProbePersonaId,
  type ResolvedProbeGenParams
} from '../corpus/index'
import { DEFAULT_PROBE_FILLER_SEED } from '../corpus/prng'
import {
  BUILTIN_PROBE_DATA_RECIPES,
  compareSeedResultToRecipe,
  createCustomRecipeDraft,
  estimateCuratedCounts,
  estimateNoiseDivLayerCount,
  parseProbeDataRecipeJson,
  recipeToFormState,
  stringifyProbeDataRecipe,
  type ProbeDataRecipe,
  type ProbeRecipeCompareReport
} from '../recipe/index'
import { deleteCustomRecipe, listAllRecipes, upsertCustomRecipe } from '../recipe/recipe-storage'
import type { ProbeSeedPayload } from '../presets/seed-payload'
import {
  clearBridgeCorroborationConsoleState,
  readBridgeCorroborationConsoleState,
  readBridgeCorroborationRingConsoleState,
  type BridgeCorroborationConsoleState,
  type BridgeCorroborationRingConsoleState
} from './bridge-corroboration-console'
import {
  clearClsProbeConsoleState,
  readClsProbeConsoleState,
  type ClsProbeConsoleEntry,
  type ClsProbeConsoleState
} from './cls-probe-console'
import {
  clearWarnErrorLogConsole,
  emitProbeTestError,
  emitProbeTestWarn,
  formatWarnErrorLogConsoleLine,
  readWarnErrorLogConsole,
  type WarnErrorLogConsoleEntry
} from './warn-error-log-console'
import {
  probeCleanup,
  probeDiffRuns,
  probeExportRunHistory,
  probeGetBatchProgress,
  probeGetRun,
  probeListRuns,
  probeRunBatch,
  probeSeedAssert,
  probeSeedRecall,
  probeUsersimImport,
  probeSetWriteToken,
  probeClearWriteToken,
  probeHasWriteToken,
  probeTriggerSynthetic,
  probeGetFlushStatus,
  probeGetEnrichmentBackfillStatus,
  probeResetBaseline,
  probeInspectMemory,
  type ProbeBatchProgressView,
  type ProbeBatchReportView,
  type ProbeCleanupPayload,
  type ProbeDiffRow,
  type ProbeInspectMemoryMatchedRow,
  type ProbeRunHistorySummary,
  type ProbeSeedAssertItemView
} from './probe-console-client'
import { runDevEmbeddingSnapshotExport } from './dev-embedding-snapshot-console'

defineOptions({ name: 'ProbeConsole' })

const PERSONA_ORDER = RECALL_PROBE_PERSONA_ORDER

const busy = ref(false)
const statusLine = ref('就绪')
const lastProbeKeys = ref<string[]>([])

/** 种库断言结果（仅 Console；不作产品证据） */
const assertBusy = ref(false)
const assertItems = ref<ProbeSeedAssertItemView[]>([])
const assertPass = ref<boolean | null>(null)
/** 断言结果带出的语料版本；null=未记录；undefined=尚未跑过断言 */
const assertCorpusVersion = ref<string | null | undefined>(undefined)

const assertSummary = computed(() => {
  if (assertPass.value === null || assertItems.value.length === 0) {
    return ''
  }
  const passed = assertItems.value.filter(item => item.pass).length
  const total = assertItems.value.length
  if (assertPass.value) {
    return `断言 ${passed}/${total} 通过`
  }
  const failed = total - passed
  return `断言 ${passed}/${total} 通过 · ${failed} 项失败`
})

const assertCorpusVersionLine = computed(() => {
  if (assertCorpusVersion.value === undefined) {
    return ''
  }
  if (assertCorpusVersion.value === null) {
    return '语料版本：未记录'
  }
  return `语料版本：${assertCorpusVersion.value}`
})

const seedPersonas = ref<string[]>(['researcher', 'creator', 'developer'])
const seedReplace = ref(false)
const diversityBookmarkCount = ref(80)
const diversityExcerptCount = ref(40)
const noiseBookmarkCount = ref(40)
const noiseExcerptCount = ref(20)
/** 每画像混淆组数；Console 缺省 2 */
const clusterBookmarkCount = ref(2)
const clusterExcerptCount = ref(2)
const chromeBookmarkSync = ref<'all' | 'curated_only'>('all')
const enrichCurated = ref(false)
const fillerSeed = ref(DEFAULT_PROBE_FILLER_SEED)
/** diversity 过程参数（初值 = 缺省） */
const weakTitleRateBookmark = ref(DEFAULT_PROBE_GEN_PARAMS.weakTitleRateBookmark)
const weakTitleRateExcerpt = ref(DEFAULT_PROBE_GEN_PARAMS.weakTitleRateExcerpt)
const noteRateBookmark = ref(DEFAULT_PROBE_GEN_PARAMS.noteRateBookmark)
const noteRateExcerpt = ref(DEFAULT_PROBE_GEN_PARAMS.noteRateExcerpt)
const excerptSegments = ref<1 | 2 | 3>(DEFAULT_PROBE_GEN_PARAMS.excerptSegments)
const subjectConcentration = ref(DEFAULT_PROBE_GEN_PARAMS.subjectConcentration)

function currentGenParams(): ResolvedProbeGenParams {
  const segmentsRaw = Number(excerptSegments.value)
  const segments: 1 | 2 | 3 =
    segmentsRaw === 1 || segmentsRaw === 2 || segmentsRaw === 3
      ? segmentsRaw
      : DEFAULT_PROBE_GEN_PARAMS.excerptSegments
  return {
    weakTitleRateBookmark: weakTitleRateBookmark.value,
    weakTitleRateExcerpt: weakTitleRateExcerpt.value,
    noteRateBookmark: noteRateBookmark.value,
    noteRateExcerpt: noteRateExcerpt.value,
    excerptSegments: segments,
    subjectConcentration: subjectConcentration.value
  }
}

function applyGenParams(params: ResolvedProbeGenParams): void {
  weakTitleRateBookmark.value = params.weakTitleRateBookmark
  weakTitleRateExcerpt.value = params.weakTitleRateExcerpt
  noteRateBookmark.value = params.noteRateBookmark
  noteRateExcerpt.value = params.noteRateExcerpt
  excerptSegments.value = params.excerptSegments
  subjectConcentration.value = params.subjectConcentration
}

const recipeCatalog = ref<ProbeDataRecipe[]>([...BUILTIN_PROBE_DATA_RECIPES])
const selectedRecipeId = ref('curated-clean')
const recipeSaveLabel = ref('')
const recipeSaveId = ref('')
const recipeJsonText = ref('')
const lastRecipeCompare = ref<ProbeRecipeCompareReport | null>(null)
const activeRecipeLabel = ref('')
const showJsonPanel = ref(false)

/** 清理选项（初始全部未勾选 = 安全态） */
const cleanNoiseOrDiversity = ref(false)
const cleanCuratedProbe = ref(false)
const cleanAllMemory = ref(false)
const cleanTypes = ref<'all' | 'bookmark' | 'text_excerpt'>('all')
const cleanRemoveProbeFolder = ref(false)
const cleanWipeChromeChildren = ref(false)

/** 清理二次确认面板（dryRun 预览） */
type CleanupPreviewView = {
  wouldPurgeBookmarkCount: number
  wouldPurgeExcerptCount: number
  keptCount: number
  probeFolderNodeCount: number
  bookmarkBarChildCount: number
  wouldRemoveProbeFolder: boolean
  wouldPurgeBehaviorStatsCount: number
}
const cleanupConfirmOpen = ref(false)
const cleanupPreview = ref<CleanupPreviewView | null>(null)
/** 预览时锁定的 payload；确认执行只用此快照，避免与面板计数脱节 */
const cleanupPreviewPayload = ref<ProbeCleanupPayload | null>(null)

/** user-sim 可见包导入（仅 DEV 机制验证；不作产品证据） */
const usersimMemoryFileName = ref('')
const usersimBehaviorFileName = ref('')
const usersimMemoryJson = ref<unknown | null>(null)
const usersimBehaviorJson = ref<unknown | null>(null)
const usersimImportResultLine = ref('')

/** 批量探针跑分区 */
const runBusy = ref(false)
const runProgress = ref<ProbeBatchProgressView | null>(null)
const lastRunReport = ref<ProbeBatchReportView | null>(null)
const lastRunId = ref('')
const runHistory = ref<ProbeRunHistorySummary[]>([])
const diffBeforeRunId = ref('')
const diffAfterRunId = ref('')
const lastDiffRows = ref<ProbeDiffRow[]>([])
let progressPollTimer: ReturnType<typeof setInterval> | null = null

const selectedRecipe = computed(() =>
  recipeCatalog.value.find(recipe => recipe.id === selectedRecipeId.value)
)

const runAggregateLine = computed(() => {
  const agg = lastRunReport.value?.aggregates
  if (!agg) {
    return ''
  }
  const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`
  const clueTypeBits = Object.entries(agg.byClueType ?? {})
    .map(([type, stats]) => {
      const judged = stats.top1 + stats.in_topk + stats.miss
      const rate = judged === 0 ? 0 : stats.top1 / judged
      return `${type} ${pct(rate)}`
    })
    .join(' · ')
  const clusterBit =
    agg.clusters && agg.clusters.total > 0
      ? ` · cluster anyHit ${pct(agg.clusters.anyHitRate)} preferredTop1 ${pct(agg.clusters.preferredTop1Rate)}`
      : ''
  const negBit =
    agg.negatives && agg.negatives.total > 0
      ? ` · neg FP ${pct(agg.negatives.falsePositiveRate)} (n=${agg.negatives.total})`
      : ''
  const clueBit = clueTypeBits ? ` · byType[${clueTypeBits}]` : ''
  return `top1 ${pct(agg.top1Rate)} · in-top3 ${pct(agg.inTop3Rate)} · miss ${pct(agg.missRate)} · unmapped ${agg.unmappedCount} · p50 ${Math.round(agg.latencyMs.p50)}ms · p95 ${Math.round(agg.latencyMs.p95)}ms · n=${agg.total}${clueBit}${clusterBit}${negBit}`
})

const recipeEstimate = computed(() => {
  const personas = seedPersonas.value.filter((id): id is RecallProbePersonaId =>
    PERSONA_ORDER.includes(id as RecallProbePersonaId)
  )
  const curated = estimateCuratedCounts(
    personas.length > 0 ? personas : ['researcher', 'creator', 'developer']
  )
  const noiseDiv = estimateNoiseDivLayerCount({
    diversityBookmarkCount: diversityBookmarkCount.value,
    diversityExcerptCount: diversityExcerptCount.value,
    noiseBookmarkCount: noiseBookmarkCount.value,
    noiseExcerptCount: noiseExcerptCount.value
  })
  return {
    curatedBookmarks: curated.bookmarks,
    curatedExcerpts: curated.excerpts,
    curatedKeys: curated.keys.length,
    noiseDiv
  }
})

function currentFormState() {
  return {
    personas: seedPersonas.value.filter((id): id is RecallProbePersonaId =>
      PERSONA_ORDER.includes(id as RecallProbePersonaId)
    ),
    replace: seedReplace.value,
    diversityBookmarkCount: diversityBookmarkCount.value,
    diversityExcerptCount: diversityExcerptCount.value,
    noiseBookmarkCount: noiseBookmarkCount.value,
    noiseExcerptCount: noiseExcerptCount.value,
    clusterBookmarkCount: clusterBookmarkCount.value,
    clusterExcerptCount: clusterExcerptCount.value,
    chromeBookmarkSync: chromeBookmarkSync.value,
    enrichCurated: enrichCurated.value,
    fillerSeed: fillerSeed.value,
    genParams: currentGenParams()
  }
}

function applyFormState(form: ReturnType<typeof currentFormState>): void {
  seedPersonas.value = [...form.personas]
  seedReplace.value = form.replace
  diversityBookmarkCount.value = form.diversityBookmarkCount
  diversityExcerptCount.value = form.diversityExcerptCount
  noiseBookmarkCount.value = form.noiseBookmarkCount
  noiseExcerptCount.value = form.noiseExcerptCount
  clusterBookmarkCount.value = form.clusterBookmarkCount
  clusterExcerptCount.value = form.clusterExcerptCount
  chromeBookmarkSync.value = form.chromeBookmarkSync
  enrichCurated.value = form.enrichCurated
  fillerSeed.value = form.fillerSeed
  applyGenParams(form.genParams)
}

function setStatus(text: string): void {
  statusLine.value = text
}

function refreshRecipeCatalog(): void {
  try {
    recipeCatalog.value = listAllRecipes()
  } catch {
    recipeCatalog.value = [...BUILTIN_PROBE_DATA_RECIPES]
  }
}

function findRecipe(id: string): ProbeDataRecipe | undefined {
  return recipeCatalog.value.find(recipe => recipe.id === id)
}

function loadRecipeToForm(recipe: ProbeDataRecipe): void {
  applyFormState(recipeToFormState(recipe))
  selectedRecipeId.value = recipe.id
  activeRecipeLabel.value = recipe.label
  recipeJsonText.value = stringifyProbeDataRecipe(recipe)
  lastRecipeCompare.value = null
  setStatus(`已载入「${recipe.label}」`)
}

function onSelectRecipe(): void {
  const recipe = findRecipe(selectedRecipeId.value)
  if (!recipe) {
    setStatus('未找到预设')
    return
  }
  loadRecipeToForm(recipe)
}

async function runSelectedRecipe(): Promise<void> {
  const recipe = findRecipe(selectedRecipeId.value)
  if (!recipe) {
    setStatus('未找到预设')
    return
  }
  loadRecipeToForm(recipe)
  const personasOverride =
    recipe.id === 'append-curated' ? (seedPersonas.value as RecallProbePersonaId[]) : undefined
  const payload = {
    ...recipe.seed,
    ...(personasOverride !== undefined ? { personas: personasOverride } : {}),
    fillerSeed: fillerSeed.value,
    genParams: currentGenParams(),
    recipeId: recipe.id
  }
  await runSeedWithPayload(payload, {
    label: recipe.label,
    recipe
  })
}

function saveFormAsRecipe(): void {
  const label = recipeSaveLabel.value.trim() || `自定义 ${new Date().toLocaleString()}`
  const id =
    recipeSaveId.value.trim() ||
    `custom-${label
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/gi, '-')
      .slice(0, 40)}-${Date.now()}`
  try {
    const draft = createCustomRecipeDraft({
      id,
      label,
      hint: '本机保存的测试数据预设',
      form: currentFormState()
    })
    upsertCustomRecipe(draft)
    refreshRecipeCatalog()
    selectedRecipeId.value = draft.id
    recipeJsonText.value = stringifyProbeDataRecipe(draft)
    recipeSaveLabel.value = ''
    recipeSaveId.value = ''
    setStatus(`已保存「${draft.label}」`)
  } catch (error) {
    setStatus(`保存失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function deleteSelectedCustomRecipe(): void {
  const recipe = findRecipe(selectedRecipeId.value)
  if (!recipe || recipe.source !== 'custom') {
    setStatus('只能删除本机自定义预设')
    return
  }
  deleteCustomRecipe(recipe.id)
  refreshRecipeCatalog()
  selectedRecipeId.value = 'curated-clean'
  const builtin = findRecipe('curated-clean')
  if (builtin) {
    loadRecipeToForm(builtin)
  }
  setStatus(`已删除预设 ${recipe.id}`)
}

function exportSelectedRecipe(): void {
  const recipe = findRecipe(selectedRecipeId.value)
  if (!recipe) {
    setStatus('未找到预设')
    return
  }
  recipeJsonText.value = stringifyProbeDataRecipe(recipe)
  showJsonPanel.value = true
  setStatus(`已导出「${recipe.label}」`)
}

function importRecipeFromJson(): void {
  try {
    const recipe = parseProbeDataRecipeJson(recipeJsonText.value)
    if (recipe.source === 'builtin' || BUILTIN_PROBE_DATA_RECIPES.some(b => b.id === recipe.id)) {
      loadRecipeToForm(recipe)
      setStatus(`已载入只读预设「${recipe.label}」`)
      return
    }
    const saved = upsertCustomRecipe({ ...recipe, source: 'custom' })
    refreshRecipeCatalog()
    const latest = saved[0]
    if (latest) {
      loadRecipeToForm(latest)
    }
    setStatus(`已导入并保存「${recipe.label}」`)
  } catch (error) {
    setStatus(`导入失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function togglePersona(id: string): void {
  if (seedPersonas.value.includes(id)) {
    seedPersonas.value = seedPersonas.value.filter(p => p !== id)
  } else {
    seedPersonas.value = [...seedPersonas.value, id]
  }
}

async function runSeedWithPayload(
  partial: Partial<ProbeSeedPayload>,
  options: {
    label: string
    recipe?: ProbeDataRecipe
  }
): Promise<void> {
  if (seedPersonas.value.length === 0 && !partial.personas) {
    setStatus('至少选一个精选主题包')
    return
  }

  const payload: Partial<ProbeSeedPayload> = {
    ...partial,
    personas: (partial.personas ?? seedPersonas.value) as NonNullable<ProbeSeedPayload['personas']>,
    recipeId: partial.recipeId ?? options.recipe?.id ?? selectedRecipeId.value
  }

  busy.value = true
  setStatus(`写入中：${options.label}…`)
  try {
    const res = await probeSeedRecall(payload)
    if (!res.ok) {
      setStatus(`写入失败：${res.errorCode} ${res.error ?? ''}`)
      lastRecipeCompare.value = null
      return
    }
    lastProbeKeys.value = res.probeKeys.slice(0, 40)
    if (options.recipe) {
      lastRecipeCompare.value = compareSeedResultToRecipe(options.recipe, {
        persona: res.persona,
        bookmarkCount: res.bookmarkCount,
        excerptCount: res.excerptCount,
        diversityBookmarkCount: res.diversityBookmarkCount,
        diversityExcerptCount: res.diversityExcerptCount,
        noiseBookmarkCount: res.noiseBookmarkCount,
        noiseExcerptCount: res.noiseExcerptCount,
        chromeBookmarkSync: res.chromeBookmarkSync,
        probeKeys: res.probeKeys
      })
      activeRecipeLabel.value = options.recipe.label
    } else {
      lastRecipeCompare.value = null
    }
    const compareHint =
      lastRecipeCompare.value === null
        ? ''
        : lastRecipeCompare.value.ok
          ? ' · 对照✓'
          : ' · 对照有偏差'
    const replaceHint = payload.replace === true ? ' · 已先清空' : ''
    setStatus(
      `${options.label}完成 · 书签 ${res.bookmarkCount} · 摘录 ${res.excerptCount} · 半仿真 书签 ${res.diversityBookmarkCount} · 摘录 ${res.diversityExcerptCount} · 干扰 书签 ${res.noiseBookmarkCount} · 摘录 ${res.noiseExcerptCount} · 混淆组 书签 ${res.clusterBookmarkCount ?? 0} · 摘录 ${res.clusterExcerptCount ?? 0} · 精选键 ${res.probeKeys.length} · 映射 ${res.mappedCount}${compareHint}${replaceHint}`
    )
    // 播种成功后自动跑轻量断言（失败不回滚种库）
    await runSeedAssertions({ statusPrefix: options.label })
  } finally {
    busy.value = false
  }
}

/** 种库断言：busy 禁用；状态行跟随等待态口径。 */
async function runSeedAssertions(options?: { statusPrefix?: string }): Promise<void> {
  if (assertBusy.value) {
    return
  }
  assertBusy.value = true
  const prefix = options?.statusPrefix ? `${options.statusPrefix} · ` : ''
  setStatus(`${prefix}断言中…`)
  try {
    const res = await probeSeedAssert()
    if (!res.ok) {
      assertPass.value = false
      assertItems.value = []
      assertCorpusVersion.value = undefined
      setStatus(`${prefix}断言失败：${res.errorCode ?? ''} ${res.error ?? ''}`.trim())
      return
    }
    assertPass.value = res.pass
    assertItems.value = res.items
    assertCorpusVersion.value = res.corpusVersion
    const passed = res.items.filter(item => item.pass).length
    const total = res.items.length
    setStatus(
      res.pass
        ? `${prefix}断言 ${passed}/${total} 通过`
        : `${prefix}断言 ${passed}/${total} 通过 · ${total - passed} 项失败`
    )
  } finally {
    assertBusy.value = false
  }
}

async function runCustomSeed(): Promise<void> {
  await runSeedWithPayload(
    {
      replace: seedReplace.value,
      personas: seedPersonas.value as NonNullable<ProbeSeedPayload['personas']>,
      diversityBookmarkCount: diversityBookmarkCount.value,
      diversityExcerptCount: diversityExcerptCount.value,
      noiseBookmarkCount: noiseBookmarkCount.value,
      noiseExcerptCount: noiseExcerptCount.value,
      clusterBookmarkCount: clusterBookmarkCount.value,
      clusterExcerptCount: clusterExcerptCount.value,
      chromeBookmarkSync: chromeBookmarkSync.value,
      enrichCurated: enrichCurated.value,
      fillerSeed: fillerSeed.value,
      genParams: currentGenParams()
    },
    {
      label: '按参数写入'
    }
  )
}

function reshuffleFillerSeed(): void {
  fillerSeed.value = (Date.now() ^ (Math.floor(Math.random() * 0xffff_ffff) >>> 0)) >>> 0
  setStatus(`已换随机种子 ${fillerSeed.value}`)
}

function currentCleanupPayload(): ProbeCleanupPayload {
  return {
    noiseOrDiversity: cleanNoiseOrDiversity.value,
    curatedProbe: cleanCuratedProbe.value,
    allMemory: cleanAllMemory.value,
    types: cleanTypes.value,
    removeProbeFolder: cleanRemoveProbeFolder.value,
    wipeChromeBookmarkChildren: cleanWipeChromeChildren.value
  }
}

/** 关闭确认面板并清空预览/快照（不改复选框）。 */
function clearCleanupPreviewState(): void {
  cleanupConfirmOpen.value = false
  cleanupPreview.value = null
  cleanupPreviewPayload.value = null
}

/** 执行结束（成功或失败）后回安全态。 */
function resetCleanupSafeState(): void {
  // 先清快照，避免下方复位复选框触发「选项已变更」覆盖完成文案
  clearCleanupPreviewState()
  cleanNoiseOrDiversity.value = false
  cleanCuratedProbe.value = false
  cleanAllMemory.value = false
  cleanRemoveProbeFolder.value = false
  cleanWipeChromeChildren.value = false
  cleanTypes.value = 'all'
}

function cancelCleanupConfirm(): void {
  clearCleanupPreviewState()
  setStatus('已取消清理预览（选项未改）')
}

/** 面板打开期间改任一清理选项 → 作废预览，须重新预览。 */
watch(
  [
    cleanNoiseOrDiversity,
    cleanCuratedProbe,
    cleanAllMemory,
    cleanTypes,
    cleanRemoveProbeFolder,
    cleanWipeChromeChildren
  ],
  () => {
    if (!cleanupConfirmOpen.value && cleanupPreviewPayload.value == null) {
      return
    }
    clearCleanupPreviewState()
    setStatus('选项已变更，请重新预览')
  }
)

/** 预设按钮只勾选，不执行。 */
function applyCleanupNoisePreset(): void {
  cleanNoiseOrDiversity.value = true
  cleanCuratedProbe.value = false
  cleanAllMemory.value = false
  cleanRemoveProbeFolder.value = true
  cleanWipeChromeChildren.value = false
  clearCleanupPreviewState()
  setStatus('已选择预设「清除半仿真与干扰」，尚未执行。点「按选项清理」先预览计数。')
}

function applyCleanupAllProbePreset(): void {
  cleanNoiseOrDiversity.value = true
  cleanCuratedProbe.value = true
  cleanAllMemory.value = false
  cleanRemoveProbeFolder.value = true
  cleanWipeChromeChildren.value = false
  clearCleanupPreviewState()
  setStatus('已选择预设「清除全部测试条目」，尚未执行。点「按选项清理」先预览计数。')
}

function applyCleanupAllMemoryPreset(): void {
  cleanNoiseOrDiversity.value = false
  cleanCuratedProbe.value = false
  cleanAllMemory.value = true
  cleanRemoveProbeFolder.value = false
  cleanWipeChromeChildren.value = true
  clearCleanupPreviewState()
  setStatus('已选择预设「清空整库」，尚未执行。点「按选项清理」先预览计数。')
}

/** 「按选项清理」：先 dryRun 预览，再出确认面板。 */
async function runCleanupCustom(): Promise<void> {
  const payload = currentCleanupPayload()
  if (!payload.allMemory && !payload.noiseOrDiversity && !payload.curatedProbe) {
    setStatus('至少选一类：半仿真与干扰、手写精选测试条目，或整库')
    return
  }
  busy.value = true
  setStatus('预览清理计数…')
  try {
    const res = await probeCleanup({ ...payload, dryRun: true })
    if (!res.ok) {
      setStatus(`预览失败：${res.errorCode} ${res.error ?? ''}`)
      return
    }
    if (!res.dryRun) {
      setStatus('预览失败：响应非 dryRun')
      return
    }
    cleanupPreviewPayload.value = { ...payload }
    cleanupPreview.value = {
      wouldPurgeBookmarkCount: res.wouldPurgeBookmarkCount,
      wouldPurgeExcerptCount: res.wouldPurgeExcerptCount,
      keptCount: res.keptCount,
      probeFolderNodeCount: res.probeFolderNodeCount,
      bookmarkBarChildCount: res.bookmarkBarChildCount,
      wouldRemoveProbeFolder: res.wouldRemoveProbeFolder,
      wouldPurgeBehaviorStatsCount: res.wouldPurgeBehaviorStatsCount
    }
    cleanupConfirmOpen.value = true
    setStatus('已预览计数，请确认后执行')
  } finally {
    busy.value = false
  }
}

/** 确认面板「确认清理」：仅执行预览快照 payload。 */
async function confirmCleanupExecute(): Promise<void> {
  const payload = cleanupPreviewPayload.value
  if (payload == null) {
    clearCleanupPreviewState()
    setStatus('尚未预览或预览已失效，请重新预览')
    return
  }
  busy.value = true
  setStatus('清理中：按选项清理…')
  try {
    const res = await probeCleanup(payload)
    if (!res.ok) {
      setStatus(`清理失败：${res.errorCode} ${res.error ?? ''}`)
      return
    }
    if (res.dryRun) {
      setStatus('清理失败：响应为 dryRun，未执行写入')
      return
    }
    const wipeHint =
      res.wipedChromeFolders > 0
        ? `清空书签栏子树：${res.wipedChromeFolders} 个顶层子项`
        : '清空书签栏子树：未清空'
    setStatus(
      `按选项清理完成 · 已删书签 ${res.purgedBookmarkCount} · 已删摘录 ${res.purgedExcerptCount} · 保留 ${res.keptCount} · 移除种库主题文件夹：${res.removedChromeProbeFolder ? '是' : '否'} · ${wipeHint}`
    )
  } finally {
    resetCleanupSafeState()
    busy.value = false
  }
}

function readJsonFile(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)))
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
    reader.onerror = () => {
      reject(new Error(`读取文件失败：${file.name}`))
    }
    reader.readAsText(file)
  })
}

async function onUsersimMemoryFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  usersimImportResultLine.value = ''
  if (!file) {
    usersimMemoryFileName.value = ''
    usersimMemoryJson.value = null
    return
  }
  try {
    usersimMemoryJson.value = await readJsonFile(file)
    usersimMemoryFileName.value = file.name
    setStatus(`已载入 memory-items：${file.name}`)
  } catch (error) {
    usersimMemoryJson.value = null
    usersimMemoryFileName.value = ''
    setStatus(`memory-items 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

async function onUsersimBehaviorFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  usersimImportResultLine.value = ''
  if (!file) {
    usersimBehaviorFileName.value = ''
    usersimBehaviorJson.value = null
    return
  }
  try {
    usersimBehaviorJson.value = await readJsonFile(file)
    usersimBehaviorFileName.value = file.name
    setStatus(`已载入 behavior-stats：${file.name}`)
  } catch (error) {
    usersimBehaviorJson.value = null
    usersimBehaviorFileName.value = ''
    setStatus(`behavior-stats 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

/** 导入 user-sim 可见包；busy 防重复。 */
async function runUsersimImport(): Promise<void> {
  if (busy.value || runBusy.value || assertBusy.value) {
    return
  }
  if (usersimMemoryJson.value == null) {
    setStatus('请先选择 visible/memory-items.json')
    return
  }
  busy.value = true
  usersimImportResultLine.value = ''
  setStatus('导入 user-sim 可见包…')
  try {
    const res = await probeUsersimImport({
      memoryItems: usersimMemoryJson.value,
      ...(usersimBehaviorJson.value != null ? { behaviorStats: usersimBehaviorJson.value } : {})
    })
    if (!res.ok) {
      const err = res.error ?? res.errorCode ?? '未知错误'
      usersimImportResultLine.value = `导入失败：${err}`
      setStatus(`user-sim 导入失败：${err}`)
      return
    }
    usersimImportResultLine.value = `书签 ${res.importedBookmarks} · 摘录 ${res.importedExcerpts} · 跳过已删 ${res.skippedDeleted} · 跳过已有 ${res.skippedExisting} · 映射新增 ${res.mappedAdded} · 行为统计写入 ${res.behaviorStatsImported} · 行为统计跳过 ${res.behaviorStatsSkipped}`
    setStatus(`user-sim 导入完成 · ${usersimImportResultLine.value}`)
  } finally {
    busy.value = false
  }
}

function stopProgressPoll(): void {
  if (progressPollTimer !== null) {
    clearInterval(progressPollTimer)
    progressPollTimer = null
  }
}

function startProgressPoll(): void {
  stopProgressPoll()
  progressPollTimer = setInterval(() => {
    void (async () => {
      const res = await probeGetBatchProgress()
      if (res.ok) {
        runProgress.value = res.progress
      }
    })()
  }, 300)
}

async function refreshRunHistory(): Promise<void> {
  const res = await probeListRuns()
  if (!res.ok) {
    setStatus(`读取运行历史失败：${res.errorCode} ${res.error ?? ''}`)
    return
  }
  runHistory.value = res.runs
  if (!diffBeforeRunId.value && res.runs[1]) {
    diffBeforeRunId.value = res.runs[1].runId
  }
  if (!diffAfterRunId.value && res.runs[0]) {
    diffAfterRunId.value = res.runs[0].runId
  }
}

function formatHistoryCorpusVersion(version: string | null | undefined): string {
  return version && version.length > 0 ? version : '—'
}

function formatHistorySeed(seed: number | null | undefined): string {
  return typeof seed === 'number' && Number.isFinite(seed) ? String(seed) : '—'
}

/** 下载全部运行历史为 probe-run-history.json。 */
async function exportRunHistory(): Promise<void> {
  if (runHistory.value.length === 0) {
    return
  }
  setStatus('导出运行记录中…')
  const res = await probeExportRunHistory()
  if (!res.ok) {
    setStatus(`导出运行记录失败：${res.errorCode} ${res.error ?? ''}`)
    return
  }
  const blob = new Blob([JSON.stringify(res.runs, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'probe-run-history.json'
  anchor.click()
  URL.revokeObjectURL(url)
  setStatus(`已导出运行记录 ${res.runs.length} 条`)
}

async function runProbeBatchFromForm(): Promise<void> {
  if (busy.value || runBusy.value) {
    return
  }
  runBusy.value = true
  lastDiffRows.value = []
  setStatus('批量探针运行中…')
  startProgressPoll()
  try {
    const personas = seedPersonas.value.filter((id): id is RecallProbePersonaId =>
      PERSONA_ORDER.includes(id as RecallProbePersonaId)
    )
    const res = await probeRunBatch({
      recipeId: selectedRecipeId.value || 'adhoc',
      fillerSeed: fillerSeed.value,
      personas: personas.length > 0 ? personas : undefined,
      diversityBookmarkCount: diversityBookmarkCount.value,
      diversityExcerptCount: diversityExcerptCount.value,
      clusterBookmarkCount: clusterBookmarkCount.value,
      clusterExcerptCount: clusterExcerptCount.value,
      includeNegatives: true
    })
    if (!res.ok) {
      setStatus(`批量探针失败：${res.errorCode} ${res.error ?? ''}`)
      return
    }
    lastRunId.value = res.runId
    lastRunReport.value = res.report
    diffAfterRunId.value = res.runId
    await refreshRunHistory()
    setStatus(`批量探针完成 · ${runAggregateLine.value} · ${res.runId}`)
  } finally {
    stopProgressPoll()
    const progressRes = await probeGetBatchProgress()
    if (progressRes.ok) {
      runProgress.value = progressRes.progress
    }
    runBusy.value = false
  }
}

async function loadHistoryRun(runId: string): Promise<void> {
  const res = await probeGetRun(runId)
  if (!res.ok) {
    setStatus(`读取运行失败：${res.errorCode} ${res.error ?? ''}`)
    return
  }
  lastRunId.value = res.runId
  lastRunReport.value = res.report
  setStatus(`已载入运行 ${res.runId}`)
}

async function runSelectedDiff(): Promise<void> {
  if (!diffBeforeRunId.value || !diffAfterRunId.value) {
    setStatus('请选择两次运行再 diff')
    return
  }
  if (diffBeforeRunId.value === diffAfterRunId.value) {
    setStatus('diff 需要两个不同的运行 id')
    return
  }
  const res = await probeDiffRuns(diffBeforeRunId.value, diffAfterRunId.value)
  if (!res.ok) {
    setStatus(`diff 失败：${res.errorCode} ${res.error ?? ''}`)
    return
  }
  lastDiffRows.value = res.rows
  setStatus(`已对比 ${res.beforeRunId} → ${res.afterRunId}`)
}

function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

function formatDelta(delta: number, metric: string): string {
  const isRate = metric.endsWith('Rate')
  if (isRate) {
    const sign = delta > 0 ? '+' : ''
    return `${sign}${(delta * 100).toFixed(1)}pp`
  }
  const sign = delta > 0 ? '+' : ''
  return `${sign}${Number.isInteger(delta) ? delta : delta.toFixed(1)}`
}

/** 中继写令牌 / synthetic / 基线（固定槽，不因状态重排） */
const relayTokenInput = ref('')
const relayTokenConfigured = ref(false)
const relayBusy = ref(false)
const relayStatusLine = ref('—')

/** enrichment 回填进度（只读；生产包不含本 Console） */
const enrichmentBackfillLine = ref('—')

async function refreshEnrichmentBackfillStatus(): Promise<void> {
  const res = await probeGetEnrichmentBackfillStatus()
  if (res.ok) {
    enrichmentBackfillLine.value = res.statusLine
    return
  }
  enrichmentBackfillLine.value = `不可用：${res.errorCode ?? ''}`
}

async function refreshRelayTokenStatus(): Promise<void> {
  const res = await probeGetFlushStatus()
  if (res.ok) {
    relayTokenConfigured.value = res.tokenConfigured
    const tokenBit = res.tokenConfigured ? '写令牌已配置' : '未配置写令牌'
    relayStatusLine.value = `${tokenBit} · ${res.statusLine}`
    return
  }
  const fallback = await probeHasWriteToken()
  if (fallback.ok) {
    relayTokenConfigured.value = fallback.configured
    relayStatusLine.value = fallback.configured
      ? `写令牌已配置 · ${fallback.statusLine ?? '—'}`
      : '未配置写令牌（请先录入）'
  } else {
    relayStatusLine.value = `状态不可用：${res.errorCode ?? fallback.errorCode ?? ''}`
  }
}

async function saveRelayWriteToken(): Promise<void> {
  relayBusy.value = true
  try {
    const res = await probeSetWriteToken(relayTokenInput.value)
    relayTokenInput.value = ''
    if (!res.ok) {
      relayStatusLine.value = `录入失败：${res.errorCode ?? ''}`
      return
    }
    await refreshRelayTokenStatus()
    setStatus('写令牌已保存并回读确认（仅 SW）')
  } finally {
    relayBusy.value = false
  }
}

async function clearRelayWriteToken(): Promise<void> {
  relayBusy.value = true
  try {
    const res = await probeClearWriteToken()
    if (!res.ok) {
      relayStatusLine.value = `清除失败：${res.errorCode ?? ''}`
      return
    }
    await refreshRelayTokenStatus()
    setStatus('写令牌已清除')
  } finally {
    relayBusy.value = false
  }
}

async function triggerSyntheticProbe(): Promise<void> {
  relayBusy.value = true
  try {
    const res = await probeTriggerSynthetic()
    if (!res.ok) {
      const code = res.errorCode ?? 'UNKNOWN'
      const detail = 'error' in res && typeof res.error === 'string' ? res.error : ''
      const classify =
        code === 'UNKNOWN_MESSAGE_TYPE'
          ? '未知消息类型'
          : code === 'MESSAGE_HANDLER_FAILED'
            ? 'handler 抛错'
            : code === 'MESSAGE_NO_RESPONSE'
              ? '回执超时/无响应'
              : code === 'MESSAGE_SEND_FAILED'
                ? '发送失败'
                : code === 'NO_WRITE_TOKEN'
                  ? '无写令牌'
                  : code
      const line =
        res.statusLine ??
        (code === 'NO_WRITE_TOKEN'
          ? '请先录入写令牌，再触发测试探针'
          : `synthetic 失败：${classify}${detail ? ` · ${detail}` : ''}`)
      relayStatusLine.value = line
      setStatus(line)
      return
    }
    const when = new Date(res.triggeredAt).toISOString()
    const flushBit = res.flushFailed
      ? `flush失败 ${res.failureKind ?? 'unknown'} 队列=${res.queuePending}`
      : `flush成功 sent=${res.sent} 队列=${res.queuePending}`
    relayStatusLine.value = `synthetic ${res.triggerId} · events=${res.eventCount} · ${when} · ${flushBit} · ${res.statusLine}`
    setStatus(`synthetic ${res.triggerId} · ${flushBit}`)
  } finally {
    relayBusy.value = false
  }
}

async function resetProbeBaseline(): Promise<void> {
  relayBusy.value = true
  try {
    const res = await probeResetBaseline()
    if (!res.ok) {
      relayStatusLine.value = `重置失败：${res.errorCode ?? ''}`
      return
    }
    relayStatusLine.value = `基线已重置 · buildId=${res.buildId}`
    setStatus(`验收基线已重置 · buildId=${res.buildId}`)
  } finally {
    relayBusy.value = false
  }
}

/** DEV CLS 探针会话态（扩展页 → SW 聚合 → storage.session 镜像） */
const clsProbeState = ref<ClsProbeConsoleState>({ entries: [], cumulativeScore: 0 })
const clsProbeBusy = ref(false)

const clsProbeScoredCount = computed(
  () => clsProbeState.value.entries.filter(e => !e.hadRecentInput).length
)

const clsProbeRecent = computed((): ClsProbeConsoleEntry[] =>
  [...clsProbeState.value.entries].slice(-12).reverse()
)

async function refreshClsProbe(): Promise<void> {
  clsProbeBusy.value = true
  try {
    clsProbeState.value = await readClsProbeConsoleState()
  } finally {
    clsProbeBusy.value = false
  }
}

async function clearClsProbe(): Promise<void> {
  clsProbeBusy.value = true
  try {
    clsProbeState.value = await clearClsProbeConsoleState()
    setStatus('CLS 探针已清零')
  } finally {
    clsProbeBusy.value = false
  }
}

function formatClsValue(v: number): string {
  return v.toFixed(4)
}

/** DEV bridge/content 佐证判定（最近一次 Recall） */
const bridgeCorrState = ref<BridgeCorroborationConsoleState>({
  at: null,
  contentTerms: [],
  bridgeTerms: [],
  candidates: []
})
const bridgeCorrBusy = ref(false)
const bridgeCorrRing = ref<BridgeCorroborationRingConsoleState>({ entries: [] })
const bridgeCorrRingBusy = ref(false)
const bridgeCorrRingCopyStatus = ref('')

async function refreshBridgeCorroboration(): Promise<void> {
  bridgeCorrBusy.value = true
  try {
    bridgeCorrState.value = await readBridgeCorroborationConsoleState()
  } finally {
    bridgeCorrBusy.value = false
  }
}

async function clearBridgeCorroboration(): Promise<void> {
  bridgeCorrBusy.value = true
  try {
    bridgeCorrState.value = await clearBridgeCorroborationConsoleState()
    setStatus('bridge 佐证判定已清空')
  } finally {
    bridgeCorrBusy.value = false
  }
}

async function refreshBridgeCorroborationRing(): Promise<void> {
  bridgeCorrRingBusy.value = true
  bridgeCorrRingCopyStatus.value = ''
  try {
    bridgeCorrRing.value = await readBridgeCorroborationRingConsoleState()
  } finally {
    bridgeCorrRingBusy.value = false
  }
}

async function copyBridgeCorroborationRingJson(): Promise<void> {
  const text = JSON.stringify(bridgeCorrRing.value.entries, null, 2)
  try {
    await navigator.clipboard.writeText(text)
    bridgeCorrRingCopyStatus.value = `已复制 ${bridgeCorrRing.value.entries.length} 条`
  } catch {
    bridgeCorrRingCopyStatus.value = '复制失败'
  }
}

function formatBridgeCosine(v: number | null): string {
  return v == null ? '—' : v.toFixed(4)
}

/** 语义根因探针（DEV，只读） */
const semanticRootNeedle = ref('')
const semanticRootBusy = ref(false)
const semanticRootMatched = ref<ProbeInspectMemoryMatchedRow[]>([])
const semanticRootTotalVault = ref<number | null>(null)
const semanticRootQueriedNeedle = ref<string | null>(null)

async function runSemanticRootCauseInspect(): Promise<void> {
  const needle = semanticRootNeedle.value.trim()
  if (!needle) {
    setStatus('请输入标题子串')
    return
  }
  semanticRootBusy.value = true
  try {
    const res = await probeInspectMemory(needle)
    if (!res.ok) {
      setStatus(
        `语义根因探针失败：${res.errorCode ?? 'unknown'}${res.error ? ` · ${res.error}` : ''}`
      )
      return
    }
    semanticRootMatched.value = res.matched
    semanticRootTotalVault.value = res.totalVault
    semanticRootQueriedNeedle.value = res.needle
    setStatus(`语义根因：命中 ${res.matched.length} / 库 ${res.totalVault}`)
  } finally {
    semanticRootBusy.value = false
  }
}

function formatEmbeddingModel(row: ProbeInspectMemoryMatchedRow): string {
  if (!row.hasEmbedding) {
    return '无 embedding'
  }
  if (row.embeddingModel == null || row.embeddingModel.trim() === '') {
    return '模型未存储'
  }
  return row.embeddingModel
}

/** 真库 embedding 快照导出（DEV，只读；宿主注入，不经探针中继） */
const embeddingSnapshotBusy = ref(false)
const embeddingSnapshotLine = ref('')
const embeddingSnapshotError = ref('')

async function exportEmbeddingSnapshot(): Promise<void> {
  if (embeddingSnapshotBusy.value) {
    return
  }
  embeddingSnapshotBusy.value = true
  embeddingSnapshotError.value = ''
  embeddingSnapshotLine.value = '导出中…'
  try {
    const res = await runDevEmbeddingSnapshotExport()
    if (!res.ok) {
      embeddingSnapshotError.value = res.error
      embeddingSnapshotLine.value = ''
      setStatus(`embedding 快照导出失败：${res.error}`)
      return
    }
    embeddingSnapshotLine.value = `已下载 ${res.filename} · live ${res.counts.total}（书签 ${res.counts.bookmarks} · 摘录 ${res.counts.excerpts} · 缺向量 ${res.counts.missingEmbedding}）`
    setStatus(embeddingSnapshotLine.value)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    embeddingSnapshotError.value = message || '导出失败'
    embeddingSnapshotLine.value = ''
    setStatus(`embedding 快照导出失败：${embeddingSnapshotError.value}`)
  } finally {
    embeddingSnapshotBusy.value = false
  }
}

function formatIndexDirty(v: boolean | null): string {
  if (v == null) {
    return '未知'
  }
  return v ? 'dirty' : 'clean'
}

/** DEV warn/error 环形缓冲（logger → chrome.storage.local） */
const warnErrorLogEntries = ref<WarnErrorLogConsoleEntry[]>([])
const warnErrorLogBusy = ref(false)

const warnErrorLogWarnCount = computed(
  () => warnErrorLogEntries.value.filter(e => e.level === 'warn').length
)
const warnErrorLogErrorCount = computed(
  () => warnErrorLogEntries.value.filter(e => e.level === 'error').length
)

/** 时间倒序展示 */
const warnErrorLogNewestFirst = computed((): WarnErrorLogConsoleEntry[] =>
  [...warnErrorLogEntries.value].reverse()
)

async function refreshWarnErrorLog(): Promise<void> {
  warnErrorLogBusy.value = true
  try {
    warnErrorLogEntries.value = await readWarnErrorLogConsole()
  } finally {
    warnErrorLogBusy.value = false
  }
}

async function clearWarnErrorLog(): Promise<void> {
  warnErrorLogBusy.value = true
  try {
    warnErrorLogEntries.value = await clearWarnErrorLogConsole()
    setStatus('扩展 warn/error 日志已清空')
  } finally {
    warnErrorLogBusy.value = false
  }
}

async function triggerTestWarnLog(): Promise<void> {
  warnErrorLogBusy.value = true
  try {
    await emitProbeTestWarn()
    warnErrorLogEntries.value = await readWarnErrorLogConsole()
    setStatus('已触发测试 warn（经 logger）')
  } finally {
    warnErrorLogBusy.value = false
  }
}

async function triggerTestErrorLog(): Promise<void> {
  warnErrorLogBusy.value = true
  try {
    await emitProbeTestError()
    warnErrorLogEntries.value = await readWarnErrorLogConsole()
    setStatus('已触发测试 error（经 logger）')
  } finally {
    warnErrorLogBusy.value = false
  }
}

onMounted(() => {
  refreshRecipeCatalog()
  const initial = findRecipe(selectedRecipeId.value)
  if (initial) {
    loadRecipeToForm(initial)
    setStatus('就绪 · 可写入、清理或运行探针')
  }
  void refreshRunHistory()
  void refreshClsProbe()
  void refreshBridgeCorroboration()
  void refreshBridgeCorroborationRing()
  void refreshRelayTokenStatus()
  void refreshEnrichmentBackfillStatus()
  void refreshWarnErrorLog()
})

onUnmounted(() => {
  stopProgressPoll()
})
</script>

<template>
  <main class="pc">
    <header class="pc-header">
      <p class="pc-eyebrow">DEV ONLY · not shipped to CWS</p>
      <h1 class="pc-title">Yiveno 测试工作台</h1>
      <p class="pc-sub">写入、清理与批量探针跑分。禁止用探针结果冒充 §5.9。</p>
      <p class="pc-status" aria-live="polite">{{ statusLine }}</p>
    </header>

    <section class="pc-card" aria-labelledby="pc-seed">
      <h2 id="pc-seed">写入测试数据</h2>

      <label class="pc-field">
        <span>预设</span>
        <div class="pc-row">
          <select v-model="selectedRecipeId" class="pc-input" @change="onSelectRecipe">
            <option v-for="recipe in recipeCatalog" :key="recipe.id" :value="recipe.id">
              {{ recipe.source === 'builtin' ? '[内置]' : '[本机]' }} {{ recipe.label }}
            </option>
          </select>
          <button type="button" class="pc-btn" :disabled="busy" @click="runSelectedRecipe">
            按预设写入
          </button>
        </div>
      </label>

      <p class="pc-estimate">
        预计：手写精选书签 ≈{{ recipeEstimate.curatedBookmarks }} · 摘录 ≈{{
          recipeEstimate.curatedExcerpts
        }}
        · 精选键 {{ recipeEstimate.curatedKeys }} · 半仿真与干扰合计 ≈{{ recipeEstimate.noiseDiv }}
        <template v-if="selectedRecipe?.hint"> · {{ selectedRecipe.hint }}</template>
      </p>

      <details class="pc-details">
        <summary>参数（可改后「按参数写入」或保存为预设）</summary>

        <fieldset class="pc-fieldset">
          <legend>手写精选主题包</legend>
          <label v-for="id in PERSONA_ORDER" :key="id" class="pc-check">
            <input
              type="checkbox"
              :checked="seedPersonas.includes(id)"
              @change="togglePersona(id)"
            />
            {{ id }}
          </label>
        </fieldset>

        <div class="pc-counts">
          <label>
            半仿真书签
            <input v-model.number="diversityBookmarkCount" type="number" min="0" max="12000" />
          </label>
          <label>
            半仿真摘录
            <input v-model.number="diversityExcerptCount" type="number" min="0" max="8000" />
          </label>
          <label>
            无关干扰书签
            <input v-model.number="noiseBookmarkCount" type="number" min="0" max="15000" />
          </label>
          <label>
            无关干扰摘录
            <input v-model.number="noiseExcerptCount" type="number" min="0" max="8000" />
          </label>
          <label>
            混淆组书签（每画像组数）
            <input v-model.number="clusterBookmarkCount" type="number" min="0" max="200" />
          </label>
          <label>
            混淆组摘录（每画像组数）
            <input v-model.number="clusterExcerptCount" type="number" min="0" max="200" />
          </label>
        </div>

        <div class="pc-row">
          <label class="pc-inline">
            Chrome 书签同步
            <select v-model="chromeBookmarkSync" class="pc-input narrow">
              <option value="curated_only">仅手写精选</option>
              <option value="all">精选 + 半仿真/干扰</option>
            </select>
          </label>
          <label class="pc-check">
            <input v-model="enrichCurated" type="checkbox" />
            用 LLM 充实精选（耗配额）
          </label>
          <label class="pc-check danger">
            <input v-model="seedReplace" type="checkbox" />
            先清空当前库再写入
          </label>
        </div>

        <div class="pc-row">
          <label class="pc-inline">
            半仿真/干扰随机种子
            <input
              v-model.number="fillerSeed"
              class="pc-input narrow"
              type="number"
              min="0"
              max="4294967295"
              title="仅影响半仿真与无关干扰条目；同值可复现"
            />
          </label>
          <button type="button" class="pc-btn ghost" :disabled="busy" @click="reshuffleFillerSeed">
            换随机种子
          </button>
        </div>

        <div class="pc-counts">
          <label>
            弱标题率·书签
            <input
              v-model.number="weakTitleRateBookmark"
              type="number"
              min="0"
              max="1"
              step="0.01"
              title="书签弱标题概率；缺省 0.07"
            />
          </label>
          <label>
            弱标题率·摘录
            <input
              v-model.number="weakTitleRateExcerpt"
              type="number"
              min="0"
              max="1"
              step="0.01"
              title="摘录弱页名概率；缺省 0.1"
            />
          </label>
          <label>
            附注率·书签
            <input
              v-model.number="noteRateBookmark"
              type="number"
              min="0"
              max="1"
              step="0.01"
              title="书签附注概率（弱标题强制附注之外）；缺省 0.16"
            />
          </label>
          <label>
            附注率·摘录
            <input
              v-model.number="noteRateExcerpt"
              type="number"
              min="0"
              max="1"
              step="0.01"
              title="摘录附注概率（弱页强制附注之外）；缺省 0.18"
            />
          </label>
          <label>
            摘录段数
            <select
              v-model.number="excerptSegments"
              class="pc-input narrow"
              title="1=opener；2=+middle；3=+closer"
            >
              <option :value="1">1</option>
              <option :value="2">2</option>
              <option :value="3">3</option>
            </select>
          </label>
          <label>
            主题集中度
            <input
              v-model.number="subjectConcentration"
              type="number"
              min="0"
              step="0.1"
              title="Zipf 指数；缺省 1；0=均匀"
            />
          </label>
        </div>

        <div class="pc-actions">
          <button type="button" class="pc-btn" :disabled="busy" @click="runCustomSeed">
            按参数写入
          </button>
        </div>

        <div class="pc-row">
          <input v-model="recipeSaveLabel" class="pc-input" placeholder="保存显示名" />
          <input v-model="recipeSaveId" class="pc-input narrow" placeholder="id 可选" />
          <button type="button" class="pc-btn ghost" :disabled="busy" @click="saveFormAsRecipe">
            保存预设
          </button>
          <button
            type="button"
            class="pc-btn ghost"
            :disabled="busy"
            @click="deleteSelectedCustomRecipe"
          >
            删本机预设
          </button>
        </div>
      </details>

      <details class="pc-details" :open="showJsonPanel">
        <summary>导入 / 导出 JSON</summary>
        <div class="pc-actions">
          <button type="button" class="pc-btn ghost" @click="exportSelectedRecipe">导出当前</button>
          <button type="button" class="pc-btn ghost" @click="importRecipeFromJson">
            导入并保存
          </button>
        </div>
        <textarea
          v-model="recipeJsonText"
          class="pc-textarea"
          rows="8"
          spellcheck="false"
          placeholder="预设 JSON"
        />
      </details>

      <div v-if="lastRecipeCompare" class="pc-result" :data-ok="lastRecipeCompare.ok ? '1' : '0'">
        <strong>对照 {{ lastRecipeCompare.ok ? '通过' : '有偏差' }}</strong>
        · {{ lastRecipeCompare.recipeLabel || activeRecipeLabel }}
        <ul class="pc-list">
          <li v-for="row in lastRecipeCompare.rows" :key="row.field">
            <span :class="row.ok ? 'pc-muted' : 'pc-warn'">{{ row.ok ? '✓' : '✗' }}</span>
            {{ row.field }}：期望 {{ row.expected }} / 实际 {{ row.actual }}
          </li>
        </ul>
      </div>

      <p v-if="lastProbeKeys.length" class="pc-keys">精选键：{{ lastProbeKeys.join(', ') }}</p>
    </section>

    <section class="pc-card" aria-labelledby="pc-assert">
      <h2 id="pc-assert">种库断言</h2>
      <p class="pc-hint">播种后自动跑轻量五项；仅 DEV 对账，不作产品证据。失败不回滚种库。</p>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="busy || assertBusy || runBusy"
          @click="runSeedAssertions()"
        >
          {{ assertBusy ? '断言中…' : '重新断言' }}
        </button>
      </div>
      <p v-if="assertSummary" class="pc-assert-summary" :data-ok="assertPass ? '1' : '0'">
        {{ assertSummary }}
      </p>
      <p v-if="assertCorpusVersionLine" class="pc-muted">{{ assertCorpusVersionLine }}</p>
      <ul v-if="assertItems.length" class="pc-assert-list">
        <li
          v-for="item in assertItems"
          :key="item.id"
          class="pc-assert-item"
          :data-ok="item.pass ? '1' : '0'"
        >
          <span class="pc-assert-badge">{{ item.pass ? '通过' : '失败' }}</span>
          <strong>{{ item.label }}</strong>
          <span class="pc-muted">（{{ item.id }}）</span>
          <p class="pc-assert-detail">{{ item.detail }}</p>
        </li>
      </ul>
    </section>

    <section class="pc-card" aria-labelledby="pc-run">
      <h2 id="pc-run">运行探针</h2>
      <p class="pc-hint">
        数据驱动：精选全部 clues + 已种库 diversity / cluster 消歧与集合线索 +
        负例；entry=omnibox；k=3。原 11 条 Omnibox smoke 仍经 SW 调试 API 保留。
      </p>

      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="busy || assertBusy || runBusy"
          @click="runProbeBatchFromForm"
        >
          运行探针
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="busy || assertBusy || runBusy"
          @click="refreshRunHistory"
        >
          刷新历史
        </button>
      </div>

      <p v-if="runProgress" class="pc-progress" aria-live="polite">
        进度 {{ runProgress.phase }} · {{ runProgress.current }}/{{ runProgress.total }}
        <template v-if="runProgress.lastClue"> · {{ runProgress.lastClue }}</template>
        <template v-if="runProgress.error"> · {{ runProgress.error }}</template>
      </p>

      <p v-if="lastRunReport" class="pc-estimate">
        最近运行 {{ lastRunId }} · {{ runAggregateLine }}
      </p>

      <div v-if="lastRunReport" class="pc-table-wrap">
        <table class="pc-table">
          <thead>
            <tr>
              <th>判定</th>
              <th>线索</th>
              <th>期望 key</th>
              <th>实际 top1</th>
              <th>来源</th>
              <th>ms</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in lastRunReport.cases" :key="row.caseId" :data-verdict="row.verdict">
              <td>{{ row.verdict }}</td>
              <td class="pc-clip" :title="row.clue">
                {{ row.clue
                }}<template v-if="row.clusterId">
                  <span class="pc-muted"> · {{ row.clusterId }}</span>
                </template>
              </td>
              <td class="pc-mono">{{ row.expectedKey || '—' }}</td>
              <td class="pc-clip" :title="row.actualTop1Title ?? ''">
                {{ row.actualTop1Title ?? '—' }}
              </td>
              <td>{{ row.source }}/{{ row.persona }}</td>
              <td>{{ row.latencyMs }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <details class="pc-details" open>
        <summary>历史与 diff</summary>
        <!-- 异步槽定高：空 hint / 有 list 同几何，防挂载后 refreshRunHistory 顶移 -->
        <div class="pc-async-slot pc-async-slot--history">
          <ul v-if="runHistory.length" class="pc-list">
            <li v-for="run in runHistory" :key="run.runId">
              <button type="button" class="pc-link" @click="loadHistoryRun(run.runId)">
                {{ run.runId }}
              </button>
              · 语料 {{ formatHistoryCorpusVersion(run.corpusVersion) }} · seed
              {{ formatHistorySeed(run.fillerSeed) }} · top1 {{ formatRate(run.top1Rate) }} · in3
              {{ formatRate(run.inTop3Rate) }} · miss {{ formatRate(run.missRate) }} · n={{
                run.total
              }}
            </li>
          </ul>
          <p v-else class="pc-hint">尚无运行记录</p>
        </div>

        <div class="pc-row">
          <label class="pc-inline">
            较早
            <select v-model="diffBeforeRunId" class="pc-input">
              <option value="">—</option>
              <option v-for="run in runHistory" :key="`b-${run.runId}`" :value="run.runId">
                {{ run.runId }}
              </option>
            </select>
          </label>
          <label class="pc-inline">
            较晚
            <select v-model="diffAfterRunId" class="pc-input">
              <option value="">—</option>
              <option v-for="run in runHistory" :key="`a-${run.runId}`" :value="run.runId">
                {{ run.runId }}
              </option>
            </select>
          </label>
          <button type="button" class="pc-btn ghost" :disabled="runBusy" @click="runSelectedDiff">
            对比指标
          </button>
          <button
            type="button"
            class="pc-btn ghost"
            :disabled="runBusy || runHistory.length === 0"
            @click="exportRunHistory"
          >
            导出运行记录
          </button>
        </div>

        <ul v-if="lastDiffRows.length" class="pc-list">
          <li v-for="row in lastDiffRows" :key="row.metric">
            <span class="pc-mono">{{ row.metric }}</span>：{{ row.before }} → {{ row.after }}（{{
              formatDelta(row.delta, row.metric)
            }}）
          </li>
        </ul>
      </details>
    </section>

    <section class="pc-card" aria-labelledby="pc-usersim">
      <h2 id="pc-usersim">导入 user-sim 可见包</h2>
      <p class="pc-hint">
        仅导入 visible/memory-items.json（必填）与 visible/behavior-stats.json（可选）。禁止导入
        ground-truth；导入数据只作机制验证，不作产品证据。勾选「半仿真与干扰」清理时可删掉本批映射条目。
      </p>
      <div class="pc-row">
        <label class="pc-inline">
          memory-items（必填）
          <input
            type="file"
            accept="application/json,.json"
            :disabled="busy || assertBusy || runBusy"
            @change="onUsersimMemoryFileChange"
          />
        </label>
        <span v-if="usersimMemoryFileName" class="pc-muted">{{ usersimMemoryFileName }}</span>
      </div>
      <div class="pc-row">
        <label class="pc-inline">
          behavior-stats（可选）
          <input
            type="file"
            accept="application/json,.json"
            :disabled="busy || assertBusy || runBusy"
            @change="onUsersimBehaviorFileChange"
          />
        </label>
        <span v-if="usersimBehaviorFileName" class="pc-muted">{{ usersimBehaviorFileName }}</span>
      </div>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="busy || assertBusy || runBusy || usersimMemoryJson == null"
          @click="runUsersimImport"
        >
          {{ busy ? '导入中…' : '导入' }}
        </button>
      </div>
      <p v-if="usersimImportResultLine" class="pc-estimate">{{ usersimImportResultLine }}</p>
    </section>

    <section class="pc-card" aria-labelledby="pc-enrichment-backfill">
      <h2 id="pc-enrichment-backfill">Enrichment 回填（DEV，只读）</h2>
      <p class="pc-hint">
        存量规则合并版本与最近一次回填写库条数；只读，无写按钮。冷启动 / already_ready 会触发 SW
        回填。
      </p>
      <div class="pc-relay-status" aria-live="polite">{{ enrichmentBackfillLine }}</div>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn pc-btn--ghost"
          :disabled="busy"
          aria-label="刷新 enrichment 回填状态"
          title="刷新 enrichment 回填状态"
          @click="refreshEnrichmentBackfillStatus"
        >
          刷新
        </button>
      </div>
    </section>

    <section class="pc-card pc-relay-card" aria-labelledby="pc-relay">
      <h2 id="pc-relay">探针中继（DEV）</h2>
      <p class="pc-hint">
        录入写令牌后，聚合事件批量 POST 到中继。令牌仅 SW 存
        <code>chrome.storage.local</code>，本页不回显。生产包零上报。
      </p>
      <div class="pc-relay-status" aria-live="polite">{{ relayStatusLine }}</div>
      <div class="pc-relay-row">
        <label class="pc-relay-label" for="pc-relay-token">写令牌</label>
        <input
          id="pc-relay-token"
          v-model="relayTokenInput"
          class="pc-relay-input"
          type="password"
          autocomplete="off"
          spellcheck="false"
          :disabled="relayBusy"
          aria-label="中继写令牌"
          title="中继写令牌"
        />
      </div>
      <div class="pc-actions pc-relay-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="relayBusy || relayTokenInput.trim().length === 0"
          aria-label="保存写令牌"
          title="保存写令牌"
          @click="saveRelayWriteToken"
        >
          保存令牌
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="relayBusy || !relayTokenConfigured"
          aria-label="清除写令牌"
          title="清除写令牌"
          @click="clearRelayWriteToken"
        >
          清除令牌
        </button>
        <button
          type="button"
          class="pc-btn"
          :disabled="relayBusy"
          aria-label="触发 synthetic 测试探针"
          title="触发 synthetic 测试探针"
          @click="triggerSyntheticProbe"
        >
          触发测试探针
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="relayBusy"
          aria-label="重置验收基线"
          title="重置验收基线"
          @click="resetProbeBaseline"
        >
          重置基线
        </button>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-bridge-corr">
      <h2 id="pc-bridge-corr">bridge 佐证判定（DEV）</h2>
      <p class="pc-hint">
        最近一次 Side Panel / Hybrid Recall 的
        <code>bridgeTerms</code> /
        <code>contentTerms</code> 全集与候选佐证票数。词集仅本机可读；telemetry
        只报聚合计数。生产包不含本面。
      </p>
      <p class="pc-estimate">
        <template v-if="bridgeCorrState.at">at {{ bridgeCorrState.at }}</template>
        <template v-else>尚无记录</template>
        · content {{ bridgeCorrState.contentTerms.length }} · bridge
        {{ bridgeCorrState.bridgeTerms.length }} · 候选
        {{ bridgeCorrState.candidates.length }}
      </p>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="bridgeCorrBusy"
          @click="refreshBridgeCorroboration"
        >
          刷新
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="bridgeCorrBusy || bridgeCorrState.at == null"
          @click="clearBridgeCorroboration"
        >
          清空
        </button>
      </div>
      <!-- 异步槽定高：空态 / 多 hint+list 落定同几何，防 refreshBridge 顶移 pc-card -->
      <div class="pc-async-slot pc-async-slot--bridge">
        <template v-if="bridgeCorrState.at">
          <p class="pc-hint">
            contentTerms：
            <code>{{
              bridgeCorrState.contentTerms.length
                ? bridgeCorrState.contentTerms.join(', ')
                : '（空）'
            }}</code>
          </p>
          <p class="pc-hint">
            bridgeTerms：
            <code>{{
              bridgeCorrState.bridgeTerms.length ? bridgeCorrState.bridgeTerms.join(', ') : '（空）'
            }}</code>
          </p>
          <p v-if="bridgeCorrState.poolSourceCounts" class="pc-hint">
            池来源：关键词书签 {{ bridgeCorrState.poolSourceCounts.keywordBookmarkCount }} ·
            关键词摘录 {{ bridgeCorrState.poolSourceCounts.keywordExcerptCount }} · 语义书签
            {{ bridgeCorrState.poolSourceCounts.semanticBookmarkCount }} · 语义摘录
            {{ bridgeCorrState.poolSourceCounts.semanticExcerptCount }} · 其他书签
            {{ bridgeCorrState.poolSourceCounts.otherBookmarkCount }} · 其他摘录
            {{ bridgeCorrState.poolSourceCounts.otherExcerptCount }}
          </p>
          <p v-if="bridgeCorrState.hybridAbortReason" class="pc-hint">
            Hybrid 早退原因：<code>{{ bridgeCorrState.hybridAbortReason }}</code>
            <template v-if="bridgeCorrState.queryEmbedDetail">
              · embed 细分 <code>{{ bridgeCorrState.queryEmbedDetail }}</code>
            </template>
          </p>
          <p v-if="bridgeCorrState.semanticCosSummary" class="pc-hint">
            cos 分布：max={{ formatBridgeCosine(bridgeCorrState.semanticCosSummary.maxCosine) }} ·
            ≥{{ bridgeCorrState.semanticCosSummary.minSimilarity }} 条数
            {{ bridgeCorrState.semanticCosSummary.aboveMinCount }} · 池大小
            {{ bridgeCorrState.semanticCosSummary.embeddedPoolSize }}
          </p>
          <p v-if="bridgeCorrState.itemsSource" class="pc-hint">
            items 来源：{{ bridgeCorrState.itemsSource }}
            <template v-if="bridgeCorrState.itemsTotal != null">
              · 总数 {{ bridgeCorrState.itemsTotal }} · 书签
              {{ bridgeCorrState.itemsBookmarkCount ?? '—' }} · 摘录
              {{ bridgeCorrState.itemsExcerptCount ?? '—' }}
            </template>
          </p>
          <p
            v-if="
              bridgeCorrState.itemsBookmarkTitles && bridgeCorrState.itemsBookmarkTitles.length > 0
            "
            class="pc-hint"
          >
            items 书签标题（{{ bridgeCorrState.itemsBookmarkTitles.length
            }}<template v-if="(bridgeCorrState.itemsBookmarkTitlesTruncated ?? 0) > 0">
              ，另截断 {{ bridgeCorrState.itemsBookmarkTitlesTruncated }}</template
            >）：
            <code>{{ bridgeCorrState.itemsBookmarkTitles.join(' · ') }}</code>
          </p>
          <template v-if="bridgeCorrState.semanticCosTable">
            <p class="pc-hint">
              语义 cos 全表（{{ bridgeCorrState.semanticCosTable.rows.length }} 条
              <template v-if="bridgeCorrState.semanticCosTable.truncated > 0">
                ，另截断 {{ bridgeCorrState.semanticCosTable.truncated }}</template
              >；无 embedding 不出现即证据）：
            </p>
            <ul v-if="bridgeCorrState.semanticCosTable.rows.length > 0" class="pc-list">
              <li
                v-for="(row, idx) in bridgeCorrState.semanticCosTable.rows"
                :key="`cos-${row.title}-${idx}`"
              >
                <strong>{{ row.title }}</strong>
                · cos={{ formatBridgeCosine(row.cosine) }} · 入语义池={{
                  row.inSemanticPool ? 'yes' : 'no'
                }}
              </li>
            </ul>
            <p v-else class="pc-hint">本轮 items 中无带 embedding 且已算 cos 的条目。</p>
          </template>
          <p
            v-if="bridgeCorrState.nDoc != null || bridgeCorrState.minContentHits != null"
            class="pc-hint"
          >
            nDoc={{ bridgeCorrState.nDoc ?? '—' }} · |D|={{
              bridgeCorrState.distinctiveTotalCount ?? '—'
            }}
            · absent={{ bridgeCorrState.absentDistinctiveCount ?? '—' }} · minHits={{
              bridgeCorrState.minContentHits ?? '—'
            }}
            <template v-if="bridgeCorrState.finalOutcome">
              · final={{ bridgeCorrState.finalOutcome }}
            </template>
          </p>
          <ul v-if="bridgeCorrState.candidates.length > 0" class="pc-list">
            <li v-for="(row, idx) in bridgeCorrState.candidates" :key="`${row.title}-${idx}`">
              <strong>{{ row.title }}</strong>
              · content={{ row.contentHitCount }} · bridge={{ row.bridgeHitCount }} · strong={{
                row.strongSemantic ? 'yes' : 'no'
              }}
              · 佐证={{ row.corroborated ? 'pass' : 'fail' }} · path={{ row.deliveryPath }} · cos={{
                formatBridgeCosine(row.cosine)
              }}
              <template v-if="row.gateOutcome"> · gate={{ row.gateOutcome }}</template>
              <template v-if="row.strongGateOutcome">
                · strongGate={{ row.strongGateOutcome }}</template
              >
              <template v-if="row.lowCosGateOutcome != null">
                · lowCosGate={{ row.lowCosGateOutcome }}</template
              >
            </li>
          </ul>
          <p v-else class="pc-hint">无候选摘要。</p>
        </template>
        <p v-else class="pc-hint">
          尚无判定。在 Side Panel 跑一次 Recall 后点刷新（勿依赖 DevTools 控制台）。
        </p>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-bridge-corr-ring">
      <h2 id="pc-bridge-corr-ring">bridge 佐证判定环（DEV，只读）</h2>
      <p class="pc-hint">
        session 环最多 100 条（历史剥 cos 表/书签标题清单防配额）。可复制 JSON；生产零残留。
      </p>
      <p class="pc-estimate">环内 {{ bridgeCorrRing.entries.length }} 条</p>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="bridgeCorrRingBusy"
          @click="refreshBridgeCorroborationRing"
        >
          刷新环
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="bridgeCorrRingBusy || bridgeCorrRing.entries.length === 0"
          @click="copyBridgeCorroborationRingJson"
        >
          复制 JSON
        </button>
      </div>
      <p v-if="bridgeCorrRingCopyStatus" class="pc-hint">{{ bridgeCorrRingCopyStatus }}</p>
      <div class="pc-async-slot pc-async-slot--bridge">
        <ul v-if="bridgeCorrRing.entries.length > 0" class="pc-list">
          <li
            v-for="(entry, idx) in bridgeCorrRing.entries.slice().reverse()"
            :key="`ring-${entry.at}-${idx}`"
          >
            <strong>{{ entry.at }}</strong>
            · content {{ entry.contentTerms.length }} · bridge {{ entry.bridgeTerms.length }} · 候选
            {{ entry.candidates.length }}
            <template v-if="entry.nDoc != null"> · nDoc={{ entry.nDoc }}</template>
            <template v-if="entry.finalOutcome"> · final={{ entry.finalOutcome }}</template>
            <template v-if="entry.candidates[0]?.gateOutcome">
              · topGate={{ entry.candidates[0]?.gateOutcome }}</template
            >
          </li>
        </ul>
        <p v-else class="pc-hint">环空。跑若干次 Recall 后刷新。</p>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-embedding-snapshot">
      <h2 id="pc-embedding-snapshot">真库 embedding 快照（DEV，只读）</h2>
      <p class="pc-hint">
        一键下载当前 live 库 JSON（含 clues.embedding 原样），供 Recall 消融离线使用。不写库、不触
        发 embed / enrichment / 同步；缺向量条目原样保留。生产包不含本面；不经探针中继。
      </p>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="embeddingSnapshotBusy"
          title="下载含 embedding 的真库快照 JSON"
          aria-label="下载含 embedding 的真库快照 JSON"
          @click="exportEmbeddingSnapshot"
        >
          <span class="pc-btn-icon" aria-hidden="true">⬇</span>
          下载含 embedding 的真库快照
        </button>
      </div>
      <p v-if="embeddingSnapshotError" class="pc-hint pc-hint--error" role="alert">
        {{ embeddingSnapshotError }}
      </p>
      <p v-else-if="embeddingSnapshotLine" class="pc-estimate">{{ embeddingSnapshotLine }}</p>
      <p v-else class="pc-hint">点按钮下载；文件名带本地日期时间。</p>
    </section>

    <section class="pc-card" aria-labelledby="pc-semantic-root">
      <h2 id="pc-semantic-root">语义根因探针（DEV，只读）</h2>
      <p class="pc-hint">
        按标题/URL 子串只读盘点 Memory（书签+摘录）：embedding 有无 / 维度 / 模型、倒排 dirty、文档
        token 样例。不触发 embedding 生成、回填、posting rebuild 或任何 IDB 写。生产包不含本面。
      </p>
      <div class="pc-actions">
        <input
          v-model="semanticRootNeedle"
          type="text"
          class="pc-input"
          placeholder="标题子串，如：拍拍手 / thesis / Ant Design"
          aria-label="语义根因标题子串"
          :disabled="semanticRootBusy"
          @keydown.enter.prevent="runSemanticRootCauseInspect"
        />
        <button
          type="button"
          class="pc-btn"
          :disabled="semanticRootBusy || !semanticRootNeedle.trim()"
          @click="runSemanticRootCauseInspect"
        >
          查询
        </button>
      </div>
      <!-- 异步槽定高：查询结果 / 空 hint 同几何，防列表撑爆顶移 main.pc -->
      <div class="pc-async-slot pc-async-slot--semantic-root">
        <p v-if="semanticRootQueriedNeedle" class="pc-estimate pc-estimate--in-slot">
          needle「{{ semanticRootQueriedNeedle }}」· 命中 {{ semanticRootMatched.length }}
          <template v-if="semanticRootTotalVault != null">
            / 库 {{ semanticRootTotalVault }}</template
          >
        </p>
        <ul v-if="semanticRootMatched.length > 0" class="pc-list">
          <li v-for="row in semanticRootMatched" :key="row.id">
            <strong>{{ row.payloadTitle || row.cluesTitle || row.id }}</strong>
            · type={{ row.type }} · embedding={{ row.hasEmbedding ? '有' : '无' }}
            <template v-if="row.hasEmbedding">
              · dim={{ row.embeddingDim ?? '未存储' }} · model={{ formatEmbeddingModel(row) }}
            </template>
            <template v-else> · model=无 embedding</template>
            · posting={{ formatIndexDirty(row.indexDirty) }} · tokens={{ row.tokenCount }}
            <template v-if="row.tokenSample.length > 0">
              · sample=<code>{{ row.tokenSample.join(', ') }}</code>
            </template>
          </li>
        </ul>
        <p v-else-if="semanticRootQueriedNeedle" class="pc-hint">无匹配条目。</p>
        <p v-else class="pc-hint">输入目标书签标题子串后点查询。</p>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-cls">
      <h2 id="pc-cls">CLS 探针（DEV）</h2>
      <p class="pc-hint">
        扩展页挂 PerformanceObserver(layout-shift)，原始样本送 SW 共享聚合器（双 sink：console.warn
        + 中继队列）。计分仅
        <code>hadRecentInput === false</code>（§5.7）。下方列表 = 会话历史镜像；「文档计分累计」=
        最近写入文档 warn 口径。同源首报 + 窗内汇总；生产包不含本探针。
      </p>
      <p class="pc-estimate">
        文档计分累计（warn 口径）
        <strong>{{ formatClsValue(clsProbeState.cumulativeScore) }}</strong>
        <template v-if="clsProbeState.cumulativeDocumentId">
          · doc {{ clsProbeState.cumulativeDocumentId }}
        </template>
        · 会话计分条 {{ clsProbeScoredCount }} / 会话全量 {{ clsProbeState.entries.length }}
      </p>
      <div class="pc-actions">
        <button type="button" class="pc-btn" :disabled="clsProbeBusy" @click="refreshClsProbe">
          刷新
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="clsProbeBusy || clsProbeState.entries.length === 0"
          @click="clearClsProbe"
        >
          清零
        </button>
      </div>
      <!-- 异步槽定高：空 hint / 有 list 同几何，防挂载后 refreshClsProbe 顶移 -->
      <div class="pc-async-slot pc-async-slot--cls">
        <ul v-if="clsProbeRecent.length > 0" class="pc-list pc-cls-list">
          <li v-for="(row, idx) in clsProbeRecent" :key="`${row.recordedAt}-${idx}`">
            <code>{{ formatClsValue(row.value) }}</code>
            · {{ row.page }} · input={{ row.hadRecentInput ? 'yes' : 'no' }}
            <template v-if="row.sources.length"> · {{ row.sources.join(', ') }}</template>
          </li>
        </ul>
        <p v-else class="pc-hint">尚无条目。打开任一扩展页操作后点刷新。</p>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-warn-error-log">
      <!-- 标题定版：计数只进 estimate，禁 h2 随异步条数折行顶移 -->
      <h2 id="pc-warn-error-log">扩展 warn/error 日志</h2>
      <p class="pc-hint">
        DEV-only 环形缓冲（上限 200）。logger 的 warn/error 落
        <code>chrome.storage.local</code>，供巡检读本面；生产构建不写。条目时间倒序；level
        写在文本里，不只靠颜色。
      </p>
      <p class="pc-estimate">
        共 {{ warnErrorLogEntries.length }} · warn {{ warnErrorLogWarnCount }} · error
        {{ warnErrorLogErrorCount }}
      </p>
      <div class="pc-actions">
        <button
          type="button"
          class="pc-btn"
          :disabled="warnErrorLogBusy"
          @click="refreshWarnErrorLog"
        >
          刷新
        </button>
        <button
          type="button"
          class="pc-btn ghost"
          :disabled="warnErrorLogBusy || warnErrorLogEntries.length === 0"
          @click="clearWarnErrorLog"
        >
          清空日志
        </button>
        <button
          type="button"
          class="pc-btn"
          :disabled="warnErrorLogBusy"
          @click="triggerTestWarnLog"
        >
          触发测试 warn
        </button>
        <button
          type="button"
          class="pc-btn"
          :disabled="warnErrorLogBusy"
          @click="triggerTestErrorLog"
        >
          触发测试 error
        </button>
      </div>
      <!-- 异步槽定高：空 hint / 有 list 同几何，防挂载后 refreshWarnErrorLog 顶移 -->
      <div class="pc-async-slot pc-async-slot--warn-log">
        <ul v-if="warnErrorLogNewestFirst.length > 0" class="pc-list pc-warn-error-log-list">
          <li
            v-for="(row, idx) in warnErrorLogNewestFirst"
            :key="`${row.ts}-${row.level}-${row.scope}-${idx}`"
          >
            <code>{{ formatWarnErrorLogConsoleLine(row) }}</code>
          </li>
        </ul>
        <p v-else class="pc-hint">
          尚无 warn/error 日志。点「触发测试 warn/error」或等扩展打出告警后刷新。
        </p>
      </div>
    </section>

    <section class="pc-card" aria-labelledby="pc-clean">
      <h2 id="pc-clean">清理</h2>
      <p class="pc-hint">
        按类别删除测试数据；预设只勾选选项，须点「按选项清理」预览后再确认。「清空整库」会
        soft-delete 当前账号下全部 Memory。
      </p>

      <div class="pc-chips">
        <button type="button" class="pc-chip" :disabled="busy" @click="applyCleanupNoisePreset">
          清除半仿真与干扰
        </button>
        <button type="button" class="pc-chip" :disabled="busy" @click="applyCleanupAllProbePreset">
          清除全部测试条目
        </button>
        <button
          type="button"
          class="pc-chip danger"
          :disabled="busy"
          @click="applyCleanupAllMemoryPreset"
        >
          清空整库
        </button>
      </div>

      <details class="pc-details" open>
        <summary>选项</summary>
        <fieldset class="pc-fieldset">
          <legend>删除范围</legend>
          <label class="pc-check">
            <input
              v-model="cleanNoiseOrDiversity"
              type="checkbox"
              :disabled="busy || cleanAllMemory"
            />
            半仿真与无关干扰条目
          </label>
          <label class="pc-check">
            <input v-model="cleanCuratedProbe" type="checkbox" :disabled="busy || cleanAllMemory" />
            手写精选测试条目（语料 URL / 种库主题文件夹）
          </label>
          <label class="pc-check danger">
            <input v-model="cleanAllMemory" type="checkbox" :disabled="busy" />
            当前库全部 Memory
          </label>
        </fieldset>

        <div class="pc-row">
          <label class="pc-inline">
            类型
            <select v-model="cleanTypes" class="pc-input narrow" :disabled="busy">
              <option value="all">全部</option>
              <option value="bookmark">仅书签</option>
              <option value="text_excerpt">仅摘录</option>
            </select>
          </label>
        </div>

        <fieldset class="pc-fieldset">
          <legend>Chrome</legend>
          <label class="pc-check">
            <input
              v-model="cleanRemoveProbeFolder"
              type="checkbox"
              :disabled="busy || cleanWipeChromeChildren"
            />
            移除种库主题文件夹（Research / Dev docs 等；含旧 Yiveno Probe）
          </label>
          <label class="pc-check danger">
            <input v-model="cleanWipeChromeChildren" type="checkbox" :disabled="busy" />
            清空书签栏全部子树
          </label>
        </fieldset>

        <div class="pc-actions">
          <button type="button" class="pc-btn" :disabled="busy" @click="runCleanupCustom">
            按选项清理
          </button>
        </div>

        <div v-if="cleanupConfirmOpen && cleanupPreview" class="pc-cleanup-confirm" role="region">
          <p class="pc-cleanup-confirm-title">确认清理</p>
          <ul class="pc-list">
            <li>将删除书签 {{ cleanupPreview.wouldPurgeBookmarkCount }}</li>
            <li>将删除摘录 {{ cleanupPreview.wouldPurgeExcerptCount }}</li>
            <li>将删除行为统计 {{ cleanupPreview.wouldPurgeBehaviorStatsCount }}</li>
            <li>将保留 {{ cleanupPreview.keptCount }}</li>
            <li>
              种库主题文件夹节点 {{ cleanupPreview.probeFolderNodeCount }} · 是否移除：{{
                cleanupPreview.wouldRemoveProbeFolder ? '是' : '否'
              }}
            </li>
          </ul>
          <p v-if="cleanupPreviewPayload?.wipeChromeBookmarkChildren" class="pc-cleanup-warn">
            警告：将清空书签栏全部子树（当前顶层子项 {{ cleanupPreview.bookmarkBarChildCount }}
            个，含真实书签）。
          </p>
          <p v-if="cleanupPreviewPayload?.allMemory" class="pc-cleanup-warn">
            警告：将删除当前账号全部 Memory。
          </p>
          <div class="pc-actions">
            <button type="button" class="pc-btn" :disabled="busy" @click="confirmCleanupExecute">
              确认清理
            </button>
            <button
              type="button"
              class="pc-btn ghost"
              :disabled="busy"
              @click="cancelCleanupConfirm"
            >
              取消
            </button>
          </div>
        </div>
      </details>
    </section>
  </main>
</template>

<style scoped>
.pc {
  box-sizing: border-box;
  max-width: 920px;
  margin: 0 auto;
  padding: 28px 20px 56px;
  color: var(--on-surface, #1a1a1a);
  font:
    14px/1.45 system-ui,
    sans-serif;
}

.pc-eyebrow {
  margin: 0 0 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #b45309;
}

.pc-title {
  margin: 0 0 6px;
  font-size: 24px;
  line-height: 1.2;
}

.pc-sub {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--on-surface-muted, #5c5c5c);
}

.pc-status {
  margin: 0 0 20px;
  padding: 8px 10px;
  border-radius: 6px;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  background: #f3f4f6;
}

.pc-card {
  padding: 16px 16px 18px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  background: #fff;
}

/* 中继区：固定几何，状态只改文案不重排 */
.pc-relay-card {
  min-height: 168px;
}

.pc-relay-status {
  box-sizing: border-box;
  min-height: 32px;
  margin: 0 0 10px;
  padding: 6px 8px;
  border-radius: 6px;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  line-height: 1.35;
  background: #f3f4f6;
}

.pc-relay-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
}

.pc-relay-label {
  flex: 0 0 auto;
  font-size: 12px;
  color: #6b7280;
}

.pc-relay-input {
  box-sizing: border-box;
  flex: 1 1 auto;
  height: 40px;
  min-width: 0;
  padding: 0 10px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  font-size: 13px;
}

.pc-relay-actions {
  min-height: 40px;
  align-items: center;
}

.pc-card h2 {
  margin: 0 0 12px;
  font-size: 15px;
}

.pc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}

.pc-chip {
  padding: 6px 10px;
  border: 1px solid #d1d5db;
  border-radius: 999px;
  font: inherit;
  font-size: 12px;
  color: #111;
  background: #fff;
  cursor: pointer;
}

.pc-chip.active {
  border-color: #111;
  color: #fff;
  background: #111;
}

.pc-chip.danger {
  border-color: #b91c1c;
  color: #b91c1c;
}

.pc-chip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pc-hint {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.4;
  /* 单行底高恒定：异步空态文案与落定后短 hint 同高 */
  min-height: calc(12px * 1.4);
  color: #6b7280;
}

.pc-hint--error {
  color: #b91c1c;
}

.pc-btn-icon {
  margin-right: 4px;
}

/*
 * 异步列表/提示槽：挂载后 storage 回填不改外盒几何。
 * height+min/max 同值 + contain:size（禁内容最小贡献撑开）+ 内滚；
 * 空 hint 与有 list 共用同一槽（防 main.pc / pc-card 顶移 CLS）。
 */
.pc-async-slot {
  box-sizing: border-box;
  margin: 6px 0 0;
  overflow: auto;
  contain: size layout;
}

.pc-async-slot > .pc-list {
  margin-top: 0;
}

.pc-async-slot > .pc-hint {
  margin-bottom: 0;
}

.pc-async-slot > .pc-estimate--in-slot {
  margin-top: 0;
  margin-bottom: 6px;
}

.pc-async-slot--history {
  height: calc(12px * 1.4 * 4);
  min-height: calc(12px * 1.4 * 4);
  max-height: calc(12px * 1.4 * 4);
}

.pc-async-slot--cls {
  height: calc(12px * 1.4 * 6 + 4px);
  min-height: calc(12px * 1.4 * 6 + 4px);
  max-height: calc(12px * 1.4 * 6 + 4px);
}

.pc-async-slot--warn-log {
  height: 320px;
  min-height: 320px;
  max-height: 320px;
}

.pc-async-slot--bridge {
  height: calc(12px * 1.4 * 10 + 10px * 4);
  min-height: calc(12px * 1.4 * 10 + 10px * 4);
  max-height: calc(12px * 1.4 * 10 + 10px * 4);
}

/* 语义根因：查询结果可多行；定高内滚，未入槽时会撑爆 main.pc */
.pc-async-slot--semantic-root {
  height: calc(12px * 1.4 * 10 + 10px * 2);
  min-height: calc(12px * 1.4 * 10 + 10px * 2);
  max-height: calc(12px * 1.4 * 10 + 10px * 2);
}

.pc-card + .pc-card {
  margin-top: 14px;
}

.pc-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12px;
  color: #6b7280;
}

.pc-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.pc-input,
.pc-textarea {
  flex: 1;
  box-sizing: border-box;
  min-width: 120px;
  padding: 7px 9px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  color: #111;
  font: inherit;
}

.pc-input.narrow {
  flex: 0 0 120px;
  min-width: 100px;
}

.pc-btn {
  padding: 7px 14px;
  border: 1px solid #111;
  border-radius: 6px;
  color: #fff;
  background: #111;
  cursor: pointer;
  font: inherit;
}

.pc-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pc-btn.ghost {
  color: #111;
  background: #fff;
}

.pc-estimate {
  box-sizing: border-box;
  margin: 0 0 10px;
  /* 单行底高：异步计数/摘要只填充，禁折行顶移下节 */
  min-height: calc(12px * 1.4);
  font-size: 12px;
  line-height: 1.4;
  color: #6b7280;
}

.pc-check {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0;
  font-size: 13px;
}

.pc-check.danger {
  margin-bottom: 12px;
  color: #b91c1c;
}

.pc-details {
  margin: 10px 0;
  padding: 8px 0;
  border-top: 1px solid #f3f4f6;
}

.pc-details summary {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  cursor: pointer;
}

.pc-fieldset {
  margin: 10px 0;
  padding: 8px 10px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}

.pc-counts {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 8px 0;
}

.pc-counts label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #6b7280;
}

.pc-counts input {
  padding: 6px 8px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font: inherit;
}

.pc-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #6b7280;
}

.pc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0;
}

.pc-cleanup-confirm {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #f59e0b;
  border-radius: 8px;
  background: #fffbeb;
}

.pc-cleanup-confirm-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: #92400e;
}

.pc-cleanup-warn {
  margin: 8px 0;
  font-size: 12px;
  font-weight: 600;
  color: #b91c1c;
}

.pc-textarea {
  width: 100%;
  margin-top: 8px;
  font-family: ui-monospace, monospace;
  font-size: 12px;
}

.pc-result {
  margin-top: 12px;
  padding: 10px;
  border-radius: 8px;
  font-size: 13px;
  background: #f9fafb;
}

.pc-result[data-ok='1'] {
  color: #047857;
}

.pc-result[data-ok='0'] {
  color: #b91c1c;
}

.pc-list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.pc-list li {
  padding: 2px 0;
  font-size: 12px;
}

.pc-warn-error-log-list {
  /* 高度由 .pc-async-slot--warn-log 定；列表本身不另锁 max-height */
  margin: 0;
}

.pc-warn-error-log-list li {
  padding: 4px 0;
  border-bottom: 1px solid #e5e7eb;
}

.pc-warn-error-log-list code {
  display: block;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11px;
  line-height: 1.4;
}

.pc-muted {
  margin-right: 4px;
  color: #9ca3af;
}

.pc-warn {
  margin-right: 4px;
  font-weight: 600;
  color: #b45309;
}

.pc-assert-summary {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
}

.pc-assert-summary[data-ok='1'] {
  color: #047857;
}

.pc-assert-summary[data-ok='0'] {
  color: #b91c1c;
}

.pc-assert-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.pc-assert-item {
  margin-bottom: 10px;
  padding: 8px 10px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  font-size: 12px;
}

.pc-assert-item[data-ok='0'] {
  border-color: #fecaca;
  background: #fff7f7;
}

.pc-assert-badge {
  display: inline-block;
  margin-right: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.pc-assert-item[data-ok='1'] .pc-assert-badge {
  color: #047857;
  background: #d1fae5;
}

.pc-assert-item[data-ok='0'] .pc-assert-badge {
  color: #b91c1c;
  background: #fee2e2;
}

.pc-assert-detail {
  margin: 4px 0 0;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  color: #4b5563;
  word-break: break-word;
}

.pc-keys {
  margin: 10px 0 0;
  padding: 8px;
  border-radius: 6px;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  color: #4b5563;
  background: #f3f4f6;
  word-break: break-all;
}

.pc-progress {
  margin: 0 0 10px;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  color: #374151;
}

.pc-table-wrap {
  max-height: 360px;
  margin: 10px 0;
  overflow: auto;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}

.pc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.pc-table th,
.pc-table td {
  padding: 6px 8px;
  border-bottom: 1px solid #f3f4f6;
  text-align: left;
  vertical-align: top;
}

.pc-table th {
  position: sticky;
  top: 0;
  background: #f9fafb;
  font-weight: 600;
}

.pc-table tr[data-verdict='miss'],
.pc-table tr[data-verdict='unmapped'],
.pc-table tr[data-verdict='error'] {
  background: #fff7ed;
}

.pc-clip {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-mono {
  font-family: ui-monospace, monospace;
  font-size: 11px;
}

.pc-link {
  padding: 0;
  border: 0;
  color: #1d4ed8;
  background: transparent;
  cursor: pointer;
  font: inherit;
  text-decoration: underline;
}
</style>
