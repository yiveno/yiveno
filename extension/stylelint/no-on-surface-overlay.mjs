/**
 * G-5：遮罩类选择器禁 var(--on-surface) / var(--ink)（设计标准 §3.2 #4 / §6.2.1）。
 * 应走 var(--overlay-scrim)。匹配 selector 含 overlay|backdrop|scrim|mask 等。
 */
import stylelint from 'stylelint'

const ruleName = 'yiveno/no-on-surface-overlay'

const messages = stylelint.utils.ruleMessages(ruleName, {
  rejected: (token, selector) =>
    `遮罩类选择器「${selector.trim()}」禁止 ${token}；请用 var(--overlay-scrim)`
})

/** 视为压暗遮罩相关的选择器片段。 */
const OVERLAY_SELECTOR_RE = /(overlay|backdrop|scrim|__mask\b|dialog-overlay|\bmask\b)/i

/** 在声明值中找禁用 token（精确 --on-surface / --ink，不含 -muted 等后缀）。 */
function findBannedTokens(value) {
  const hits = []
  const re = /var\(\s*(--(?:on-surface|ink))\s*(?:[,)]|$)/g
  let match
  while ((match = re.exec(value)) !== null) {
    hits.push(`var(${match[1]})`)
  }
  return hits
}

const COLORISH_PROPS = new Set([
  'background',
  'background-color',
  'background-image',
  'box-shadow',
  'border-color',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'outline-color',
  'outline',
  'color',
  'fill',
  'stroke'
])

const plugin = stylelint.createPlugin(ruleName, primary => {
  return (root, result) => {
    if (!primary) return
    const valid = stylelint.utils.validateOptions(result, ruleName, {
      actual: primary,
      possible: [true]
    })
    if (!valid) return

    root.walkRules(rule => {
      const selector = String(rule.selector || '')
      if (!OVERLAY_SELECTOR_RE.test(selector)) return

      rule.walkDecls(decl => {
        const prop = String(decl.prop || '').toLowerCase()
        if (
          !COLORISH_PROPS.has(prop) &&
          !prop.startsWith('background') &&
          !prop.startsWith('border')
        ) {
          return
        }
        const tokens = findBannedTokens(decl.value)
        for (const token of tokens) {
          stylelint.utils.report({
            ruleName,
            result,
            node: decl,
            message: messages.rejected(token, selector)
          })
        }
      })
    })
  }
})

plugin.ruleName = ruleName
plugin.messages = messages

export default plugin
