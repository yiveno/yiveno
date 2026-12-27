/**
 * 官网轻提示 Toast（对齐设计标准 6.2.3 气质：顶部浮层、不挡操作）。
 * 默认自动消失；`holdMs <= 0` 为粘性（须 dismiss / update）。
 * 错误默认粘性：用户关闭或下一次操作才清；等待 toast 同粘性口径（完成 dismiss 或转错误）。
 */

export type SoftToastTone = 'info' | 'success' | 'warning' | 'error'

export type SoftToastItem = {
  id: number
  tone: SoftToastTone
  message: string
  /** holdMs<=0：不自动消失 */
  sticky: boolean
}

type SoftToastListener = (items: SoftToastItem[]) => void

const MAX_VISIBLE = 3
const DEFAULT_HOLD_MS = 3200

let nextId = 1
const items: SoftToastItem[] = []
const listeners = new Set<SoftToastListener>()
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>()

function emit(): void {
  const snapshot = items.slice()
  for (const listener of listeners) {
    listener(snapshot)
  }
}

function clearTimer(id: number): void {
  const timer = dismissTimers.get(id)
  if (timer != null) {
    clearTimeout(timer)
    dismissTimers.delete(id)
  }
}

function dismiss(id: number): void {
  clearTimer(id)
  const index = items.findIndex(item => item.id === id)
  if (index < 0) return
  items.splice(index, 1)
  emit()
}

function scheduleAutoDismiss(id: number, holdMs: number): void {
  clearTimer(id)
  if (holdMs <= 0) return
  dismissTimers.set(
    id,
    setTimeout(() => {
      dismiss(id)
    }, holdMs)
  )
}

function push(tone: SoftToastTone, message: string, holdMs = DEFAULT_HOLD_MS): number {
  const text = message.trim()
  if (!text) return -1
  while (items.length >= MAX_VISIBLE) {
    const oldest = items[0]
    if (oldest) dismiss(oldest.id)
    else break
  }
  const id = nextId++
  const sticky = holdMs <= 0
  items.push({ id, tone, message: text, sticky })
  emit()
  scheduleAutoDismiss(id, holdMs)
  return id
}

/** 更新既有 toast（等待→完成消失，或转错误）；不存在则 no-op。 */
function update(
  id: number,
  tone: SoftToastTone,
  message: string,
  holdMs = DEFAULT_HOLD_MS
): boolean {
  const item = items.find(entry => entry.id === id)
  if (!item) return false
  const text = message.trim()
  if (!text) {
    dismiss(id)
    return true
  }
  item.tone = tone
  item.message = text
  item.sticky = holdMs <= 0
  emit()
  scheduleAutoDismiss(id, holdMs)
  return true
}

/** 清粘性项；可选 filter（如仅 error）。 */
function dismissSticky(filter?: (item: SoftToastItem) => boolean): void {
  for (const item of [...items]) {
    if (!item.sticky) continue
    if (filter && !filter(item)) continue
    dismiss(item.id)
  }
}

export function subscribeSoftToast(listener: SoftToastListener): () => void {
  listeners.add(listener)
  listener(items.slice())
  return () => {
    listeners.delete(listener)
  }
}

/** 测试用：清空全部 toast 与计时器 */
export function resetSoftToastForTests(): void {
  for (const id of [...dismissTimers.keys()]) {
    clearTimer(id)
  }
  items.splice(0, items.length)
  nextId = 1
  emit()
}

export function useSoftToast() {
  return {
    info: (message: string, holdMs?: number) => push('info', message, holdMs),
    success: (message: string, holdMs?: number) => push('success', message, holdMs),
    warning: (message: string, holdMs?: number) => push('warning', message, holdMs),
    /** 错误默认粘性（holdMs=0）：用户关或下一次操作才清 */
    error: (message: string, holdMs?: number) => push('error', message, holdMs ?? 0),
    dismiss,
    dismissSticky,
    update
  }
}
