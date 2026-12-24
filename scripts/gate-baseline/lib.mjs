/**
 * 门禁前移：存量红基线 / 增量判定共用库。
 * lint 指纹 = file|rule（计数配额；零行号敏感）。
 * test:must 指纹 = file|fullName（须 caseId 级；禁整套件假绿）。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const LINT_BASELINE_PATH = join(ROOT, 'baselines/lint-known-reds.json')
export const TEST_MUST_BASELINE_PATH = join(ROOT, 'baselines/test-must-known-reds.json')

/**
 * test:must 存量红地板：caseId 级拆分后实测不得低于此（防手删装绿）。
 * 2026-12-25 实测 11（提示词估 28→37 偏高；以 runner 实测为准）。
 */
export const TEST_MUST_BASELINE_FLOOR = 11

/** @typedef {{ file: string, rule: string, line?: number, column?: number, severity: 'error' | 'warning', tool: 'eslint' | 'stylelint', message?: string, count?: number }} LintFinding */
/** @typedef {{ file: string, rule: string, count: number, severity: 'error' | 'warning', tool: 'eslint' | 'stylelint', message?: string }} LintQuotaEntry */
/** @typedef {{ file: string, test: string, fullName: string }} TestMustFinding */

/**
 * lint 指纹：仅 file|rule（行号漂移不构成新增红）。
 * @param {Pick<LintFinding, 'file' | 'rule'>} f
 */
export function lintFingerprint(f) {
  return `${f.file}|${f.rule}`
}

/**
 * @param {Pick<TestMustFinding, 'file' | 'fullName'>} f
 */
export function testMustFingerprint(f) {
  return `${f.file}|${f.fullName}`
}

/**
 * @param {string} absPath
 */
export function toRepoRelative(absPath) {
  return relative(ROOT, absPath).split('\\').join('/')
}

/**
 * @param {string} path
 */
export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * @param {string} path
 * @param {unknown} value
 */
export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function gitHeadShort() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8'
    }).trim()
  } catch {
    return 'unknown'
  }
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {{ encoding?: 'utf8', maxBuffer?: number }} [opts]
 */
export function runCapture(cwd, args, opts = {}) {
  const result = spawnSync(args[0], args.slice(1), {
    cwd,
    encoding: 'utf8',
    maxBuffer: opts.maxBuffer ?? 64 * 1024 * 1024,
    env: process.env
  })
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? ''
  }
}

/**
 * 将逐条 finding 聚合成 (file, rule) 配额条目。
 * 入口先按行列去重（stylelint 同点多 warning 不重复计数）。
 * @param {LintFinding[]} findings
 * @returns {LintQuotaEntry[]}
 */
export function aggregateLintQuotas(findings) {
  const unique = sortLintFindings(findings)
  /** @type {Map<string, LintQuotaEntry>} */
  const map = new Map()
  for (const f of unique) {
    const fp = lintFingerprint(f)
    const prev = map.get(fp)
    if (prev) {
      prev.count += 1
      if (f.severity === 'error') prev.severity = 'error'
    } else {
      map.set(fp, {
        file: f.file,
        rule: f.rule,
        count: 1,
        severity: f.severity,
        tool: f.tool,
        ...(typeof f.message === 'string' ? { message: f.message } : {})
      })
    }
  }
  return [...map.values()].sort((a, b) => lintFingerprint(a).localeCompare(lintFingerprint(b)))
}

/**
 * @param {string} workspaceDir 绝对路径
 * @param {string[]} files 相对 workspace 的路径；空 = 全量（eslint `.`）
 * @returns {LintFinding[]}
 */
export function collectEslintFindings(workspaceDir, files = []) {
  const repoPrefix = `${toRepoRelative(workspaceDir)}/`
  const targets = files.length > 0 ? files : ['.']
  const result = runCapture(workspaceDir, [
    'bunx',
    'eslint',
    ...targets,
    '--no-cache',
    '--no-warn-ignored',
    '-f',
    'json'
  ])
  let parsed
  try {
    parsed = JSON.parse(result.stdout || '[]')
  } catch {
    throw new Error(
      `eslint JSON 解析失败 (cwd=${workspaceDir}):\n${result.stderr || result.stdout.slice(0, 2000)}`
    )
  }
  return parseEslintJsonResults(parsed, workspaceDir, repoPrefix)
}

/**
 * 单趟 eslint --fix -f json：修完后直接从同次 stdout 取残留 finding。
 * @param {string} workspaceDir
 * @param {string[]} files 相对 workspace
 * @returns {{ findings: LintFinding[], fixStdout: string, fixStderr: string, status: number }}
 */
export function eslintFixAndCollect(workspaceDir, files) {
  const repoPrefix = `${toRepoRelative(workspaceDir)}/`
  const result = runCapture(workspaceDir, [
    'bunx',
    'eslint',
    ...files,
    '--no-cache',
    '--fix',
    '--no-warn-ignored',
    '-f',
    'json'
  ])
  let parsed
  try {
    parsed = JSON.parse(result.stdout || '[]')
  } catch {
    // --fix 时部分版本把非 JSON 混进 stdout；回退再扫一遍只读 json
    const findings = collectEslintFindings(workspaceDir, files)
    return {
      findings,
      fixStdout: result.stdout,
      fixStderr: result.stderr,
      status: result.status
    }
  }
  return {
    findings: parseEslintJsonResults(parsed, workspaceDir, repoPrefix),
    fixStdout: '',
    fixStderr: result.stderr,
    status: result.status
  }
}

/**
 * @param {unknown[]} parsed
 * @param {string} workspaceDir
 * @param {string} repoPrefix
 * @returns {LintFinding[]}
 */
function parseEslintJsonResults(parsed, workspaceDir, repoPrefix) {
  /** @type {LintFinding[]} */
  const findings = []
  for (const fileResult of parsed) {
    if (!fileResult || typeof fileResult !== 'object') continue
    const abs = String(fileResult.filePath ?? '')
    const file = abs ? toRepoRelative(abs) : `${repoPrefix}?`
    for (const msg of fileResult.messages ?? []) {
      if (!msg || typeof msg !== 'object') continue
      const rule = msg.ruleId ? String(msg.ruleId) : '(no-rule)'
      const severity = msg.severity === 2 ? 'error' : 'warning'
      findings.push({
        file,
        rule,
        line: Number(msg.line ?? 0),
        column: Number(msg.column ?? 0),
        severity,
        tool: 'eslint',
        message: typeof msg.message === 'string' ? msg.message : undefined
      })
    }
  }
  return findings
}

/**
 * @param {string} workspaceDir
 * @param {string[]} globsOrFiles
 * @param {{ config?: string }} [opts] config 相对 workspace 或绝对路径
 * @returns {LintFinding[]}
 */
export function collectStylelintFindings(workspaceDir, globsOrFiles, opts = {}) {
  if (globsOrFiles.length === 0) return []
  // stylelint JSON 经 -o 落盘：stdout/stderr 常被 Node MODULE_TYPELESS 警告污染
  const tmpDir = mkdtempSync(join(tmpdir(), 'yiveno-stylelint-'))
  const outPath = join(tmpDir, 'stylelint.json')
  try {
    const args = ['bunx', 'stylelint', ...globsOrFiles, '--no-cache', '-f', 'json', '-o', outPath]
    if (opts.config) {
      args.push('--config', opts.config)
    }
    const result = runCapture(workspaceDir, args)
    if (!existsSync(outPath)) {
      const combined = `${result.stderr || ''}\n${result.stdout || ''}`
      if (/No files matching/i.test(combined)) return []
      throw new Error(`stylelint 未写出 JSON (cwd=${workspaceDir}):\n${combined.slice(0, 2000)}`)
    }
    let parsed
    try {
      parsed = JSON.parse(readFileSync(outPath, 'utf8') || '[]')
    } catch (err) {
      throw new Error(
        `stylelint JSON 解析失败 (cwd=${workspaceDir}): ${err instanceof Error ? err.message : String(err)}`
      )
    }
    /** @type {LintFinding[]} */
    const findings = []
    for (const fileResult of parsed) {
      if (!fileResult || typeof fileResult !== 'object') continue
      const abs = String(fileResult.source ?? '')
      const file = abs ? toRepoRelative(abs) : toRepoRelative(join(workspaceDir, '?'))
      for (const w of fileResult.warnings ?? []) {
        if (!w || typeof w !== 'object') continue
        const rule = w.rule ? String(w.rule) : '(no-rule)'
        const severity = w.severity === 'warning' ? 'warning' : 'error'
        findings.push({
          file,
          rule,
          line: Number(w.line ?? 0),
          column: Number(w.column ?? 0),
          severity,
          tool: 'stylelint',
          message: typeof w.text === 'string' ? w.text : undefined
        })
      }
    }
    return findings
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

/**
 * 全仓 lint 实测（eslint + stylelint）。
 * @returns {LintFinding[]}
 */
export function collectAllLintFindings() {
  /** @type {LintFinding[]} */
  const all = []
  all.push(...collectEslintFindings(join(ROOT, 'extension')))
  all.push(...collectEslintFindings(join(ROOT, 'worker')))
  all.push(...collectEslintFindings(join(ROOT, 'website')))
  // 仓根 eslint（scripts / 根配置等）；无匹配则空
  try {
    all.push(...collectEslintFindings(ROOT, ['scripts', 'eslint.config.js', '.lintstagedrc.js']))
  } catch {
    // 根面可能无 eslint 可扫文件
  }
  all.push(...collectStylelintFindings(join(ROOT, 'extension'), ['src/**/*.{css,vue}']))
  all.push(...collectStylelintFindings(join(ROOT, 'website'), ['src/**/*.{css,vue}']))
  // probe Console：宽松档（无扩展 token 硬规则）
  try {
    all.push(
      ...collectStylelintFindings(
        join(ROOT, 'website'),
        ['../packages/yiveno-probe/src/**/*.{css,vue}'],
        { config: join(ROOT, 'packages/yiveno-probe/stylelint.config.js') }
      )
    )
  } catch {
    // probe 无匹配或配置缺失时跳过
  }
  return sortLintFindings(all)
}

/**
 * @param {LintFinding[]} findings
 */
export function sortLintFindings(findings) {
  const seen = new Set()
  const unique = []
  for (const f of findings) {
    // 逐条去重仍用行列，避免同点重复计入配额
    const key = `${lintFingerprint(f)}|${f.line ?? 0}|${f.column ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(f)
  }
  return unique.sort((a, b) => {
    const fp = lintFingerprint(a).localeCompare(lintFingerprint(b))
    if (fp !== 0) return fp
    return (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0)
  })
}

/**
 * @param {string} [path]
 * @returns {{ generatedAt: string, head: string, entries: LintQuotaEntry[], count: number }}
 */
export function loadLintBaseline(path = LINT_BASELINE_PATH) {
  if (!existsSync(path)) {
    throw new Error(`lint 存量红基线不存在: ${path}（先 bun run lint:baseline:generate）`)
  }
  const raw = readJson(path)
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) {
    throw new Error(`lint 基线结构无效: ${path}`)
  }
  /** @type {LintQuotaEntry[]} */
  const entries = raw.entries.map(
    /** @param {Record<string, unknown>} e */ e => {
      const file = String(e.file ?? '')
      const rule = String(e.rule ?? '')
      const count = typeof e.count === 'number' && e.count > 0 ? e.count : 1
      const severity = e.severity === 'warning' ? 'warning' : 'error'
      const tool = e.tool === 'stylelint' ? 'stylelint' : 'eslint'
      return {
        file,
        rule,
        count,
        severity,
        tool,
        ...(typeof e.message === 'string' ? { message: e.message } : {})
      }
    }
  )
  return {
    generatedAt: String(raw.generatedAt ?? ''),
    head: String(raw.head ?? ''),
    count: entries.length,
    entries
  }
}

/**
 * 配额差分：同 (file,rule) 当前 count ≤ 基线 count → 放行；超出 / 新 pair → 新增红。
 * @param {LintFinding[]} currentFindings
 * @param {LintQuotaEntry[]} baselineEntries
 */
export function diffLintFindings(currentFindings, baselineEntries) {
  const currentQuotas = aggregateLintQuotas(currentFindings)
  /** @type {Map<string, LintQuotaEntry>} */
  const baselineMap = new Map(baselineEntries.map(e => [lintFingerprint(e), e]))
  /** @type {Map<string, LintQuotaEntry>} */
  const currentMap = new Map(currentQuotas.map(e => [lintFingerprint(e), e]))

  /** @type {LintQuotaEntry[]} */
  const known = []
  /** @type {LintQuotaEntry[]} */
  const added = []
  /** @type {LintQuotaEntry[]} */
  const resolved = []

  for (const cur of currentQuotas) {
    const fp = lintFingerprint(cur)
    const base = baselineMap.get(fp)
    if (!base) {
      added.push(cur)
      continue
    }
    if (cur.count <= base.count) {
      known.push(cur)
    } else {
      known.push({ ...cur, count: base.count })
      added.push({ ...cur, count: cur.count - base.count })
    }
  }
  for (const base of baselineEntries) {
    if (!currentMap.has(lintFingerprint(base))) resolved.push(base)
  }
  return { known, added, resolved }
}

/**
 * @param {{ known: LintQuotaEntry[], added: LintQuotaEntry[], resolved: LintQuotaEntry[] }} diff
 * @param {{ label?: string }} [opts]
 */
export function formatLintDiffReport(diff, opts = {}) {
  const label = opts.label ?? 'lint:incremental'
  const knownHits = diff.known.reduce((n, e) => n + e.count, 0)
  const addedHits = diff.added.reduce((n, e) => n + e.count, 0)
  const lines = [
    `[${label}] 存量红 ${diff.known.length} pair / ${knownHits} hit（放行）· 新增红 ${diff.added.length} pair / ${addedHits} hit · 已消解 ${diff.resolved.length} pair`
  ]
  if (diff.added.length > 0) {
    lines.push(`[${label}] 新增红清单（须修或更新基线）:`)
    for (const f of diff.added.slice(0, 50)) {
      lines.push(`  + ${f.file} ${f.rule} ×${f.count} [${f.tool}/${f.severity}]`)
    }
    if (diff.added.length > 50) lines.push(`  … 另有 ${diff.added.length - 50} 条`)
  }
  return lines.join('\n')
}

/**
 * vitest JSON：收集失败用例；file 失败且 assertionResults 空 → suite-load-error。
 * @param {string} jsonPath
 * @returns {TestMustFinding[]}
 */
export function collectTestMustFailuresFromVitestJson(jsonPath) {
  const raw = readJson(jsonPath)
  /** @type {TestMustFinding[]} */
  const failures = []

  /**
   * @param {unknown} suite
   * @param {string[]} ancestors
   * @param {string} file
   */
  function walkSuite(suite, ancestors, file) {
    if (!suite || typeof suite !== 'object') return
    const s = /** @type {Record<string, unknown>} */ (suite)
    const name = typeof s.name === 'string' ? s.name : ''
    const nextAncestors = name && name !== file ? [...ancestors, name] : ancestors
    for (const t of /** @type {unknown[]} */ (s.specs ?? s.tests ?? [])) {
      if (!t || typeof t !== 'object') continue
      const test = /** @type {Record<string, unknown>} */ (t)
      const result = test.result
      const status =
        result && typeof result === 'object'
          ? String(/** @type {Record<string, unknown>} */ (result).state ?? '')
          : String(test.status ?? '')
      if (status !== 'fail' && status !== 'failed') continue
      const testName = String(test.name ?? test.title ?? '(unnamed)')
      const fullName = [...nextAncestors, testName].filter(Boolean).join(' > ')
      failures.push({
        file: toRepoRelative(resolve(ROOT, 'extension', file.replace(/^\.\//, ''))),
        test: testName,
        fullName
      })
    }
    for (const child of /** @type {unknown[]} */ (s.suites ?? [])) {
      walkSuite(child, nextAncestors, file)
    }
  }

  // vitest 3 JSON：testResults 或 顶层 suites
  if (Array.isArray(raw.testResults)) {
    for (const fileResult of raw.testResults) {
      const assertionResults = fileResult.assertionResults ?? []
      const filePath = String(fileResult.name ?? fileResult.file ?? '')
      const file = filePath.includes('extension/')
        ? toRepoRelative(filePath)
        : toRepoRelative(join(ROOT, 'extension', filePath.replace(/^\.\//, '')))
      const fileStatus = String(fileResult.status ?? '')
      if (
        (fileStatus === 'failed' || fileStatus === 'fail') &&
        (!Array.isArray(assertionResults) || assertionResults.length === 0)
      ) {
        failures.push({
          file,
          test: 'suite-load-error',
          fullName: 'suite-load-error'
        })
        continue
      }
      for (const a of assertionResults) {
        if (a.status !== 'failed') continue
        const titleParts = Array.isArray(a.ancestorTitles)
          ? [...a.ancestorTitles, a.title]
          : [a.fullName ?? a.title]
        const fullName = titleParts.filter(Boolean).join(' > ')
        failures.push({
          file,
          test: String(a.title ?? '(unnamed)'),
          fullName
        })
      }
    }
  } else if (Array.isArray(raw.testsuites) || Array.isArray(raw.suites)) {
    // 兜底：较少见结构
    for (const suite of raw.testsuites ?? raw.suites ?? []) {
      walkSuite(suite, [], String(suite.file ?? suite.name ?? 'unknown'))
    }
  }

  return failures.sort((a, b) => testMustFingerprint(a).localeCompare(testMustFingerprint(b)))
}

/**
 * @param {string} [path]
 */
export function loadTestMustBaseline(path = TEST_MUST_BASELINE_PATH) {
  if (!existsSync(path)) {
    throw new Error(`test:must 存量红基线不存在: ${path}（先 bun run test:must:baseline:generate）`)
  }
  const raw = readJson(path)
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) {
    throw new Error(`test:must 基线结构无效: ${path}`)
  }
  return /** @type {{ generatedAt: string, head: string, entries: TestMustFinding[] }} */ (raw)
}

/**
 * @param {TestMustFinding[]} current
 * @param {TestMustFinding[]} baselineEntries
 */
export function diffTestMustFindings(current, baselineEntries) {
  const baselineSet = new Set(baselineEntries.map(testMustFingerprint))
  const currentSet = new Set(current.map(testMustFingerprint))
  const known = current.filter(f => baselineSet.has(testMustFingerprint(f)))
  const added = current.filter(f => !baselineSet.has(testMustFingerprint(f)))
  const resolved = baselineEntries.filter(f => !currentSet.has(testMustFingerprint(f)))
  return { known, added, resolved }
}

/**
 * @param {{ known: TestMustFinding[], added: TestMustFinding[], resolved: TestMustFinding[] }} diff
 */
export function formatTestMustDiffReport(diff) {
  const lines = [
    `[test:must:incremental] 存量红 ${diff.known.length}（放行）· 新增红 ${diff.added.length} · 已消解 ${diff.resolved.length}`
  ]
  if (diff.added.length > 0) {
    lines.push(`[test:must:incremental] 新增红清单:`)
    for (const f of diff.added) {
      lines.push(`  + ${f.file} · ${f.fullName}`)
    }
  }
  return lines.join('\n')
}
