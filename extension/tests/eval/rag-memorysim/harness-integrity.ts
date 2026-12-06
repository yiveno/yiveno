/**
 * E2 Stage0.5：harness 内容哈希 + Recall 检索相关生产文件自基线 HEAD 未变核查。
 */

import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { RAG_MS_ROOT } from './constants'
import { sha256Text, stableStringify } from './hash-util'

/** E1 开跑基线（disposition 钉死）。 */
export const RAG_MS_BASELINE_CODE_HEAD = 'a85380f423bd8fdcc744dc969d467393d09b9bc1' as const

/** 计入 harness 内容哈希的扩展名（排除 frozen JSON / runs 产物）。 */
const HARNESS_HASH_EXTS = new Set(['.ts', '.mjs', '.md'])

function walkFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    // frozen/runs = 产物；scripts = 闭合探针/验收（非 run-time 臂路径）
    if (name === 'frozen' || name === 'runs' || name === 'scripts' || name === 'node_modules') {
      continue
    }
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
      continue
    }
    const ext = name.includes('.') ? `.${name.split('.').pop()}` : ''
    if (HARNESS_HASH_EXTS.has(ext)) out.push(full)
  }
}

/** 对 harness 源文件（不含 frozen/runs）做稳定内容哈希。 */
export function computeHarnessContentSha256(harnessRoot = RAG_MS_ROOT): string {
  const files: string[] = []
  walkFiles(harnessRoot, files)
  files.sort()
  const parts = files.map(f => {
    const rel = relative(harnessRoot, f).split('\\').join('/')
    return `${rel}\n${readFileSync(f, 'utf8')}`
  })
  return sha256Text(parts.join('\n---\n'))
}

/**
 * Recall 检索相关生产路径（相对仓库根）。
 * 用于核对自 baseline → final HEAD 是否未改（E2 承诺不改生产）。
 */
export const RECALL_RETRIEVAL_PROD_GLOBS = [
  'extension/src/application/recall',
  'extension/src/core/recall',
  'extension/src/core/dreaming',
  'extension/src/infrastructure/indexeddb/memory-notes',
  'extension/src/infrastructure/indexeddb/memory-note-embedding'
] as const

export type RecallProdUnchangedEvidence = {
  baselineHead: string
  finalHead: string
  unchanged: boolean
  changedPaths: string[]
  command: string
}

/** git diff --name-only baseline..final 在检索相关路径上的变更证据。 */
export function checkRecallProdUnchanged(input: {
  repoRoot: string
  baselineHead?: string
  finalHead: string
}): RecallProdUnchangedEvidence {
  const baseline = input.baselineHead ?? RAG_MS_BASELINE_CODE_HEAD
  const pathspecs = [
    'extension/src/application/recall',
    'extension/src/core/recall',
    'extension/src/core/dreaming',
    'extension/src/infrastructure/indexeddb/memory-notes-repository.ts',
    'extension/src/infrastructure/indexeddb/memory-notes-meta-repository.ts',
    'extension/src/infrastructure/indexeddb/memory-notes-types.ts',
    'extension/src/infrastructure/indexeddb/memory-note-embedding-repository.ts',
    'extension/src/infrastructure/indexeddb/memory-note-embedding-types.ts'
  ]
  const command = `git diff --name-only ${baseline}..${input.finalHead} -- ${pathspecs.join(' ')}`
  const raw = execSync(command, { cwd: input.repoRoot, encoding: 'utf8' }).trim()
  const changedPaths = raw ? raw.split('\n').filter(Boolean) : []
  return {
    baselineHead: baseline,
    finalHead: input.finalHead,
    unchanged: changedPaths.length === 0,
    changedPaths,
    command
  }
}

export function harnessIntegrityPayload(input: { repoRoot: string; finalHead: string }): {
  harnessContentSha256: string
  finalHead: string
  recallProdUnchanged: RecallProdUnchangedEvidence
} {
  return {
    harnessContentSha256: computeHarnessContentSha256(
      resolve(input.repoRoot, 'extension/tests/eval/rag-memorysim')
    ),
    finalHead: input.finalHead,
    recallProdUnchanged: checkRecallProdUnchanged({
      repoRoot: input.repoRoot,
      finalHead: input.finalHead
    })
  }
}

/** 稳定序列化供写 manifest。 */
export function stringifyIntegrity(payload: unknown): string {
  return stableStringify(payload)
}

export function sha256Object(value: unknown): string {
  return createHash('sha256').update(stableStringify(value), 'utf8').digest('hex')
}
