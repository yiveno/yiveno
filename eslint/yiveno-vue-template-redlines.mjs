/**
 * ES-1：extension pages Vue 模板 AST 红线（设计标准 §6.4 / §6.5）。
 * 原语目录（infrastructure/ui）不在 pages glob 内，天然豁免。
 *
 * 规则 id（allowlist.rules）：
 * - no-bare-input / no-bare-textarea / no-bare-select
 * - no-role-dialog
 * - no-container-click
 * - no-nested-button
 * - no-p-block-child
 */
const RULE_ID = 'vue-template-redlines'

/**
 * 显式 allowlist（路径后缀匹配；超过 10 条须停批裁决）。
 * @type {ReadonlyArray<{ file: string, rules: string[], reason: string }>}
 */
export const ES1_ALLOWLIST = Object.freeze([
  {
    file: 'pages/settings/SettingsThirdPartySourceGroup.vue',
    rules: ['no-bare-input'],
    reason: '隐藏 type=file 拾取器；AppInput 无 file 型，由 AppButton 触发 click()'
  },
  {
    file: 'pages/settings/SettingsSectionPanels.vue',
    rules: ['no-bare-input'],
    reason: '隐私备份还原隐藏 type=file；AppInput 无 file 型，由 AppButton 触发 click()'
  },
  {
    file: 'pages/getting-started/GettingStartedRecallPanel.vue',
    rules: ['no-bare-textarea'],
    reason:
      'GS 试用 composer 保留独立壳样式（AppTextarea JSDoc 明示 GS 可独立）；IME 经 shouldSubmitGsComposerOnEnter'
  }
])

const CLICKABLE_CONTAINERS = new Set(['div', 'span', 'li', 'p', 'section', 'article'])

/** p 内禁止的块级 / 结构标签（HTML 内容模型）。 */
const BLOCK_IN_P = new Set([
  'div',
  'section',
  'article',
  'ul',
  'ol',
  'table',
  'blockquote',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'header',
  'footer',
  'nav',
  'aside',
  'form',
  'main'
])

/**
 * @param {string} filename
 * @param {string} ruleKey
 */
export function isEs1Allowlisted(filename, ruleKey) {
  const norm = filename.replaceAll('\\', '/')
  return ES1_ALLOWLIST.some(
    entry => norm.endsWith(entry.file.replaceAll('\\', '/')) && entry.rules.includes(ruleKey)
  )
}

/**
 * @param {import('vue-eslint-parser').AST.VElement} node
 */
function elementName(node) {
  return node.rawName || node.name
}

/**
 * @param {import('vue-eslint-parser').AST.VElement} node
 * @returns {Array<{ directive: object, mods: string[] }>}
 */
function clickDirectives(node) {
  const out = []
  for (const attr of node.startTag?.attributes || []) {
    if (!attr.directive) continue
    const key = attr.key
    if (!key || key.type !== 'VDirectiveKey') continue
    if (key.name?.name !== 'on') continue
    if (key.argument?.type === 'VIdentifier' && key.argument.name === 'click') {
      out.push({
        directive: attr,
        mods: (key.modifiers || []).map(m => m.name)
      })
    }
  }
  return out
}

/**
 * @param {import('vue-eslint-parser').AST.VElement} node
 */
function hasRoleDialog(node) {
  for (const attr of node.startTag?.attributes || []) {
    if (!attr.directive && attr.key?.name === 'role' && attr.value?.value === 'dialog') {
      return attr
    }
    if (
      attr.directive &&
      attr.key?.type === 'VDirectiveKey' &&
      attr.key.name?.name === 'bind' &&
      attr.key.argument?.type === 'VIdentifier' &&
      attr.key.argument.name === 'role'
    ) {
      const exp = attr.value?.expression
      if (exp?.type === 'Literal' && exp.value === 'dialog') {
        return attr
      }
    }
  }
  return null
}

const messages = {
  'no-bare-input':
    'ES-1：pages 禁止裸 <input>；请用 AppInput / AppCheckbox / AppRadioGroup，或写入 ES1_ALLOWLIST',
  'no-bare-textarea': 'ES-1：pages 禁止裸 <textarea>；请用 AppTextarea，或写入 ES1_ALLOWLIST',
  'no-bare-select':
    'ES-1：pages 禁止裸 <select>；表单选择走 App 原语（AppSelect 暂缓）或 allowlist',
  'no-role-dialog': 'ES-1：禁止手写 role="dialog"；请用 AppModal / AppConfirmModal',
  'no-container-click':
    'ES-1：禁止在 div/span/li/p/section/article 上挂裸 @click（须 @click.self / @click.stop，或改用 button）',
  'no-nested-button': 'ES-1：禁止 <button> 嵌套 <button>',
  'no-p-block-child': 'ES-1：禁止 <p> 内嵌套块级元素'
}

/**
 * 收集模板 AST 违规（供 ESLint 规则与红绿单测共用）。
 * @param {import('vue-eslint-parser').AST.VElement | import('vue-eslint-parser').AST.VDocumentFragment} root
 * @param {string} filename
 * @returns {Array<{ ruleKey: string, node: object }>}
 */
export function collectEs1Violations(root, filename) {
  /** @type {Array<{ ruleKey: string, node: object }>} */
  const hits = []

  /**
   * @param {string} ruleKey
   * @param {object} node
   */
  function push(ruleKey, node) {
    if (isEs1Allowlisted(filename, ruleKey)) return
    hits.push({ ruleKey, node })
  }

  /**
   * @param {object} node
   */
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'VElement') {
      const tag = elementName(node)

      if (tag === 'input') push('no-bare-input', node)
      if (tag === 'textarea') push('no-bare-textarea', node)
      if (tag === 'select') push('no-bare-select', node)

      const roleAttr = hasRoleDialog(node)
      if (roleAttr) push('no-role-dialog', roleAttr)

      if (CLICKABLE_CONTAINERS.has(tag)) {
        for (const { directive, mods } of clickDirectives(node)) {
          if (mods.includes('self') || mods.includes('stop')) continue
          push('no-container-click', directive)
        }
      }

      if (tag === 'button') {
        let parent = node.parent
        while (parent) {
          if (parent.type === 'VElement' && elementName(parent) === 'button') {
            push('no-nested-button', node)
            break
          }
          parent = parent.parent
        }
      }

      if (tag === 'p') {
        for (const child of node.children || []) {
          if (child.type !== 'VElement') continue
          if (BLOCK_IN_P.has(elementName(child))) {
            push('no-p-block-child', child)
          }
        }
      }

      for (const child of node.children || []) walk(child)
      return
    }
    if (node.children) {
      for (const child of node.children) walk(child)
    }
  }

  walk(root)
  return hits
}

/** @type {import('eslint').Rule.RuleModule} */
const vueTemplateRedlinesRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Yiveno ES-1：pages Vue 模板无障碍 / 原语红线'
    },
    schema: [],
    messages: Object.fromEntries(Object.entries(messages).map(([k, v]) => [k, v]))
  },
  create(context) {
    const filename = context.filename || context.getFilename()
    const services =
      context.sourceCode?.parserServices ||
       
      context.parserServices
    if (!services?.defineTemplateBodyVisitor) {
      return {}
    }

    return services.defineTemplateBodyVisitor({
      /**
       * @param {import('vue-eslint-parser').AST.VElement} node
       */
      VElement(node) {
        // 仅处理当前节点（与 collectEs1Violations 同口径）
        const tag = elementName(node)
        const report = (ruleKey, reportNode) => {
          if (isEs1Allowlisted(filename, ruleKey)) return
          context.report({ node: reportNode, messageId: ruleKey })
        }

        if (tag === 'input') report('no-bare-input', node)
        if (tag === 'textarea') report('no-bare-textarea', node)
        if (tag === 'select') report('no-bare-select', node)

        const roleAttr = hasRoleDialog(node)
        if (roleAttr) report('no-role-dialog', roleAttr)

        if (CLICKABLE_CONTAINERS.has(tag)) {
          for (const { directive, mods } of clickDirectives(node)) {
            if (mods.includes('self') || mods.includes('stop')) continue
            report('no-container-click', directive)
          }
        }

        if (tag === 'button') {
          let parent = node.parent
          while (parent) {
            if (parent.type === 'VElement' && elementName(parent) === 'button') {
              report('no-nested-button', node)
              break
            }
            parent = parent.parent
          }
        }

        if (tag === 'p') {
          for (const child of node.children || []) {
            if (child.type !== 'VElement') continue
            if (BLOCK_IN_P.has(elementName(child))) {
              report('no-p-block-child', child)
            }
          }
        }
      }
    })
  }
}

/** @type {import('eslint').ESLint.Plugin} */
const plugin = {
  meta: { name: 'yiveno', version: '1.0.0' },
  rules: {
    [RULE_ID]: vueTemplateRedlinesRule
  }
}

export default plugin
export { RULE_ID, messages }
