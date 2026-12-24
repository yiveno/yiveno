/**
 * SL-2：间距 / 圆角 / 字阶全锁（设计标准 §4.5）。
 * - padding / margin / gap / border-radius（含多值简写逐值）：禁 rem/em 与 |px|>2 字面量
 * - font-size 白名单：var(--text-*)、inherit、100%
 * - 选项 allowReadingTypography：放行 --text-reading-* 与 em（excerpt-markdown / 官网 prose）
 */
import stylelint from 'stylelint'
import valueParser from 'postcss-value-parser'

const ruleName = 'yiveno/token-lock-spacing-radius-font'

const messages = stylelint.utils.ruleMessages(ruleName, {
  remEm: (prop, raw) =>
    `${prop} 禁止 ${raw}；请用 var(--space-*) / var(--radius-*)（阅读区 overrides 可放行 em）`,
  pxLiteral: (prop, raw) =>
    `${prop} 禁止大于 2px 的字面量 ${raw}；请用 var(--space-*) / var(--radius-*)（1–2px 发丝除外）`,
  fontSize: raw =>
    `font-size 仅允许 var(--text-*) / inherit / 100%；当前为「${raw}」（阅读区 overrides 可放行 --text-reading-* 与 em）`
})

const ALLOWED_KEYWORDS = new Set([
  '0',
  'auto',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'none', // gap: none 罕见；放行以免误伤
  'stretch'
])

/** padding* / margin* / gap / border-*-radius */
function isSpacingOrRadiusProp(prop) {
  const p = prop.toLowerCase()
  if (p === 'gap' || p === 'row-gap' || p === 'column-gap') return true
  if (p === 'border-radius') return true
  if (/^border-[a-z0-9-]+-radius$/.test(p)) return true
  if (/^padding(-[a-z0-9-]+)?$/.test(p)) return true
  if (/^margin(-[a-z0-9-]+)?$/.test(p)) return true
  return false
}

/**
 * 检查单个维度 word（如 4px / 0.5rem）。
 * @returns {'rem'|'em'|'px'|null}
 */
function classifyBannedDimension(word, { allowEm }) {
  const m = /^(-?(?:\d*\.\d+|\d+))(px|rem|em)$/i.exec(word)
  if (!m) return null
  const num = Number(m[1])
  const unit = m[2].toLowerCase()
  if (unit === 'rem') return 'rem'
  if (unit === 'em') return allowEm ? null : 'em'
  if (unit === 'px' && Math.abs(num) > 2) return 'px'
  return null
}

/**
 * 在值树中找违规维度（跳过 var() 整段；深入 calc/clamp/min/max 等）。
 * @returns {{ kind: string, raw: string }[]}
 */
function findBannedDimensions(value, { allowEm }) {
  const hits = []
  const parsed = valueParser(value)

  function walk(nodes) {
    if (!nodes) return
    for (const node of nodes) {
      if (node.type === 'function') {
        const fn = String(node.value || '').toLowerCase()
        // var(--token[, fallback]) 整段视为 token 用法，不拆 fallback 字面量
        if (fn === 'var') continue
        walk(node.nodes)
        continue
      }
      if (node.type === 'word') {
        const raw = node.value
        if (ALLOWED_KEYWORDS.has(raw.toLowerCase())) continue
        // 纯 0 已在 ALLOWED；百分比 / vw 等本规则不拦
        const kind = classifyBannedDimension(raw, { allowEm })
        if (kind) hits.push({ kind, raw })
      }
    }
  }

  walk(parsed.nodes)
  return hits
}

/** var() 名是否允许出现在 font-size（含 clamp 边界）。 */
function isAllowedFontSizeVarName(name, { allowReadingTypography }) {
  const n = name.toLowerCase()
  if (n.startsWith('--text-reading-')) return allowReadingTypography === true
  if (n.startsWith('--text-')) return true
  // clamp 中间项偶发用 space 做光学加量（如 5.5vw + var(--space-xs)）
  if (n.startsWith('--space-')) return true
  return false
}

/**
 * 取 var() 节点的 fallback 源码（逗号后）；无 fallback 则 null。
 * @param {{ nodes?: unknown[] }} varNode
 */
function varFallbackSource(varNode) {
  const nodes = varNode.nodes || []
  const commaIdx = nodes.findIndex(n => n && n.type === 'div' && n.value === ',')
  if (commaIdx < 0) return null
  return valueParser.stringify(nodes.slice(commaIdx + 1)).trim() || null
}

/**
 * font-size 值树：禁裸 px/rem/em；var 名须 --text-* / --space-*，或二层 fallback 合规。
 * 允许 clamp/min/max/calc + 流体单位（vw/vh/%…）。
 */
function fontSizeValueTreeOk(nodes, opts) {
  if (!nodes) return true
  for (const node of nodes) {
    if (node.type === 'function') {
      const fn = String(node.value || '').toLowerCase()
      if (fn === 'var') {
        const word = (node.nodes || []).find(n => n.type === 'word')
        if (word && isAllowedFontSizeVarName(word.value, opts)) continue
        // 二层：组件 token + 合规 fallback，如 var(--app-*-font-size, var(--text-body))
        const fallback = varFallbackSource(node)
        if (fallback && isAllowedFontSize(fallback, opts)) continue
        return false
      }
      if (fn === 'clamp' || fn === 'min' || fn === 'max' || fn === 'calc') {
        if (!fontSizeValueTreeOk(node.nodes, opts)) return false
        continue
      }
      return false
    }
    if (node.type === 'word') {
      const w = node.value
      if (/^-?(?:\d*\.\d+|\d+)(px|rem|em)$/i.test(w)) return false
      // 数字 / 流体单位 / 关键字 放行
    }
  }
  return true
}

/** font-size 是否合规。 */
function isAllowedFontSize(value, { allowReadingTypography }) {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (trimmed === 'inherit' || trimmed === '100%') return true

  // 阅读区允许相对 em 字号（如 0.92em）
  if (allowReadingTypography && /^-?(?:\d*\.\d+|\d+)em$/i.test(trimmed)) {
    return true
  }

  const parsed = valueParser(trimmed)
  const significant = parsed.nodes.filter(n => n.type !== 'space' && n.type !== 'comment')
  if (significant.length !== 1 || significant[0].type !== 'function') return false
  const top = significant[0]
  const fn = String(top.value || '').toLowerCase()

  // var(--text-…) 或 var(--component, var(--text-…)) 二层回退
  if (fn === 'var') {
    const word = (top.nodes || []).find(n => n.type === 'word')
    if (word && isAllowedFontSizeVarName(word.value, { allowReadingTypography })) return true
    const fallback = varFallbackSource(top)
    return Boolean(fallback && isAllowedFontSize(fallback, { allowReadingTypography }))
  }

  // clamp/min/max/calc：边界须 token 化（Queue 2B-1b）
  if (!['clamp', 'min', 'max', 'calc'].includes(fn)) return false
  return fontSizeValueTreeOk(top.nodes, { allowReadingTypography })
}

const plugin = stylelint.createPlugin(ruleName, (primary, secondaryOptions) => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(
      result,
      ruleName,
      {
        actual: primary,
        possible: [true]
      },
      {
        actual: secondaryOptions,
        possible: {
          allowReadingTypography: [true, false]
        },
        optional: true
      }
    )
    if (!valid) return

    const allowReadingTypography = secondaryOptions?.allowReadingTypography === true
    const dimOpts = { allowEm: allowReadingTypography }

    root.walkDecls(decl => {
      const prop = decl.prop.toLowerCase()

      if (prop === 'font-size') {
        if (isAllowedFontSize(decl.value, { allowReadingTypography })) return
        stylelint.utils.report({
          ruleName,
          result,
          node: decl,
          message: messages.fontSize(decl.value.trim())
        })
        return
      }

      if (!isSpacingOrRadiusProp(prop)) return

      const hits = findBannedDimensions(decl.value, dimOpts)
      for (const hit of hits) {
        const message =
          hit.kind === 'px' ? messages.pxLiteral(prop, hit.raw) : messages.remEm(prop, hit.raw)
        stylelint.utils.report({
          ruleName,
          result,
          node: decl,
          message
        })
      }
    })
  }
})

plugin.ruleName = ruleName
plugin.messages = messages

export default plugin
