#!/usr/bin/env bun
/**
 * 当下焦点门禁（指针契约 · 5-102-3 起不再把 CURRENT 复制进 session-boot）。
 * 「当下」唯一手写源：yiveno-docs/specs/product/CURRENT.md
 * session-boot.mdc 只保留指针 + 冻结铁律（复制即漂移）。
 *
 *   bun run sync:ide-boot                 # 校验 CURRENT + session-boot 指针（文档仓缺失时报错退出 1）
 *   bun run sync:ide-boot --check         # 同上；文档仓缺失时降级结构自检并退出 0
 *   bun run sync:ide-boot --check --require-docs  # 强制双仓（文档仓缺失则退出 1）
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasDocsRepo, resolveDocsRepoRoot } from './lib/docs-repo.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const docsRoot = resolveDocsRepoRoot(root)
const CURRENT_PATH = join(docsRoot, 'specs/product/CURRENT.md')
const SESSION_BOOT_PATH = join(root, '.cursor/rules/session-boot.mdc')

const LEGACY_START = '<!-- SYNC:IDE_BOOT:START -->'
const LEGACY_END = '<!-- SYNC:IDE_BOOT:END -->'
const CURRENT_POINTER = 'yiveno-docs/specs/product/CURRENT.md'

function extractLastUpdatedDate(text) {
  return text.match(/最后更新[\s\S]{0,24}(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
}

function checkSessionBootPointerContract() {
  if (!existsSync(SESSION_BOOT_PATH)) {
    console.error('❌ 缺少 .cursor/rules/session-boot.mdc')
    process.exit(1)
  }
  const boot = readFileSync(SESSION_BOOT_PATH, 'utf8')
  if (boot.includes(LEGACY_START) || boot.includes(LEGACY_END)) {
    console.error(
      '❌ session-boot.mdc 仍含 SYNC:IDE_BOOT 复制块；当下只读 CURRENT.md，禁在 rules 内复制（复制即漂移）'
    )
    process.exit(1)
  }
  if (!boot.includes(CURRENT_POINTER)) {
    console.error(`❌ session-boot.mdc 缺少当下指针：${CURRENT_POINTER}`)
    process.exit(1)
  }
  if (/^\| \*\*主线\*\* \|/m.test(boot) || boot.includes('## 当下')) {
    console.error('❌ session-boot.mdc 仍含「当下」状态表；请删复制、只留 CURRENT 指针')
    process.exit(1)
  }
}

function checkBootStructureOnly() {
  checkSessionBootPointerContract()
  console.log(
    `ℹ️  skip CURRENT.md 对拍（未找到 yiveno-docs：${docsRoot}）；session-boot.mdc 指针契约自检通过`
  )
}

function syncSessionBoot(checkOnly, requireDocs) {
  const currentAvailable = hasDocsRepo(docsRoot) && existsSync(CURRENT_PATH)

  if (!currentAvailable) {
    if (checkOnly && !requireDocs) {
      checkBootStructureOnly()
      return
    }
    console.error(
      `❌ 未找到文档仓 CURRENT.md（期望路径：${CURRENT_PATH}）。\n` +
        '   请先 clone yiveno-docs 到 ../yiveno-docs，或设置环境变量 YIVENO_DOCS_DIR 指向文档仓后再执行。'
    )
    process.exit(1)
  }

  checkSessionBootPointerContract()

  const current = readFileSync(CURRENT_PATH, 'utf8')
  const date = extractLastUpdatedDate(current)
  if (!date) {
    console.error('❌ CURRENT.md 缺少「最后更新：YYYY-MM-DD」')
    process.exit(1)
  }

  // 写入模式与校验模式语义相同：不再改写 session-boot（指针契约）
  const verb = checkOnly ? '校验' : '确认'
  console.log(`✅ session-boot 指针契约通过；CURRENT.md ${verb} OK（${date}；不再复制进 rules）`)
}

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const requireDocs = args.includes('--require-docs')
syncSessionBoot(checkOnly, requireDocs)
