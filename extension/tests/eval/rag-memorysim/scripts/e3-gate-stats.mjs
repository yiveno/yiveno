/**
 * E3-3/E4：地基门 / 增益门 / 配对 bootstrap+McNemar / 失败分类。
 * bun tests/eval/rag-memorysim/scripts/e3-gate-stats.mjs <runId>
 */
import { createServer } from 'vite'
import { resolve, dirname } from 'node:path'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const stubs = resolve(root, 'tests/eval/rag-memorysim/stubs')
const runId = process.argv[2]
if (!runId) {
  console.error('usage: e3-gate-stats.mjs <runId>')
  process.exit(1)
}
const runDir = resolve(root, 'tests/eval/rag-memorysim/runs', runId)
const frozenDir = resolve(root, 'tests/eval/rag-memorysim/frozen')

const BOOTSTRAP_SEED = 20261206
const BOOTSTRAP_REPS = 10_000

const FOUNDATION_STRATA = new Set(['exact', 'semi-vague'])
const GAIN_STRATA = new Set(['vague-associative', 'false-memory'])

function loadJsonl(path) {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
}

function mulberry32(seed) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function pairedBootstrapDeltaCi(pairs, seed, reps = BOOTSTRAP_REPS) {
  const n = pairs.length
  if (n === 0) return { delta: 0, ci95Lower: 0, ci95Upper: 0, n: 0 }
  let sum = 0
  for (const p of pairs) sum += p.b - p.a
  const delta = sum / n
  const rng = mulberry32(seed)
  const samples = []
  for (let r = 0; r < reps; r += 1) {
    let boot = 0
    for (let i = 0; i < n; i += 1) {
      const pick = pairs[Math.floor(rng() * n)]
      boot += pick.b - pick.a
    }
    samples.push(boot / n)
  }
  samples.sort((x, y) => x - y)
  const lo = samples[Math.floor(0.025 * (samples.length - 1))]
  const hi = samples[Math.ceil(0.975 * (samples.length - 1))]
  return { delta, ci95Lower: lo, ci95Upper: hi, n }
}

function mcnemarFromPairedHits(pairs) {
  let b = 0
  let c = 0
  for (const p of pairs) {
    if (p.a === 0 && p.b === 1) b += 1
    if (p.a === 1 && p.b === 0) c += 1
  }
  const denom = b + c
  const chi2 = denom === 0 ? 0 : (Math.abs(b - c) - 1) ** 2 / denom
  return { b, c, chi2, discordant: denom }
}

function ciExcludesZero(ci) {
  return (ci.ci95Lower > 0 && ci.ci95Upper > 0) || (ci.ci95Lower < 0 && ci.ci95Upper < 0)
}

function hitAt5(clue, out) {
  if (!out || out.abstain) return 0
  const gold =
    clue.stratum === 'false-memory'
      ? (clue.falseMemory?.sourceTargetId ?? clue.targetId)
      : clue.targetId
  if (!gold) return 0
  return out.ranked.slice(0, 5).some(r => r.id === gold) ? 1 : 0
}

function hitAt1(clue, out) {
  if (!out || out.abstain) return 0
  const gold =
    clue.stratum === 'false-memory'
      ? (clue.falseMemory?.sourceTargetId ?? clue.targetId)
      : clue.targetId
  if (!gold) return 0
  return out.ranked[0]?.id === gold ? 1 : 0
}

function isNegFalseHit(out) {
  return Boolean(out && !out.abstain && out.ranked.length > 0)
}

function isCorrectAbstain(out) {
  if (!out) return false
  if (out.error) return false
  return out.abstain || out.ranked.length === 0
}

function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const server = await createServer({
  configFile: false,
  root,
  resolve: {
    alias: [
      {
        find: '@/core/dreaming/dreaming-constants',
        replacement: resolve(stubs, 'eval-dreaming-constants.ts')
      },
      { find: '@', replacement: resolve(root, 'src') }
    ]
  },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const { buildArmMetricsReport } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/metrics-agg.ts'
  )
  const { stableStringify } = await server.ssrLoadModule('/tests/eval/rag-memorysim/hash-util.ts')

  const clues = JSON.parse(readFileSync(resolve(frozenDir, 'clues-holdout.json'), 'utf8'))
  const metrics = JSON.parse(readFileSync(resolve(runDir, 'metrics.json'), 'utf8'))
  const arms = [
    'rag_base',
    'rag_strong',
    'yiveno_current',
    'yiveno_core',
    'yiveno_dreaming_sem',
    'yiveno_memory_sim'
  ]
  const rowsByArm = {}
  for (const arm of arms) {
    const p = resolve(runDir, `${arm}.jsonl`)
    if (!existsSync(p)) throw new Error(`missing_jsonl:${arm}`)
    rowsByArm[arm] = loadJsonl(p)
  }
  const byId = Object.fromEntries(
    arms.map(a => [a, new Map(rowsByArm[a].map(r => [r.clueId, r]))])
  )

  const tables = {
    micro: Object.fromEntries(arms.map(a => [a, metrics.metrics[a].micro])),
    byStratum: Object.fromEntries(arms.map(a => [a, metrics.metrics[a].byStratum])),
    bySourceQueryType: Object.fromEntries(
      arms.map(a => [a, metrics.metrics[a].bySourceQueryType])
    ),
    byPersona: Object.fromEntries(arms.map(a => [a, metrics.metrics[a].perPersona]))
  }

  // 地基门：exact+semi-vague R@5；delta = current - strong（负=输）
  const foundationClues = clues.filter(c => FOUNDATION_STRATA.has(c.stratum))
  const foundationPairs = foundationClues.map(c => ({
    a: hitAt5(c, byId.rag_strong.get(c.id)),
    b: hitAt5(c, byId.yiveno_current.get(c.id))
  }))
  const foundationCi = pairedBootstrapDeltaCi(foundationPairs, BOOTSTRAP_SEED, BOOTSTRAP_REPS)
  const foundationMc = mcnemarFromPairedHits(foundationPairs)
  const foundationR5Strong =
    foundationPairs.reduce((s, p) => s + p.a, 0) / foundationPairs.length
  const foundationR5Current =
    foundationPairs.reduce((s, p) => s + p.b, 0) / foundationPairs.length
  const foundationGapPp = (foundationR5Strong - foundationR5Current) * 100
  let foundationGate
  if (foundationGapPp > 2 && ciExcludesZero(foundationCi) && foundationCi.delta < 0) {
    foundationGate = '地基输'
  } else {
    foundationGate = '未证实输'
  }

  // 增益门：vague-associative+false-memory
  const gainClues = clues.filter(c => GAIN_STRATA.has(c.stratum))
  const gainR5Pairs = gainClues.map(c => ({
    a: hitAt5(c, byId.rag_strong.get(c.id)),
    b: hitAt5(c, byId.yiveno_memory_sim.get(c.id))
  }))
  const gainR5Ci = pairedBootstrapDeltaCi(gainR5Pairs, BOOTSTRAP_SEED ^ 0x11, BOOTSTRAP_REPS)
  const gainR5Strong = gainR5Pairs.reduce((s, p) => s + p.a, 0) / gainR5Pairs.length
  const gainR5Mem = gainR5Pairs.reduce((s, p) => s + p.b, 0) / gainR5Pairs.length
  const gainR5LeadPp = (gainR5Mem - gainR5Strong) * 100

  const negClues = clues.filter(c => c.stratum === 'negative')
  const negFhStrong = negClues.filter(c => isNegFalseHit(byId.rag_strong.get(c.id))).length / negClues.length
  const negFhMem =
    negClues.filter(c => isNegFalseHit(byId.yiveno_memory_sim.get(c.id))).length / negClues.length
  const negFhDropPp = (negFhStrong - negFhMem) * 100

  const abstainStrong =
    negClues.filter(c => isCorrectAbstain(byId.rag_strong.get(c.id))).length / negClues.length
  const abstainMem =
    negClues.filter(c => isCorrectAbstain(byId.yiveno_memory_sim.get(c.id))).length /
    negClues.length
  const abstainOk = abstainMem >= abstainStrong

  const latValidity = metrics.latencyValidity || {}
  const memLatValid = latValidity.yiveno_memory_sim
  const strongLatValid = latValidity.rag_strong
  const coldStrong = rowsByArm.rag_strong
    .filter(r => r.cacheHit !== true)
    .map(r => r.latencyMs)
    .filter(n => Number.isFinite(n))
  const coldMem = rowsByArm.yiveno_memory_sim
    .filter(r => r.cacheHit !== true)
    .map(r => r.latencyMs)
    .filter(n => Number.isFinite(n))
  const medColdStrong = median(coldStrong)
  const medColdMem = median(coldMem)
  let latencyPath = '未证实'
  let latencyLeadOk = false
  if (memLatValid === 'warm_or_mixed_cache') {
    latencyPath = '未证实（yiveno_memory_sim=warm_or_mixed_cache）'
  } else if (
    medColdStrong != null &&
    medColdMem != null &&
    coldStrong.length > 0 &&
    coldMem.length > 0
  ) {
    const drop = (medColdStrong - medColdMem) / medColdStrong
    latencyLeadOk = drop >= 0.4
    latencyPath = `可判（coldMed strong=${medColdStrong} mem=${medColdMem} drop=${(drop * 100).toFixed(1)}%）`
  } else {
    latencyPath = '未证实（缺有效冷行）'
  }

  const pathA = gainR5LeadPp >= 10 && ciExcludesZero(gainR5Ci) && gainR5Ci.delta > 0 && abstainOk
  const pathB =
    Math.abs(gainR5LeadPp) <= 2 &&
    negFhDropPp >= 15 &&
    latencyLeadOk &&
    abstainOk &&
    // R@5 近平的 CI 含 0 只算未证实——近平路径不要求 CI 排除 0，但领先路径要求
    true

  let gainGate
  if (pathA) gainGate = '增益门过（路径A：R@5≥+10pp）'
  else if (
    Math.abs(gainR5LeadPp) <= 2 &&
    negFhDropPp >= 15 &&
    abstainOk &&
    memLatValid === 'warm_or_mixed_cache'
  ) {
    gainGate = '未证实（延迟路径因 warm_or_mixed_cache；质量近平+negFH 条件见明细）'
  } else if (pathB) gainGate = '增益门过（路径B：近平+negFH+延迟）'
  else if (!ciExcludesZero(gainR5Ci) && Math.abs(gainR5LeadPp) >= 10) {
    gainGate = '未证实（R@5 CI 含 0）'
  } else {
    gainGate = '未过'
  }

  // Dreaming-Sem 次级
  const dreamMicro = metrics.metrics.yiveno_dreaming_sem.micro
  const currMicro = metrics.metrics.yiveno_current.micro
  const dreamingSecondary = {
    dR1: (dreamMicro.recallAt1 ?? 0) - (currMicro.recallAt1 ?? 0),
    dR5: (dreamMicro.recallAt5 ?? 0) - (currMicro.recallAt5 ?? 0),
    dNegFH:
      (dreamMicro.negativeFalseHitRate ?? 0) - (currMicro.negativeFalseHitRate ?? 0),
    dFmRescue:
      (dreamMicro.falseMemoryRescueRate ?? 0) - (currMicro.falseMemoryRescueRate ?? 0)
  }

  // 失败分类（不贴 clue 原文）
  function classifyFailure(clue, out, arm) {
    if (!out) return 'missing_row'
    if (clue.stratum === 'negative') {
      if (isNegFalseHit(out)) return '负例误命中'
      return null
    }
    if (clue.stratum === 'false-memory') {
      if (hitAt5(clue, out) === 1) return null
      return '错误记忆未救援'
    }
    // 正例
    if (out.abstain) return '错误弃答'
    const gold = clue.targetId
    if (!gold) return null
    const ids = out.ranked.map(r => r.id)
    if (ids.slice(0, 5).includes(gold)) return null
    // 候选池：Strong 有 out 时看 ranked 全长；Yiveno/base Top10
    if (!ids.includes(gold)) return '候选未入池'
    return '入池未进Top5'
  }

  const failFocusArms = ['yiveno_current', 'yiveno_memory_sim', 'rag_strong']
  const failureTaxonomy = {}
  for (const arm of failFocusArms) {
    const counts = {
      候选未入池: 0,
      入池未进Top5: 0,
      错误弃答: 0,
      负例误命中: 0,
      错误记忆未救援: 0
    }
    const byStratum = {}
    const bySourceQueryType = {}
    const byPersona = {}
    const byFmTransform = {}
    for (const clue of clues) {
      const out = byId[arm].get(clue.id)
      const cls = classifyFailure(clue, out, arm)
      if (!cls || !(cls in counts)) continue
      counts[cls] += 1
      byStratum[clue.stratum] = byStratum[clue.stratum] || {}
      byStratum[clue.stratum][cls] = (byStratum[clue.stratum][cls] || 0) + 1
      bySourceQueryType[clue.sourceQueryType] = bySourceQueryType[clue.sourceQueryType] || {}
      bySourceQueryType[clue.sourceQueryType][cls] =
        (bySourceQueryType[clue.sourceQueryType][cls] || 0) + 1
      byPersona[clue.personaId] = byPersona[clue.personaId] || {}
      byPersona[clue.personaId][cls] = (byPersona[clue.personaId][cls] || 0) + 1
      if (clue.falseMemory?.transform) {
        const t = clue.falseMemory.transform
        byFmTransform[t] = byFmTransform[t] || {}
        byFmTransform[t][cls] = (byFmTransform[t][cls] || 0) + 1
      }
    }
    const totalFail = Object.values(counts).reduce((a, b) => a + b, 0)
    failureTaxonomy[arm] = {
      counts,
      rates: Object.fromEntries(
        Object.entries(counts).map(([k, v]) => [k, totalFail ? v / totalFail : 0])
      ),
      totalFail,
      shareOfN: totalFail / clues.length,
      byStratum,
      bySourceQueryType,
      byPersona,
      byFmTransform
    }
  }

  const out = {
    runId,
    bootstrap: { seed: BOOTSTRAP_SEED, reps: BOOTSTRAP_REPS },
    tables,
    foundationGate: {
      denominator: 'exact+semi-vague',
      n: foundationClues.length,
      r5Strong: foundationR5Strong,
      r5Current: foundationR5Current,
      gapPpStrongMinusCurrent: foundationGapPp,
      pairedDeltaCurrentMinusStrong: foundationCi,
      mcnemar: foundationMc,
      verdict: foundationGate
    },
    gainGate: {
      denominator: 'vague-associative+false-memory',
      n: gainClues.length,
      r5Strong: gainR5Strong,
      r5MemorySim: gainR5Mem,
      r5LeadPp: gainR5LeadPp,
      pairedDeltaMemMinusStrong: gainR5Ci,
      negFhStrong,
      negFhMemorySim: negFhMem,
      negFhDropPp,
      abstainCorrectStrong: abstainStrong,
      abstainCorrectMemorySim: abstainMem,
      abstainOk,
      latencyPath,
      latencyValidity: { rag_strong: strongLatValid, yiveno_memory_sim: memLatValid },
      medianColdLatencyMs: { rag_strong: medColdStrong, yiveno_memory_sim: medColdMem },
      pathA,
      pathB,
      verdict: gainGate
    },
    dreamingSecondary,
    failureTaxonomy,
    recomputedMicroMatchNote: 'tables.micro 来自 metrics.json（应由 write-e3-acceptance 从 JSONL 重算）'
  }

  // 附带再算一遍 micro 对拍摘要
  const recheck = {}
  for (const arm of arms) {
    recheck[arm] = buildArmMetricsReport(arm, clues, rowsByArm[arm]).micro
  }
  out.recomputedMicro = recheck

  const outPath = resolve(runDir, 'e3-gate-stats.json')
  writeFileSync(outPath, `${stableStringify(out)}\n`, 'utf8')
  console.log(JSON.stringify({
    foundationGate: out.foundationGate.verdict,
    gainGate: out.gainGate.verdict,
    foundation: {
      n: out.foundationGate.n,
      r5Strong: out.foundationGate.r5Strong,
      r5Current: out.foundationGate.r5Current,
      gapPp: out.foundationGate.gapPpStrongMinusCurrent,
      ci: out.foundationGate.pairedDeltaCurrentMinusStrong
    },
    gain: {
      n: out.gainGate.n,
      r5LeadPp: out.gainGate.r5LeadPp,
      negFhDropPp: out.gainGate.negFhDropPp,
      abstainOk: out.gainGate.abstainOk,
      latencyPath: out.gainGate.latencyPath
    },
    dreamingSecondary,
    wrote: outPath
  }, null, 2))
} finally {
  await server.close()
}
