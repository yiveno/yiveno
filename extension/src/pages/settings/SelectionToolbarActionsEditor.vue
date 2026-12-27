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
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'
import { SELECTION_TOOLBAR_ACTION_ICONS } from '@/ui/selection-toolbar-chrome'
import '@/ui/selection-toolbar-chrome.css'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'SelectionToolbarActionsEditor' })

const props = defineProps<{
  /** 当前动作有序表 */
  actions: readonly SelectionToolbarActionConfig[]
  /** 禁用交互（加载 / 写盘中） */
  disabled?: boolean
}>()

const emit = defineEmits<{
  toggle: [id: SelectionToolbarActionId]
  reorder: [orderedIds: SelectionToolbarActionId[]]
}>()

const DRAG_THRESHOLD_PX = 4
/** 对齐 --motion-duration-short / fast */
const FLIP_MS = 150
const SETTLE_MS = 100
/** 与共享 `.divider` 宽度一致（toolbar 内无 flex gap）。 */
const DIVIDER_GAP_PX = 1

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
  const gap = DIVIDER_GAP_PX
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
      // 抬升用与菜单同源阴影 token，不另写近似色
      el.style.boxShadow = state.dragging ? 'var(--shadow-ink-sm)' : ''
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
    el.style.transition =
      reduce || !state.dragging ? 'none' : `transform ${FLIP_MS}ms var(--motion-easing-standard)`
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
  const gap = DIVIDER_GAP_PX
  const fromIdx = state.originOrder.indexOf(state.id)
  const toIdx = finalOrder.indexOf(state.id)
  const settleDx =
    fromIdx >= 0 && toIdx >= 0
      ? slotLeft(finalOrder, toIdx, state.widths, gap) -
        slotLeft(state.originOrder, fromIdx, state.widths, gap)
      : 0

  if (el) {
    el.style.transition = reduce ? 'none' : `transform ${SETTLE_MS}ms var(--motion-easing-standard)`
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
    neighbor.style.transition = reduce
      ? 'none'
      : `transform ${SETTLE_MS}ms var(--motion-easing-standard)`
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
    <!-- 与注入菜单同源 .toolbar / .action-button / .divider（见 selection-toolbar-chrome.css） -->
    <div class="toolbar selection-toolbar-actions-editor__toolbar" role="group">
      <!-- display:contents：子节点仍参与 .toolbar 的 inline-flex，避开 template v-for key 规则互斥 -->
      <span
        v-for="(action, index) in displayActions"
        :key="action.id"
        class="selection-toolbar-actions-editor__slot"
      >
        <span v-if="index > 0" class="divider" aria-hidden="true" />
        <button
          :ref="el => setChipRef(action.id, el)"
          type="button"
          class="action-button action-button--labeled"
          :class="{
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
          <AppIcon
            class="action-icon"
            :name="SELECTION_TOOLBAR_ACTION_ICONS[action.id]"
            size="18px"
          />
          <span class="action-label">{{ labelFor(action.id) }}</span>
        </button>
      </span>
    </div>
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

.selection-toolbar-actions-editor__slot {
  display: contents;
}

.selection-toolbar-actions-editor__toolbar {
  max-width: 100%;
  touch-action: none;
  user-select: none;
}

.selection-toolbar-actions-editor__toolbar .action-button {
  position: relative;
  cursor: grab;
  touch-action: none;
}

/* will-change 仅拖拽期按需；禁常驻占合成层 */
.selection-toolbar-actions-editor__toolbar .action-button.is-dragging {
  cursor: grabbing;
  will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
  .selection-toolbar-actions-editor__toolbar .action-button {
    transition: none;
  }
}
</style>
