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
 * 页内 tips（AppToast）规则：
 * - 只报进行中 / 错误 / 需决策（带 action）；成功报喜留给仪式与微确认，不叠 tips。
 * - 壳级失败统一 error；会话内 Recall 失败走气泡，不走 tips。
 */
/** tips 语气：progress=进行中；info/warning=轻知悉；success=完成收口；error=失败粘住 */
export type AppToastTone = 'info' | 'success' | 'warning' | 'error' | 'progress'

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
  /** 可选操作（如撤销）= 需决策 */
  action?: AppToastAction
  /** 是否展示关闭钮：仅错误 / 需决策 */
  dismissible: boolean
}

export interface AppToastShowInput {
  tone: AppToastTone
  message: string
  /**
   * 自动消失毫秒。
   * - 未传：progress/error 粘住；success=1200；info/warning=3200
   * - `<=0`：强制粘住
   */
  durationMs?: number
  /** 可选操作按钮（有则视为需决策，露出关闭钮） */
  action?: AppToastAction
}

/** 完成态成功胶囊默认停留（对齐微确认成功 hold） */
export const APP_TOAST_SUCCESS_HOLD_MS = 1200
/** info / warning 默认停留 */
const DEFAULT_DURATION_MS = 3200
/** 同时最多一条；新替旧 */
export const MAX_VISIBLE_TOASTS = 1
/** 胶囊几何（契约锁） */
export const APP_TOAST_HEIGHT_PX = 36
export const APP_TOAST_ICON_PX = 16
export const APP_TOAST_ENTER_MS = 180
export const APP_TOAST_EXIT_MS = 120
export const APP_TOAST_SLIDE_PX = 8

const toasts: Ref<AppToastItem[]> = ref([])
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>()
/** 每条 toast 的自动消失暂停态（与语音横幅共用 auto-dismiss-pause）。 */
const dismissPauseById = new Map<number, AutoDismissPauseState>()
let nextToastId = 0

/** 错误 / 带 action（需决策）可关；进行中与纯成功收口不可关。 */
export function isAppToastDismissible(tone: AppToastTone, hasAction: boolean): boolean {
  return tone === 'error' || hasAction
}

/**
 * 解析停留时长：显式 durationMs 优先；`null` = 粘住不自动消失。
 * progress / error 默认粘住；success 默认 1.2s；其余 3.2s。
 */
function resolveDurationMs(tone: AppToastTone, durationMs?: number): number | null {
  if (durationMs !== undefined) {
    return durationMs <= 0 ? null : durationMs
  }
  if (tone === 'progress' || tone === 'error') {
    return null
  }
  if (tone === 'success') {
    return APP_TOAST_SUCCESS_HOLD_MS
  }
  return DEFAULT_DURATION_MS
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

function clearAllToasts(): void {
  for (const id of [...dismissTimers.keys()]) {
    clearDismissTimer(id)
  }
  dismissPauseById.clear()
  toasts.value = []
}

/** 悬停 / 聚焦：暂停自动消失倒计时（粘住项无计时器则 no-op）。 */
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

/**
 * 展示一条页内 tips（须页面已挂载 `AppToastHost`）。
 * 同时最多一条：新条目直接替换旧条目。
 */
export function showAppToast(input: AppToastShowInput): number {
  const message = input.message.trim()
  if (!message) {
    return -1
  }

  const hasAction = input.action != null
  const durationMs = resolveDurationMs(input.tone, input.durationMs)
  // 带 action 的 tips 不做同文去重（撤销态各自独立）
  if (!hasAction) {
    const existing = toasts.value.find(item => item.tone === input.tone && item.message === message)
    if (existing) {
      if (durationMs == null) {
        clearDismissTimer(existing.id)
        dismissPauseById.delete(existing.id)
      } else {
        resetAutoDismissPause(ensurePauseState(existing.id, durationMs), durationMs)
        scheduleDismiss(existing.id, durationMs)
      }
      return existing.id
    }
  }

  // 进行中进度更新：原地改文案保住同一 id，避免每页销毁重建重置入场动画导致不可见
  if (!hasAction && input.tone === 'progress') {
    const activeProgress = toasts.value.find(
      item => item.tone === 'progress' && item.action == null
    )
    if (activeProgress) {
      toasts.value = [{ ...activeProgress, message }]
      if (durationMs == null) {
        clearDismissTimer(activeProgress.id)
        dismissPauseById.delete(activeProgress.id)
      } else {
        resetAutoDismissPause(ensurePauseState(activeProgress.id, durationMs), durationMs)
        scheduleDismiss(activeProgress.id, durationMs)
      }
      return activeProgress.id
    }
  }

  // 新替旧：先清空再入队
  clearAllToasts()

  const id = ++nextToastId
  const item: AppToastItem = {
    id,
    tone: input.tone,
    message,
    dismissible: isAppToastDismissible(input.tone, hasAction),
    ...(input.action ? { action: input.action } : {})
  }
  toasts.value = [item]
  if (durationMs != null) {
    scheduleDismiss(id, durationMs)
  }
  return id
}

/**
 * 进行中 → 成功收口：原地换成 success 胶囊，默认 1.2s 后消失。
 * 目标不存在则 no-op。
 */
export function completeAppToast(
  id: number,
  message: string,
  durationMs: number = APP_TOAST_SUCCESS_HOLD_MS
): boolean {
  const text = message.trim()
  const existing = toasts.value.find(item => item.id === id)
  if (!existing) {
    return false
  }
  if (!text) {
    dismissToast(id)
    return true
  }
  const next: AppToastItem = {
    id: existing.id,
    tone: 'success',
    message: text,
    dismissible: false
  }
  toasts.value = [next]
  clearDismissTimer(id)
  dismissPauseById.delete(id)
  const hold = durationMs <= 0 ? null : durationMs
  if (hold != null) {
    scheduleDismiss(id, hold)
  }
  return true
}

/** 手动关闭 toast。 */
export function dismissToast(id: number): void {
  clearDismissTimer(id)
  dismissPauseById.delete(id)
  toasts.value = toasts.value.filter(item => item.id !== id)
}

/** 页内 tips 控制器；同一扩展页单例队列。 */
export function useAppToast() {
  return {
    toasts,
    show: showAppToast,
    complete: completeAppToast,
    progress: (message: string) => showAppToast({ tone: 'progress', message }),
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
