<script setup lang="ts">
/**
 * 共享微确认（L1）与散花微确认（L2）图标原语。
 *
 * - mode="icon"：包裹按钮默认图标，成功原地 200ms 描边变对勾 1.2s，失败变红叉 1.5s；
 * - mode="slot"：固定尺寸静默占位槽（如设置开关旁），平时隐形零 CLS，触发时原地描边确认；
 * - 支持受控（state + runKey）或具名通道（channel，自动绑定散花原点与状态）。
 * - 浮现文案 Teleport→body + position:fixed，避开祖先 overflow 裁切；近顶翻下、左右钳制。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  MICRO_CONFIRM_CHECK_PATH,
  MICRO_CONFIRM_CROSS_PATH_1,
  MICRO_CONFIRM_CROSS_PATH_2,
  MICRO_CONFIRM_LABEL_EDGE_PAD_PX,
  MICRO_CONFIRM_LABEL_GAP_PX,
  resolveMicroConfirmLabelPlacement,
  type MicroConfirmState
} from '@/core/feedback/micro-confirm'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import { getMicroConfirmChannel } from '@/ui/use-micro-confirm'
import '@/ui/micro-confirm.css'

defineOptions({ name: 'AppMicroConfirm', inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    /** 受控状态；若传入 channel 则自动从通道读取 */
    state?: MicroConfirmState
    /** 连点重播描边序号；channel 模式自动同步 */
    runKey?: number
    /** 具名通道：绑定后可从 composable 调用 triggerMicroConfirm(channel, ...) */
    channel?: string
    /** 受控浮现状态文案（调用方经 i18n t() 传入；组件内不设默认业务文案） */
    label?: string
    /** 受控浮文左侧 icon（与 channel.labelIcon 二选一；组件不写死语义） */
    labelIcon?: AppIconName | null
    /** 浮现文案水平对齐：center=正上方居中；end=贴控件右缘再钳制 */
    labelAlign?: 'center' | 'end'
    /** icon=包裹默认图标原地 morph；slot=固定宽高静默预留槽 */
    mode?: 'icon' | 'slot'
    /** 图标尺寸（默认 18px，与 AppIconButton 内常用尺寸一致） */
    size?: string | number
    /** 双态控件稳态标识（如收藏/置顶激活态） */
    toggled?: boolean
  }>(),
  {
    state: 'idle',
    runKey: 0,
    labelIcon: null,
    labelAlign: 'center',
    mode: 'icon',
    size: '18px',
    toggled: false
  }
)

const stageRef = ref<HTMLElement | null>(null)
const labelRef = ref<HTMLElement | null>(null)
const labelSide = ref<'above' | 'below'>('above')
const labelStyle = ref<Record<string, string>>({})

const channelHandle = computed(() => (props.channel ? getMicroConfirmChannel(props.channel) : null))

const resolvedState = computed<MicroConfirmState>(() =>
  channelHandle.value ? channelHandle.value.state.value : props.state
)

const resolvedRunKey = computed<number>(() =>
  channelHandle.value ? channelHandle.value.runKey.value : props.runKey
)

const resolvedLabel = computed<string>(() => {
  const raw = channelHandle.value ? channelHandle.value.label.value : (props.label ?? '')
  return raw.trim()
})

const resolvedLabelIcon = computed<AppIconName | null>(() => {
  if (channelHandle.value) {
    return channelHandle.value.labelIcon.value
  }
  return props.labelIcon ?? null
})

const resolvedSize = computed(() =>
  typeof props.size === 'number' ? `${props.size}px` : props.size
)

const stageStyle = computed(() => ({
  '--mc-icon-size': resolvedSize.value
}))

function syncAnchor(el: HTMLElement | null): void {
  if (channelHandle.value) {
    channelHandle.value.bindAnchor(el)
  }
}

function readViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 0, height: 0 }
  }
  return {
    width: window.innerWidth || document.documentElement.clientWidth || 0,
    height: window.innerHeight || document.documentElement.clientHeight || 0
  }
}

/** 优先锚到可见热区（按钮），避免只量 14px icon stage 时与 26/40 热区视觉中心不一致的错觉。 */
function resolvePlacementHost(stage: HTMLElement): HTMLElement {
  const host = stage.closest(
    'button, [role="button"], .app-icon-button, .excerpt-card-act-btn, .recall-card-act-btn'
  )
  return host instanceof HTMLElement ? host : stage
}

function updateLabelPlacement(): void {
  const stage = stageRef.value
  const label = labelRef.value
  if (!stage || !label || !resolvedLabel.value) {
    return
  }
  const hostRect = resolvePlacementHost(stage).getBoundingClientRect()
  // offset* 不受 transform 影响；避免动画期 getBoundingClientRect 量宽不稳
  const width = label.offsetWidth || label.getBoundingClientRect().width
  const height = label.offsetHeight || label.getBoundingClientRect().height
  if (width <= 0 || height <= 0) {
    return
  }
  const placement = resolveMicroConfirmLabelPlacement({
    stage: {
      left: hostRect.left,
      top: hostRect.top,
      right: hostRect.right,
      bottom: hostRect.bottom,
      width: hostRect.width
    },
    labelSize: { width, height },
    viewport: readViewportSize(),
    align: props.labelAlign,
    gapPx: MICRO_CONFIRM_LABEL_GAP_PX,
    edgePadPx: MICRO_CONFIRM_LABEL_EDGE_PAD_PX
  })
  labelSide.value = placement.side
  labelStyle.value = {
    left: `${Math.round(placement.left)}px`,
    top: `${Math.round(placement.top)}px`
  }
}

let placementRaf = 0
let viewportListenersBound = false

function scheduleLabelPlacement(pass = 0): void {
  if (typeof requestAnimationFrame !== 'function') {
    void nextTick(() => updateLabelPlacement())
    return
  }
  if (placementRaf) {
    cancelAnimationFrame(placementRaf)
  }
  placementRaf = requestAnimationFrame(() => {
    placementRaf = 0
    updateLabelPlacement()
    // 第二帧再量：浮文含 icon 时首帧宽度常偏小，会导致视觉偏右
    if (pass < 1) {
      scheduleLabelPlacement(1)
    }
  })
}

function onViewportChange(): void {
  if (!resolvedLabel.value) {
    return
  }
  scheduleLabelPlacement()
}

function bindViewportListeners(): void {
  if (viewportListenersBound || typeof window === 'undefined') {
    return
  }
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
  viewportListenersBound = true
}

function unbindViewportListeners(): void {
  if (!viewportListenersBound || typeof window === 'undefined') {
    return
  }
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
  viewportListenersBound = false
}

onMounted(() => {
  syncAnchor(stageRef.value)
})

watch(channelHandle, (next, prev) => {
  prev?.bindAnchor(null)
  next?.bindAnchor(stageRef.value)
})

watch(
  [resolvedLabel, resolvedLabelIcon, resolvedRunKey, () => props.labelAlign],
  async (vals, _old, onCleanup) => {
    const labelText = vals[0]
    if (!labelText) {
      unbindViewportListeners()
      labelStyle.value = {}
      labelSide.value = 'above'
      return
    }
    bindViewportListeners()
    await nextTick()
    scheduleLabelPlacement()
    onCleanup(() => {
      if (placementRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(placementRaf)
        placementRaf = 0
      }
    })
  }
)

onBeforeUnmount(() => {
  channelHandle.value?.bindAnchor(null)
  unbindViewportListeners()
  if (placementRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(placementRaf)
    placementRaf = 0
  }
})

defineExpose({
  stageEl: stageRef,
  updateLabelPlacement
})
</script>

<template>
  <span
    ref="stageRef"
    v-bind="$attrs"
    class="mc-stage"
    :class="{ 'mc-stage--slot': mode === 'slot' }"
    :style="stageStyle"
    :data-mc-state="resolvedState"
    :data-mc-toggled="toggled ? 'true' : undefined"
    aria-hidden="true"
  >
    <span class="mc-layer mc-layer--base">
      <slot />
    </span>
    <span class="mc-layer mc-layer--check">
      <svg
        :key="`check-${resolvedRunKey}`"
        class="mc-svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        focusable="false"
      >
        <path class="mc-draw-path" :d="MICRO_CONFIRM_CHECK_PATH" pathLength="1" />
      </svg>
    </span>
    <span class="mc-layer mc-layer--cross">
      <svg
        :key="`cross-${resolvedRunKey}`"
        class="mc-svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        focusable="false"
      >
        <path class="mc-draw-path mc-draw-path--1" :d="MICRO_CONFIRM_CROSS_PATH_1" pathLength="1" />
        <path class="mc-draw-path mc-draw-path--2" :d="MICRO_CONFIRM_CROSS_PATH_2" pathLength="1" />
      </svg>
    </span>
  </span>
  <!-- Teleport→body：浮层脱离祖先 overflow / transform 裁切（与散花 portal 同策略） -->
  <Teleport to="body">
    <span
      v-if="resolvedLabel"
      :key="`label-${resolvedRunKey}-${resolvedLabelIcon ?? 'text'}`"
      ref="labelRef"
      class="mc-float-label"
      :class="{ 'mc-float-label--below': labelSide === 'below' }"
      :style="labelStyle"
      :data-mc-label-state="resolvedState"
      data-testid="mc-float-label"
      aria-hidden="true"
    >
      <AppIcon
        v-if="resolvedLabelIcon"
        class="mc-float-label__icon"
        :name="resolvedLabelIcon"
        size="12px"
      />
      <span class="mc-float-label__text">{{ resolvedLabel }}</span>
    </span>
  </Teleport>
</template>
