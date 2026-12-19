import { describe, expect, it } from 'vitest'

import {
  buildSelectionToolbarRenderSlots,
  classifySelectionGesture,
  computeSelectionToolbarAnchor,
  joinToolbarAriaLabels,
  matchNoteDraft,
  resolveScrolledSelectionAnchor,
  resolveSelectionAnchorRect,
  SELECTION_DRAG_THRESHOLD_PX,
  SELECTION_TOOLBAR_ANCHOR_GAP_PX,
  selectionLengthBucket,
  shouldEvaluateSelectionOnChange,
  shouldHideToolbarOnEmptySelection,
  shouldShowSelectionToolbar,
  shouldStashNoteDraft
} from '@/content/selection-toolbar/selection-toolbar-logic'

describe('selection-toolbar-logic', () => {
  describe('classifySelectionGesture', () => {
    it('detail=1 无位移 → drag', () => {
      expect(
        classifySelectionGesture({
          detail: 1,
          downX: 10,
          downY: 10,
          upX: 10,
          upY: 10
        })
      ).toBe('drag')
    })

    it('detail=1 大位移 → drag', () => {
      expect(
        classifySelectionGesture({
          detail: 1,
          downX: 0,
          downY: 0,
          upX: 40,
          upY: 0
        })
      ).toBe('drag')
    })

    it('detail=2 无位移 → dblclick-suppressed', () => {
      expect(
        classifySelectionGesture({
          detail: 2,
          downX: 5,
          downY: 5,
          upX: 5,
          upY: 5
        })
      ).toBe('dblclick-suppressed')
    })

    it('detail=2 位移 3.9px → dblclick-suppressed', () => {
      expect(
        classifySelectionGesture({
          detail: 2,
          downX: 0,
          downY: 0,
          upX: 3.9,
          upY: 0
        })
      ).toBe('dblclick-suppressed')
    })

    it('detail=2 位移恰 4px → dblclick-drag', () => {
      expect(SELECTION_DRAG_THRESHOLD_PX).toBe(4)
      expect(
        classifySelectionGesture({
          detail: 2,
          downX: 0,
          downY: 0,
          upX: 4,
          upY: 0
        })
      ).toBe('dblclick-drag')
    })

    it('detail=2 位移 20px → dblclick-drag', () => {
      expect(
        classifySelectionGesture({
          detail: 2,
          downX: 0,
          downY: 0,
          upX: 20,
          upY: 0
        })
      ).toBe('dblclick-drag')
    })

    it('detail=3 无位移 → dblclick-suppressed', () => {
      expect(
        classifySelectionGesture({
          detail: 3,
          downX: 1,
          downY: 1,
          upX: 1,
          upY: 1
        })
      ).toBe('dblclick-suppressed')
    })

    it('detail=3 有位移 → dblclick-drag', () => {
      expect(
        classifySelectionGesture({
          detail: 3,
          downX: 0,
          downY: 0,
          upX: 0,
          upY: 10
        })
      ).toBe('dblclick-drag')
    })

    it('detail=null → drag', () => {
      expect(
        classifySelectionGesture({
          detail: null,
          downX: 0,
          downY: 0,
          upX: 0,
          upY: 0
        })
      ).toBe('drag')
    })

    it('detail=2 但 downX=null → drag（证据不足）', () => {
      expect(
        classifySelectionGesture({
          detail: 2,
          downX: null,
          downY: 0,
          upX: 0,
          upY: 0
        })
      ).toBe('drag')
    })
  })

  describe('selectionLengthBucket', () => {
    it('边界长度分桶', () => {
      expect(selectionLengthBucket('a')).toBe('1-4')
      expect(selectionLengthBucket('abcd')).toBe('1-4')
      expect(selectionLengthBucket('abcde')).toBe('5-12')
      expect(selectionLengthBucket('abcdefghijkl')).toBe('5-12')
      expect(selectionLengthBucket('abcdefghijklm')).toBe('13-40')
      expect(selectionLengthBucket('a'.repeat(40))).toBe('13-40')
      expect(selectionLengthBucket('a'.repeat(41))).toBe('41+')
    })

    it('首尾空白 trim 后分桶；空串归 1-4', () => {
      expect(selectionLengthBucket('  ab  ')).toBe('1-4')
      expect(selectionLengthBucket('   ')).toBe('1-4')
      expect(selectionLengthBucket('')).toBe('1-4')
    })
  })

  it('computeSelectionToolbarAnchor 优先显示在选区上方', () => {
    expect(computeSelectionToolbarAnchor({ top: 80, left: 100, width: 120, height: 20 })).toEqual({
      top: 36,
      left: 160
    })
  })

  it('computeSelectionToolbarAnchor 空间不足时改到选区下方', () => {
    expect(computeSelectionToolbarAnchor({ top: 10, left: 100, width: 120, height: 20 })).toEqual({
      top: 38,
      left: 160
    })
  })

  it('shouldShowSelectionToolbar 受开关与选区影响', () => {
    expect(
      shouldShowSelectionToolbar({
        enabled: true,
        selectedText: 'retention',
        isSavablePage: true
      })
    ).toBe(true)

    expect(
      shouldShowSelectionToolbar({
        enabled: false,
        selectedText: 'retention',
        isSavablePage: true
      })
    ).toBe(false)

    expect(
      shouldShowSelectionToolbar({
        enabled: true,
        selectedText: '   ',
        isSavablePage: true
      })
    ).toBe(false)

    expect(
      shouldShowSelectionToolbar({
        enabled: true,
        selectedText: '不用记标题，只要描述你记得的东西',
        isSavablePage: true
      })
    ).toBe(true)
  })

  it('resolveSelectionAnchorRect 在 bounding rect 为 0 时合并 clientRects', () => {
    const merged = resolveSelectionAnchorRect({
      getBoundingClientRect: () => new DOMRect(10, 20, 0, 0),
      getClientRects: () => [new DOMRect(10, 20, 16, 18), new DOMRect(10, 38, 16, 18)]
    })

    expect(merged).toEqual({
      top: 20,
      left: 10,
      width: 16,
      height: 36
    })
  })

  it('resolveSelectionAnchorRect 在无有效矩形时返回 null', () => {
    expect(
      resolveSelectionAnchorRect({
        getBoundingClientRect: () => new DOMRect(0, 0, 0, 0),
        getClientRects: () => []
      })
    ).toBeNull()
  })

  it('shouldHideToolbarOnEmptySelection 保护 delay 与快照撑起的浮层', () => {
    expect(
      shouldHideToolbarOnEmptySelection({
        showTimerPending: true,
        hasPendingCapture: true,
        toolbarVisible: false
      })
    ).toBe(false)

    expect(
      shouldHideToolbarOnEmptySelection({
        showTimerPending: false,
        hasPendingCapture: true,
        toolbarVisible: true
      })
    ).toBe(false)

    expect(
      shouldHideToolbarOnEmptySelection({
        showTimerPending: false,
        hasPendingCapture: false,
        toolbarVisible: false
      })
    ).toBe(true)

    expect(
      shouldHideToolbarOnEmptySelection({
        showTimerPending: false,
        hasPendingCapture: true,
        toolbarVisible: false
      })
    ).toBe(true)
  })

  it('shouldStashNoteDraft 仅非空 trim 应保留', () => {
    expect(shouldStashNoteDraft('')).toBe(false)
    expect(shouldStashNoteDraft('   ')).toBe(false)
    expect(shouldStashNoteDraft('later')).toBe(true)
  })

  it('matchNoteDraft 仅同一选区命中', () => {
    const draft = { selectedText: 'same span', note: 'draft note' }
    expect(matchNoteDraft(draft, 'same span')).toBe('draft note')
    expect(matchNoteDraft(draft, 'other span')).toBeNull()
    expect(matchNoteDraft(null, 'same span')).toBeNull()
  })

  it('shouldEvaluateSelectionOnChange 键盘选区应评估', () => {
    expect(
      shouldEvaluateSelectionOnChange({
        mouseDown: false,
        msSinceSelectionKeyDown: 200,
        enabled: true,
        selectedText: 'hello',
        isSavablePage: true
      })
    ).toBe(true)
  })

  it('shouldEvaluateSelectionOnChange mouseDown 或无近期选区键时不评估', () => {
    expect(
      shouldEvaluateSelectionOnChange({
        mouseDown: true,
        msSinceSelectionKeyDown: 100,
        enabled: true,
        selectedText: 'hello',
        isSavablePage: true
      })
    ).toBe(false)
    expect(
      shouldEvaluateSelectionOnChange({
        mouseDown: false,
        msSinceSelectionKeyDown: null,
        enabled: true,
        selectedText: 'hello',
        isSavablePage: true
      })
    ).toBe(false)
    expect(
      shouldEvaluateSelectionOnChange({
        mouseDown: false,
        msSinceSelectionKeyDown: 1500,
        enabled: true,
        selectedText: 'hello',
        isSavablePage: true
      })
    ).toBe(false)
  })

  it('computeSelectionToolbarAnchor 鼠标锚：贴近释放点上方（不居中选区）', () => {
    // 选区很宽且中心在 400；释放点在右端 520 → 水平应对齐指针而非选区中心
    const selection = { top: 100, left: 100, width: 600, height: 40 }
    expect(
      computeSelectionToolbarAnchor(selection, {
        estimatedHeight: 36,
        pointer: { x: 520, y: 130 }
      })
    ).toEqual({
      top: 130 - 36 - SELECTION_TOOLBAR_ANCHOR_GAP_PX,
      left: 520
    })
  })

  it('computeSelectionToolbarAnchor 鼠标锚右沿钳制', () => {
    expect(
      computeSelectionToolbarAnchor(
        { top: 80, left: 100, width: 50, height: 20 },
        {
          estimatedHeight: 36,
          viewportWidth: 1000,
          toolbarWidth: 280,
          pointer: { x: 980, y: 120 }
        }
      )
    ).toEqual({ top: 120 - 36 - SELECTION_TOOLBAR_ANCHOR_GAP_PX, left: 852 })
  })

  it('computeSelectionToolbarAnchor 无 pointer 回落选区矩形（键盘选区）', () => {
    // 与「优先显示在选区上方」同输入：无 pointer 时 left = 选区中心
    expect(
      computeSelectionToolbarAnchor(
        { top: 80, left: 100, width: 120, height: 20 },
        { estimatedHeight: 36, viewportWidth: 800, toolbarWidth: 220 }
      )
    ).toEqual({ top: 36, left: 160 })
  })

  it('computeSelectionToolbarAnchor 右沿钳制：中心点按实测宽度左移', () => {
    expect(
      computeSelectionToolbarAnchor(
        { top: 100, left: 900, width: 100, height: 20 },
        { estimatedHeight: 36, viewportWidth: 1000, toolbarWidth: 280 }
      )
    ).toEqual({ top: 56, left: 852 })
  })

  it('computeSelectionToolbarAnchor 窄视口居中', () => {
    expect(
      computeSelectionToolbarAnchor(
        { top: 80, left: 100, width: 120, height: 20 },
        { estimatedHeight: 36, viewportWidth: 300, toolbarWidth: 320 }
      )
    ).toEqual({ top: 36, left: 150 })
  })

  it('computeSelectionToolbarAnchor 底部放不下时改放上方/贴底', () => {
    // above 够 → 放上方
    expect(
      computeSelectionToolbarAnchor(
        { top: 200, left: 100, width: 120, height: 20 },
        {
          estimatedHeight: 120,
          viewportWidth: 800,
          viewportHeight: 400,
          toolbarWidth: 220
        }
      )
    ).toEqual({ top: 72, left: 160 })

    // above/below 都不够 → 贴底
    expect(
      computeSelectionToolbarAnchor(
        { top: 40, left: 100, width: 120, height: 20 },
        {
          estimatedHeight: 120,
          viewportWidth: 800,
          viewportHeight: 150,
          toolbarWidth: 220
        }
      )
    ).toEqual({ top: 22, left: 160 })
  })

  it('resolveScrolledSelectionAnchor 滚动量换算；出视口返回 null', () => {
    expect(
      resolveScrolledSelectionAnchor({
        snapshotRect: { top: 100, left: 50, width: 80, height: 20 },
        snapshotScroll: { x: 0, y: 200 },
        currentScroll: { x: 0, y: 260 },
        viewportWidth: 800,
        viewportHeight: 600
      })
    ).toEqual({ top: 40, left: 50, width: 80, height: 20 })

    expect(
      resolveScrolledSelectionAnchor({
        snapshotRect: { top: 100, left: 50, width: 80, height: 20 },
        snapshotScroll: { x: 0, y: 0 },
        currentScroll: { x: 0, y: 800 },
        viewportWidth: 800,
        viewportHeight: 600
      })
    ).toBeNull()
  })

  it('joinToolbarAriaLabels 中文用句号、英文用点号拼接', () => {
    expect(joinToolbarAriaLabels(['保存', '找', '附注'], 'zh-CN')).toBe('保存。找。附注')
    expect(joinToolbarAriaLabels(['Save', 'Find', 'Note'], 'en')).toBe('Save. Find. Note')
  })

  describe('buildSelectionToolbarRenderSlots（可配置渲染）', () => {
    it('默认三动作：按配置序 save → find → note，分隔线随可见集', () => {
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'save', visible: true },
            { id: 'find', visible: true },
            { id: 'note', visible: true }
          ],
          findVisible: true
        })
      ).toEqual([
        { kind: 'action', id: 'save' },
        { kind: 'divider' },
        { kind: 'action', id: 'find' },
        { kind: 'divider' },
        { kind: 'action', id: 'note' }
      ])
    })

    it('隐藏 note：只剩 save → find，无多余分隔', () => {
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'save', visible: true },
            { id: 'find', visible: true },
            { id: 'note', visible: false }
          ],
          findVisible: true
        })
      ).toEqual([
        { kind: 'action', id: 'save' },
        { kind: 'divider' },
        { kind: 'action', id: 'find' }
      ])
    })

    it('换序 note→save→find：按配置，find 不再固定第二位', () => {
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'note', visible: true },
            { id: 'save', visible: true },
            { id: 'find', visible: true }
          ],
          findVisible: true
        })
      ).toEqual([
        { kind: 'action', id: 'note' },
        { kind: 'divider' },
        { kind: 'action', id: 'save' },
        { kind: 'divider' },
        { kind: 'action', id: 'find' }
      ])
    })

    it('只剩 find；GS 藏 find 时空槽', () => {
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'save', visible: false },
            { id: 'find', visible: true },
            { id: 'note', visible: false }
          ],
          findVisible: true
        })
      ).toEqual([{ kind: 'action', id: 'find' }])
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'save', visible: false },
            { id: 'find', visible: true },
            { id: 'note', visible: false }
          ],
          findVisible: false
        })
      ).toEqual([])
    })

    it('全取消 → 空槽', () => {
      expect(
        buildSelectionToolbarRenderSlots({
          actions: [
            { id: 'save', visible: false },
            { id: 'find', visible: false },
            { id: 'note', visible: false }
          ],
          findVisible: true
        })
      ).toEqual([])
    })
  })
})
