/**
 * 导入弹窗「复制导出指令」可见反馈状态机（图标切 check 约 1.5s）。
 * 纯函数便于单测；UI 负责 clipboard / toast / 定时复位。
 */

/** 复制成功后 check 图标保持毫秒。 */
export const COPY_INSTRUCTION_FEEDBACK_MS = 1500 as const

export type CopyInstructionFeedbackState = {
  busy: boolean
  done: boolean
}

/** 点击开始：忙且未完成。 */
export function beginCopyInstructionFeedback(): CopyInstructionFeedbackState {
  return { busy: true, done: false }
}

/** 复制成功：显示 check；busy 结束。 */
export function succeedCopyInstructionFeedback(): CopyInstructionFeedbackState {
  return { busy: false, done: true }
}

/** 复制失败：复位。 */
export function failCopyInstructionFeedback(): CopyInstructionFeedbackState {
  return { busy: false, done: false }
}

/** 1.5s 后复位图标。 */
export function resetCopyInstructionFeedback(): CopyInstructionFeedbackState {
  return { busy: false, done: false }
}
