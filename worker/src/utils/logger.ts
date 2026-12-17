/**
 * 结构化日志工具
 *
 * 用于在 Cloudflare Workers 中记录结构化日志，便于在 Dashboard 中查询和分析。
 * 凡经本模块出口的字符串（message / error / stack / data 任意深度）均做 secret 脱敏。
 */

/**
 * 日志级别
 */
export enum LogLevel {
  /** 调试 */
  DEBUG = 'DEBUG',
  /** 信息 */
  INFO = 'INFO',
  /** 警告 */
  WARN = 'WARN',
  /** 错误 */
  ERROR = 'ERROR'
}

const TEST_LOG_OVERRIDE_ENV = 'WORKER_TEST_LOGS'

/** 脱敏替换字面量 */
const REDACTED = '[REDACTED]'

/** 递归脱敏最大深度（防异常嵌套撑爆） */
const MAX_REDACT_DEPTH = 12

/**
 * 出口保留字段：data 不得覆盖这三项
 */
const RESERVED_LOG_KEYS = new Set(['timestamp', 'level', 'message'])

/**
 * 键名归一化后整键命中即敏感（小写、去连字符与下划线）
 */
const SENSITIVE_KEY_EXACT = new Set([
  'authorization',
  'cookie',
  'setcookie',
  'apikey',
  'secret',
  'password',
  'passwd',
  'privatekey',
  'servicerolekey',
  'accesstoken',
  'refreshtoken',
  'devicetoken',
  'sessiontoken',
  'webhooksecret'
])

/**
 * 键名归一化后以此后缀结尾、且值为字符串时整值脱敏
 * （tokenCount / tokensUsed / quotaTokens 等不以这些后缀结尾，不命中）
 */
const SENSITIVE_KEY_SUFFIXES = ['token', 'secret', 'password', 'apikey'] as const

/**
 * logRequest 附加数据中一律剥离的键（避免经 additionalData 回灌 query）
 */
const LOG_REQUEST_STRIP_KEYS = new Set(['query', 'search', 'url'])

/**
 * 日志条目接口
 */
interface LogEntry {
  timestamp: string
  level: LogLevel
  message: string
  [key: string]: LogValue
}

type LogValue =
  string | number | boolean | null | undefined | LogValue[] | { [key: string]: LogValue }
type LogData = Record<string, LogValue>

function isTestEnv(): boolean {
  return typeof process !== 'undefined' && process.env.NODE_ENV === 'test'
}

function shouldEmitLogs(): boolean {
  if (!isTestEnv()) return true
  return typeof process !== 'undefined' && process.env[TEST_LOG_OVERRIDE_ENV] === '1'
}

export function toLogError(err: unknown): string {
  if (err instanceof Error) return err.message
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

/** 键名归一化：小写，去掉连字符与下划线 */
function normalizeLogKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, '')
}

/**
 * 键名是否应按敏感处理。
 * 数字 / 布尔诊断值（tokenCount、hasToken）永不按键替换。
 */
function shouldRedactByKey(key: string, value: LogValue): boolean {
  if (typeof value === 'number' || typeof value === 'boolean') return false

  const normalized = normalizeLogKey(key)
  if (SENSITIVE_KEY_EXACT.has(normalized)) return true

  if (typeof value !== 'string') return false
  return SENSITIVE_KEY_SUFFIXES.some(suffix => normalized.endsWith(suffix))
}

/**
 * 值模式过滤：只替换 secret 片段，保留上下文可读性。
 * 不误伤普通英文、UUID、userId、requestId、模型名。
 */
function scrubSecretPatterns(input: string): string {
  let out = input

  // Bearer 后跟的令牌
  out = out.replace(/\bBearer\s+(\S+)/gi, `Bearer ${REDACTED}`)

  // sk- 开头的长串（API key 形态）
  out = out.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, REDACTED)

  // JWT 三段式（eyJ 开头、两段点分隔）
  out = out.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)

  // 键值对形态赋值（api_key / apikey / secret / token / password / authorization）
  out = out.replace(
    /\b(api[_-]?key|secret|token|password|authorization)\s*[:=]\s*["']?[^\s"'&,;]+["']?/gi,
    (_match, key: string) => `${key}=${REDACTED}`
  )

  // URL query 中敏感参数的值
  out = out.replace(
    /([?&])(token|api[_-]?key|secret|password|code)=([^&#\s]*)/gi,
    (_match, sep: string, key: string) => `${sep}${key}=${REDACTED}`
  )

  return out
}

/**
 * 递归脱敏 data（不修改入参，返回新结构）
 */
function redactLogValue(value: LogValue, depth: number, key?: string): LogValue {
  if (key !== undefined && shouldRedactByKey(key, value)) {
    return REDACTED
  }

  if (typeof value === 'string') {
    return scrubSecretPatterns(value)
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value
  }

  if (depth >= MAX_REDACT_DEPTH) {
    return '[MaxDepth]'
  }

  if (Array.isArray(value)) {
    return value.map(item => redactLogValue(item, depth + 1))
  }

  const out: Record<string, LogValue> = {}
  for (const [childKey, childValue] of Object.entries(value)) {
    out[childKey] = redactLogValue(childValue, depth + 1, childKey)
  }
  return out
}

function redactLogData(data: LogData): LogData {
  const out: LogData = {}
  for (const [key, value] of Object.entries(data)) {
    // 保留字段由出口层覆盖；此处跳过避免无意义处理
    if (RESERVED_LOG_KEYS.has(key)) continue
    out[key] = redactLogValue(value, 0, key)
  }
  return out
}

/**
 * 记录结构化日志
 *
 * @param level - 日志级别
 * @param message - 日志消息
 * @param data - 附加数据
 */
export function log(level: LogLevel, message: string, data?: LogData): void {
  if (!shouldEmitLogs()) return

  const redactedMessage = scrubSecretPatterns(message)
  const redactedData = data ? redactLogData(data) : undefined

  // 保留字段最后写入，胜过 data 同名键
  const logEntry: LogEntry = {
    ...redactedData,
    timestamp: new Date().toISOString(),
    level,
    message: redactedMessage
  }

  // 根据级别选择输出方式
  switch (level) {
    case LogLevel.ERROR:
      console.error(JSON.stringify(logEntry))
      break
    case LogLevel.WARN:
      console.warn(JSON.stringify(logEntry))
      break
    default:
      console.warn(JSON.stringify(logEntry))
  }
}

/**
 * 记录 INFO 级别日志
 */
export function info(message: string, data?: LogData): void {
  log(LogLevel.INFO, message, data)
}

/**
 * 记录 WARN 级别日志
 */
export function warn(message: string, data?: LogData): void {
  log(LogLevel.WARN, message, data)
}

/**
 * 记录 ERROR 级别日志
 */
export function error(message: string, data?: LogData): void {
  log(LogLevel.ERROR, message, data)
}

/**
 * 记录请求信息（不记 query；additionalData 中的 query/search/url 一律剥离）
 *
 * @param request - HTTP 请求对象
 * @param additionalData - 附加数据
 */
export function logRequest(request: Request, additionalData?: LogData): void {
  const url = new URL(request.url)

  const safeAdditional: LogData = {}
  if (additionalData) {
    for (const [key, value] of Object.entries(additionalData)) {
      if (LOG_REQUEST_STRIP_KEYS.has(key)) continue
      safeAdditional[key] = value
    }
  }

  info('收到请求', {
    method: request.method,
    path: url.pathname,
    userAgent: request.headers.get('user-agent'),
    ...safeAdditional
  })
}

/**
 * 记录响应信息
 *
 * @param request - HTTP 请求对象
 * @param response - HTTP 响应对象
 * @param duration - 请求处理时长（毫秒）
 */
export function logResponse(
  request: Request,
  response: Response,
  duration: number,
  additionalData?: LogData
): void {
  const url = new URL(request.url)

  info('请求完成', {
    method: request.method,
    path: url.pathname,
    status: response.status,
    duration,
    ...additionalData
  })
}

/** 首行错误摘要最大长度（防日志爆炸；完整原文仍在结构化 error 字段） */
const LOG_ERROR_MESSAGE_PREVIEW_MAX = 160

/** 可拼进首行的脱敏目标标识（闭集；勿把任意 context 原文拼进 message） */
const LOG_ERROR_FIRST_LINE_HINT_KEYS = [
  'path',
  'method',
  'cause',
  'stage',
  'outcome',
  'userId',
  'requestId',
  'eventId',
  'model',
  'taskKind'
] as const

/**
 * 失败种类：Error.name；非 Error 用 typeof 或构造名。
 */
export function resolveLogErrorKind(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name?.trim()
    return name && name.length > 0 ? name : 'Error'
  }
  if (err === null) return 'null'
  if (Array.isArray(err)) return 'Array'
  return typeof err
}

function summarizeLogErrorMessage(message: string): string {
  const oneLine = message.replace(/\s+/g, ' ').trim()
  if (oneLine.length === 0) return '(empty)'
  if (oneLine.length <= LOG_ERROR_MESSAGE_PREVIEW_MAX) return oneLine
  return `${oneLine.slice(0, LOG_ERROR_MESSAGE_PREVIEW_MAX)}…`
}

function buildLogErrorContextHints(context?: LogData): string {
  if (!context) return ''
  const parts: string[] = []
  for (const key of LOG_ERROR_FIRST_LINE_HINT_KEYS) {
    const value = context[key]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      parts.push(`${key}=${String(value)}`)
    }
  }
  return parts.join(' ')
}

/**
 * 合成 logError 首行：失败种类 + 消息摘要 + 可选目标标识。
 * context.message 不得覆盖本行语义（由 logError 剥离后再写入结构化字段）。
 */
export function buildLogErrorFirstLine(err: unknown, context?: LogData): string {
  const kind = resolveLogErrorKind(err)
  const rawMessage = err instanceof Error ? err.message : toLogError(err)
  const summary = summarizeLogErrorMessage(rawMessage)
  const hints = buildLogErrorContextHints(context)
  const head = `${kind}: ${summary}`
  return hints ? `${head} · ${hints}` : head
}

/**
 * 记录错误信息
 *
 * @param err - 错误对象
 * @param context - 错误上下文（结构化字段保留；不得覆盖首行 message）
 */
export function logError(err: unknown, context?: LogData): void {
  const errorMessage = err instanceof Error ? err.message : String(err)
  const stack = err instanceof Error ? err.stack : undefined
  const firstLine = buildLogErrorFirstLine(err, context)

  // 剥离 message，避免经 log() 的 ...data 覆盖首行语义
  const { message: _ignoredMessage, ...safeContext } = (context ?? {}) as LogData & {
    message?: LogValue
  }

  error(firstLine, {
    error: errorMessage,
    stack,
    ...safeContext
  })
}
