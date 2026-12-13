/**
 * DEV-only：warn/error 日志环形缓冲（chrome.storage.local）。
 * 供 Probe Console 巡检只读面；生产构建零写入、零新增存储。
 *
 * 并发：同上下文用 promise 链串行 read-modify-write；
 * 跨 SW/页面仍可能极端并发丢 1 条——巡检可接受，不为跨上下文加消息往返。
 */

/** 与 probe / CLS 同族：`yiveno.dev.*.v1` */
export const WARN_ERROR_LOG_RING_STORAGE_KEY = 'yiveno.dev.warnErrorLogRing.v1' as const

/** 环形上限（FIFO）。 */
export const WARN_ERROR_LOG_RING_MAX_ENTRIES = 200

/** 单条 message 截断上限（字符）。 */
export const WARN_ERROR_LOG_RING_MAX_MESSAGE_CHARS = 500

export type WarnErrorLogLevel = 'warn' | 'error'

export type WarnErrorLogRingEntry = {
  /** 与 console 前缀同一墙钟串：`YYYY-MM-DD HH:mm:ss` */
  ts: string
  level: WarnErrorLogLevel
  /** 业务 scope 字面（闭集成员；此处存 string 以免本模块依赖调用方类型） */
  scope: string
  /** 去重后最终行文本（含 detail 与重复计数后缀）；已截断 */
  message: string
}

type RingStore = {
  entries: WarnErrorLogRingEntry[]
}

/** 同上下文串行写链；失败吞掉，不阻塞后续。 */
let writeChain: Promise<void> = Promise.resolve()

function emptyStore(): RingStore {
  return { entries: [] }
}

function truncateMessage(message: string): string {
  if (message.length <= WARN_ERROR_LOG_RING_MAX_MESSAGE_CHARS) {
    return message
  }
  return message.slice(0, WARN_ERROR_LOG_RING_MAX_MESSAGE_CHARS)
}

function parseStore(raw: unknown): RingStore {
  if (!raw || typeof raw !== 'object') {
    return emptyStore()
  }
  const bag = raw as Record<string, unknown>
  if (!Array.isArray(bag.entries)) {
    return emptyStore()
  }
  const entries: WarnErrorLogRingEntry[] = []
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
  return { entries }
}

function getLocalStorage(): chrome.storage.LocalStorageArea | null {
  try {
    const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
    const local = chromeApi?.storage?.local
    if (!local?.get || !local?.set || !local?.remove) {
      return null
    }
    return local
  } catch {
    return null
  }
}

async function readStore(): Promise<RingStore> {
  const local = getLocalStorage()
  if (!local) {
    return emptyStore()
  }
  const bag = await local.get(WARN_ERROR_LOG_RING_STORAGE_KEY)
  return parseStore(bag[WARN_ERROR_LOG_RING_STORAGE_KEY])
}

async function writeStore(store: RingStore): Promise<void> {
  const local = getLocalStorage()
  if (!local) {
    return
  }
  await local.set({ [WARN_ERROR_LOG_RING_STORAGE_KEY]: store })
}

async function appendNow(entry: WarnErrorLogRingEntry): Promise<void> {
  const store = await readStore()
  const next: WarnErrorLogRingEntry = {
    ts: entry.ts,
    level: entry.level,
    scope: entry.scope,
    message: truncateMessage(entry.message)
  }
  store.entries.push(next)
  if (store.entries.length > WARN_ERROR_LOG_RING_MAX_ENTRIES) {
    store.entries = store.entries.slice(store.entries.length - WARN_ERROR_LOG_RING_MAX_ENTRIES)
  }
  await writeStore(store)
}

/**
 * 追加一条 warn/error（fire-and-forget）。
 * 非 DEV / storage 不可用 / 配额失败一律吞掉，永不抛给调用方。
 */
export function appendWarnErrorLogRing(entry: WarnErrorLogRingEntry): void {
  if (!import.meta.env.DEV) {
    return
  }
  writeChain = writeChain
    .then(() => appendNow(entry))
    .catch(() => {
      // 配额 / 上下文无 storage：吞掉，不影响 logger 调用方
    })
}

/** 读取当前缓冲（时间升序；UI 可自行倒序展示）。 */
export async function readWarnErrorLogRing(): Promise<WarnErrorLogRingEntry[]> {
  try {
    const store = await readStore()
    return store.entries
  } catch {
    return []
  }
}

/** 清空缓冲。 */
export async function clearWarnErrorLogRing(): Promise<void> {
  try {
    const local = getLocalStorage()
    if (!local) {
      return
    }
    await local.remove(WARN_ERROR_LOG_RING_STORAGE_KEY)
  } catch {
    // 清空失败吞掉
  }
}

/** 等待写链排空（Probe Console 触发测试日志后、刷新前调用；单测同用）。 */
export async function awaitWarnErrorLogRingIdle(): Promise<void> {
  await writeChain
}

/** @deprecated 测试别名；请用 awaitWarnErrorLogRingIdle */
export async function flushWarnErrorLogRingWritesForTests(): Promise<void> {
  await awaitWarnErrorLogRingIdle()
}

/** 测试用：重置写链（不清 storage；由用例自行 mock）。 */
export async function resetWarnErrorLogRingForTests(): Promise<void> {
  await writeChain.catch(() => undefined)
  writeChain = Promise.resolve()
  try {
    const local = getLocalStorage()
    if (local) {
      await local.remove(WARN_ERROR_LOG_RING_STORAGE_KEY)
    }
  } catch {
    // ignore
  }
}
