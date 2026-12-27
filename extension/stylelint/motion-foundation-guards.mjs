/**
 * motion-foundation 门禁：
 * 1) 禁 transition/animation 裸缓动关键字（ease / ease-in / ease-out / ease-in-out）
 * 2) 禁裸数字 z-index（Top Layer 免写；token 定义文件豁免）
 * 3) 锁时长：transition/animation 禁字面 ms/s（0 除外）；--motion-duration-* 仅闭集 10+stagger
 * 4) 锁缓动：仅 --motion-easing-{standard,emphasized,symmetric,linear}
 * 5) 禁布局属性 transition（width/height/max-width…）；白名单注释含 layout-transition 白名单
 */
import path from 'node:path'

import stylelint from 'stylelint'
import valueParser from 'postcss-value-parser'

const ALLOWED_DURATION_TOKENS = new Set([
  '--motion-duration-fast',
  '--motion-duration-short',
  '--motion-duration-panel',
  '--motion-duration-medium',
  '--motion-duration-slow',
  '--motion-duration-spin',
  '--motion-duration-pulse',
  '--motion-duration-shimmer',
  '--motion-duration-breathe',
  '--motion-stagger-step'
])

const ALLOWED_EASING_TOKENS = new Set([
  '--motion-easing-standard',
  '--motion-easing-emphasized',
  '--motion-easing-symmetric',
  '--motion-easing-linear'
])

const BARE_EASINGS = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out'])

const LAYOUT_TRANSITION_PROPS = new Set([
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'top',
  'right',
  'bottom',
  'left',
  'inset',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'margin-block',
  'margin-block-start',
  'margin-block-end',
  'margin-inline',
  'margin-inline-start',
  'margin-inline-end',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-block',
  'padding-block-start',
  'padding-block-end',
  'padding-inline',
  'padding-inline-start',
  'padding-inline-end'
])

const TOKEN_DEF_BASENAMES = new Set(['brand.css', 'motion.css', 'variables.css'])

function isTokenDefFile(result) {
  const file = result.root?.source?.input?.file || ''
  return TOKEN_DEF_BASENAMES.has(path.basename(file))
}

function precedingCommentAllows(decl, needle) {
  let node = decl
  while (node) {
    const prev = node.prev?.() ?? node.prev
    if (!prev) break
    if (prev.type === 'comment' && String(prev.text || '').includes(needle)) return true
    if (prev.type === 'decl' || prev.type === 'rule' || prev.type === 'atrule') break
    node = prev
  }
  // 父规则前注释
  const parent = decl.parent
  if (parent?.type === 'rule') {
    const pprev = parent.prev?.() ?? parent.prev
    if (pprev?.type === 'comment' && String(pprev.text || '').includes(needle)) return true
  }
  return false
}

function walkVarNames(value, visit) {
  const parsed = valueParser(value)
  parsed.walk(node => {
    if (node.type !== 'function' || String(node.value).toLowerCase() !== 'var') return
    const first = node.nodes?.find(n => n.type === 'word')
    if (first) visit(first.value)
  })
}

function findBareTimeLiterals(value) {
  const hits = []
  const parsed = valueParser(value)
  parsed.walk(node => {
    if (node.type !== 'word') return
    const m = /^(-?(?:\d*\.\d+|\d+))(ms|s)$/i.exec(node.value)
    if (!m) return
    const num = Number(m[1])
    const unit = m[2].toLowerCase()
    if (num === 0) return
    // 防自动填充近无限时长豁免
    if (Math.abs(num) >= 99999) return
    // prefers-reduced-motion 兜底常用 0.01ms（设计标准 §5.4）
    const ms = unit === 's' ? Math.abs(num) * 1000 : Math.abs(num)
    if (ms <= 0.01) return
    hits.push(node.value)
  })
  return hits
}

function findBareEasings(value) {
  const hits = []
  const parsed = valueParser(value)
  parsed.walk(node => {
    if (node.type !== 'word') return
    const w = node.value.toLowerCase()
    if (BARE_EASINGS.has(w)) hits.push(w)
  })
  return hits
}

function isTransitionOrAnimationProp(prop) {
  const p = prop.toLowerCase()
  return (
    p === 'transition' ||
    p === 'animation' ||
    p.startsWith('transition-') ||
    p.startsWith('animation-')
  )
}

/** 1) 裸缓动 */
const ruleBareEasing = 'yiveno/no-bare-motion-easing'
const messagesBareEasing = stylelint.utils.ruleMessages(ruleBareEasing, {
  rejected: raw =>
    `禁止裸缓动关键字「${raw}」；请用 var(--motion-easing-standard|emphasized|symmetric|linear)`
})

const noBareMotionEasing = stylelint.createPlugin(ruleBareEasing, primary => {
  return (root, result) => {
    if (!primary) return
    if (!stylelint.utils.validateOptions(result, ruleBareEasing, {})) return
    root.walkDecls(decl => {
      if (!isTransitionOrAnimationProp(decl.prop)) return
      for (const raw of findBareEasings(decl.value)) {
        stylelint.utils.report({
          ruleName: ruleBareEasing,
          result,
          node: decl,
          message: messagesBareEasing.rejected(raw)
        })
      }
    })
  }
})
noBareMotionEasing.ruleName = ruleBareEasing
noBareMotionEasing.messages = messagesBareEasing

/** 2) 裸 z-index */
const ruleBareZ = 'yiveno/no-bare-z-index'
const messagesBareZ = stylelint.utils.ruleMessages(ruleBareZ, {
  rejected: raw =>
    `禁止裸数字 z-index「${raw}」；请用 var(--z-*) 或 calc(var(--z-base) ± N)；Top Layer 免写`
})

const noBareZIndex = stylelint.createPlugin(ruleBareZ, primary => {
  return (root, result) => {
    if (!primary) return
    if (!stylelint.utils.validateOptions(result, ruleBareZ, {})) return
    if (isTokenDefFile(result)) return
    root.walkDecls(decl => {
      if (decl.prop.toLowerCase() !== 'z-index') return
      if (precedingCommentAllows(decl, 'Top Layer')) return
      const v = decl.value.trim()
      if (/^-?\d+$/.test(v)) {
        stylelint.utils.report({
          ruleName: ruleBareZ,
          result,
          node: decl,
          message: messagesBareZ.rejected(v)
        })
      }
    })
  }
})
noBareZIndex.ruleName = ruleBareZ
noBareZIndex.messages = messagesBareZ

/** 3) 时长锁 */
const ruleDuration = 'yiveno/token-lock-motion-duration'
const messagesDuration = stylelint.utils.ruleMessages(ruleDuration, {
  literal: raw =>
    `transition/animation 禁止时长字面量「${raw}」；请用 var(--motion-duration-*) / --motion-stagger-step 或局部自定义属性`,
  unknown: name =>
    `未知/已收敛时长 token「${name}」；闭集仅 fast/short/panel/medium/slow/spin/pulse/shimmer/breathe + stagger`
})

const tokenLockMotionDuration = stylelint.createPlugin(ruleDuration, primary => {
  return (root, result) => {
    if (!primary) return
    if (!stylelint.utils.validateOptions(result, ruleDuration, {})) return
    if (isTokenDefFile(result)) return
    root.walkDecls(decl => {
      // 自定义属性定义可写局部私有档字面量
      if (decl.prop.startsWith('--')) return
      if (!isTransitionOrAnimationProp(decl.prop)) return
      if (precedingCommentAllows(decl, 'motion-duration-literal-ok')) return

      for (const raw of findBareTimeLiterals(decl.value)) {
        stylelint.utils.report({
          ruleName: ruleDuration,
          result,
          node: decl,
          message: messagesDuration.literal(raw)
        })
      }

      walkVarNames(decl.value, name => {
        if (!name.startsWith('--motion-duration-') && name !== '--motion-stagger-step') return
        if (!ALLOWED_DURATION_TOKENS.has(name)) {
          stylelint.utils.report({
            ruleName: ruleDuration,
            result,
            node: decl,
            message: messagesDuration.unknown(name)
          })
        }
      })
    })
  }
})
tokenLockMotionDuration.ruleName = ruleDuration
tokenLockMotionDuration.messages = messagesDuration

/** 4) 缓动锁 */
const ruleEasing = 'yiveno/token-lock-motion-easing'
const messagesEasing = stylelint.utils.ruleMessages(ruleEasing, {
  unknown: name =>
    `未知/已弃用缓动 token「${name}」；请用 --motion-easing-standard|emphasized|symmetric|linear`,
  deprecatedEaseOut: () =>
    `禁止 var(--ease-out)；已 deprecated，请用 var(--motion-easing-emphasized)`
})

const tokenLockMotionEasing = stylelint.createPlugin(ruleEasing, primary => {
  return (root, result) => {
    if (!primary) return
    if (!stylelint.utils.validateOptions(result, ruleEasing, {})) return
    if (isTokenDefFile(result)) return
    root.walkDecls(decl => {
      if (decl.prop.startsWith('--')) return
      if (!isTransitionOrAnimationProp(decl.prop)) return
      walkVarNames(decl.value, name => {
        if (name === '--ease-out') {
          stylelint.utils.report({
            ruleName: ruleEasing,
            result,
            node: decl,
            message: messagesEasing.deprecatedEaseOut()
          })
          return
        }
        if (!name.startsWith('--motion-easing-')) return
        if (!ALLOWED_EASING_TOKENS.has(name)) {
          stylelint.utils.report({
            ruleName: ruleEasing,
            result,
            node: decl,
            message: messagesEasing.unknown(name)
          })
        }
      })
    })
  }
})
tokenLockMotionEasing.ruleName = ruleEasing
tokenLockMotionEasing.messages = messagesEasing

/** 5) 布局 transition */
const ruleLayout = 'yiveno/no-layout-transition'
const messagesLayout = stylelint.utils.ruleMessages(ruleLayout, {
  rejected: prop =>
    `禁止 transition 布局属性「${prop}」；优先 transform/opacity。例外须注释含「layout-transition 白名单」`
})

const noLayoutTransition = stylelint.createPlugin(ruleLayout, primary => {
  return (root, result) => {
    if (!primary) return
    if (!stylelint.utils.validateOptions(result, ruleLayout, {})) return
    root.walkDecls(decl => {
      const prop = decl.prop.toLowerCase()
      if (prop !== 'transition' && prop !== 'transition-property') return
      if (precedingCommentAllows(decl, 'layout-transition 白名单')) return
      const value = decl.value.toLowerCase()
      for (const bad of LAYOUT_TRANSITION_PROPS) {
        // 词边界：避免误伤 background 等
        const re = new RegExp(`(?:^|[,\\s])${bad}(?:$|[,\\s])`)
        if (re.test(value)) {
          stylelint.utils.report({
            ruleName: ruleLayout,
            result,
            node: decl,
            message: messagesLayout.rejected(bad)
          })
        }
      }
    })
  }
})
noLayoutTransition.ruleName = ruleLayout
noLayoutTransition.messages = messagesLayout

export default [
  noBareMotionEasing,
  noBareZIndex,
  tokenLockMotionDuration,
  tokenLockMotionEasing,
  noLayoutTransition
]
