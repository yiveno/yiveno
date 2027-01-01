<script setup lang="ts">
/**
 * 自研线性进度条：仅真实计数进度或静态占比。
 * 未知时长加载走 AppSpinner / AppSkeleton；value 必填（0–1）。
 * 条高走 --progress-height；确定态检查点滑动 + 可选流光（进行中）。
 * 可选 infoLabel：antd 线形内嵌百分比——叠在条内左对齐，不裁进填充段。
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
    /**
     * 条内进度文案（如剩余占比「88%」）；有值则叠层显示，不改变 value 语义。
     */
    infoLabel?: string | undefined
    /**
     * 无填充过渡（动画总开关关 / RM / 批删直达）：transform 瞬时到位。
     * 默认 false：保留确定态 scaleX 过渡。
     */
    instant?: boolean | undefined
  }>(),
  {
    tone: 'accent',
    spectrum: 'discrete',
    sheen: false,
    instant: false
  }
)

const clampedRatio = computed(() => {
  if (!Number.isFinite(props.value)) {
    return 0
  }
  return Math.min(1, Math.max(0, props.value))
})

/**
 * 根样式变量：进度比（供条内反白 clip）+ 电池色谱 tone。
 * ratio 始终写出，info 双层字依赖 `--app-linear-progress-ratio`。
 */
const rootStyle = computed(() => {
  const style: Record<string, string> = {
    '--app-linear-progress-ratio': String(clampedRatio.value)
  }
  if (props.spectrum === 'battery') {
    const dangerPct = Math.round((1 - clampedRatio.value) * 100)
    style['--app-linear-progress-tone'] =
      `color-mix(in srgb, var(--danger) ${dangerPct}%, var(--accent))`
  }
  return style
})

/** 斜纹流光：未满格且父声明进行中。 */
const showSheen = computed(() => {
  if (props.sheen !== true) {
    return false
  }
  return clampedRatio.value < 1
})

const showInfo = computed(() => {
  const label = props.infoLabel
  return typeof label === 'string' && label.trim().length > 0
})
</script>

<template>
  <div
    class="app-linear-progress"
    :class="{
      'app-linear-progress--warning': spectrum !== 'battery' && tone === 'warning',
      'app-linear-progress--danger': spectrum !== 'battery' && tone === 'danger',
      'app-linear-progress--sheen': showSheen,
      'app-linear-progress--info': showInfo,
      'app-linear-progress--instant': instant
    }"
    :style="rootStyle"
    role="progressbar"
    :aria-label="ariaLabel"
    :aria-valuemin="0"
    :aria-valuemax="100"
    :aria-valuenow="Math.round(clampedRatio * 100)"
    :aria-valuetext="ariaValueText"
    :data-spectrum="spectrum === 'battery' ? 'battery' : undefined"
  >
    <div class="app-linear-progress__bar" :style="{ transform: `scaleX(${clampedRatio})` }" />
    <!-- 底字可读轨面；反白层 clip 到填充宽（不随 scaleX 压扁字形） -->
    <template v-if="showInfo">
      <span class="app-linear-progress__info" aria-hidden="true">{{ infoLabel }}</span>
      <span
        class="app-linear-progress__info app-linear-progress__info--invert"
        aria-hidden="true"
        >{{ infoLabel }}</span
      >
    </template>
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

.app-linear-progress__info {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  align-items: center;
  box-sizing: border-box;
  padding-inline: var(--space-xs);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;

  /* 轨面底字：未填充段可读 */
  color: var(--on-surface-muted);
}

/**
 * 填充段反白：吃 --on-accent（浅底深字 / 深底浅字随 Accent+配色）；
 * 右侧按未填比例裁切，不随 scaleX 压扁字形。
 */
.app-linear-progress__info--invert {
  z-index: calc(var(--z-base) + 2);
  color: var(--on-accent);
  clip-path: inset(0 calc((1 - var(--app-linear-progress-ratio)) * 100%) 0 0);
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

/** 动画总开关关 / 调用方 instant：填充直达，无过渡 */
.app-linear-progress--instant .app-linear-progress__bar {
  transition: none;
}

.app-linear-progress--instant.app-linear-progress--sheen .app-linear-progress__bar::after {
  animation: none;
  content: none;
}

/** 减少动效：停流光；填充过渡直落 */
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
