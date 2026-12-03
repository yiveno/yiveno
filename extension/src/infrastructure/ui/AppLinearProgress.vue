<script setup lang="ts">
/**
 * 自研线性进度条；value 为 0–1，缺省为不确定动画。
 */
defineOptions({ name: 'AppLinearProgress' })

withDefaults(
  defineProps<{
    /**
     * 0–1；不传或显式 undefined 均为不确定态（exactOptionalPropertyTypes 需写 `| undefined`）。
     */
    value?: number | undefined
    ariaLabel?: string | undefined
    /** 可选可读用量文案；绑定 aria-valuetext。 */
    ariaValueText?: string | undefined
    /**
     * 填充条 / 轨道底色语气；缺省 accent（现状不变）。
     * warning → `--yiveno-semantic-warning`；danger → `--danger`。
     */
    tone?: 'accent' | 'warning' | 'danger' | undefined
  }>(),
  {
    tone: 'accent'
  }
)
</script>

<template>
  <div
    class="app-linear-progress"
    :class="{
      'app-linear-progress--warning': tone === 'warning',
      'app-linear-progress--danger': tone === 'danger'
    }"
    role="progressbar"
    :aria-label="ariaLabel"
    :aria-valuemin="0"
    :aria-valuemax="100"
    :aria-valuenow="value === undefined ? undefined : Math.round(value * 100)"
    :aria-valuetext="ariaValueText"
  >
    <div
      class="app-linear-progress__bar"
      :class="{ 'app-linear-progress__bar--indeterminate': value === undefined }"
      :style="
        value === undefined ? undefined : { width: `${Math.min(100, Math.max(0, value * 100))}%` }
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
