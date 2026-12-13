<script setup lang="ts">
/**
 * 划选菜单三标签：点击切换可见；Pointer Events 拖拽排序（禁 HTML5 draggable）。
 * 阈值 4px 进拖拽；中心越过邻居中心换位；FLIP 160ms / 落位 120ms；减动效直落。
 * 拖拽中不改 DOM 序、不写存储；松开后 emit reorder。
 */
import { computed, onUnmounted, ref, watch } from 'vue'

import type {
  SelectionToolbarActionConfig,
  SelectionToolbarActionId
} from '@/core/settings/selection-toolbar-actions'
import { prefersReducedMotion } from '@/infrastructure/ui/prefers-reduced-motion'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'SelectionToolbarActionsEditor' })

const props = defineProps<{
  /** 当前动作有序表 */
  actions: readonly SelectionToolbarActionConfig[]
  /** 禁用交互（加载 / 写盘中） */
  disabled?: boolean
  /** 全关时显示「已关闭」提示 */
  allHidden?: boolean
}>()

const emit = defineEmits<{
  toggle: [id: SelectionToolbarActionId]
  reorder: [orderedIds: SelectionToolbarActionId[]]
}>()

const DRAG_THRESHOLD_PX = 4
const FLIP_MS = 160
const SETTLE_MS = 120

/** 展示序：跟 props（拖拽中 DOM 不换序，仅 transform） */
const displayActions = computed(() => props.actions.map(action => ({ ...action })))

type DragState = {
  id: SelectionToolbarActionId
  pointerId: number
  startX: number
  originOrder: SelectionToolbarActionId[]
  /** 按下时各标签布局中心（viewport） */
  originCenters: Map<SelectionToolbarActionId, number>
  /** 按下时各标签宽度 */
  widths: Map<SelectionToolbarActionId, number>
  dragging: boolean
  translateX: number
  /** 当前暂定序（仅用于邻居让位与落位） */
  tentativeOrder: SelectionToolbarActionId[]
  rafPending: boolean
  lastClientX: number
}

const drag = ref<DragState | null>(null)
const chipEls = new Map<SelectionToolbarActionId, HTMLElement>()

function labelFor(id: SelectionToolbarActionId): string {
  if (id === 'save') {
    return t('settings_selection_toolbar_action_save')
  }
  if (id === 'find') {
    return t('settings_selection_toolbar_action_find')
  }
  return t('settings_selection_toolbar_action_note')
}

function setChipRef(id: SelectionToolbarActionId, el: unknown) {
  if (el instanceof HTMLElement) {
    chipEls.set(id, el)
  } else {
    chipEls.delete(id)
  }
}

function measureLayout() {
  const centers = new Map<SelectionToolbarActionId, number>()
  const widths = new Map<SelectionToolbarActionId, number>()
  for (const action of props.actions) {
    const el = chipEls.get(action.id)
    if (!el) {
      continue
    }
    const rect = el.getBoundingClientRect()
    centers.set(action.id, rect.left + rect.width / 2)
    widths.set(action.id, rect.width)
  }
  return { centers, widths }
}

function clearTransforms() {
  for (const el of chipEls.values()) {
    el.style.transition = ''
    el.style.transform = ''
    el.style.zIndex = ''
    el.style.boxShadow = ''
  }
}

function slotLeft(
  order: readonly SelectionToolbarActionId[],
  index: number,
  widths: Map<SelectionToolbarActionId, number>,
  gap: number
): number {
  let x = 0
  for (let i = 0; i < index; i += 1) {
    x += (widths.get(order[i]!) ?? 0) + gap
  }
  return x
}

function orderByDragCenter(
  originOrder: readonly SelectionToolbarActionId[],
  dragId: SelectionToolbarActionId,
  dragCenterX: number,
  originCenters: Map<SelectionToolbarActionId, number>
): SelectionToolbarActionId[] {
  const others = originOrder.filter(id => id !== dragId)
  let insertAt = others.length
  for (let i = 0; i < others.length; i += 1) {
    const center = originCenters.get(others[i]!)
    if (center === undefined) {
      continue
    }
    if (dragCenterX < center) {
      insertAt = i
      break
    }
  }
  const next = [...others]
  next.splice(insertAt, 0, dragId)
  return next
}

function applyVisuals(state: DragState) {
  const reduce = prefersReducedMotion()
  const gap = 8
  const from = state.originOrder
  const to = state.tentativeOrder

  for (const id of from) {
    const el = chipEls.get(id)
    if (!el) {
      continue
    }
    if (id === state.id) {
      const lift = state.dragging ? ' scale(1.02)' : ''
      el.style.transition = 'none'
      el.style.zIndex = '5'
      el.style.transform = `translateX(${state.translateX}px)${lift}`
      el.style.boxShadow = state.dragging
        ? '0 4px 12px color-mix(in srgb, var(--text) 16%, transparent)'
        : ''
      continue
    }
    const fromIdx = from.indexOf(id)
    const toIdx = to.indexOf(id)
    const dx =
      fromIdx >= 0 && toIdx >= 0
        ? slotLeft(to, toIdx, state.widths, gap) - slotLeft(from, fromIdx, state.widths, gap)
        : 0
    el.style.zIndex = ''
    el.style.boxShadow = ''
    el.style.transition = reduce || !state.dragging ? 'none' : `transform ${FLIP_MS}ms ease`
    el.style.transform = dx === 0 ? '' : `translateX(${dx}px)`
  }
}

function onPointerDown(event: PointerEvent, id: SelectionToolbarActionId) {
  if (props.disabled || event.button !== 0) {
    return
  }
  const el = chipEls.get(id)
  if (!el) {
    return
  }
  clearTransforms()
  const { centers, widths } = measureLayout()
  const originOrder = props.actions.map(action => action.id)
  drag.value = {
    id,
    pointerId: event.pointerId,
    startX: event.clientX,
    originOrder,
    originCenters: centers,
    widths,
    dragging: false,
    translateX: 0,
    tentativeOrder: [...originOrder],
    rafPending: false,
    lastClientX: event.clientX
  }
  el.setPointerCapture(event.pointerId)
  window.addEventListener('keydown', onKeyDownDuringDrag)
}

function onPointerMove(event: PointerEvent) {
  const state = drag.value
  if (!state || event.pointerId !== state.pointerId) {
    return
  }
  state.lastClientX = event.clientX
  if (state.rafPending) {
    return
  }
  state.rafPending = true
  requestAnimationFrame(() => {
    state.rafPending = false
    if (!drag.value || drag.value !== state) {
      return
    }
    const dx = state.lastClientX - state.startX
    if (!state.dragging && Math.abs(dx) < DRAG_THRESHOLD_PX) {
      return
    }
    state.dragging = true
    state.translateX = dx
    const originCenter = state.originCenters.get(state.id) ?? state.lastClientX
    const dragCenterX = originCenter + state.translateX
    state.tentativeOrder = orderByDragCenter(
      state.originOrder,
      state.id,
      dragCenterX,
      state.originCenters
    )
    applyVisuals(state)
  })
}

function finishDrag(commit: boolean) {
  const state = drag.value
  if (!state) {
    return
  }
  window.removeEventListener('keydown', onKeyDownDuringDrag)
  const el = chipEls.get(state.id)
  if (el?.hasPointerCapture(state.pointerId)) {
    try {
      el.releasePointerCapture(state.pointerId)
    } catch {
      // 已释放忽略
    }
  }

  if (!state.dragging) {
    drag.value = null
    clearTransforms()
    if (!props.disabled) {
      emit('toggle', state.id)
    }
    return
  }

  if (!commit) {
    drag.value = null
    clearTransforms()
    return
  }

  const finalOrder = state.tentativeOrder
  const reduce = prefersReducedMotion()
  const gap = 8
  const fromIdx = state.originOrder.indexOf(state.id)
  const toIdx = finalOrder.indexOf(state.id)
  const settleDx =
    fromIdx >= 0 && toIdx >= 0
      ? slotLeft(finalOrder, toIdx, state.widths, gap) -
        slotLeft(state.originOrder, fromIdx, state.widths, gap)
      : 0

  if (el) {
    el.style.transition = reduce ? 'none' : `transform ${SETTLE_MS}ms ease`
    el.style.transform = `translateX(${settleDx}px)`
    el.style.boxShadow = ''
  }
  // 邻居已在 tentative 位；落位时保持其位移至 DOM 换序
  for (const id of state.originOrder) {
    if (id === state.id) {
      continue
    }
    const neighbor = chipEls.get(id)
    if (!neighbor) {
      continue
    }
    const nFrom = state.originOrder.indexOf(id)
    const nTo = finalOrder.indexOf(id)
    const ndx =
      nFrom >= 0 && nTo >= 0
        ? slotLeft(finalOrder, nTo, state.widths, gap) -
          slotLeft(state.originOrder, nFrom, state.widths, gap)
        : 0
    neighbor.style.transition = reduce ? 'none' : `transform ${SETTLE_MS}ms ease`
    neighbor.style.transform = ndx === 0 ? '' : `translateX(${ndx}px)`
  }

  const settle = reduce ? 0 : SETTLE_MS
  window.setTimeout(() => {
    drag.value = null
    clearTransforms()
    const changed = finalOrder.some((id, index) => id !== state.originOrder[index])
    if (changed && !props.disabled) {
      emit('reorder', [...finalOrder])
    }
  }, settle)
}

function onPointerUp(event: PointerEvent) {
  const state = drag.value
  if (!state || event.pointerId !== state.pointerId) {
    return
  }
  finishDrag(true)
}

function onPointerCancel(event: PointerEvent) {
  const state = drag.value
  if (!state || event.pointerId !== state.pointerId) {
    return
  }
  finishDrag(false)
}

function onKeyDownDuringDrag(event: KeyboardEvent) {
  if (event.key === 'Escape' && drag.value) {
    event.preventDefault()
    finishDrag(false)
  }
}

watch(
  () => props.actions,
  () => {
    if (!drag.value) {
      clearTransforms()
    }
  }
)

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDownDuringDrag)
  drag.value = null
})
</script>

<template>
  <div
    class="selection-toolbar-actions-editor"
    :class="{ 'selection-toolbar-actions-editor--disabled': disabled }"
    :aria-label="t('settings_selection_toolbar_actions_aria')"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <div class="selection-toolbar-actions-editor__chips" role="group">
      <button
        v-for="action in displayActions"
        :key="action.id"
        :ref="el => setChipRef(action.id, el)"
        type="button"
        class="selection-toolbar-actions-editor__chip"
        :class="{
          'is-on': action.visible,
          'is-off': !action.visible,
          'is-dragging': drag?.id === action.id && drag.dragging
        }"
        :disabled="disabled"
        :aria-pressed="action.visible"
        :aria-label="labelFor(action.id)"
        @pointerdown="onPointerDown($event, action.id)"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
      >
        {{ labelFor(action.id) }}
      </button>
    </div>
    <p v-if="allHidden" class="selection-toolbar-actions-editor__closed">
      {{ t('settings_selection_toolbar_closed') }}
    </p>
  </div>
</template>

<style scoped>
.selection-toolbar-actions-editor {
  display: grid;
  gap: var(--space-2xs);
  width: 100%;
  min-width: 0;
}

.selection-toolbar-actions-editor--disabled {
  filter: var(--disabled-filter);
  pointer-events: none;
}

.selection-toolbar-actions-editor__chips {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-xs);
  min-width: 0;
  touch-action: none;
  user-select: none;
}

.selection-toolbar-actions-editor__chip {
  position: relative;
  flex: 0 1 auto;
  margin: 0;
  padding: var(--space-2xs) var(--space-sm);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-body);
  line-height: 1.3;
  white-space: nowrap;
  color: var(--on-surface-muted);
  background: transparent;
  cursor: grab;
  touch-action: none;
  will-change: transform;
}

.selection-toolbar-actions-editor__chip.is-on {
  border-color: var(--accent);
  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
}

.selection-toolbar-actions-editor__chip.is-off {
  border-color: transparent;
  color: var(--on-surface-muted);
}

.selection-toolbar-actions-editor__chip.is-dragging {
  cursor: grabbing;
}

.selection-toolbar-actions-editor__chip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.selection-toolbar-actions-editor__closed {
  margin: 0;
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

@media (prefers-reduced-motion: reduce) {
  .selection-toolbar-actions-editor__chip {
    transition: none;
  }
}
</style>
