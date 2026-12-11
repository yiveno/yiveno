/**
 * 导入弹窗复制反馈状态机。
 */
import { describe, expect, it } from 'vitest'

import {
  COPY_INSTRUCTION_FEEDBACK_MS,
  beginCopyInstructionFeedback,
  failCopyInstructionFeedback,
  resetCopyInstructionFeedback,
  succeedCopyInstructionFeedback
} from '@/core/preferences/copy-instruction-feedback'

describe('copy-instruction-feedback', () => {
  it('成功路径：busy → done，保持约 1.5s 后复位', () => {
    expect(COPY_INSTRUCTION_FEEDBACK_MS).toBe(1500)
    expect(beginCopyInstructionFeedback()).toEqual({ busy: true, done: false })
    expect(succeedCopyInstructionFeedback()).toEqual({ busy: false, done: true })
    expect(resetCopyInstructionFeedback()).toEqual({ busy: false, done: false })
  })

  it('失败路径复位且不显示 check', () => {
    expect(failCopyInstructionFeedback()).toEqual({ busy: false, done: false })
  })
})
