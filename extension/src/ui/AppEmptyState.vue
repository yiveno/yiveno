<script setup lang="ts">
/**
 * 公共空状态：居中图标 + 标题 + 可选描述 + 可选 action 插槽。
 * 空库 / 搜索无结果等一律走本组件，禁止页面自拼空态布局。
 */
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'

defineOptions({ name: 'AppEmptyState' })

withDefaults(
  defineProps<{
    /** 线性图标；缺省 inbox */
    icon?: AppIconName
    title: string
    description?: string
    /** 容器 role；默认 status */
    role?: string
  }>(),
  {
    icon: 'inbox',
    role: 'status'
  }
)
</script>

<template>
  <div class="app-empty-state" :role="role">
    <div class="app-empty-state-icon-well" aria-hidden="true">
      <AppIcon :name="icon" size="48px" />
    </div>
    <p class="app-empty-state-title">{{ title }}</p>
    <!-- description 插槽优先（富文本/内联链）；否则用纯文案 prop -->
    <div v-if="$slots.description" class="app-empty-state-description">
      <slot name="description" />
    </div>
    <p v-else-if="description" class="app-empty-state-description">{{ description }}</p>
    <div v-if="$slots.action" class="app-empty-state-action">
      <slot name="action" />
    </div>
  </div>
</template>

<style scoped>
.app-empty-state {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-sm);

  /* 上下留白充足，但不把面板撑满 */
  padding: var(--space-2xl) var(--space-md);
  text-align: center;
}

.app-empty-state-icon-well {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 88px;
  height: 88px;
  margin-bottom: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);

  /* icon 吃 accent；浅底仍用 accent 低透明合成（批 V6） */
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
}

/* 宿主可覆写 --app-empty-state-title-min-height（Side Panel vault-pending 槽） */
.app-empty-state-title {
  max-width: 20rem;
  min-height: var(--app-empty-state-title-min-height, unset);
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.app-empty-state-description {
  max-width: 20rem; /* ≈320px */
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.app-empty-state-action {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-sm);
  margin-top: var(--space-2xs);
}
</style>
