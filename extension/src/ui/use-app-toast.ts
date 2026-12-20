import { ref, type Ref } from 'vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

/**
 * 页内 toast 规则：
 * - 壳级操作失败（导航、设置、导入导出、账号同步等）统一走 toast（error 语气）。
 * - 会话内失败（Recall 失败轮等）走气泡，不走 toast。
 */
/** Toast 语气：info=中性提示；success=操作成功；warning=需注意；error=失败可重试 */
export type AppToastTone = 'info' | 'success' | 'warning' | 'error'

export interface AppToastAction {
  /** 按钮文案；有 icon 时作 aria-label / title */
  label: string
  /** 可选：纯 icon 动作（省略可见文案；label 仍作无障碍名） */
  icon?: AppIconName
  /** 点击回调（先执行再关 toast） */
  onClick: () => void
}

export interface AppToastItem {
  id: number
  tone: AppToastTone
  message: string
  /** 可选操作（如撤销） */
  action?: AppToastAction
}

export interface AppToastShowInput {
  tone: AppToastTone
  message: string
  /** 自动消失毫秒；未传时按语气：error=6000，其余=3200 */
  durationMs?: number
  /** 可选操作按钮 */
  action?: AppToastAction
}

/** info / success / warning 默认停留时长 */
const DEFAULT_DURATION_MS = 3200
/** error 默认停留时长（更长，便于读完再关） */
const ERROR_DURATION_MS = 6000
const MAX_VISIBLE_TOASTS = 3

const toasts: Ref<AppToastItem[]> = ref([])
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>()
/** 当前倒计时截止时刻（未暂停时）；暂停后清掉，改存 remainingMs */
const dismissDeadlineMs = new Map<number, number>()
/** 悬停/聚焦暂停时的剩余毫秒 */
const dismissRemainingMs = new Map<number, number>()
/** 暂停引用计数（pointerenter + focusin 可叠） */
const dismissPauseDepth = new Map<number, number>()
let nextToastId = 0

/** 解析停留时长：显式 durationMs 优先，否则按语气分流。 */
function resolveDurationMs(tone: AppToastTone, durationMs?: number): number {
  if (durationMs !== undefined) {
    return durationMs
  }
  return tone === 'error' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS
}

function clearDismissTimer(id: number): void {
  const existing = dismissTimers.get(id)
  if (existing) {
    clearTimeout(existing)
    dismissTimers.delete(id)
  }
}

function scheduleDismiss(id: number, durationMs: number): void {
  clearDismissTimer(id)
  const remaining = Math.max(0, durationMs)
  dismissRemainingMs.set(id, remaining)
  if (remaining === 0) {
    dismissDeadlineMs.delete(id)
    dismissToast(id)
    return
  }
  const deadline = Date.now() + remaining
  dismissDeadlineMs.set(id, deadline)
  const timer = setTimeout(() => {
    dismissTimers.delete(id)
    dismissDeadlineMs.delete(id)
    dismissRemainingMs.delete(id)
    dismissPauseDepth.delete(id)
    dismissToast(id)
  }, remaining)
  dismissTimers.set(id, timer)
}

/**
 * 计算暂停后剩余自动消失毫秒（对齐 capture-echo remainingMs）。
 * 无 deadline → 退回已存 remaining 或 0。
 */
function remainingDismissMs(id: number, nowMs: number = Date.now()): number {
  const deadline = dismissDeadlineMs.get(id)
  if (deadline === undefined) {
    return dismissRemainingMs.get(id) ?? 0
  }
  return Math.max(0, deadline - nowMs)
}

/** 悬停 / 聚焦：暂停自动消失倒计时。 */
export function pauseToastDismiss(id: number): void {
  if (!toasts.value.some(item => item.id === id)) {
    return
  }
  const depth = dismissPauseDepth.get(id) ?? 0
  dismissPauseDepth.set(id, depth + 1)
  if (depth > 0) {
    return
  }
  const remaining = remainingDismissMs(id)
  clearDismissTimer(id)
  dismissDeadlineMs.delete(id)
  dismissRemainingMs.set(id, remaining)
}

/** 移出 / 失焦：按剩余毫秒续计（无暂停深度时）。 */
export function resumeToastDismiss(id: number): void {
  if (!toasts.value.some(item => item.id === id)) {
    return
  }
  const depth = dismissPauseDepth.get(id) ?? 0
  if (depth <= 0) {
    return
  }
  const nextDepth = depth - 1
  if (nextDepth > 0) {
    dismissPauseDepth.set(id, nextDepth)
    return
  }
  dismissPauseDepth.delete(id)
  const remaining = dismissRemainingMs.get(id) ?? 0
  scheduleDismiss(id, remaining)
}

/** 展示一条页内 toast（须页面已挂载 `AppToastHost`）。同 tone+message 去重并重置计时。 */
export function showAppToast(input: AppToastShowInput): number {
  const message = input.message.trim()
  if (!message) {
    return -1
  }

  const durationMs = resolveDurationMs(input.tone, input.durationMs)
  // 带 action 的 toast 不做同文去重（撤销态各自独立）
  if (input.action == null) {
    const existing = toasts.value.find(item => item.tone === input.tone && item.message === message)
    if (existing) {
      dismissPauseDepth.delete(existing.id)
      scheduleDismiss(existing.id, durationMs)
      return existing.id
    }
  }

  const id = ++nextToastId
  const item: AppToastItem = {
    id,
    tone: input.tone,
    message,
    ...(input.action ? { action: input.action } : {})
  }
  toasts.value = [...toasts.value, item].slice(-MAX_VISIBLE_TOASTS)
  scheduleDismiss(id, durationMs)
  return id
}

/** 手动关闭 toast。 */
export function dismissToast(id: number): void {
  clearDismissTimer(id)
  dismissDeadlineMs.delete(id)
  dismissRemainingMs.delete(id)
  dismissPauseDepth.delete(id)
  toasts.value = toasts.value.filter(item => item.id !== id)
}

/** 页内 toast 控制器；同一扩展页单例队列。 */
export function useAppToast() {
  return {
    toasts,
    show: showAppToast,
    success: (message: string, durationMs?: number) => {
      const input: AppToastShowInput = { tone: 'success', message }
      if (durationMs !== undefined) {
        input.durationMs = durationMs
      }
      return showAppToast(input)
    },
    error: (message: string, durationMs?: number) => {
      const input: AppToastShowInput = { tone: 'error', message }
      if (durationMs !== undefined) {
        input.durationMs = durationMs
      }
      return showAppToast(input)
    },
    info: (message: string, durationMs?: number) => {
      const input: AppToastShowInput = { tone: 'info', message }
      if (durationMs !== undefined) {
        input.durationMs = durationMs
      }
      return showAppToast(input)
    },
    warning: (message: string, durationMs?: number) => {
      const input: AppToastShowInput = { tone: 'warning', message }
      if (durationMs !== undefined) {
        input.durationMs = durationMs
      }
      return showAppToast(input)
    },
    dismiss: dismissToast,
    pause: pauseToastDismiss,
    resume: resumeToastDismiss
  }
}

/** 测试用：清空队列与定时器。 */
export function resetAppToastStateForTests(): void {
  for (const timer of dismissTimers.values()) {
    clearTimeout(timer)
  }
  dismissTimers.clear()
  dismissDeadlineMs.clear()
  dismissRemainingMs.clear()
  dismissPauseDepth.clear()
  toasts.value = []
  nextToastId = 0
}
