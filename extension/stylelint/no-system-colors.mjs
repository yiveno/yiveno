/**
 * SL-1：禁止 CSS 系统色关键字（设计标准 §3.2 #3）。
 * 唯一例外：@media (forced-colors: active)（及等价强制色）块内。
 * 含 color-mix() / 简写属性内部参数中的系统色标识符。
 */
import stylelint from 'stylelint'
import valueParser from 'postcss-value-parser'

const ruleName = 'yiveno/no-system-colors'

/**
 * CSS Color Module Level 4 系统色闭集（大小写不敏感）。
 * 含 AccentColor / SelectedItem 等现行关键字。
 */
export const SYSTEM_COLOR_KEYWORDS = Object.freeze([
  'AccentColor',
  'AccentColorText',
  'ActiveText',
  'ButtonBorder',
  'ButtonFace',
  'ButtonText',
  'Canvas',
  'CanvasText',
  'Field',
  'FieldText',
  'GrayText',
  'Highlight',
  'HighlightText',
  'LinkText',
  'Mark',
  'MarkText',
  'SelectedItem',
  'SelectedItemText',
  'VisitedText'
])

const SYSTEM_COLOR_SET = new Set(SYSTEM_COLOR_KEYWORDS.map(k => k.toLowerCase()))

const messages = stylelint.utils.ruleMessages(ruleName, {
  rejected: name =>
    `禁止 CSS 系统色关键字「${name}」；请用语义 token（var(--*)）。仅 @media (forced-colors: active) 块内可写系统色`
})

/** 是否位于 forced-colors 强制色媒体块内（含 and 组合）。 */
function isInsideForcedColors(node) {
  let current = node.parent
  while (current) {
    if (current.type === 'atrule' && String(current.name).toLowerCase() === 'media') {
      const params = String(current.params || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
      if (/\(\s*forced-colors\s*:\s*active\s*\)/.test(params)) return true
    }
    current = current.parent
  }
  return false
}

/** 从声明值中收集系统色 word 节点。 */
function findSystemColorWords(value) {
  const hits = []
  const parsed = valueParser(value)
  parsed.walk(node => {
    if (node.type !== 'word') return
    const lower = node.value.toLowerCase()
    if (!SYSTEM_COLOR_SET.has(lower)) return
    hits.push(node.value)
  })
  return hits
}

const plugin = stylelint.createPlugin(ruleName, primary => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(result, ruleName, {
      actual: primary,
      possible: [true]
    })
    if (!valid) return

    root.walkDecls(decl => {
      if (isInsideForcedColors(decl)) return
      // 自定义属性定义层也可能写系统色；同样禁止（forced-colors 除外）
      const hits = findSystemColorWords(decl.value)
      for (const name of hits) {
        stylelint.utils.report({
          ruleName,
          result,
          node: decl,
          message: messages.rejected(name)
        })
      }
    })
  }
})

plugin.ruleName = ruleName
plugin.messages = messages
plugin.SYSTEM_COLOR_KEYWORDS = SYSTEM_COLOR_KEYWORDS

export default plugin
