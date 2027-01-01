#!/usr/bin/env bun
/**
 * 文档 ↔ 代码漂移门禁：
 * 1. background message type：registry ↔ handler ↔ messaging schema
 * 2. 产品文档 §4 核心 type 表 ⊆ registry（读文档仓；缺失时 skip）
 * 3. CURRENT.md 存在且含更新日期（读文档仓；缺失时降级校验 session-boot 指针契约）
 * 4. session-boot.mdc 指针契约（只指向 CURRENT，禁复制当下；sync-ide-boot --check）
 */
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasDocsRepo, resolveDocsRepoRoot } from './lib/docs-repo.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const docsRoot = resolveDocsRepoRoot(root)
const docsAvailable = hasDocsRepo(docsRoot)

if (!docsAvailable) {
  console.log(
    `ℹ️  doc:check: skip 跨仓文档校验（未找到 yiveno-docs：${docsRoot}；请 clone 到 ../yiveno-docs 或设 YIVENO_DOCS_DIR；仓内 registry / GATE-01 / ES-1 / session-boot 仍跑）`
  )
}

const REGISTRY_PATH = join(root, 'docs/engineering/background-message-types.registry')
const HANDLER_PATH = join(root, 'extension/src/background/message-map.ts')
const LEGACY_HANDLER_PATH = join(root, 'extension/src/background/handlers/message-handler.ts')
const PRODUCT_DOC_PATH = join(docsRoot, 'specs/product/Yiveno-产品文档-v4.0.md')
const CURRENT_PATH = join(docsRoot, 'specs/product/CURRENT.md')
const SESSION_BOOT_PATH = join(root, '.cursor/rules/session-boot.mdc')
const SYNC_SCRIPT = join(root, 'scripts/sync-ide-boot.mjs')

const CURRENT_POINTER = 'yiveno-docs/specs/product/CURRENT.md'
const LEGACY_BOOT_START = '<!-- SYNC:IDE_BOOT:START -->'
const LEGACY_BOOT_END = '<!-- SYNC:IDE_BOOT:END -->'

const MESSAGING_SCHEMA_FILES = [
  'extension/src/core/messaging/background-messages.ts',
  'extension/src/core/messaging/memory-messages.ts',
  'extension/src/core/messaging/recall-messages.ts',
  'extension/src/core/messaging/import-messages.ts',
  'extension/src/core/messaging/settings-messages.ts',
  'extension/src/core/messaging/dual-thread-messages.ts',
  'extension/src/core/messaging/daily-review-messages.ts',
  'extension/src/core/messaging/commands-messages.ts',
  'extension/src/core/messaging/account-sync-messages.ts',
  'extension/src/core/messaging/mcp-messages.ts',
  'extension/src/core/messaging/debug-messages.ts',
  'extension/src/core/messaging/preference-messages.ts'
].map(p => join(root, p))

function read(path) {
  return readFileSync(path, 'utf8')
}

function loadRegistry(path) {
  return read(path)
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
}

function extractHandlerTypes(source) {
  const types = new Set()
  // message-map：type: 'FOO' 或 entry('FOO'
  for (const match of source.matchAll(/(?:type:\s*|entry\(\s*)'([A-Z][A-Z0-9_]+)'/g)) {
    types.add(match[1])
  }
  // 兼容残留 switch（message-handler 过渡期）
  for (const match of source.matchAll(/case\s+'([A-Z][A-Z0-9_]+)':/g)) {
    types.add(match[1])
  }
  return types
}

function extractSchemaTypes(files) {
  const types = new Set()
  const re = /type:\s*'([A-Z][A-Z0-9_]+)'/g
  for (const file of files) {
    const source = read(file)
    for (const match of source.matchAll(re)) {
      types.add(match[1])
    }
  }
  return types
}

function extractProductDocSection4Types(source) {
  const start = source.indexOf('## 4. 消息协议（Normative）')
  if (start < 0) {
    throw new Error('产品文档缺少 §4 消息协议')
  }
  const slice = source.slice(start, start + 4000)
  // 表头列宽随 prettier 可能变化；只锚定 type / 用途 列名
  const tableStart = slice.search(/\|\s*type\s*\|\s*用途/)
  if (tableStart < 0) {
    throw new Error('产品文档 §4 缺少 type 表')
  }
  const tableEnd = slice.indexOf('\n\n新增能力', tableStart)
  const table = tableEnd > tableStart ? slice.slice(tableStart, tableEnd) : slice.slice(tableStart)
  const types = new Set()
  for (const match of table.matchAll(/\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/g)) {
    types.add(match[1])
  }
  return types
}

function diffOnlyIn(a, b) {
  return [...a].filter(x => !b.has(x)).sort()
}

function extractLastUpdatedDate(text) {
  const match = text.match(/最后更新[\s\S]{0,24}(\d{4}-\d{2}-\d{2})/)
  return match?.[1] ?? null
}

/** 单仓降级校验：文档仓不可用时校验 session-boot 指针契约（禁 SYNC 复制块）。 */
function checkSessionBootFallback(bootPath) {
  const errs = []
  if (!existsSync(bootPath)) {
    errs.push('缺少 .cursor/rules/session-boot.mdc')
    return { errors: errs, date: null }
  }
  const text = read(bootPath)
  if (text.includes(LEGACY_BOOT_START) || text.includes(LEGACY_BOOT_END)) {
    errs.push('session-boot.mdc 仍含 SYNC:IDE_BOOT 复制块（当下只读 CURRENT.md）')
  }
  if (!text.includes(CURRENT_POINTER)) {
    errs.push(`session-boot.mdc 缺少当下指针：${CURRENT_POINTER}`)
  }
  if (/^\| \*\*主线\*\* \|/m.test(text) || text.includes('## 当下')) {
    errs.push('session-boot.mdc 仍含「当下」状态表；禁复制')
  }
  return { errors: errs, date: null }
}

const errors = []
const notes = []
let section4Checked = false
let currentDateLabel = '?'

if (!existsSync(REGISTRY_PATH)) {
  errors.push(`缺少 registry: ${REGISTRY_PATH}`)
} else {
  const registry = new Set(loadRegistry(REGISTRY_PATH))
  const handler = extractHandlerTypes(read(HANDLER_PATH))
  // 若 message-handler 仍含 case 链，并入差集校验（防双源漂移）
  if (existsSync(LEGACY_HANDLER_PATH)) {
    for (const t of extractHandlerTypes(read(LEGACY_HANDLER_PATH))) {
      handler.add(t)
    }
  }
  const schema = extractSchemaTypes(MESSAGING_SCHEMA_FILES)

  const registryOnly = diffOnlyIn(registry, handler)
  const handlerOnly = diffOnlyIn(handler, registry)
  if (registryOnly.length > 0) {
    errors.push(`registry 多出（message-map 无）: ${registryOnly.join(', ')}`)
  }
  if (handlerOnly.length > 0) {
    errors.push(`message-map 有但 registry 缺: ${handlerOnly.join(', ')}`)
  }

  const handlerNotInSchema = diffOnlyIn(handler, schema)
  if (handlerNotInSchema.length > 0) {
    errors.push(
      `message-map type 在 messaging schema 中无 type 定义: ${handlerNotInSchema.join(', ')}`
    )
  }

  if (docsAvailable && existsSync(PRODUCT_DOC_PATH)) {
    const docCore = extractProductDocSection4Types(read(PRODUCT_DOC_PATH))
    const docNotInRegistry = diffOnlyIn(docCore, registry)
    if (docNotInRegistry.length > 0) {
      errors.push(`产品文档 §4 核心 type 未在 registry 登记: ${docNotInRegistry.join(', ')}`)
    }
    section4Checked = true
  } else {
    notes.push(`skip 产品文档 §4 校验（未找到文档仓文件：${PRODUCT_DOC_PATH}）`)
  }
}

if (docsAvailable && existsSync(CURRENT_PATH)) {
  const currentText = read(CURRENT_PATH)
  const date = extractLastUpdatedDate(currentText)
  if (!date) {
    errors.push('CURRENT.md 缺少「最后更新：YYYY-MM-DD」')
  } else {
    currentDateLabel = date
  }
} else {
  notes.push(`skip CURRENT.md 校验（未找到文档仓文件：${CURRENT_PATH}；降级校验 session-boot.mdc）`)
  const fallback = checkSessionBootFallback(SESSION_BOOT_PATH)
  errors.push(...fallback.errors)
  currentDateLabel = fallback.date ? `${fallback.date} (boot-fallback)` : '?'
}

/** 双线程暗线基建：core 脚手架必须存在（散文权威文档已迁 yiveno-docs，不再由代码仓存在性门禁钉住）。 */
const DUAL_THREAD_REQUIRED_PATHS = [
  'extension/src/core/recall/dual-thread/recall-failure-attribution.ts',
  'extension/src/core/recall/dual-thread/recall-adaptation-config.ts',
  'extension/src/core/recall/dual-thread/dual-thread-aggregate.ts'
]
for (const rel of DUAL_THREAD_REQUIRED_PATHS) {
  const abs = join(root, rel)
  if (!existsSync(abs)) {
    errors.push(`暗线基建缺失: ${rel}`)
  }
}

for (const note of notes) {
  console.log(`ℹ️  ${note}`)
}

if (errors.length > 0) {
  console.error('❌ doc-drift 校验失败:')
  for (const line of errors) {
    console.error(`  - ${line}`)
  }
  console.error(
    '\n修复：新增 message type 时同步 registry、core/messaging/*、message-map、产品文档 §4（若属核心表）。'
  )
  process.exit(1)
}

const syncCheck = spawnSync(process.execPath, [SYNC_SCRIPT, '--check'], {
  cwd: root,
  stdio: 'inherit'
})
if (syncCheck.status !== 0) {
  process.exit(syncCheck.status ?? 1)
}

/** GATE-01：两种 cwd 下架构铁律一致 + 红绿探针（scripts/check-eslint-architecture-gate.mjs） */
const ESLINT_ARCH_GATE = join(root, 'scripts/check-eslint-architecture-gate.mjs')
const eslintArchGate = spawnSync(process.execPath, [ESLINT_ARCH_GATE], {
  cwd: root,
  stdio: 'inherit'
})
if (eslintArchGate.status !== 0) {
  process.exit(eslintArchGate.status ?? 1)
}

/** ES-1：pages 模板红线红绿探针 + allowlist ≤10（Queue 2B-2） */
const ES1_GATE = join(root, 'scripts/check-es1-vue-template-gate.mjs')
const es1Gate = spawnSync(process.execPath, [ES1_GATE], {
  cwd: root,
  stdio: 'inherit'
})
if (es1Gate.status !== 0) {
  process.exit(es1Gate.status ?? 1)
}

/** D-DOCS-BATCH：行为面未交付改动 ↔ yiveno-docs 同批迹象（警告级，不失败） */
const DOCS_BATCH_WARN = join(root, 'scripts/check-docs-batch-sync-warn.mjs')
const docsBatchWarn = spawnSync(process.execPath, [DOCS_BATCH_WARN], {
  cwd: root,
  stdio: 'inherit'
})
if (docsBatchWarn.status !== 0) {
  // 脚本约定 exit 0；非 0 仅表示脚本自身故障
  process.exit(docsBatchWarn.status ?? 1)
}

const registryCount = existsSync(REGISTRY_PATH) ? loadRegistry(REGISTRY_PATH).length : 0
const sec4Summary = section4Checked ? '§4 core ⊆ registry' : '§4 skipped (no docs-repo)'
console.log(
  `✅ doc-drift ok（registry ${registryCount} types · CURRENT ${currentDateLabel} · session-boot pointer · ${sec4Summary} · GATE-01 · ES-1 · docs-batch-warn）`
)
