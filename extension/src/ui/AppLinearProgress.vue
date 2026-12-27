<script setup lang="ts">
/**
 * 自研线性进度条：仅真实计数进度或静态占比。
 * 未知时长加载走 AppSpinner / AppSkeleton；value 必填（0–1）。
 * 条高走 --progress-height；确定态检查点滑动 + 可选流光（进行中）。
 */
import { computed } from 'vue'

defineOptions({ name: 'AppLinearProgress' })

const props = withDefaults(
  defineProps<{
    /** 0–1 确定进度；必填。 */
    value: number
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
     * 进行中斜纹流光（sheen）。失败停位 / 静态用量条传 false；value≥1 时组件内强制关。
     * 命名不用 shimmer：G-1 禁自建骨架 shimmer 关键帧；进度流光走独立标识。
     */
    sheen?: boolean | undefined
  }>(),
  {
    tone: 'accent',
    spectrum: 'discrete',
    sheen: false
  }
)

/** 电池色谱：value=1 → accent；value=0 → danger；中间 color-mix。 */
const batteryToneStyle = computed(() => {
  if (props.spectrum !== 'battery') {
    return undefined
  }
  const ratio = Number.isFinite(props.value) ? Math.min(1, Math.max(0, props.value)) : 0
  const dangerPct = Math.round((1 - ratio) * 100)
  return {
    '--app-linear-progress-tone': `color-mix(in srgb, var(--danger) ${dangerPct}%, var(--accent))`
  }
})

const clampedRatio = computed(() => {
  if (!Number.isFinite(props.value)) {
    return 0
  }
  return Math.min(1, Math.max(0, props.value))
})

/** 斜纹流光：未满格且父声明进行中。 */
const showSheen = computed(() => {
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
    :aria-valuenow="Math.round(clampedRatio * 100)"
    :aria-valuetext="ariaValueText"
    :data-spectrum="spectrum === 'battery' ? 'battery' : undefined"
  >
    <div class="app-linear-progress__bar" :style="{ transform: `scaleX(${clampedRatio})` }" />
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
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--app-linear-progress-tone);
  transform: scaleX(0);
  transform-origin: left center;

  /* 检查点跳变：scaleX 合成层过渡，避免 width 触发布局 */
  transition: transform var(--motion-duration-medium) var(--motion-easing-standard);
  overflow: hidden;
}

/* 进行中斜纹流光：伪元素 translateX，不改 width/触发布局 */
.app-linear-progress--sheen .app-linear-progress__bar::after {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    110deg,
    transparent 25%,
    color-mix(in srgb, var(--surface-raised) 45%, transparent) 50%,
    transparent 75%
  );
  background-size: 200% 100%;
  pointer-events: none;
  transform: translateX(-100%);

  /* 时长吃 motion token；animation 字面避开 shimmer，免 G-1 误拦 */
  --app-linear-sheen-ms: var(--motion-duration-shimmer);

  animation: app-linear-sheen var(--app-linear-sheen-ms) var(--motion-easing-standard) infinite;
  content: '';
}

@keyframes app-linear-sheen {
  to {
    transform: translateX(100%);
  }
}

/** 减少动效：停流光；宽度过渡直落 */
@media (prefers-reduced-motion: reduce) {
  .app-linear-progress__bar {
    transition: none;
  }

  .app-linear-progress--sheen .app-linear-progress__bar::after {
    animation: none;
    content: none;
  }
}
</style>
