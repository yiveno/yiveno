<script setup lang="ts">
/**
 * 共享微确认（L1）与散花微确认（L2）图标原语。
 *
 * - mode="icon"：包裹按钮默认图标，成功原地 200ms 描边变对勾 1.2s，失败变红叉 1.5s；
 * - mode="slot"：固定尺寸静默占位槽（如设置开关旁），平时隐形零 CLS，触发时原地描边确认；
 * - 支持受控（state + runKey）或具名通道（channel，自动绑定散花原点与状态）；
 * - 浮现文案纯 CSS Anchor Positioning 居中（外层 translateX(-50%) 锚按钮中线，内层管浮入动画），零 JS 量测定位。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  MICRO_CONFIRM_CHECK_PATH,
  MICRO_CONFIRM_CROSS_PATH_1,
  MICRO_CONFIRM_CROSS_PATH_2,
  type MicroConfirmLabelAlign,
  type MicroConfirmState,
  type MicroFeedbackPlacement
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
    /** 浮现文案 12 方向定位（默认 top 正上方居中，近边由纯 CSS position-try-fallbacks 自动翻转） */
    placement?: MicroFeedbackPlacement
    /** 兼容旧参：水平对齐（center=top，end=topRight；显式传 placement 时以 placement 为准） */
    labelAlign?: MicroConfirmLabelAlign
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

const resolvedPlacement = computed<MicroFeedbackPlacement>(() => {
  if (props.placement) {
    return props.placement
  }
  return props.labelAlign === 'end' ? 'topRight' : 'top'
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

onMounted(() => {
  syncAnchor(stageRef.value)
})

watch(channelHandle, (next, prev) => {
  prev?.bindAnchor(null)
  next?.bindAnchor(stageRef.value)
})

onBeforeUnmount(() => {
  channelHandle.value?.bindAnchor(null)
})

defineExpose({
  stageEl: stageRef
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
    <!-- 外层纯 CSS Anchor + translateX(-50%) 锚定按钮中线；内层独占浮入动画，零 JS 定位 -->
    <span
      v-if="resolvedLabel"
      :key="`label-${resolvedRunKey}-${resolvedLabelIcon ?? 'text'}`"
      class="mc-float-label"
      :class="{ 'mc-float-label--end': resolvedPlacement === 'topRight' }"
      :data-placement="resolvedPlacement"
      :data-mc-label-state="resolvedState"
      data-testid="mc-float-label"
      aria-hidden="true"
    >
      <span class="mc-float-label__inner">
        <AppIcon
          v-if="resolvedLabelIcon"
          class="mc-float-label__icon"
          :name="resolvedLabelIcon"
          size="12px"
        />
        <span class="mc-float-label__text">{{ resolvedLabel }}</span>
      </span>
    </span>
  </span>
</template>
