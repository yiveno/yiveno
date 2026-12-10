#!/usr/bin/env bun
/**
 * GATE-01：ESLint flat config 架构铁律防复发。
 * - 代表文件在仓根 / extension 两种 cwd 下 print-config 关键规则一致
 * - 铁律禁项齐全（core DDD imports、bookmarks/storage、supabase）
 * - 红绿探针：临时注入违规 import 应红，移除应绿（探针不留仓）
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const extensionDir = join(root, 'extension')

/** @typedef {{ paths?: Array<{ name: string }>, patterns?: Array<{ group: string[], message?: string }> }} RestrictedImportsOpts */

/**
 * @param {string} cwd
 * @param {string} fileRelToCwd
 */
function printConfig(cwd, fileRelToCwd) {
  const result = spawnSync('bunx', ['eslint', '--print-config', fileRelToCwd], {
    cwd,
    encoding: 'utf8',
    env: process.env
  })
  if (result.status !== 0) {
    throw new Error(
      `eslint --print-config 失败 (cwd=${cwd}, file=${fileRelToCwd}):\n${result.stderr || result.stdout}`
    )
  }
  return JSON.parse(result.stdout)
}

/**
 * @param {unknown} rule
 * @returns {RestrictedImportsOpts | null}
 */
function restrictedImportsOpts(rule) {
  if (!Array.isArray(rule) || rule.length < 2 || typeof rule[1] !== 'object' || rule[1] === null) {
    return null
  }
  return /** @type {RestrictedImportsOpts} */ (rule[1])
}

/**
 * @param {unknown} rule
 * @returns {string[]}
 */
function restrictedSyntaxSelectors(rule) {
  if (!Array.isArray(rule)) return []
  return rule
    .slice(1)
    .filter(item => item && typeof item === 'object' && 'selector' in item)
    .map(item => /** @type {{ selector: string }} */ (item).selector)
}

/**
 * @param {RestrictedImportsOpts | null} opts
 * @param {string} pathName
 */
function hasImportPath(opts, pathName) {
  return Boolean(opts?.paths?.some(p => p.name === pathName))
}

/**
 * @param {RestrictedImportsOpts | null} opts
 * @param {string} needle  group 中任一子串
 */
function hasImportGroupNeedle(opts, needle) {
  return Boolean(opts?.patterns?.some(p => p.group.some(g => g.includes(needle))))
}

/**
 * @param {string[]} selectors
 * @param {string} needle
 */
function hasSelectorNeedle(selectors, needle) {
  return selectors.some(s => s.includes(needle))
}

/**
 * 稳定序列化关键规则，便于两种 cwd 对照。
 * @param {Record<string, unknown>} config
 */
function summarizeIronRules(config) {
  const rules = /** @type {Record<string, unknown>} */ (config.rules ?? {})
  const imports = restrictedImportsOpts(rules['no-restricted-imports'])
  const syntax = restrictedSyntaxSelectors(rules['no-restricted-syntax'])
  return {
    importPaths: (imports?.paths ?? []).map(p => p.name).sort(),
    importGroups: (imports?.patterns ?? []).map(p => [...p.group].sort().join('|')).sort(),
    syntaxSelectors: [...syntax].sort()
  }
}

const samples = [
  {
    id: 'core',
    rootFile: 'extension/src/core/settings/color-mode.ts',
    extFile: 'src/core/settings/color-mode.ts',
    assert(imports, syntax) {
      if (!hasImportPath(imports, '@supabase/supabase-js')) {
        throw new Error('core 缺 supabase 禁项')
      }
      if (!hasImportGroupNeedle(imports, '@/application/**')) {
        throw new Error('core 缺 application/UI DDD 禁项（曾被后块覆盖）')
      }
      if (!hasImportGroupNeedle(imports, 'indexeddb/manager')) {
        throw new Error('core 缺 IndexedDB 禁项')
      }
      if (!hasImportGroupNeedle(imports, 'background')) {
        throw new Error('core 缺 background 禁项')
      }
      if (!hasSelectorNeedle(syntax, "callee.object.name='chrome'")) {
        throw new Error('core 缺 chrome.* 调用禁项')
      }
    }
  },
  {
    id: 'application',
    rootFile: 'extension/src/application/capture/capture-text-excerpt-service.ts',
    extFile: 'src/application/capture/capture-text-excerpt-service.ts',
    assert(imports, syntax) {
      if (!hasImportPath(imports, '@supabase/supabase-js')) {
        throw new Error('application 缺 supabase 禁项')
      }
      if (!hasImportGroupNeedle(imports, '@/pages/**')) {
        throw new Error('application 缺 pages/UI 禁项')
      }
      if (!hasSelectorNeedle(syntax, "property.name='bookmarks'")) {
        throw new Error('application 缺 chrome.bookmarks 禁项')
      }
      if (!hasSelectorNeedle(syntax, "callee.object.name='localStorage'")) {
        throw new Error('application 缺 localStorage 禁项')
      }
    }
  },
  {
    id: 'pages',
    rootFile: 'extension/src/pages/settings/Settings.vue',
    extFile: 'src/pages/settings/Settings.vue',
    assert(imports, syntax) {
      if (!hasImportPath(imports, '@supabase/supabase-js')) {
        throw new Error('pages 缺 supabase 禁项')
      }
      if (!hasImportGroupNeedle(imports, 'indexeddb/manager')) {
        throw new Error('pages 缺 IndexedDB 禁项')
      }
      if (!hasSelectorNeedle(syntax, "property.name='bookmarks'")) {
        throw new Error('pages 缺 chrome.bookmarks 禁项（曾被 tabs 块覆盖）')
      }
      if (!hasSelectorNeedle(syntax, "property.name='tabs'")) {
        throw new Error('pages 缺 chrome.tabs 禁项')
      }
      if (!hasSelectorNeedle(syntax, "callee.object.name='localStorage'")) {
        throw new Error('pages 缺 localStorage 禁项')
      }
    }
  }
]

const errors = []

for (const sample of samples) {
  try {
    const rootCfg = printConfig(root, sample.rootFile)
    const extCfg = printConfig(extensionDir, sample.extFile)
    const rootSummary = summarizeIronRules(rootCfg)
    const extSummary = summarizeIronRules(extCfg)
    if (JSON.stringify(rootSummary) !== JSON.stringify(extSummary)) {
      errors.push(
        `${sample.id}: 根 cwd 与 extension cwd print-config 铁律不一致\n` +
          `  root=${JSON.stringify(rootSummary)}\n` +
          `  ext =${JSON.stringify(extSummary)}`
      )
      continue
    }
    const imports = restrictedImportsOpts(rootCfg.rules?.['no-restricted-imports'])
    const syntax = restrictedSyntaxSelectors(rootCfg.rules?.['no-restricted-syntax'])
    sample.assert(imports, syntax)
  } catch (err) {
    errors.push(`${sample.id}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** 红绿探针：临时违规文件应被拦；探针目录用完即删。 */
function runRedGreenProbe() {
  const probeDir = mkdtempSync(join(tmpdir(), 'yiveno-eslint-gate01-'))
  const probeFile = join(probeDir, 'gate01-probe.ts')
  try {
    writeFileSync(
      probeFile,
      `import { createClient } from '@supabase/supabase-js'\nexport const x = createClient\n`,
      'utf8'
    )
    // 探针文件须落在 extension/src 下才能命中铁律 files 模式
    const inTreeProbe = join(root, 'extension/src/core/__gate01_probe_tmp__.ts')
    writeFileSync(
      inTreeProbe,
      [
        `/* GATE-01 红绿探针 · 勿提交 */`,
        `import something from '@/application/memory/memory-item-service'`,
        `export const probe = something`,
        ``
      ].join('\n'),
      'utf8'
    )
    try {
      const red = spawnSync(
        'bunx',
        ['eslint', 'src/core/__gate01_probe_tmp__.ts', '--no-cache', '--max-warnings', '0'],
        { cwd: extensionDir, encoding: 'utf8', env: process.env }
      )
      if (red.status === 0) {
        throw new Error(
          '红探针未失败：core→application 违规 import 应被 no-restricted-imports 拦住'
        )
      }
      if (!`${red.stdout}${red.stderr}`.includes('no-restricted-imports')) {
        throw new Error(`红探针失败原因不是 no-restricted-imports:\n${red.stdout}\n${red.stderr}`)
      }
    } finally {
      rmSync(inTreeProbe, { force: true })
    }

    // 绿：探针已删，对干净代表文件应 0
    const green = spawnSync(
      'bunx',
      ['eslint', 'src/core/settings/color-mode.ts', '--no-cache', '--max-warnings', '0'],
      { cwd: extensionDir, encoding: 'utf8', env: process.env }
    )
    if (green.status !== 0) {
      throw new Error(`绿探针失败（代表文件应通过）:\n${green.stdout}\n${green.stderr}`)
    }
  } finally {
    rmSync(probeDir, { recursive: true, force: true })
  }
}

try {
  runRedGreenProbe()
} catch (err) {
  errors.push(`红绿探针: ${err instanceof Error ? err.message : String(err)}`)
}

if (errors.length > 0) {
  console.error('❌ ESLint 架构铁律门禁失败 (GATE-01):')
  for (const line of errors) {
    console.error(`  - ${line}`)
  }
  process.exit(1)
}

console.log(
  '✅ ESLint 架构铁律门禁 ok（根/extension cwd print-config 一致 · 铁律禁项齐全 · 红绿探针）'
)
