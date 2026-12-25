import { ref, type Ref } from 'vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import {
  armAutoDismiss,
  createAutoDismissPauseState,
  pauseAutoDismiss,
  resetAutoDismissPause,
  resumeAutoDismiss,
  type AutoDismissPauseState
} from '@/core/auto-dismiss-pause'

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
/** 每条 toast 的自动消失暂停态（与语音横幅共用 auto-dismiss-pause）。 */
const dismissPauseById = new Map<number, AutoDismissPauseState>()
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

function ensurePauseState(id: number, fullMs: number): AutoDismissPauseState {
  const existing = dismissPauseById.get(id)
  if (existing) {
    return existing
  }
  const created = createAutoDismissPauseState(fullMs)
  dismissPauseById.set(id, created)
  return created
}

function scheduleDismiss(id: number, durationMs: number): void {
  clearDismissTimer(id)
  const state = ensurePauseState(id, durationMs)
  const remaining = armAutoDismiss(state, durationMs)
  if (remaining === 0) {
    dismissToast(id)
    return
  }
  const timer = setTimeout(() => {
    dismissTimers.delete(id)
    dismissPauseById.delete(id)
    dismissToast(id)
  }, remaining)
  dismissTimers.set(id, timer)
}

/** 悬停 / 聚焦：暂停自动消失倒计时。 */
export function pauseToastDismiss(id: number): void {
  if (!toasts.value.some(item => item.id === id)) {
    return
  }
  const state = dismissPauseById.get(id)
  if (!state) {
    return
  }
  pauseAutoDismiss(state)
  clearDismissTimer(id)
}

/** 移出 / 失焦：按剩余毫秒续计（无暂停深度时）。 */
export function resumeToastDismiss(id: number): void {
  if (!toasts.value.some(item => item.id === id)) {
    return
  }
  const state = dismissPauseById.get(id)
  if (!state) {
    return
  }
  const remaining = resumeAutoDismiss(state)
  if (remaining === null) {
    return
  }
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
      resetAutoDismissPause(ensurePauseState(existing.id, durationMs), durationMs)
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
  dismissPauseById.delete(id)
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
  dismissPauseById.clear()
  toasts.value = []
  nextToastId = 0
}
