<script setup lang="ts">
import { computed } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'
import {
  MEMORY_TYPE_ICON_SIZE,
  resolveMemoryItemKindIcon,
  resolveMemoryTypeFilterIcon,
  type MemoryItemKindIconTarget,
  type MemoryTypeFilterIconTarget
} from '@/ui/icons/memory-type-icons'

defineOptions({ name: 'MemoryTypeIcon' })

const props = defineProps<{
  /** 金库筛选（含全部）或单条条目种类。 */
  target: MemoryTypeFilterIconTarget | MemoryItemKindIconTarget
  /** 可达名：通常 `t('type_label_*')` 或 Tab 文案。 */
  label: string
  /** accent=类型示意主色；muted=未选中 Tab 等。 */
  tone?: 'accent' | 'muted'
}>()

const iconName = computed(() => {
  if (props.target === 'all') {
    return resolveMemoryTypeFilterIcon('all')
  }
  if (props.target === 'text_excerpt' || props.target === 'bookmark') {
    return resolveMemoryItemKindIcon(props.target)
  }
  return resolveMemoryTypeFilterIcon(props.target)
})
</script>

<template>
  <span
    class="memory-type-icon"
    :class="{
      'memory-type-icon--accent': (tone ?? 'accent') === 'accent',
      'memory-type-icon--highlight': (tone ?? 'accent') === 'accent' && target === 'text_excerpt',
      'memory-type-icon--bookmark': (tone ?? 'accent') === 'accent' && target === 'bookmark',
      'memory-type-icon--all': (tone ?? 'accent') === 'accent' && target === 'all',
      'memory-type-icon--muted': tone === 'muted'
    }"
    role="img"
    :title="label"
    :aria-label="label"
  >
    <AppIcon :name="iconName" :size="MEMORY_TYPE_ICON_SIZE" />
  </span>
</template>

<style scoped>
.memory-type-icon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 16px;
  height: 16px;
  line-height: 0;
}

.memory-type-icon--highlight {
  color: var(--memory-type-icon-color, var(--asset-highlight));
}

.memory-type-icon--bookmark {
  color: var(--memory-type-icon-color, var(--asset-bookmark));
}

.memory-type-icon--all {
  color: var(--memory-type-icon-color, currentColor);
}

.memory-type-icon--muted {
  color: var(--on-surface-muted);
}
</style>
