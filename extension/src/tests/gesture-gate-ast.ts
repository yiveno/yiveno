/**
 * 手势门 AST 扫描（契约测红绿探针 + 生产面静态扫）。
 * 口径：`.cursor/rules/extension-gesture-gate.mdc`
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tsEslintParser = require('@typescript-eslint/parser') as {
  parse: (code: string, options: Record<string, unknown>) => unknown
}

export type GestureGateViolationKind =
  'sw-permissions-request' | 'pages-sendmessage-open-shell' | 'gated-api-after-await'

export type GestureGateViolation = {
  kind: GestureGateViolationKind
  message: string
  line?: number
}

type AstNode = {
  type: string
  range?: [number, number]
  loc?: { start: { line: number } }
  name?: string
  value?: unknown
  computed?: boolean
  callee?: AstNode
  argument?: AstNode
  object?: AstNode
  property?: AstNode
  expression?: AstNode
  body?: AstNode
  [key: string]: unknown
}

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression'
])

/** 解析 TS 源码为 ESTree。 */
export function parseTs(source: string): AstNode {
  return tsEslintParser.parse(source, {
    sourceType: 'module',
    ecmaVersion: 'latest',
    range: true,
    loc: true
  }) as AstNode
}

function childrenOf(node: AstNode): AstNode[] {
  const out: AstNode[] = []
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === 'object' && typeof (item as AstNode).type === 'string') {
          out.push(item as AstNode)
        }
      }
    } else if (value && typeof value === 'object' && typeof (value as AstNode).type === 'string') {
      out.push(value as AstNode)
    }
  }
  return out
}

function walkSkipNestedFunctions(
  root: AstNode,
  visit: (n: AstNode) => void,
  options?: { skipRootFunction?: boolean }
): void {
  const stack: AstNode[] = [...childrenOf(root)]
  while (stack.length > 0) {
    const cur = stack.pop()!
    if (FUNCTION_TYPES.has(cur.type)) {
      if (options?.skipRootFunction) continue
      continue
    }
    visit(cur)
    for (const child of childrenOf(cur)) stack.push(child)
  }
}

function walkAllFunctions(root: AstNode, visit: (fn: AstNode) => void): void {
  const stack: AstNode[] = [root]
  while (stack.length > 0) {
    const cur = stack.pop()!
    if (FUNCTION_TYPES.has(cur.type)) visit(cur)
    for (const child of childrenOf(cur)) stack.push(child)
  }
}

function nodeStart(node: AstNode): number {
  return node.range?.[0] ?? 0
}

function lineOf(node: AstNode): number | undefined {
  return node.loc?.start.line
}

function memberPath(node: AstNode | null | undefined): string[] {
  if (!node) return []
  if (node.type === 'Identifier') return [String(node.name ?? '')]
  if (node.type === 'ChainExpression') return memberPath(node.expression)
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    const obj = memberPath(node.object)
    const prop = node.property
    if (!prop) return obj
    const name =
      node.computed === true
        ? typeof prop.value === 'string'
          ? prop.value
          : ''
        : String(prop.name ?? '')
    return name ? [...obj, name] : obj
  }
  return []
}

function isChromeApiCall(call: AstNode, api: [string, string]): boolean {
  const path = memberPath(call.callee)
  return (
    path.length >= 3 &&
    path[path.length - 3] === 'chrome' &&
    path[path.length - 2] === api[0] &&
    path[path.length - 1] === api[1]
  )
}

function isPermissionsRequestCall(call: AstNode): boolean {
  return isChromeApiCall(call, ['permissions', 'request'])
}

function isSidePanelOpenCall(call: AstNode): boolean {
  return isChromeApiCall(call, ['sidePanel', 'open'])
}

function isGatedApiCall(call: AstNode): boolean {
  return isPermissionsRequestCall(call) || isSidePanelOpenCall(call)
}

function awaitCoversCall(awaitExpr: AstNode, call: AstNode): boolean {
  const arg = awaitExpr.argument
  if (!arg || !arg.range || !call.range) return false
  return arg.range[0] <= call.range[0] && arg.range[1] >= call.range[1]
}

/** 单函数体：门控调用不得落在其它 await 之后。 */
function collectInFunction(fn: AstNode): GestureGateViolation[] {
  const body = fn.body
  if (!body) return []

  // 箭头表达式体（无 Block）不当控制流扫
  if (body.type !== 'BlockStatement') return []

  const awaits: AstNode[] = []
  const gated: AstNode[] = []

  walkSkipNestedFunctions(body, n => {
    if (n.type === 'AwaitExpression') awaits.push(n)
    if (n.type === 'CallExpression' && isGatedApiCall(n)) gated.push(n)
  })

  const out: GestureGateViolation[] = []
  for (const call of gated) {
    const callPos = nodeStart(call)
    // 仅「非门控」的前置 await 算违规；互斥分支里多次 await open/request 不互伤
    const prior = awaits.find(a => {
      if (nodeStart(a) >= callPos) return false
      if (awaitCoversCall(a, call)) return false
      const arg = a.argument
      if (arg && arg.type === 'CallExpression' && isGatedApiCall(arg)) return false
      return true
    })
    if (!prior) continue
    const api = isPermissionsRequestCall(call) ? 'permissions.request' : 'sidePanel.open'
    const line = lineOf(call)
    out.push({
      kind: 'gated-api-after-await',
      message: `${api} 落在首个 await 之后`,
      ...(line !== undefined ? { line } : {})
    })
  }
  return out
}

/** 源码：permissions.request / sidePanel.open 相对 await 违规。 */
export function collectGatedApiAfterAwaitViolations(source: string): GestureGateViolation[] {
  const ast = parseTs(source)
  const out: GestureGateViolation[] = []
  walkAllFunctions(ast, fn => {
    out.push(...collectInFunction(fn))
  })
  return out
}

/** 源码：chrome.permissions.request 调用。 */
export function collectPermissionsRequestCalls(source: string): GestureGateViolation[] {
  const ast = parseTs(source)
  const out: GestureGateViolation[] = []
  const stack: AstNode[] = [ast]
  while (stack.length > 0) {
    const cur = stack.pop()!
    if (cur.type === 'CallExpression' && isPermissionsRequestCall(cur)) {
      const line = lineOf(cur)
      out.push({
        kind: 'sw-permissions-request',
        message: '禁止 chrome.permissions.request',
        ...(line !== undefined ? { line } : {})
      })
    }
    for (const child of childrenOf(cur)) stack.push(child)
  }
  return out
}

/**
 * 扩展页禁经消息开壳：字面 OPEN_RECALL_SHELL 或 openRecallShell(。
 * content → SW 仍允许；本检查仅用于 pages 面。
 */
export function collectPagesSendMessageOpenShell(source: string): GestureGateViolation[] {
  const out: GestureGateViolation[] = []
  if (/\bOPEN_RECALL_SHELL\b/.test(source)) {
    out.push({
      kind: 'pages-sendmessage-open-shell',
      message: '扩展页禁止字面 OPEN_RECALL_SHELL（须本页直调 openRecallSidePanelFromExtensionPage）'
    })
  }
  if (/\bopenRecallShell\s*\(/.test(source)) {
    out.push({
      kind: 'pages-sendmessage-open-shell',
      message: '扩展页禁止调用 openRecallShell（经 sendMessage 开壳会丢手势）'
    })
  }
  return out
}
