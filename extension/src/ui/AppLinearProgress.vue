<script setup lang="ts">
/**
 * 自研线性进度条。
 * G-3：确定态必须传 value（0–1）；不确定态须显式 indeterminate + indeterminateReason。
 * 条高走 --progress-height；确定态检查点滑动 + 可选流光（进行中）。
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
    /**
     * 确定态进行中斜纹流光（sheen）。失败停位 / 静态用量条传 false；value≥1 时组件内强制关。
     * 命名不用 shimmer：G-1 禁自建骨架 shimmer 关键帧；进度流光走独立标识。
     */
    sheen?: boolean | undefined
  }>(),
  {
    tone: 'accent',
    indeterminate: false,
    spectrum: 'discrete',
    sheen: false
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

const isIndeterminateBar = computed(() => props.indeterminate === true)

const clampedRatio = computed(() => {
  if (typeof props.value !== 'number' || !Number.isFinite(props.value)) {
    return 0
  }
  return Math.min(1, Math.max(0, props.value))
})

/** 斜纹流光：仅确定态、未满格、且父声明进行中。 */
const showSheen = computed(() => {
  if (isIndeterminateBar.value) {
    return false
  }
  if (props.sheen !== true) {
    return false
  }
  return clampedRatio.value < 1
})
</script>

<template>
  <div
    class="app-linear-progress"
    :class="{
      'app-linear-progress--warning': spectrum !== 'battery' && tone === 'warning',
      'app-linear-progress--danger': spectrum !== 'battery' && tone === 'danger',
      'app-linear-progress--sheen': showSheen
    }"
    :style="batteryToneStyle"
    role="progressbar"
    :aria-label="ariaLabel"
    :aria-valuemin="0"
    :aria-valuemax="100"
    :aria-valuenow="isIndeterminateBar ? undefined : Math.round(clampedRatio * 100)"
    :aria-valuetext="ariaValueText"
    :data-indeterminate-reason="isIndeterminateBar ? indeterminateReason : undefined"
    :data-spectrum="spectrum === 'battery' ? 'battery' : undefined"
  >
    <div
      class="app-linear-progress__bar"
      :class="{ 'app-linear-progress__bar--indeterminate': isIndeterminateBar }"
      :style="isIndeterminateBar ? undefined : { width: `${clampedRatio * 100}%` }"
    />
  </div>
</template>

<style scoped>
.app-linear-progress {
  --app-linear-progress-tone: var(--accent);

  position: relative;
  width: 100%;
  height: var(--progress-height);
  border-radius: var(--radius-full);
  /* 轨道对比略加强：18% → 28% */
  background: color-mix(in srgb, var(--app-linear-progress-tone) 28%, var(--surface));
  overflow: hidden;
}

.app-linear-progress--warning {
  --app-linear-progress-tone: var(--yiveno-semantic-warning);
}

.app-linear-progress--danger {
  --app-linear-progress-tone: var(--danger);
}

.app-linear-progress__bar {
  position: relative;
  height: 100%;
  border-radius: inherit;
  background: var(--app-linear-progress-tone);
  /* 检查点跳变平滑滑动 */
  transition: width var(--motion-duration-medium) var(--motion-easing-standard);
  overflow: hidden;
}

/* 进行中斜纹流光：伪元素 translateX，不改 width/触发布局 */
.app-linear-progress--sheen .app-linear-progress__bar::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    110deg,
    transparent 25%,
    color-mix(in srgb, var(--surface-raised) 45%, transparent) 50%,
    transparent 75%
  );
  background-size: 200% 100%;
  transform: translateX(-100%);
  animation: app-linear-sheen 1.4s var(--motion-easing-standard) infinite;
  pointer-events: none;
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

@keyframes app-linear-sheen {
  to {
    transform: translateX(100%);
  }
}

/** 减少动效：停不定动画与流光；宽度过渡直落 */
@media (prefers-reduced-motion: reduce) {
  .app-linear-progress__bar {
    transition: none;
  }

  .app-linear-progress--sheen .app-linear-progress__bar::after {
    content: none;
    animation: none;
  }

  .app-linear-progress__bar--indeterminate {
    width: 50%;
    margin-left: 0;
    animation: none;
  }
}
</style>
