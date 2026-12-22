<script setup lang="ts">
/**
 * 悬停 / 键盘焦点时在触发器上方弹出的说明。
 * 无 title 时不渲染气泡（例如控件禁用、不需要提示）。
 * 触发器直绑 `interestfor`；气泡 `popover=hint`（Esc / 失趣由浏览器收起）。
 */
import { computed, useId } from 'vue'

defineOptions({ name: 'AppHoverTip' })

const props = withDefaults(
  defineProps<{
    /** 气泡标题；空字符串则不显示 */
    title?: string
    /** 标题下的补充说明 */
    hint?: string
    /**
     * 气泡水平对齐。
     * - start：贴触发器左侧
     * - center：相对触发器水平居中
     * - end：贴触发器右侧
     */
    align?: 'start' | 'center' | 'end'
    /** 在 flex 行里吃满一格，子按钮可拉满 */
    fill?: boolean
  }>(),
  {
    title: '',
    hint: '',
    align: 'center',
    fill: false
  }
)

const tipId = useId()
const showBubble = computed(() => Boolean(props.title.trim()))

/** 作用域插槽：调用方把 interestfor 绑到真实 button / a 上。 */
const slotProps = computed(() => ({
  interestFor: showBubble.value ? tipId : undefined
}))
</script>

<template>
  <span class="app-hover-tip" :class="{ 'app-hover-tip--fill': fill }">
    <slot v-bind="slotProps" />
    <span
      v-if="showBubble"
      :id="tipId"
      class="app-hover-tip__bubble"
      :class="{
        'app-hover-tip__bubble--start': align === 'start',
        'app-hover-tip__bubble--end': align === 'end'
      }"
      popover="hint"
      role="tooltip"
    >
      <span class="app-hover-tip__title">{{ title }}</span>
      <span v-if="hint" class="app-hover-tip__hint">{{ hint }}</span>
    </span>
  </span>
</template>

<style scoped>
.app-hover-tip {
  position: relative;
  display: inline-flex;
}

/* 兴趣触发零延迟，对齐旧 :hover 即时出泡（绑在插槽内 button/a） */
.app-hover-tip :slotted(button),
.app-hover-tip :slotted(a) {
  interest-delay: 0s;
}

.app-hover-tip--fill {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
}

/*
 * popover=hint：未打开隐藏是 UA 语义——禁止基座写 display。
 * 仅 :popover-open 设 flex；重置 UA 居中；贴触发器（interestfor 隐式锚）。
 */
.app-hover-tip__bubble {
  margin: 0;
  inset: auto;
  position-anchor: auto;
  bottom: calc(anchor(top) + var(--space-2xs));
  justify-self: anchor-center;
  z-index: calc(var(--z-base) + 1);
  flex-direction: column;
  gap: var(--space-3xs);
  width: max-content;
  max-width: 14rem;
  padding: var(--space-2xs) var(--space-xs);
  border: 0;
  border-radius: var(--radius-sm);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  text-align: left;
  color: var(--on-inverse);
  background: var(--on-surface);
}

.app-hover-tip__bubble:popover-open {
  display: flex;
}

.app-hover-tip__bubble--start {
  justify-self: anchor-start;
}

.app-hover-tip__bubble--end {
  justify-self: anchor-end;
}

.app-hover-tip__title {
  font-weight: var(--font-weight-semibold);
}

.app-hover-tip__hint {
  font-weight: var(--font-weight-regular);
  color: color-mix(in srgb, var(--on-inverse) 78%, transparent);
}
</style>
