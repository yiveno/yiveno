#!/usr/bin/env bun
/**
 * E2.1-4 + GATE-11：阻止再提交 eval 大体积 JSON。
 * - rag-memorysim derived / embed-cache / llm-cache（原有）
 * - tests/eval 下任意 runs 目录中 >2MiB 的 JSON（含 user-sim 等）
 * 由 husky pre-commit 调用；不改写 git 历史。
 */
import { execSync } from 'node:child_process'
import { statSync } from 'node:fs'

const BLOCK_GLOBS = [
  'extension/tests/eval/rag-memorysim/frozen/derived/propositions.json',
  'extension/tests/eval/rag-memorysim/frozen/derived/memory-anchors.json',
  'extension/tests/eval/rag-memorysim/runs/embed-cache.json',
  'extension/tests/eval/rag-memorysim/runs/llm-cache.json'
]

const BLOCK_REGEX =
  /^extension\/tests\/eval\/rag-memorysim\/(frozen\/derived\/.+\.json|runs\/(.+\/)?(embed-cache|llm-cache)\.json)$/

/** summary 与诊断 JSON 允许入库（无 embedding 数组）。 */
const ALLOW_REGEX =
  /\/(propositions\.summary|memory-anchors\.summary|e21-prop-coverage|proposition-coverage-diagnosis|derived-validation|e2-acceptance-evidence|metrics|latest-metrics)\.json$/

const MAX_ALLOWED_BYTES = 2 * 1024 * 1024 // 2 MiB 软上限（非 summary 的 eval json）

/** eval 下任意 runs 目录中的大 JSON（含已删历史 flip-count 等） */
const EVAL_RUNS_JSON_REGEX = /^extension\/tests\/eval\/.+\/runs\/.+\.json$/

function stagedFiles() {
  const out = execSync('git diff --cached --name-only -z', { encoding: 'utf8' })
  return out.split('\0').filter(Boolean)
}

/** 暂存为删除的路径（git rm --cached 卫生动作允许）。 */
function stagedDeletions() {
  const out = execSync('git diff --cached --name-only --diff-filter=D -z', {
    encoding: 'utf8'
  })
  return new Set(out.split('\0').filter(Boolean))
}

const staged = stagedFiles()
const deletions = stagedDeletions()
const offenders = []

for (const file of staged) {
  if (ALLOW_REGEX.test(file)) continue
  // 允许停止跟踪大体积文件（删除 index，不删工作区）
  if (deletions.has(file)) continue
  const blockedNamed = BLOCK_GLOBS.includes(file)
  const blockedPattern = BLOCK_REGEX.test(file)
  if (blockedNamed || blockedPattern) {
    offenders.push({ file, reason: 'rag-memorysim blob path (use *.summary.json / hashes only)' })
    continue
  }

  const underRagMemorysim =
    file.startsWith('extension/tests/eval/rag-memorysim/') &&
    file.endsWith('.json') &&
    !ALLOW_REGEX.test(file)
  const underEvalRuns = EVAL_RUNS_JSON_REGEX.test(file) && !ALLOW_REGEX.test(file)

  if (underRagMemorysim || underEvalRuns) {
    try {
      const size = statSync(file).size
      if (size > MAX_ALLOWED_BYTES) {
        offenders.push({
          file,
          reason: `eval json > ${MAX_ALLOWED_BYTES} bytes (${size})`
        })
      }
    } catch {
      // 删除暂存等
    }
  }
}

if (offenders.length > 0) {
  console.error('[check-rag-memorysim-blobs] 拒绝暂存大体积/缓存文件：')
  for (const o of offenders) {
    console.error(`  - ${o.file}: ${o.reason}`)
  }
  console.error(
    '请只提交 frozen/derived/*.summary.json、runs/*/derived-validation.json 等摘要；本地 embeddings 用 derive 再生。eval/runs 下大 JSON（>2MiB）禁止入库。'
  )
  process.exit(1)
}

console.log('[check-rag-memorysim-blobs] ok')
