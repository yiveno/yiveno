#!/usr/bin/env bun
/**
 * Validate en/zh_CN messages.json keys against MESSAGE_KEYS and product-surface forbidden labels.
 * 另扫全部 pages `t('…')` 字面 key，防止漏登 messages。
 * 产品面：L1 硬禁报错 / L3 软提示 warn；官网 en.ts·zh.ts·json-ld.ts 按字符串字面量扫。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  findProductSurfaceL1Hit,
  findProductSurfaceL3Hit,
  findStaleProductSurfaceExemptKeys,
  isNeverExemptProductSurfaceMatch,
  PRODUCT_SURFACE_EXEMPT_KEYS,
  PRODUCT_SURFACE_WEBSITE_EXEMPTIONS,
  scanMessagesForProductSurfaceViolations
} from '../src/infrastructure/i18n/product-surface-label-policy.ts'
import { findEmptyLocaleMessages } from '../src/infrastructure/i18n/find-empty-locale-messages.ts'
import {
  validateLocaleMessagesPlaceholders,
  validateManifestLocaleMsgKeys
} from '../src/infrastructure/i18n/validate-locale-message-placeholders.ts'
import {
  collectTLiteralKeysFromSources,
  findMissingSettingsPageLocaleKeys
} from '../src/infrastructure/i18n/settings-page-message-keys.ts'

const extensionRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(extensionRoot, '..')
const enPath = join(extensionRoot, 'public/_locales/en/messages.json')
const zhPath = join(extensionRoot, 'public/_locales/zh_CN/messages.json')
const publicManifestPath = join(extensionRoot, 'public/manifest.json')
const distManifestPath = join(extensionRoot, 'dist/manifest.json')
const keysTsPath = join(extensionRoot, 'src/core/i18n/message-keys.ts')
const pagesDir = join(extensionRoot, 'src/pages')

const websiteScanTargets = [
  join(repoRoot, 'website/src/i18n/en.ts'),
  join(repoRoot, 'website/src/i18n/zh.ts'),
  join(repoRoot, 'website/src/seo/json-ld.ts'),
  // legal 正文多为 HTML 文本（非引号字面量）；见下方 .astro 行扫
  join(repoRoot, 'website/src/components/legal/PrivacyProseEn.astro'),
  join(repoRoot, 'website/src/components/legal/PrivacyProseZh.astro')
]

function loadMessageKeys(path) {
  const json = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error(`无效 messages.json: ${path}`)
  }
  return new Set(Object.keys(json))
}

function loadDeclaredKeys(path) {
  const source = readFileSync(path, 'utf8')
  const match = source.match(/export const MESSAGE_KEYS = \[([\s\S]*?)\] as const/)
  if (!match) {
    throw new Error(`无法解析 MESSAGE_KEYS: ${path}`)
  }
  const keys = [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1])
  return new Set(keys)
}

function diff(a, b) {
  return [...a].filter(key => !b.has(key)).sort()
}

const en = loadMessageKeys(enPath)
const zh = loadMessageKeys(zhPath)
const declared = loadDeclaredKeys(keysTsPath)
const enMessages = JSON.parse(readFileSync(enPath, 'utf8'))
const zhMessages = JSON.parse(readFileSync(zhPath, 'utf8'))

const errors = []
const warnings = []

const onlyDeclared = diff(declared, en)
const onlyLocale = diff(en, declared)
if (onlyDeclared.length > 0) {
  errors.push(`MESSAGE_KEYS 多出: ${onlyDeclared.join(', ')}`)
}
if (onlyLocale.length > 0) {
  errors.push(`en messages.json 有但 MESSAGE_KEYS 缺: ${onlyLocale.join(', ')}`)
}

const zhMissing = diff(en, zh)
const zhExtra = diff(zh, en)
if (zhMissing.length > 0) {
  errors.push(
    `zh_CN 缺键: ${zhMissing.slice(0, 12).join(', ')}${zhMissing.length > 12 ? ` …共 ${zhMissing.length}` : ''}`
  )
}
if (zhExtra.length > 0) {
  errors.push(
    `zh_CN 多键: ${zhExtra.slice(0, 12).join(', ')}${zhExtra.length > 12 ? ` …共 ${zhExtra.length}` : ''}`
  )
}

/** 键在但 message:"" → t()/getMessage 视同缺文案；故意单空格前缀长度>0 放行。 */
const enEmptyMessages = findEmptyLocaleMessages(enMessages)
const zhEmptyMessages = findEmptyLocaleMessages(zhMessages)
if (enEmptyMessages.length > 0) {
  errors.push(
    `en message 为空: ${enEmptyMessages.slice(0, 12).join(', ')}${
      enEmptyMessages.length > 12 ? ` …共 ${enEmptyMessages.length}` : ''
    }`
  )
}
if (zhEmptyMessages.length > 0) {
  errors.push(
    `zh_CN message 为空: ${zhEmptyMessages.slice(0, 12).join(', ')}${
      zhEmptyMessages.length > 12 ? ` …共 ${zhEmptyMessages.length}` : ''
    }`
  )
}

/** 只比占位名与 content（$1…）；example 可本地化，不纳入对称门禁。 */
function placeholderSignature(placeholders) {
  if (!placeholders || typeof placeholders !== 'object') return null
  const names = Object.keys(placeholders).sort()
  return names.map(name => {
    const entry = placeholders[name]
    const content =
      entry && typeof entry === 'object' && typeof entry.content === 'string' ? entry.content : null
    return `${name}:${content}`
  })
}

for (const key of en) {
  const enSig = placeholderSignature(enMessages[key]?.placeholders)
  const zhSig = placeholderSignature(zhMessages[key]?.placeholders)
  if (JSON.stringify(enSig) !== JSON.stringify(zhSig)) {
    errors.push(`zh_CN placeholders 与 en 不一致: ${key}`)
  }
}

for (const issue of validateLocaleMessagesPlaceholders(enMessages, 'en')) {
  errors.push(
    `en placeholders 未定义 $${issue.placeholder}$: ${issue.messageKey} (${issue.messagePreview})`
  )
}
for (const issue of validateLocaleMessagesPlaceholders(zhMessages, 'zh_CN')) {
  errors.push(
    `zh_CN placeholders 未定义 $${issue.placeholder}$: ${issue.messageKey} (${issue.messagePreview})`
  )
}

function loadManifestMsgValidation(path) {
  let raw
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    return null
  }
  return validateManifestLocaleMsgKeys({
    manifestJson: JSON.parse(raw),
    localeKeys: en,
    manifestPath: path.slice(extensionRoot.length + 1)
  })
}

for (const manifestIssues of [
  loadManifestMsgValidation(publicManifestPath),
  loadManifestMsgValidation(distManifestPath)
]) {
  if (!manifestIssues) continue
  for (const issue of manifestIssues) {
    errors.push(
      `manifest __MSG_ 缺 locale 键: ${issue.messageKey} (${issue.manifestPath} · ${issue.context})`
    )
  }
}

const staleExempt = findStaleProductSurfaceExemptKeys(en)
if (staleExempt.length > 0) {
  errors.push(
    `产品面豁免清单腐烂（en 无此 key）: ${staleExempt.slice(0, 12).join(', ')}${
      staleExempt.length > 12 ? ` …共 ${staleExempt.length}` : ''
    }`
  )
}

const enScan = scanMessagesForProductSurfaceViolations(enMessages, 'en')
const zhScan = scanMessagesForProductSurfaceViolations(zhMessages, 'zh_CN')
for (const row of [...enScan.errors, ...zhScan.errors]) {
  errors.push(
    `产品面 L1 禁用词 ${row.locale} ${row.key} (${row.matched}): ${row.message.slice(0, 80)}`
  )
}
for (const row of [...enScan.warnings, ...zhScan.warnings]) {
  warnings.push(
    `产品面 L3 软提示 ${row.locale} ${row.key} (${row.matched}): ${row.message.slice(0, 80)}`
  )
}

/** 从源文件抽取字符串字面量（单/双引号与简单模板字面量）。 */
function extractStringLiterals(source) {
  const out = []
  const re = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
  let match
  while ((match = re.exec(source)) !== null) {
    const quote = match[1]
    let raw = match[2]
    if (quote === '`') {
      // 跳过含插值的模板（本批只扫静态 SEO/FAQ 字面）
      if (raw.includes('${')) continue
    }
    raw = raw.replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    if (!raw.trim()) continue
    const before = source.slice(0, match.index)
    const line = before.split('\n').length
    out.push({ text: raw, line })
  }
  return out
}

/**
 * 官网豁免：file 匹配且行文本含内容锚点 contains（零绝对行号）。
 * @param {string} relFile
 * @param {string} lineText
 */
function isWebsiteLineExempt(relFile, lineText) {
  return PRODUCT_SURFACE_WEBSITE_EXEMPTIONS.some(
    e => e.file === relFile && typeof e.contains === 'string' && lineText.includes(e.contains)
  )
}

/** 官网字面量同时扫 en + zh L1/L3（中英混排 FAQ / legal）。 */
function classifyWebsiteLiteralHit(text, exempt) {
  const l1En = findProductSurfaceL1Hit(text, 'en')
  const l1Zh = findProductSurfaceL1Hit(text, 'zh_CN')
  const l1 = l1En || l1Zh
  if (l1) {
    if (!exempt || isNeverExemptProductSurfaceMatch(l1)) {
      return { level: 'L1', matched: l1 }
    }
  }
  if (exempt) return null
  const l3 = findProductSurfaceL3Hit(text, 'en') || findProductSurfaceL3Hit(text, 'zh_CN')
  if (l3) return { level: 'L3', matched: l3 }
  return null
}

for (const absPath of websiteScanTargets) {
  const relFile = absPath.slice(repoRoot.length + 1).replaceAll('\\', '/')
  let source
  try {
    source = readFileSync(absPath, 'utf8')
  } catch (error) {
    errors.push(
      `官网扫描读文件失败 ${relFile}: ${error instanceof Error ? error.message : String(error)}`
    )
    continue
  }
  const lines = source.split('\n')
  const literals = extractStringLiterals(source)
  // legal Astro prose：HTML 正文不在引号内；仅补扫含 IndexedDB 的行（其它法律专名不进产品面门）
  if (relFile.includes('/legal/') && relFile.endsWith('.astro')) {
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i] ?? ''
      if (!/IndexedDB/i.test(lineText)) continue
      literals.push({ text: lineText, line: i + 1 })
    }
  }

  for (const lit of literals) {
    const exempt = isWebsiteLineExempt(relFile, lit.text)
    const hit = classifyWebsiteLiteralHit(lit.text, exempt)
    if (!hit) continue
    const preview = lit.text.replace(/\s+/g, ' ').slice(0, 80)
    if (hit.level === 'L1') {
      errors.push(`产品面 L1 禁用词 ${relFile}:${lit.line} (${hit.matched}): ${preview}`)
    } else {
      warnings.push(`产品面 L3 软提示 ${relFile}:${lit.line} (${hit.matched}): ${preview}`)
    }
  }

  // 官网豁免：文件内须仍存在含锚点且 L1 命中的行，否则清单腐烂
  for (const exemption of PRODUCT_SURFACE_WEBSITE_EXEMPTIONS) {
    if (exemption.file !== relFile) continue
    const anchor = String(exemption.contains ?? '')
    const matchingLines = lines.filter(l => anchor && l.includes(anchor))
    if (matchingLines.length === 0) {
      errors.push(
        `产品面官网豁免腐烂 ${exemption.file}（锚点「${anchor}」已不存在；${exemption.reason}）`
      )
      continue
    }
    const stillHits = matchingLines.some(
      lineText =>
        findProductSurfaceL1Hit(lineText, 'en') || findProductSurfaceL1Hit(lineText, 'zh_CN')
    )
    if (!stillHits) {
      errors.push(
        `产品面官网豁免腐烂 ${exemption.file}（锚点「${anchor}」行内已无 L1 命中；${exemption.reason}）`
      )
    }
  }
}

function listPageSources(dir) {
  const sources = []
  const walk = d => {
    let entries
    try {
      entries = readdirSync(d)
    } catch {
      return
    }
    for (const name of entries) {
      const full = join(d, name)
      let st
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        walk(full)
        continue
      }
      if (/\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name)) {
        sources.push(readFileSync(full, 'utf8'))
      }
    }
  }
  walk(dir)
  return sources
}

const pageKeys = collectTLiteralKeysFromSources(listPageSources(pagesDir))
const pageMissing = findMissingSettingsPageLocaleKeys({
  referencedKeys: pageKeys,
  enKeys: en,
  zhKeys: zh
})
if (pageMissing.enMissing.length > 0) {
  errors.push(
    `页面 t() 引用但 en 缺键: ${pageMissing.enMissing.slice(0, 12).join(', ')}${
      pageMissing.enMissing.length > 12 ? ` …共 ${pageMissing.enMissing.length}` : ''
    }`
  )
}
if (pageMissing.zhMissing.length > 0) {
  errors.push(
    `页面 t() 引用但 zh_CN 缺键: ${pageMissing.zhMissing.slice(0, 12).join(', ')}${
      pageMissing.zhMissing.length > 12 ? ` …共 ${pageMissing.zhMissing.length}` : ''
    }`
  )
}

for (const line of warnings) {
  console.warn(`⚠ ${line}`)
}

if (errors.length > 0) {
  console.error('❌ i18n key 校验失败:')
  for (const line of errors) {
    console.error(`  - ${line}`)
  }
  process.exit(1)
}

const exemptCount = Object.keys(PRODUCT_SURFACE_EXEMPT_KEYS).length
console.log(
  `✅ i18n keys aligned (en / zh_CN / MESSAGE_KEYS, ${en.size} keys, pages t() ${pageKeys.length}, product-surface L1 ok, L3 warns ${warnings.length}, exempt keys ${exemptCount})`
)
