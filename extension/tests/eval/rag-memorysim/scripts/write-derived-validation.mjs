/**
 * E2-C2：派生校验摘要（无 embedding 数组）。
 * bun/node: tests/eval/rag-memorysim/scripts/write-derived-validation.mjs
 */
import { createServer } from 'vite'
import { resolve, dirname } from 'node:path'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const ragRoot = resolve(root, 'tests/eval/rag-memorysim')
const stubs = resolve(ragRoot, 'stubs')
const frozen = resolve(ragRoot, 'frozen')
const derived = resolve(frozen, 'derived')
const outPath = resolve(
  ragRoot,
  'runs/run-2026-12-06_05-44-00/derived-validation.json'
)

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
  const { memoryItemSourceText, memoryItemTitle, isTraceableQuote } =
    await server.ssrLoadModule('/tests/eval/rag-memorysim/source-text.ts')
  const { RAG_MS_ROOT } = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/constants.ts'
  )

  const props = JSON.parse(
    readFileSync(resolve(derived, 'propositions.json'), 'utf8')
  )
  const anchors = JSON.parse(
    readFileSync(resolve(derived, 'memory-anchors.json'), 'utf8')
  )

  // load frozen corpus by persona
  const corpusFiles = readdirSync(frozen).filter(
    f => f.startsWith('corpus-') && f.endsWith('.json')
  )
  const itemsById = new Map()
  for (const f of corpusFiles) {
    const raw = JSON.parse(readFileSync(resolve(frozen, f), 'utf8'))
    const items = Array.isArray(raw) ? raw : raw.items || raw.corpus || []
    for (const it of items) itemsById.set(it.id, it)
  }

  // propositions（含 per-persona；E2.1）
  let propRows = 0
  const statusCounts = {}
  let ok = 0
  let empty = 0
  let omitted = 0
  let dropped = 0
  let evalBatchFailed = 0
  let sourcesWithProps = 0
  let sourceTotal = 0
  let propEmb = 0
  let propDim = null
  const perPersona = {}
  for (const [pid, persona] of Object.entries(props.personas || {})) {
    const rows = persona.rows || []
    sourceTotal += rows.length
    propRows += rows.length
    let personaHasOk = 0
    let personaWithProps = 0
    const pStatus = {}
    const pFail = {}
    for (const row of rows) {
      const st = row.status || 'unknown'
      statusCounts[st] = (statusCounts[st] || 0) + 1
      pStatus[st] = (pStatus[st] || 0) + 1
      if (row.failClass) pFail[row.failClass] = (pFail[row.failClass] || 0) + 1
      if (st === 'ok') {
        ok += 1
        const n = (row.propositions || row.notes || []).length
        if (n > 0) personaHasOk += 1
      } else if (st === 'empty') empty += 1
      else if (st === 'omitted') omitted += 1
      else if (st === 'dropped') dropped += 1
      else if (st === 'eval_batch_failed') evalBatchFailed += 1
      if ((row.propositions || []).length > 0) personaWithProps += 1
    }
    sourcesWithProps += personaHasOk
    perPersona[pid] = {
      rows: rows.length,
      statusCounts: pStatus,
      failClassCounts: pFail,
      sourcesWithProps: personaWithProps,
      coverage: rows.length ? personaWithProps / rows.length : 0,
      noteEmbeddings: (persona.noteEmbeddings || []).length
    }
    for (const emb of persona.noteEmbeddings || []) {
      propEmb += 1
      if (propDim == null && Array.isArray(emb.embedding)) propDim = emb.embedding.length
    }
  }
  // coverage: sources with ≥1 proposition among compile targets
  // Prefer counting ok rows that produced noteEmbeddings via rows with propositions
  let sourcesWithPropText = 0
  let compileTargetSources = 0
  for (const [, persona] of Object.entries(props.personas || {})) {
    for (const row of persona.rows || []) {
      compileTargetSources += 1
      const propsList = row.propositions || []
      if (Array.isArray(propsList) && propsList.length > 0) sourcesWithPropText += 1
      else if (row.status === 'ok' && (row.propositionCount ?? 0) > 0) sourcesWithPropText += 1
    }
  }

  // Inspect one ok row shape if needed
  let sampleKeys = null
  outer: for (const [, persona] of Object.entries(props.personas || {})) {
    for (const row of persona.rows || []) {
      sampleKeys = Object.keys(row)
      break outer
    }
  }

  // anchors
  let anchorTotal = 0
  let sourcesWithAnchors = 0
  let anchorSourceTotal = 0
  let ancEmb = 0
  let ancDim = null
  let quotePass = 0
  let quoteFail = 0
  let quoteMissingItem = 0
  for (const [, persona] of Object.entries(anchors.personas || {})) {
    const list = persona.anchors || []
    // group by sourceItemId for coverage
    const bySource = new Map()
    for (const a of list) {
      anchorTotal += 1
      const sid = a.sourceItemId
      bySource.set(sid, (bySource.get(sid) || 0) + 1)
      const item = itemsById.get(sid)
      if (!item) {
        quoteFail += 1
        quoteMissingItem += 1
        continue
      }
      const body = memoryItemSourceText(item)
      const title = memoryItemTitle(item)
      const q = a.sourceQuote || ''
      if (isTraceableQuote(body, q) || isTraceableQuote(title, q)) quotePass += 1
      else quoteFail += 1
    }
    sourcesWithAnchors += bySource.size
    // corpus size for this persona if present
    for (const emb of persona.noteEmbeddings || []) {
      ancEmb += 1
      if (ancDim == null && Array.isArray(emb.embedding)) ancDim = emb.embedding.length
    }
  }

  // persona corpus item counts for anchor coverage denominator
  let corpusItemTotal = itemsById.size
  for (const [, persona] of Object.entries(anchors.personas || {})) {
    anchorSourceTotal += new Set((persona.anchors || []).map(a => a.sourceItemId)).size
  }

  const summary = {
    schemaVersion: 1,
    kind: 'rag-memorysim-e2-derived-validation',
    runId: 'run-2026-12-06_05-44-00',
    propositions: {
      rowsTotal: propRows,
      statusCounts,
      ok,
      empty,
      omitted,
      dropped,
      evalBatchFailed,
      discardedUntraceable: props.discardedUntraceable ?? null,
      compileModel: props.compileModel ?? null,
      embedModel: props.embedModel ?? null,
      embeddingCount: propEmb,
      embeddingDim: propDim,
      sourcesWithPropositions: sourcesWithPropText,
      compileTargetSources,
      sourceCoverage:
        compileTargetSources > 0 ? sourcesWithPropText / compileTargetSources : null,
      sampleRowKeys: sampleKeys,
      perPersona
    },
    memoryAnchors: {
      anchorsTotal: anchorTotal,
      discardedUntraceable: anchors.discardedUntraceable ?? null,
      embedModel: anchors.embedModel ?? null,
      embeddingCount: ancEmb,
      embeddingDim: ancDim,
      sourcesWithAnchors,
      corpusItemTotal,
      sourceCoverage:
        corpusItemTotal > 0 ? sourcesWithAnchors / corpusItemTotal : null,
      sourceQuoteRecheck: {
        pass: quotePass,
        fail: quoteFail,
        missingItem: quoteMissingItem,
        totalChecked: quotePass + quoteFail
      }
    },
    ragMsRoot: RAG_MS_ROOT
  }

  writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
  console.log(JSON.stringify(summary, null, 2))
  console.log(`[derived-validation] wrote ${outPath}`)
} finally {
  await server.close()
}
