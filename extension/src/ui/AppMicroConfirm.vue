<script setup lang="ts">
/**
 * 共享微确认（L1）与散花微确认（L2）图标原语。
 *
 * - mode="icon"：包裹按钮默认图标，成功原地 200ms 描边变对勾 1.2s，失败变红叉 1.5s；
 * - mode="slot"：固定尺寸静默占位槽（如设置开关旁），平时隐形零 CLS，触发时原地描边确认；
 * - 支持受控（state + runKey）或具名通道（channel，自动绑定散花原点与状态）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  MICRO_CONFIRM_CHECK_PATH,
  MICRO_CONFIRM_CROSS_PATH_1,
  MICRO_CONFIRM_CROSS_PATH_2,
  type MicroConfirmState
} from '@/core/feedback/micro-confirm'
import { getMicroConfirmChannel } from '@/ui/use-micro-confirm'
import '@/ui/micro-confirm.css'

defineOptions({ name: 'AppMicroConfirm' })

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
    /** 浮现文案水平对齐：center=居中；end=贴控件右缘防边缘溢出 */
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
    <span
      v-if="resolvedLabel"
      :key="`label-${resolvedRunKey}`"
      class="mc-float-label"
      :class="{ 'mc-float-label--end': labelAlign === 'end' }"
      :data-mc-label-state="resolvedState"
      aria-hidden="true"
    >
      {{ resolvedLabel }}
    </span>
  </span>
</template>
