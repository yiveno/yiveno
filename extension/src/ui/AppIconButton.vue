<script setup lang="ts">
/**
 * 自研图标按钮；省略可见文字时由父组件传入 title + aria-label。
 */
defineOptions({ name: 'AppIconButton' })

withDefaults(
  defineProps<{
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    title?: string
    ariaLabel?: string
    /** danger=危险操作着色 */
    tone?: 'default' | 'danger'
  }>(),
  {
    type: 'button',
    disabled: false,
    tone: 'default'
  }
)
</script>

<template>
  <button
    class="app-icon-button"
    :class="{ 'app-icon-button--danger': tone === 'danger' }"
    :type="type"
    :disabled="disabled"
    :title="title"
    :aria-label="ariaLabel ?? title"
  >
    <slot />
  </button>
</template>

<style scoped>
/*
 * 常态只显 icon：无边框/无圆形或方形描边/无圆底；热区默认 32×32（token）；
 * 字形尺寸由 slot 内 AppIcon 决定，本盒靠居中留白形成触达（不放大 icon）。
 * 宿主可覆写 --app-icon-button-size（宽高同值；复合槽位如 Vault 查找壳可 40）。
 */
.app-icon-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: var(--app-icon-button-size, 32px);
  height: var(--app-icon-button-size, 32px);
  padding: 0;
  border: none;
  border-radius: var(--radius);
  font: inherit;

  /* 常态吃 accent；随 Appearance 强调色预设切换（批 V6），支持宿主经 --app-icon-button-* 覆写 */
  color: var(--app-icon-button-color, var(--accent));
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard),
    filter var(--motion-duration-fast) var(--motion-easing-standard);
}

@media (prefers-reduced-motion: reduce) {
  .app-icon-button {
    transition: none;
  }
}

.app-icon-button:hover:not(:disabled) {
  color: var(--app-icon-button-hover-color, var(--accent-hover));
  background: var(
    --app-icon-button-hover-bg,
    color-mix(in srgb, var(--accent) calc(var(--state-hover-opacity) * 100%), transparent)
  );
}

.app-icon-button:active:not(:disabled) {
  color: var(--app-icon-button-hover-color, var(--accent-hover));
  background: var(
    --app-icon-button-active-bg,
    color-mix(in srgb, var(--accent) calc(var(--state-pressed-opacity) * 100%), transparent)
  );
}

.app-icon-button:focus-visible {
  outline: 2px solid var(--app-icon-button-focus-ring, var(--focus-ring));
  outline-offset: 2px;
}

.app-icon-button--danger {
  color: var(--danger);
}

.app-icon-button--danger:hover:not(:disabled) {
  color: var(--danger);
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

/* danger pressed 与 hover 拆档：同色相 12%（--state-pressed-opacity） */
.app-icon-button--danger:active:not(:disabled) {
  color: var(--danger);
  background: color-mix(
    in srgb,
    var(--danger) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.app-icon-button--danger:focus-visible {
  outline-color: var(--danger-ring);
}

/* disabled 须在 danger 之后：蒙版压过可点红，勿像可点 */
.app-icon-button:disabled {
  /* 保留原色相；蒙版滤镜（批 V5.1 · 取代裸 opacity） */
  filter: var(--disabled-filter);
  cursor: not-allowed;
}
</style>
