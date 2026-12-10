<script setup lang="ts">
/**
 * 自研线性进度条。
 * G-3：确定态必须传 value（0–1）；不确定态须显式 indeterminate + indeterminateReason。
 */
import { computed } from 'vue'

defineOptions({ name: 'AppLinearProgress' })

const props = withDefaults(
  defineProps<{
    /**
     * 0–1 确定进度；与 indeterminate 互斥。
     * exactOptionalPropertyTypes 需写 `| undefined`。
     */
    value?: number | undefined
    /**
     * 显式不确定态（须同时给 indeterminateReason）。
     * 禁止省略 value 冒充不确定等待。
     */
    indeterminate?: boolean | undefined
    /**
     * 不确定态的工程理由（短标识，如 `bookmark-import-total-unknown`）。
     * 仅 indeterminate=true 时必填。
     */
    indeterminateReason?: string | undefined
    ariaLabel?: string | undefined
    /** 可选可读用量文案；绑定 aria-valuetext。 */
    ariaValueText?: string | undefined
    /**
     * 填充条 / 轨道底色语气；缺省 accent（现状不变）。
     * warning → `--yiveno-semantic-warning`；danger → `--danger`。
     * `spectrum=battery` 时由剩余比例连续色覆盖填充色。
     */
    tone?: 'accent' | 'warning' | 'danger' | undefined
    /**
     * 色谱：`battery` = 剩余量电池语义（满=accent 绿 → 空=danger 红连续混色）。
     */
    spectrum?: 'discrete' | 'battery' | undefined
  }>(),
  {
    tone: 'accent',
    indeterminate: false,
    spectrum: 'discrete'
  }
)

/** 电池色谱：value=1 → accent；value=0 → danger；中间 color-mix。 */
const batteryToneStyle = computed(() => {
  if (props.spectrum !== 'battery' || props.indeterminate === true) {
    return undefined
  }
  const ratio =
    typeof props.value === 'number' && Number.isFinite(props.value)
      ? Math.min(1, Math.max(0, props.value))
      : 0
  const dangerPct = Math.round((1 - ratio) * 100)
  return {
    '--app-linear-progress-tone': `color-mix(in srgb, var(--danger) ${dangerPct}%, var(--accent))`
  }
})

if (import.meta.env.DEV) {
  const isIndeterminate = props.indeterminate === true
  const hasValue = typeof props.value === 'number' && Number.isFinite(props.value)
  if (isIndeterminate === hasValue) {
    console.warn(
      '[AppLinearProgress] 须二选一：传 value（确定态）或 indeterminate+indeterminateReason（不确定态）',
      {
        value: props.value,
        indeterminate: props.indeterminate,
        indeterminateReason: props.indeterminateReason
      }
    )
  }
  if (isIndeterminate && !props.indeterminateReason?.trim()) {
    console.warn('[AppLinearProgress] indeterminate 须提供非空 indeterminateReason')
  }
}

const isIndeterminateBar = props.indeterminate === true
</script>

<template>
  <div
    class="app-linear-progress"
    :class="{
      'app-linear-progress--warning': spectrum !== 'battery' && tone === 'warning',
      'app-linear-progress--danger': spectrum !== 'battery' && tone === 'danger'
    }"
    :style="batteryToneStyle"
    role="progressbar"
    :aria-label="ariaLabel"
    :aria-valuemin="0"
    :aria-valuemax="100"
    :aria-valuenow="isIndeterminateBar ? undefined : Math.round((value ?? 0) * 100)"
    :aria-valuetext="ariaValueText"
    :data-indeterminate-reason="isIndeterminateBar ? indeterminateReason : undefined"
    :data-spectrum="spectrum === 'battery' ? 'battery' : undefined"
  >
    <div
      class="app-linear-progress__bar"
      :class="{ 'app-linear-progress__bar--indeterminate': isIndeterminateBar }"
      :style="
        isIndeterminateBar
          ? undefined
          : { width: `${Math.min(100, Math.max(0, (value ?? 0) * 100))}%` }
      "
    />
  </div>
</template>

<style scoped>
.app-linear-progress {
  --app-linear-progress-tone: var(--accent);

  width: 100%;
  height: 4px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--app-linear-progress-tone) 18%, var(--surface));
  overflow: hidden;
}

.app-linear-progress--warning {
  --app-linear-progress-tone: var(--yiveno-semantic-warning);
}

.app-linear-progress--danger {
  --app-linear-progress-tone: var(--danger);
}

.app-linear-progress__bar {
  height: 100%;
  border-radius: inherit;
  background: var(--app-linear-progress-tone);
  transition: width var(--motion-duration-short) var(--motion-easing-standard);
}

.app-linear-progress__bar--indeterminate {
  width: 40%;
  animation: app-linear-indeterminate 1.2s var(--motion-easing-standard) infinite;
}

@keyframes app-linear-indeterminate {
  0% {
    width: 30%;
    margin-left: 0;
  }

  50% {
    width: 40%;
    margin-left: 40%;
  }

  100% {
    width: 20%;
    margin-left: 100%;
  }
}

/** 减少动效：停不定动画，改为静态半宽条 */
@media (prefers-reduced-motion: reduce) {
  .app-linear-progress__bar--indeterminate {
    width: 50%;
    margin-left: 0;
    animation: none;
  }
}
</style>
