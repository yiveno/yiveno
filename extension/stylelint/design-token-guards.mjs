/**
 * 设计 token 门禁（扩展组件层）：
 * 1) 禁 rgb()/hsl() 硬编码色（含 rgba/hsla）
 * 2) 禁未知 var(--*)（须在 brand/semantic/dark/extension-ui 已声明）
 * 3) 禁直用 Brand Core 原始色板 token（须走 Product Roles）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import stylelint from 'stylelint'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const TOKEN_SOURCE_FILES = [
  'packages/design-tokens/css/brand.css',
  'packages/design-tokens/css/semantic-colors.css',
  'packages/design-tokens/css/dark.css',
  'packages/design-tokens/css/variables.css',
  'packages/design-tokens/css/motion.css',
  'packages/design-tokens/css/parcel.css',
  'packages/design-tokens/css/delete-shredder.css',
  'extension/src/styles/extension-ui.css'
]

/** Brand Core 原始色板：组件层禁止 var(--ink) 等，须用 Roles。border/danger 同名即 Roles，放行。 */
const RAW_PALETTE_TOKENS = new Set([
  '--ink',
  '--ink-mid',
  '--paper',
  '--paper-dim',
  '--charcoal',
  '--muted',
  '--sage',
  '--sage-dark',
  '--sage-muted',
  '--sage-faint',
  '--sage-on',
  '--hero-fg',
  '--hero-muted'
])

const HARDCODED_COLOR_FNS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color'
])

function loadKnownTokens() {
  const known = new Set()
  for (const rel of TOKEN_SOURCE_FILES) {
    const abs = path.join(repoRoot, rel)
    if (!fs.existsSync(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    for (const match of text.matchAll(/--([a-zA-Z0-9-]+)\s*:/g)) {
      known.add(`--${match[1]}`)
    }
  }
  // 组件局部自定义属性常见前缀放行（非设计系统）
  return known
}

const knownTokens = loadKnownTokens()

const ruleNameRgb = 'yiveno/no-hardcoded-color-functions'
const ruleNameUnknown = 'yiveno/no-unknown-design-token'
const ruleNameRaw = 'yiveno/no-raw-palette-token'

const messagesRgb = stylelint.utils.ruleMessages(ruleNameRgb, {
  rejected: fn => `禁止硬编码色函数 ${fn}()；请用 var(--*) 语义 token`
})

const messagesUnknown = stylelint.utils.ruleMessages(ruleNameUnknown, {
  rejected: name => `未知设计 token ${name}；须先在 brand/semantic/dark/extension-ui 声明`
})

const messagesRaw = stylelint.utils.ruleMessages(ruleNameRaw, {
  rejected: name =>
    `禁止组件直用原始色板 ${name}；请改用 Product Roles（如 --surface / --on-surface / --accent）`
})

function isTokenDefinitionContext(decl) {
  return decl.prop.startsWith('--')
}

const noHardcodedColorFunctions = stylelint.createPlugin(ruleNameRgb, primary => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(result, ruleNameRgb, {})
    if (!valid) return

    root.walkDecls(decl => {
      // token 定义文件允许 rgb()/color-mix 写死色值
      if (isTokenDefinitionContext(decl)) return
      const value = decl.value
      // 允许 transparent / currentcolor / inherit；拦 rgb( / hsl(
      const re = /\b([a-z]+)\(/gi
      let m
      while ((m = re.exec(value))) {
        const fn = m[1].toLowerCase()
        if (!HARDCODED_COLOR_FNS.has(fn)) continue
        // color-mix 是允许的语义混色
        if (fn === 'color' && value.slice(m.index).toLowerCase().startsWith('color-mix')) continue
        stylelint.utils.report({
          ruleName: ruleNameRgb,
          result,
          node: decl,
          message: messagesRgb.rejected(fn)
        })
      }
    })
  }
})

/** 仅校验「长得像设计系统」的 var；组件局部变量（--tree-depth 等）放行。 */
const DESIGN_TOKEN_NAME_RE =
  /^--(?:surface|on-|accent|border|shadow-|space-|radius-|text-|font-|leading-|pro-|yiveno-|scrollbar-|page-shell-|motion-|overlay-|voice-|danger|focus-|disabled-|ease-|color-|primary)/

const noUnknownDesignToken = stylelint.createPlugin(ruleNameUnknown, primary => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(result, ruleNameUnknown, {})
    if (!valid) return

    // 本文件内新声明的自定义属性也算已知
    const local = new Set(knownTokens)
    root.walkDecls(decl => {
      if (decl.prop.startsWith('--')) local.add(decl.prop)
    })

    root.walkDecls(decl => {
      // var(--name, fallback) 整段；有 fallback 的可选覆盖不拦
      const re = /var\(\s*(--[a-zA-Z0-9-]+)\s*(,|\)| )/g
      let m
      while ((m = re.exec(decl.value))) {
        const name = m[1]
        const after = m[2]
        if (after === ',') continue // 带 fallback 的可选 token
        if (!DESIGN_TOKEN_NAME_RE.test(name) && !knownTokens.has(name)) continue
        if (local.has(name)) continue
        stylelint.utils.report({
          ruleName: ruleNameUnknown,
          result,
          node: decl,
          message: messagesUnknown.rejected(name)
        })
      }
    })
  }
})

const noRawPaletteToken = stylelint.createPlugin(ruleNameRaw, primary => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(result, ruleNameRaw, {})
    if (!valid) return

    root.walkDecls(decl => {
      // Roles 定义层允许引用 Brand Core
      if (isTokenDefinitionContext(decl)) return
      const re = /var\(\s*(--[a-zA-Z0-9-]+)/g
      let m
      while ((m = re.exec(decl.value))) {
        const name = m[1]
        if (!RAW_PALETTE_TOKENS.has(name)) continue
        stylelint.utils.report({
          ruleName: ruleNameRaw,
          result,
          node: decl,
          message: messagesRaw.rejected(name)
        })
      }
    })
  }
})

noHardcodedColorFunctions.ruleName = ruleNameRgb
noHardcodedColorFunctions.messages = messagesRgb
noUnknownDesignToken.ruleName = ruleNameUnknown
noUnknownDesignToken.messages = messagesUnknown
noRawPaletteToken.ruleName = ruleNameRaw
noRawPaletteToken.messages = messagesRaw

export default [noHardcodedColorFunctions, noUnknownDesignToken, noRawPaletteToken]
