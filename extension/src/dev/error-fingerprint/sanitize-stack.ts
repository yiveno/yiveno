/**
 * stackTopFrame 脱敏：剥扩展 id 与本机绝对路径；保留函数名与相对帧形态。
 */

const EXTENSION_ID_RE = /[a-p]{32}/g
const FILE_URL_RE = /file:\/\/\/[^\s)]+/gi
const ABS_PATH_RE = /(?:[A-Za-z]:\\|\/(?:Users|home|var|tmp|private)\/)[^\s:)]+/g
const CHROME_EXT_RE = /chrome-extension:\/\/[a-p]{32}/gi

/**
 * 取 Error.stack 首帧并脱敏；无 stack 返回空串。
 */
export function extractSanitizedStackTopFrame(error: unknown): string {
  if (!(error instanceof Error) || typeof error.stack !== 'string' || !error.stack.trim()) {
    return ''
  }
  const lines = error.stack.split('\n')
  // 跳过 "Error: message" 首行，取第一条含 at / @ 的帧
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]?.trim()
    if (!line) {
      continue
    }
    if (line.startsWith('at ') || line.includes('@')) {
      return sanitizeStackFrame(line)
    }
  }
  // 退化：整段第一非空行
  const first = lines.find(l => l.trim().length > 0)?.trim() ?? ''
  return sanitizeStackFrame(first)
}

/** 剥扩展 id、file://、本机绝对路径。 */
export function sanitizeStackFrame(frame: string): string {
  return frame
    .replace(CHROME_EXT_RE, 'chrome-extension://<ext>')
    .replace(FILE_URL_RE, 'file://<path>')
    .replace(ABS_PATH_RE, '<path>')
    .replace(EXTENSION_ID_RE, '<ext>')
    .slice(0, 240)
}

/** 从 URL 抽 host（仅 hostname；失败空串）。 */
export function extractHostFromUnknown(data: unknown): string {
  if (!data || typeof data !== 'object') {
    return ''
  }
  const bag = data as Record<string, unknown>
  const urlRaw = typeof bag.url === 'string' ? bag.url : ''
  if (!urlRaw) {
    return ''
  }
  const parsed = URL.parse(urlRaw)
  if (parsed) {
    return parsed.hostname
  }
  // 可能是已脱敏或不完整 URL
  const m = urlRaw.match(/https?:\/\/([^/:]+)/i)
  return m?.[1] ?? ''
}

/** Error.name；非 Error 则 'Unknown'。 */
export function resolveErrorName(error: unknown): string {
  if (error instanceof Error && error.name.trim()) {
    return error.name.trim().slice(0, 80)
  }
  if (error && typeof error === 'object') {
    const name = (error as { name?: unknown }).name
    if (typeof name === 'string' && name.trim()) {
      return name.trim().slice(0, 80)
    }
  }
  return 'Unknown'
}
