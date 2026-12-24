/**
 * 划词浮层垂直切片（零行为）：
 * 1) 展开对象简写中的 state 名
 * 2) let → toolbarState.x（对象属性可变，跨模块安全）
 * 3) function → fns.x 晚绑定（破循环依赖）
 * 4) 类型/初值按深度 0 的 ` = ` 切割（避免 => 误伤）
 * 5) 按文件体过滤 import；fns 用 Function 表避免 never[] 调用崩
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'extension/src/content/selection-toolbar')
const MAIN = join(DIR, 'main.ts')

writeFileSync(
  MAIN,
  execSync('git show HEAD:extension/src/content/selection-toolbar/main.ts', { cwd: ROOT })
)

const lines = readFileSync(MAIN, 'utf8').split(/(?<=\n)/)
const sl = (a, b) => lines.slice(a - 1, b).join('')

const IMPORT_END = 113
const ERROR_END = 347
const STATE_END = 517
const UTILS_END = 802
const RENDER_END = 1790
const POSITION_END = 1963 // PersistExcerptInput 起归 actions
const ACTIONS_END = 2595
const EVENTS_END = 3247

const imports = sl(1, IMPORT_END)
const errorSec = sl(IMPORT_END + 1, ERROR_END)
const stateSec = sl(ERROR_END + 1, STATE_END)
const utilsSec = sl(STATE_END + 1, UTILS_END)
const renderSec = sl(UTILS_END + 1, RENDER_END)
const positionSec = sl(RENDER_END + 1, POSITION_END)
const actionsSec = sl(POSITION_END + 1, ACTIONS_END)
const eventsSec = sl(ACTIONS_END + 1, EVENTS_END)
const bootSec = sl(EVENTS_END + 1, lines.length)

function parseLets(src) {
  const ls = src.split(/(?<=\n)/)
  const result = []
  let i = 0
  while (i < ls.length) {
    const m = ls[i].match(/^let (\w+)\b/)
    if (!m) {
      i++
      continue
    }
    const name = m[1]
    const start = i
    let depth = 0
    for (const ch of ls[i]) {
      if ('({['.includes(ch)) depth++
      else if (')}]'.includes(ch)) depth--
    }
    i++
    while (i < ls.length) {
      if (
        depth <= 0 &&
        /^(let |const |function |async function |export |type |interface |\/\*\*)/.test(ls[i])
      ) {
        break
      }
      for (const ch of ls[i]) {
        if ('({['.includes(ch)) depth++
        else if (')}]'.includes(ch)) depth--
      }
      if (depth <= 0 && ls[i].trimEnd().endsWith(';')) {
        i++
        break
      }
      i++
    }
    const block = ls.slice(start, i).join('')
    let decl = block.slice(4).trimEnd()
    if (!decl.endsWith(';')) decl += ';'
    result.push({ name, decl })
  }
  return result
}

/** 去掉已迁入 toolbarState 的 let（namesToStrip 空=全部去掉） */
function stripLets(src, namesToStrip = null) {
  const ls = src.split(/(?<=\n)/)
  const parts = []
  let i = 0
  while (i < ls.length) {
    const m = ls[i].match(/^let (\w+)\b/)
    if (m && (!namesToStrip || namesToStrip.has(m[1]))) {
      let depth = 0
      for (const ch of ls[i]) {
        if ('({['.includes(ch)) depth++
        else if (')}]'.includes(ch)) depth--
      }
      i++
      while (i < ls.length) {
        if (
          depth <= 0 &&
          /^(let |const |function |async function |export |type |interface |\/\*\*)/.test(ls[i])
        ) {
          break
        }
        for (const ch of ls[i]) {
          if ('({['.includes(ch)) depth++
          else if (')}]'.includes(ch)) depth--
        }
        if (depth <= 0 && ls[i].trimEnd().endsWith(';')) {
          i++
          break
        }
        i++
      }
      continue
    }
    parts.push(ls[i])
    i++
  }
  return parts.join('')
}

function splitDecl(decl) {
  let d = decl.trim()
  if (d.endsWith(';')) d = d.slice(0, -1)
  let depth = 0
  let eq = -1
  for (let i = 0; i < d.length; i++) {
    const ch = d[i]
    if ('({['.includes(ch)) depth++
    else if (')}]'.includes(ch)) depth--
    else if (ch === '=' && depth === 0) {
      if (d[i + 1] === '>') continue
      if (i > 0 && '<>!='.includes(d[i - 1])) continue
      if (d[i + 1] === '=') continue
      eq = i
      break
    }
  }
  if (eq < 0) throw new Error(`no = in decl: ${d.slice(0, 80)}`)
  const left = d.slice(0, eq).trim()
  const val = d.slice(eq + 1).trim()
  const colon = left.indexOf(':')
  if (colon < 0) return { name: left, typ: null, val }
  return { name: left.slice(0, colon).trim(), typ: left.slice(colon + 1).trim(), val }
}

function nonLetSource(src) {
  let text = stripLets(src)
  text = text.replace(/^const /gm, 'export const ')
  text = text.replace(/^type /gm, 'export type ')
  text = text.replace(/^interface /gm, 'export interface ')
  return text
}

/** 展开 { foo } 简写；勿把 `) {` / `=> {` 当对象 */
function expandShorthand(src, letNames) {
  const set = new Set(letNames)
  let out = ''
  let i = 0
  while (i < src.length) {
    if (src[i] !== '{') {
      out += src[i++]
      continue
    }
    let j = i - 1
    while (j >= 0 && /\s/.test(src[j])) j--
    const prev = j >= 0 ? src[j] : ''
    const prev2 = src.slice(Math.max(0, j - 6), j + 1)
    const looksLikeObject =
      '=,([?:'.includes(prev) || /(?:return|throw|case)$/.test(prev2.trimEnd()) || prev === ''
    if (!looksLikeObject) {
      out += src[i++]
      continue
    }
    let depth = 0
    let k = i
    for (; k < src.length; k++) {
      const ch = src[k]
      if (ch === '{' || ch === '(' || ch === '[') depth++
      else if (ch === '}' || ch === ')' || ch === ']') {
        depth--
        if (depth === 0 && ch === '}') {
          k++
          break
        }
      }
    }
    const obj = src.slice(i, k)
    const inner = obj.slice(1, -1)
    const parts = []
    let start = 0
    let d = 0
    for (let p = 0; p < inner.length; p++) {
      const ch = inner[p]
      if ('({['.includes(ch)) d++
      else if (')}]'.includes(ch)) d--
      else if (ch === ',' && d === 0) {
        parts.push(inner.slice(start, p))
        start = p + 1
      }
    }
    parts.push(inner.slice(start))
    const expanded = parts.map(part => {
      const t = part.trim()
      if (!t) return part
      if (t.startsWith('...') || t.includes(':') || t.includes('(') || t.includes('=')) return part
      if (set.has(t)) {
        const lead = part.match(/^\s*/)[0]
        const trail = part.match(/\s*$/)[0]
        return `${lead}${t}: ${t}${trail}`
      }
      return part
    })
    out += '{' + expanded.join(',') + '}'
    i = k
  }
  return out
}

// 主 state 段 + 散落 let（translateFn / captureEchoGeneration / bootRuntimeId）
const EXTRA_LET_NAMES = new Set(['translateFn', 'captureEchoGeneration', 'bootRuntimeId'])
const extraLets = [...parseLets(utilsSec), ...parseLets(renderSec), ...parseLets(eventsSec)].filter(
  l => EXTRA_LET_NAMES.has(l.name)
)
if (extraLets.length !== EXTRA_LET_NAMES.size) {
  throw new Error(
    `extra lets missing: want ${[...EXTRA_LET_NAMES]} got ${extraLets.map(l => l.name)}`
  )
}

const lets = [...parseLets(stateSec), ...extraLets]
if (lets.length < 50) throw new Error(`lets=${lets.length}`)
const letNames = lets.map(l => l.name)
const letNameSet = new Set(letNames)

function guessType(name, val) {
  const table = {
    toolbarEnabled: 'boolean',
    captureEchoEnabled: 'boolean',
    hideRemainingMs: 'number',
    hidePauseDepth: 'number',
    savedFeedbackWindowOpen: 'boolean',
    regionCaptureInFlight: 'boolean',
    mouseDown: 'boolean',
    tornDown: 'boolean',
    listenersRegistered: 'boolean',
    pageFrozenInBfCache: 'boolean',
    colorModePreference: 'ColorModePreference',
    accentPreference: 'AccentPreference',
    uiMode: 'ToolbarUiMode',
    buttonState: 'ToolbarButtonState',
    echoCollapseRemainingMs: 'number',
    toolbarActions: 'SelectionToolbarActionConfig[]',
    showTimer: 'ReturnType<typeof setTimeout> | null',
    hideTimer: 'ReturnType<typeof setTimeout> | null',
    hideDeadlineMs: 'number | null',
    echoCollapseTimer: 'ReturnType<typeof setTimeout> | null',
    echoCollapseDeadlineMs: 'number | null',
    lastSelectionKeyDownAt: 'number | null',
    regionConfirmNote: 'string | undefined',
    lastSavedItemId: 'string | null',
    captureEchoGeneration: 'number',
    translateFn: 'TranslateFn',
    bootRuntimeId: 'string'
  }
  if (table[name]) return table[name]
  if (val === 'null') return 'null'
  if (val === 'true' || val === 'false') return 'boolean'
  if (/^-?\d/.test(val)) return 'number'
  return 'unknown'
}

const ifaceFields = []
const initFields = []
for (const { decl } of lets) {
  const { name, typ, val } = splitDecl(decl)
  let resolved = typ || guessType(name, val)
  if (resolved === 'unknown') {
    throw new Error(`missing type for ${name}: ${val.slice(0, 60)}`)
  }
  ifaceFields.push(`  ${name}: ${resolved}`)
  initFields.push(`  ${name}: ${val}`)
}

const stateFile = `/**
 * 划词浮层共享可变状态（render / position / actions / events 共用）。
 */
import type { CaptureEchoUiPresentation } from '@/core/recall/capture-echo-ui'
import { ECHO_AUTO_COLLAPSE_MS } from '@/core/recall/capture-echo-ui'
import type { NormalizedTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import type { RegionCaptureExtracted } from '@/content/selection-toolbar/region-capture'
import type { SelectionToolbarActionConfig } from '@/core/settings/selection-toolbar-actions'
import type { SelectionToolbarButtonState } from '@/content/selection-toolbar/selection-toolbar-guards'
import type { SelectionGestureSource } from '@/content/selection-toolbar/selection-toolbar-logic'
import {
  DEFAULT_CAPTURE_ECHO_ENABLED,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import { DEFAULT_ACCENT_PREFERENCE, type AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import type { TranslateFn } from '@/core/i18n/translate'
import { contentScriptT } from '@/infrastructure/i18n/content-script-i18n'

${nonLetSource(stateSec)}

export type ToolbarState = {
${ifaceFields.join('\n')}
}

export const toolbarState: ToolbarState = {
${initFields.join(',\n')}
}
`
writeFileSync(join(DIR, 'selection-toolbar-state.ts'), stateFile)

const utilsSecClean = stripLets(utilsSec, letNameSet)
const renderSecClean = stripLets(renderSec, letNameSet)
const eventsSecClean = stripLets(eventsSec, letNameSet)
// letNameSet 内的 let 已迁 state，从各段剥离

const allFnSrc =
  utilsSecClean + renderSecClean + positionSec + actionsSec + eventsSecClean + bootSec
const fnNames = [
  ...new Set([...allFnSrc.matchAll(/^(?:export )?(?:async )?function (\w+)/gm)].map(m => m[1]))
]

// 具名 Function 键：可赋值/可调用；addEventListener 处再 as EventListener（见 rewriteListeners）
const fnsIface = fnNames.map(n => `  ${n}: Function`).join('\n')
writeFileSync(
  join(DIR, 'selection-toolbar-fns.ts'),
  `/**
 * 划词浮层函数表（晚绑定，破 render↔actions↔events 环依赖）。
 * 赋值发生在各域模块加载时；调用发生在 boot 之后。
 * 表项为 Function（禁 any）；DOM/chrome 监听器在注册点收窄为 EventListener。
 */
export type ToolbarFns = {
${fnsIface}
}

export const fns = {} as ToolbarFns
`
)

/** add/removeEventListener / chrome.*Listener：Function 收窄；DOM 句柄读侧非空断言 */
function rewriteListeners(src) {
  let s = src
    .replace(
      /(\.\s*(?:add|remove)EventListener\s*\(\s*[^,]+,\s*)(fns\.\w+)(\s*[,)])/g,
      '$1$2 as EventListener$3'
    )
    .replace(/(\.\s*(?:add|remove)Listener\s*\(\s*)(fns\.\w+)(\s*\))/g, '$1$2 as never$3')
  // DOM 可选字段：读成员 / 作参数时非空断言
  const domFields = lets
    .map(l => splitDecl(l.decl).name)
    .filter(n => {
      const typ = splitDecl(lets.find(x => x.name === n).decl).typ || ''
      return /HTML\w+Element|ShadowRoot/.test(typ)
    })
  for (const f of domFields) {
    s = s.replace(new RegExp(`toolbarState\\.${f}\\.`, 'g'), `toolbarState.${f}!.`)
    // 作调用参数：..., toolbarState.foo, ...) 或 (... toolbarState.foo)
    s = s.replace(new RegExp(`toolbarState\\.${f}(?=\\s*[,)])`, 'g'), `toolbarState.${f}!`)
  }
  return s
}

function rewrite(sec) {
  let s = expandShorthand(sec, letNames)
  for (const n of [...letNames].sort((a, b) => b.length - a.length)) {
    s = s.replace(new RegExp(`\\b${n}\\b`, 'g'), (m, offset, str) => {
      const before = str.slice(Math.max(0, offset - 20), offset)
      if (/toolbarState\.$/.test(before)) return m
      if (/^\s*:/.test(str.slice(offset + m.length))) return m
      return `toolbarState.${n}`
    })
  }
  s = s.replaceAll('toolbarState.toolbarState.', 'toolbarState.')
  s = s.replace(/^(export )?(async )?function (\w+)/gm, (_m, _e, asyncKw, name) => {
    return `fns.${name} = ${asyncKw || ''}function ${name}`
  })
  // 调用与回调引用（addEventListener(fn)）一律挂 fns；跳过 `function name` 声明名
  for (const n of [...fnNames].sort((a, b) => b.length - a.length)) {
    s = s.replace(new RegExp(`\\b${n}\\b`, 'g'), (m, offset, str) => {
      const before = str.slice(Math.max(0, offset - 24), offset)
      if (/fns\.$/.test(before)) return m
      if (/(?:async\s+)?function\s+$/.test(before)) return m
      if (/^\s*:/.test(str.slice(offset + m.length))) return m
      return `fns.${n}`
    })
  }
  s = s.replaceAll('fns.fns.', 'fns.')
  return s
}

/** 去掉注释/字符串后再判 import 是否使用（避免 JSDoc/键名误留） */
function scrubForImportScan(body) {
  return body.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ')
}

function isNameUsedInBody(name, body) {
  const re = new RegExp(`\\b${name}\\b`, 'g')
  let m
  while ((m = re.exec(body))) {
    const before = body.slice(Math.max(0, m.index - 1), m.index)
    if (before === '.') continue // obj.prop 读键，非绑定使用
    const after = body.slice(m.index + name.length)
    if (/^\s*:/.test(after)) continue // 属性键 / 标注
    return true
  }
  return false
}

/** 解析 import 块，只保留 body 用到的绑定（勿把路径段当绑定名） */
function filterImports(importBlock, body) {
  const scan = scrubForImportScan(body)
  const kept = []
  const chunks = importBlock.split(/(?=^import )/m).filter(Boolean)
  for (const chunk of chunks) {
    if (!chunk.trim()) continue
    if (/^import\s+['"]/.test(chunk.trim())) {
      kept.push(chunk)
      continue
    }
    const m2 = chunk.match(
      /^import\s+(type\s+)?(?:(\w+)(?:\s*,\s*)?)?(?:\{([\s\S]*?)\})?\s*from\s*['"]([^'"]+)['"];?\s*$/
    )
    if (!m2) continue // 解析失败则丢弃，避免灌入整包
    const isType = Boolean(m2[1])
    const defaultName = m2[2]
    const rawNamed = m2[3] || ''
    const names = rawNamed
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => {
        const mm = s.match(/^(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?$/)
        if (!mm) return null
        return { raw: s, local: mm[2] || mm[1], isType: /^\s*type\s+/.test(s) || isType }
      })
      .filter(Boolean)
    const used = names.filter(n => isNameUsedInBody(n.local, scan))
    const usedDefault = defaultName && isNameUsedInBody(defaultName, scan)
    if (!used.length && !usedDefault) continue
    const typeOnly = isType || (used.every(n => n.isType) && !usedDefault)
    const head = typeOnly ? 'import type ' : 'import '
    const def = usedDefault ? `${defaultName}${used.length ? ', ' : ''}` : ''
    // import type { type X } 非法 → 去掉内层 type
    const named = used.length
      ? `{\n  ${used
          .map(n => (typeOnly ? n.raw.replace(/^\s*type\s+/, '') : n.raw).trim())
          .join(',\n  ')}\n}`
      : ''
    kept.push(`${head}${def}${named} from '${m2[4]}'\n`)
  }
  return kept.join('')
}

function stateImportFor(body) {
  const consts = [
    'TOOLBAR_HOST_ID',
    'NOTE_MAX_LENGTH',
    'SAVED_FEEDBACK_HIDE_MS',
    'SUPPRESSED_GESTURE_RECOVERY_MS',
    'SELECTION_KEY_NAMES'
  ].filter(n => new RegExp(`\\b${n}\\b`).test(body))
  const needPending = /\bPendingSelectionCapture\b/.test(body)
  const named = ['toolbarState', ...consts]
  if (needPending) named.push('type PendingSelectionCapture')
  return `import {\n  ${named.join(',\n  ')}\n} from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'
`
}

// 探针可变绑定：error 段内赋值，position/events 调用
let errorBody = errorSec.replace(
  /^let sendSelectionGestureSample\b/m,
  'export let sendSelectionGestureSample'
)
writeFileSync(
  join(DIR, 'content-error-probe.ts'),
  `/**
 * content DEV 错误指纹 / selection-gesture 探针。
 */
${filterImports(imports, errorBody)}
${errorBody}`
)

const sections = [
  ['selection-toolbar-utils.ts', '/** 划词浮层通用守卫与选区快照。 */\n', utilsSecClean],
  ['selection-toolbar-render.ts', '/** 划词浮层 DOM 渲染。 */\n', renderSecClean],
  ['selection-toolbar-position.ts', '/** 划词浮层定位与显隐。 */\n', positionSec],
  ['selection-toolbar-actions.ts', '/** 划词浮层保存/找/框选动作。 */\n', actionsSec],
  ['selection-toolbar-events.ts', '/** 划词浮层事件与拆装。 */\n', eventsSecClean]
]

for (const [fname, header, sec] of sections) {
  const body = rewriteListeners(rewrite(sec))
  const filtered = filterImports(imports, body)
  const gestureImport = /\bsendSelectionGestureSample\b/.test(body)
    ? `import { sendSelectionGestureSample } from '@/content/selection-toolbar/content-error-probe'\n`
    : ''
  writeFileSync(
    join(DIR, fname),
    `${header}${filtered}\n${stateImportFor(body)}${gestureImport}\n${body}`
  )
  console.log(fname, readFileSync(join(DIR, fname), 'utf8').split('\n').length)
}

let eventsText = readFileSync(join(DIR, 'selection-toolbar-events.ts'), 'utf8')
for (const name of [
  'getSelectionToolbarColorModePreference',
  'getSelectionToolbarAccentPreference'
]) {
  eventsText = eventsText.replaceAll(`fns.${name} = function ${name}`, `export function ${name}`)
}
// PageApiGlobal 供 main boot 复用
eventsText = eventsText.replace(/^type PageApiGlobal\b/m, 'export type PageApiGlobal')
// Function 返回 any → .then 回调参数补类型
eventsText = eventsText.replace(
  /void fns\.handleStartRegionCapture\(\)\s*\n(\s*)\.then\(response =>/g,
  'void (fns.handleStartRegionCapture() as Promise<ContentStartRegionCaptureResponse>)\n$1.then(response =>'
)
eventsText = eventsText.replace(
  /void run\s*\n(\s*)\.then\(response =>/g,
  'void run\n$1.then((response: ContentSelectionCommandResponse) =>'
)
writeFileSync(join(DIR, 'selection-toolbar-events.ts'), eventsText)

let bootBody = rewrite(bootSec)
for (const name of ['bootSelectionToolbar', 'isSelectionToolbarBooted']) {
  bootBody = bootBody.replaceAll(`fns.${name} = function ${name}`, `export function ${name}`)
  bootBody = bootBody.replaceAll(
    `fns.${name} = async function ${name}`,
    `export async function ${name}`
  )
}
// 导出函数同时挂到 fns，供域内晚绑定调用
bootBody += `
fns.bootSelectionToolbar = bootSelectionToolbar
fns.isSelectionToolbarBooted = isSelectionToolbarBooted
`

writeFileSync(
  MAIN,
  `/**
 * 划词浮层入口：组装域模块 + 兼容 re-export。
 */
import '@/content/selection-toolbar/selection-toolbar-utils'
import '@/content/selection-toolbar/selection-toolbar-render'
import '@/content/selection-toolbar/selection-toolbar-position'
import '@/content/selection-toolbar/selection-toolbar-actions'
import '@/content/selection-toolbar/selection-toolbar-events'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'
import { TOOLBAR_HOST_ID } from '@/content/selection-toolbar/selection-toolbar-state'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import type { TranslateFn } from '@/core/i18n/translate'
import { warnIfSelectionToolbarMessagesMissing } from '@/infrastructure/i18n/content-script-i18n'
import { SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS } from '@/infrastructure/i18n/selection-toolbar-critical-keys'
import { closeContentPopoverHost } from '@/content/selection-toolbar/adopt-shadow-styles'
import type { PageApiGlobal } from '@/content/selection-toolbar/selection-toolbar-events'
import { SELECTION_TOOLBAR_PAGE_API_KEY } from '@/core/messaging/content-messages'

export {
  shouldRegisterContentErrorListeners,
  shouldSkipHostWorldContentError,
  mapContentScriptRejectionErrorCode,
  extractContentChromeExtensionStackTopFrame,
  buildContentErrorProbePayload,
  sendContentErrorProbeSample,
  sendSelectionGestureProbeSample,
  type ContentErrorProbeErrorCode,
  type ContentErrorProbeReasonKind,
  type ContentErrorProbePayload
} from '@/content/selection-toolbar/content-error-probe'

export {
  getSelectionToolbarColorModePreference,
  getSelectionToolbarAccentPreference
} from '@/content/selection-toolbar/selection-toolbar-events'

${bootBody}
`
)

for (const f of [
  'selection-toolbar-state.ts',
  'selection-toolbar-fns.ts',
  'selection-toolbar-utils.ts',
  'selection-toolbar-render.ts',
  'selection-toolbar-position.ts',
  'selection-toolbar-actions.ts',
  'selection-toolbar-events.ts',
  'content-error-probe.ts',
  'main.ts'
]) {
  const n = readFileSync(join(DIR, f), 'utf8').split('\n').length
  console.log(`${String(n).padStart(4)} ${f}${n > 600 ? ' ⚠️' : ''}`)
}
