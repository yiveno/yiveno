/**
 * Probe Console → 读/清扩展 warn/error 环形缓冲（chrome.storage.local）。
 * 键名与 extension `warn-error-log-ring` 对齐；本包不依赖 extension 源码。
 * 测试 warn/error 经 registerProbeTestLogEmitter 由扩展页注入 logger。
 */

/** 与 extension WARN_ERROR_LOG_RING_STORAGE_KEY 同字面 */
export const WARN_ERROR_LOG_RING_STORAGE_KEY = 'yiveno.dev.warnErrorLogRing.v1'

export type WarnErrorLogConsoleLevel = 'warn' | 'error'

export type WarnErrorLogConsoleEntry = {
  ts: string
  level: WarnErrorLogConsoleLevel
  scope: string
  message: string
}

export type ProbeTestLogEmitter = {
  emitWarn: () => void | Promise<void>
  emitError: () => void | Promise<void>
}

let testLogEmitter: ProbeTestLogEmitter | null = null

/** 扩展页挂载前注册：测试按钮经 logger 写可识别标记行 */
export function registerProbeTestLogEmitter(emitter: ProbeTestLogEmitter): void {
  testLogEmitter = emitter
}

export async function emitProbeTestWarn(): Promise<void> {
  await testLogEmitter?.emitWarn()
}

export async function emitProbeTestError(): Promise<void> {
  await testLogEmitter?.emitError()
}

function emptyEntries(): WarnErrorLogConsoleEntry[] {
  return []
}

function parseEntries(raw: unknown): WarnErrorLogConsoleEntry[] {
  if (!raw || typeof raw !== 'object') {
    return emptyEntries()
  }
  const bag = raw as Record<string, unknown>
  if (!Array.isArray(bag.entries)) {
    return emptyEntries()
  }
  const entries: WarnErrorLogConsoleEntry[] = []
  for (const item of bag.entries) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const e = item as Record<string, unknown>
    if (
      typeof e.ts !== 'string' ||
      (e.level !== 'warn' && e.level !== 'error') ||
      typeof e.scope !== 'string' ||
      typeof e.message !== 'string'
    ) {
      continue
    }
    entries.push({
      ts: e.ts,
      level: e.level,
      scope: e.scope,
      message: e.message
    })
  }
  return entries
}

/** 读取环形缓冲；无 chrome.storage 时返回空 */
export async function readWarnErrorLogConsole(): Promise<WarnErrorLogConsoleEntry[]> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.storage?.local?.get) {
    return emptyEntries()
  }
  try {
    const bag = await chromeApi.storage.local.get(WARN_ERROR_LOG_RING_STORAGE_KEY)
    return parseEntries(bag[WARN_ERROR_LOG_RING_STORAGE_KEY])
  } catch {
    return emptyEntries()
  }
}

/** 清空环形缓冲 */
export async function clearWarnErrorLogConsole(): Promise<WarnErrorLogConsoleEntry[]> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (chromeApi?.storage?.local?.remove) {
    try {
      await chromeApi.storage.local.remove(WARN_ERROR_LOG_RING_STORAGE_KEY)
    } catch {
      // 清空失败：仍返回当前可读态
      return readWarnErrorLogConsole()
    }
  }
  return emptyEntries()
}

/** 展示行：与 console 前缀一致，并带 level 标识（巡检靠文本，不只靠颜色） */
export function formatWarnErrorLogConsoleLine(entry: WarnErrorLogConsoleEntry): string {
  return `[${entry.ts}] [${entry.level}] [Yiveno:${entry.scope}] ${entry.message}`
}
