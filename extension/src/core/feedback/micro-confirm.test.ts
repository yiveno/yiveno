/**
 * 操作反馈微确认与散花核心参数与分层判定测试。
 */
import { describe, expect, it } from 'vitest'

import {
  MICRO_CONFIRM_CHECK_PATH,
  MICRO_CONFIRM_CONFETTI_BASE_SIZE_PX,
  MICRO_CONFIRM_CONFETTI_COUNT,
  MICRO_CONFIRM_CONFETTI_DRIFT_MIN_PX,
  MICRO_CONFIRM_CONFETTI_DRIFT_SPAN_PX,
  MICRO_CONFIRM_CONFETTI_DURATION_MS,
  MICRO_CONFIRM_CONFETTI_RADIUS_MIN_PX,
  MICRO_CONFIRM_CONFETTI_RADIUS_SPAN_PX,
  MICRO_CONFIRM_CROSS_PATH_1,
  MICRO_CONFIRM_CROSS_PATH_2,
  MICRO_CONFIRM_CROSS_SECOND_DELAY_MS,
  MICRO_CONFIRM_CROSS_STROKE_MS,
  MICRO_CONFIRM_DRAW_MS,
  MICRO_CONFIRM_ERROR_HOLD_MS,
  MICRO_CONFIRM_LABEL_EDGE_PAD_PX,
  MICRO_CONFIRM_LABEL_ENTER_MS,
  MICRO_CONFIRM_LABEL_EXIT_MS,
  MICRO_CONFIRM_LABEL_FLOAT_PX,
  MICRO_CONFIRM_LABEL_GAP_PX,
  MICRO_CONFIRM_MORPH_OUT_MS,
  MICRO_CONFIRM_RESTORE_MS,
  MICRO_CONFIRM_SUCCESS_HOLD_MS,
  resolveMicroConfirmBehavior,
  resolveMicroConfirmLabelPlacement,
  resolveSaveCelebrationKind
} from '@/core/feedback/micro-confirm'

describe('micro-confirm 定版参数契约（对齐 artifacts/micro-confirm/preview.html）', () => {
  it('时序与停留参数逐项锁死不漂移', () => {
    expect(MICRO_CONFIRM_DRAW_MS).toBe(200)
    expect(MICRO_CONFIRM_CROSS_STROKE_MS).toBe(150)
    expect(MICRO_CONFIRM_CROSS_SECOND_DELAY_MS).toBe(50)
    expect(MICRO_CONFIRM_MORPH_OUT_MS).toBe(110)
    expect(MICRO_CONFIRM_RESTORE_MS).toBe(150)
    expect(MICRO_CONFIRM_SUCCESS_HOLD_MS).toBe(1200)
    expect(MICRO_CONFIRM_ERROR_HOLD_MS).toBe(1500)
    expect(MICRO_CONFIRM_LABEL_FLOAT_PX).toBe(6)
    expect(MICRO_CONFIRM_LABEL_GAP_PX).toBe(8)
    expect(MICRO_CONFIRM_LABEL_EDGE_PAD_PX).toBe(2)
    expect(MICRO_CONFIRM_LABEL_ENTER_MS).toBe(150)
    expect(MICRO_CONFIRM_LABEL_EXIT_MS).toBe(150)
  })

  it('散花密度/大小/时长与四周径向散开参数逐项锁死', () => {
    expect(MICRO_CONFIRM_CONFETTI_COUNT).toBe(12)
    expect(MICRO_CONFIRM_CONFETTI_BASE_SIZE_PX).toBe(4)
    expect(MICRO_CONFIRM_CONFETTI_DURATION_MS).toBe(600)
    expect(MICRO_CONFIRM_CONFETTI_RADIUS_MIN_PX).toBe(22)
    expect(MICRO_CONFIRM_CONFETTI_RADIUS_SPAN_PX).toBe(16)
    expect(MICRO_CONFIRM_CONFETTI_DRIFT_MIN_PX).toBe(3)
    expect(MICRO_CONFIRM_CONFETTI_DRIFT_SPAN_PX).toBe(3)
    expect(MICRO_CONFIRM_CHECK_PATH).toBe('M4 12.5 9.25 17.75 20 6.5')
    expect(MICRO_CONFIRM_CROSS_PATH_1).toBe('M6 6 18 18')
    expect(MICRO_CONFIRM_CROSS_PATH_2).toBe('M18 6 6 18')
  })
})

describe('resolveMicroConfirmBehavior', () => {
  it('成功态：非 Reduced Motion 按需散花并停留 1.2s', () => {
    expect(
      resolveMicroConfirmBehavior({ outcome: 'success', confetti: true, reducedMotion: false })
    ).toEqual({
      holdMs: 1200,
      shouldBurstConfetti: true,
      instantSwap: false
    })
  })

  it('Reduced Motion：散花关闭、瞬换图标，停留仍为 1.2s / 1.5s', () => {
    expect(
      resolveMicroConfirmBehavior({ outcome: 'success', confetti: true, reducedMotion: true })
    ).toEqual({
      holdMs: 1200,
      shouldBurstConfetti: false,
      instantSwap: true
    })
    expect(
      resolveMicroConfirmBehavior({ outcome: 'error', confetti: true, reducedMotion: true })
    ).toEqual({
      holdMs: 1500,
      shouldBurstConfetti: false,
      instantSwap: true
    })
  })

  it('失败态：一律不散花，停留 1.5s', () => {
    expect(
      resolveMicroConfirmBehavior({ outcome: 'error', confetti: true, reducedMotion: false })
    ).toEqual({
      holdMs: 1500,
      shouldBurstConfetti: false,
      instantSwap: false
    })
  })
})

describe('resolveMicroConfirmLabelPlacement', () => {
  const labelSize = { width: 64, height: 22 }
  const viewport = { width: 400, height: 600 }

  it('空间足够时贴 icon 正上方；left=左缘使中线对齐控件中点', () => {
    const placement = resolveMicroConfirmLabelPlacement({
      stage: { left: 100, top: 120, right: 118, bottom: 138, width: 18 },
      labelSize,
      viewport,
      align: 'center'
    })
    expect(placement.side).toBe('above')
    expect(placement.top).toBe(120 - MICRO_CONFIRM_LABEL_GAP_PX - 22)
    // mid=109；左缘=109-32
    expect(placement.left).toBe(100 + 9 - 32)
  })

  it('近顶边翻到 icon 下方', () => {
    const placement = resolveMicroConfirmLabelPlacement({
      stage: { left: 100, top: 10, right: 118, bottom: 28, width: 18 },
      labelSize,
      viewport,
      align: 'center'
    })
    expect(placement.side).toBe('below')
    expect(placement.top).toBe(28 + MICRO_CONFIRM_LABEL_GAP_PX)
  })

  it('近左右缘：仅真出视口才钳；end 右缘对齐后再钳', () => {
    // preferred=-22 真出左视口 → 钳到 edgePad(2)
    const nearLeft = resolveMicroConfirmLabelPlacement({
      stage: { left: 2, top: 120, right: 20, bottom: 138, width: 18 },
      labelSize,
      viewport,
      align: 'center'
    })
    expect(nearLeft.left).toBe(MICRO_CONFIRM_LABEL_EDGE_PAD_PX)

    const nearRight = resolveMicroConfirmLabelPlacement({
      stage: { left: 380, top: 120, right: 398, bottom: 138, width: 18 },
      labelSize,
      viewport,
      align: 'end'
    })
    // preferred=398-64=334；maxLeft=400-2-64=334 → 贴边不额外内缩
    expect(nearRight.left).toBe(400 - MICRO_CONFIRM_LABEL_EDGE_PAD_PX - 64)
    expect(nearRight.left + 64).toBe(400 - MICRO_CONFIRM_LABEL_EDGE_PAD_PX)
  })

  it('2-101-3 追加：靠边 8/16/24（左右对称）居中优先，中线偏差≤1；旧 pad=8 会吃居中', () => {
    const btnW = 28
    const edgeLabel = { width: 40, height: 22 }
    const vp = { width: 400, height: 600 }

    // 根因复现：left=8 + 旧 pad=8 → 浮文左缘被顶回 8，与按钮左对齐，中线偏 6
    const regress = resolveMicroConfirmLabelPlacement({
      stage: { left: 8, top: 120, right: 8 + btnW, bottom: 148, width: btnW },
      labelSize: edgeLabel,
      viewport: vp,
      align: 'center',
      edgePadPx: 8
    })
    expect(regress.left).toBe(8)
    expect(Math.abs(regress.left + edgeLabel.width / 2 - (8 + btnW / 2))).toBeGreaterThan(1)

    for (const inset of [8, 16, 24] as const) {
      const leftStage = {
        left: inset,
        top: 120,
        right: inset + btnW,
        bottom: 148,
        width: btnW
      }
      const leftPlace = resolveMicroConfirmLabelPlacement({
        stage: leftStage,
        labelSize: edgeLabel,
        viewport: vp,
        align: 'center'
      })
      const leftMid = leftPlace.left + edgeLabel.width / 2
      const btnMid = inset + btnW / 2
      expect(Math.abs(leftMid - btnMid), `左缘 inset=${inset}`).toBeLessThanOrEqual(1)

      const rightInsetLeft = vp.width - inset - btnW
      const rightStage = {
        left: rightInsetLeft,
        top: 120,
        right: rightInsetLeft + btnW,
        bottom: 148,
        width: btnW
      }
      const rightPlace = resolveMicroConfirmLabelPlacement({
        stage: rightStage,
        labelSize: edgeLabel,
        viewport: vp,
        align: 'center'
      })
      const rightMid = rightPlace.left + edgeLabel.width / 2
      const rightBtnMid = rightInsetLeft + btnW / 2
      expect(Math.abs(rightMid - rightBtnMid), `右缘 inset=${inset}`).toBeLessThanOrEqual(1)
    }
  })
})

describe('resolveSaveCelebrationKind', () => {
  it('0 → 1 识别为首次保存', () => {
    expect(resolveSaveCelebrationKind(0, 1)).toBe('first_save')
  })

  it('跨过里程碑刻度（10 / 50 / 100 / 200 / 500）识别为 milestone', () => {
    expect(resolveSaveCelebrationKind(9, 10)).toBe('milestone')
    expect(resolveSaveCelebrationKind(49, 50)).toBe('milestone')
    expect(resolveSaveCelebrationKind(99, 100)).toBe('milestone')
    expect(resolveSaveCelebrationKind(198, 200)).toBe('milestone')
  })

  it('日常常规保存回落 L1 微确认', () => {
    expect(resolveSaveCelebrationKind(1, 2)).toBe('micro_confirm')
    expect(resolveSaveCelebrationKind(10, 11)).toBe('micro_confirm')
    expect(resolveSaveCelebrationKind(50, 50)).toBe('micro_confirm')
  })
})
