<script setup lang="ts">
/**
 * 自研按钮：filled / tonal / outlined / text；可选 href 渲染为链接。
 * busy 时禁用并可选替换文案（防重复锁契约）。
 * 样式仅消费 Brand Roles；交互态无几何变换。
 */
import { computed } from 'vue'

defineOptions({ name: 'AppButton' })

const props = withDefaults(
  defineProps<{
    /** filled=主强调；tonal=次强调；outlined=描边；text=文字按钮 */
    variant?: 'filled' | 'tonal' | 'outlined' | 'text'
    /** danger=危险/不可逆操作着色（配合 outlined 等 variant） */
    tone?: 'default' | 'danger'
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    /** 异步进行中：禁用并 aria-busy；可配 busyLabel 替换文案 */
    busy?: boolean
    /** busy 时展示的进行中文案；缺省保留默认 slot */
    busyLabel?: string | undefined
    href?: string | undefined
    title?: string | undefined
    /** 仅 href 模式 */
    target?: string | undefined
    rel?: string | undefined
  }>(),
  {
    variant: 'filled',
    tone: 'default',
    type: 'button',
    disabled: false,
    busy: false
  }
)

/** disabled 或 busy 均不可点；href 模式亦据此改渲染 button */
const isDisabled = computed(() => props.disabled || props.busy)
</script>

<template>
  <a
    v-if="href && !isDisabled"
    class="app-button"
    :class="[`app-button--${variant}`, { 'app-button--danger': tone === 'danger' }]"
    :href="href"
    :title="title"
    :target="target"
    :rel="rel"
  >
    <slot />
  </a>
  <button
    v-else
    class="app-button"
    :class="[
      `app-button--${variant}`,
      {
        'app-button--danger': tone === 'danger',
        'app-button--busy': busy
      }
    ]"
    :type="type"
    :disabled="isDisabled"
    :aria-busy="busy ? 'true' : undefined"
    :title="title"
  >
    <template v-if="busy && busyLabel">{{ busyLabel }}</template>
    <slot v-else />
  </button>
</template>

<style scoped>
.app-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 40px;
  padding: 0 var(--space-md);
  border: 1px solid transparent;
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-body);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  text-decoration: none;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    opacity var(--motion-duration-fast) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .app-button {
    transition: none;
  }
}

.app-button:focus-visible {
  outline: 2px solid var(--app-button-focus-ring, var(--focus-ring));
  outline-offset: 2px;
}

.app-button--filled {
  color: var(--app-button-filled-color, var(--on-accent));
  background: var(--app-button-filled-bg, var(--accent));
}

.app-button--filled:hover:not(:disabled) {
  background: var(--app-button-filled-hover-bg, var(--accent-hover));
}

.app-button--filled:active:not(:disabled) {
  background: var(
    --app-button-filled-active-bg,
    color-mix(
      in srgb,
      var(--app-button-filled-hover-bg, var(--accent-hover)) 88%,
      var(--on-surface)
    )
  );
}

/* 危险确认：实心危险色，与 outlined 取消明确区分 */
.app-button--filled.app-button--danger {
  color: var(--on-danger);
  background: var(--danger);
}

.app-button--filled.app-button--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 88%, var(--on-surface));
}

.app-button--filled.app-button--danger:active:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 78%, var(--on-surface));
}

.app-button--filled.app-button--danger:focus-visible {
  outline-color: var(--danger-ring);
}

.app-button--tonal {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-raised));
}

.app-button--tonal:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 24%, var(--surface-raised));
}

.app-button--tonal:active:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 32%, var(--surface-raised));
}

.app-button--outlined {
  border-color: var(--app-button-outlined-border, var(--border-strong));
  color: var(--app-button-outlined-color, var(--on-surface));
  background: transparent;
}

.app-button--outlined:hover:not(:disabled) {
  border-color: var(
    --app-button-outlined-border-hover,
    var(--app-button-outlined-border, var(--border-strong))
  );
  color: var(
    --app-button-outlined-hover-color,
    var(--app-button-outlined-color, var(--on-surface))
  );
  background: var(
    --app-button-outlined-hover-bg,
    color-mix(in srgb, var(--on-surface) calc(var(--state-hover-opacity) * 100%), transparent)
  );
}

.app-button--outlined:active:not(:disabled) {
  color: var(
    --app-button-outlined-hover-color,
    var(--app-button-outlined-color, var(--on-surface))
  );
  background: var(
    --app-button-outlined-active-bg,
    color-mix(in srgb, var(--on-surface) calc(var(--state-pressed-opacity) * 100%), transparent)
  );
}

/*
 * text 密度可由宿主覆写（无需 :deep）：
 * --app-button-text-min-height / --app-button-text-padding / --app-button-text-font-size
 */
.app-button--text {
  min-height: var(--app-button-text-min-height, 36px);
  padding: var(--app-button-text-padding, 0 var(--space-sm));
  font-size: var(--app-button-text-font-size, var(--text-body));
  color: var(--accent);
  background: transparent;
}

.app-button--text:hover:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-button--text:active:not(:disabled) {
  color: var(--on-surface);
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-button--outlined.app-button--danger {
  border-color: var(--danger);
  color: var(--danger);
}

.app-button--outlined.app-button--danger:hover:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-button--outlined.app-button--danger:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-button--outlined.app-button--danger:focus-visible {
  outline-color: var(--danger-ring);
}

.app-button--text.app-button--danger {
  color: var(--danger);
}

.app-button--text.app-button--danger:hover:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.app-button--text.app-button--danger:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-button--text.app-button--danger:focus-visible {
  outline-color: var(--danger-ring);
}

/* disabled 置末：保留变体色相 + 蒙版滤镜（批 V5.1 · 取代中性 chrome） */
.app-button:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}
</style>
