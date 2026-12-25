/**
 * Toast / 语音横幅共用的自动消失暂停控制器（单点 · core）。
 * 悬停 / 聚焦叠加深度；移出后按剩余毫秒续计。
 */
import { remainingEchoCollapseMs } from '@/core/recall/capture-echo-ui'

export type AutoDismissPauseState = {
  /** 当前倒计时截止；暂停后为 null */
  deadlineMs: number | null
  /** 暂停时保存的剩余毫秒；武装时亦同步 */
  remainingMs: number
  /** pointerenter + focusin 可叠 */
  pauseDepth: number
}

/** 创建默认态（未武装）。 */
export function createAutoDismissPauseState(fullMs: number): AutoDismissPauseState {
  return {
    deadlineMs: null,
    remainingMs: Math.max(0, fullMs),
    pauseDepth: 0
  }
}

/**
 * 武装 / 重武装倒计时：写入 deadline 与 remaining。
 * @returns 应用后的 remaining（0 表示应立即 dismiss）
 */
export function armAutoDismiss(
  state: AutoDismissPauseState,
  durationMs: number,
  nowMs: number = Date.now()
): number {
  const remaining = Math.max(0, durationMs)
  state.remainingMs = remaining
  state.deadlineMs = remaining === 0 ? null : nowMs + remaining
  return remaining
}

/** 暂停：深度 +1；首层暂停时冻结 remaining。 */
export function pauseAutoDismiss(state: AutoDismissPauseState, nowMs: number = Date.now()): void {
  state.pauseDepth += 1
  if (state.pauseDepth > 1) {
    return
  }
  state.remainingMs = remainingEchoCollapseMs({
    nowMs,
    deadlineMs: state.deadlineMs,
    fullMs: state.remainingMs
  })
  state.deadlineMs = null
}

/**
 * 恢复：深度 -1；归零时返回应续计的 remaining。
 * @returns null = 仍有暂停深度或本就未暂停；number = 应 arm 的剩余毫秒
 */
export function resumeAutoDismiss(state: AutoDismissPauseState): number | null {
  if (state.pauseDepth <= 0) {
    return null
  }
  state.pauseDepth -= 1
  if (state.pauseDepth > 0) {
    return null
  }
  return Math.max(0, state.remainingMs)
}

/** 重置（拆 toast / 卸横幅）。 */
export function resetAutoDismissPause(state: AutoDismissPauseState, fullMs: number): void {
  state.deadlineMs = null
  state.remainingMs = Math.max(0, fullMs)
  state.pauseDepth = 0
}
