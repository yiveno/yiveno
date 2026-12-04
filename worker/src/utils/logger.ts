/**
 * 结构化日志工具
 *
 * 用于在 Cloudflare Workers 中记录结构化日志，便于在 Dashboard 中查询和分析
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

/**
 * 记录结构化日志
 *
 * @param level - 日志级别
 * @param message - 日志消息
 * @param data - 附加数据
 */
export function log(level: LogLevel, message: string, data?: LogData): void {
  if (!shouldEmitLogs()) return

  const logEntry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...data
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
 * 记录请求信息
 *
 * @param request - HTTP 请求对象
 * @param additionalData - 附加数据
 */
export function logRequest(request: Request, additionalData?: LogData): void {
  const url = new URL(request.url)

  info('收到请求', {
    method: request.method,
    path: url.pathname,
    query: url.search,
    userAgent: request.headers.get('user-agent'),
    ...additionalData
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
