<script setup lang="ts">
/**
 * 条目云同步三态 icon：已同步 / 未同步 / 同步中。
 * 固定几何槽，态切换零跳位；syncing 旋转箭头在 reduced-motion 下静止。
 */
import { computed } from 'vue'

import type { MemoryCloudSyncVisualState } from '@/core/memory/memory-cloud-sync-visual'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'

defineOptions({ name: 'MemoryCloudSyncIcon' })

const props = defineProps<{
  state: MemoryCloudSyncVisualState
}>()

const labelKey = {
  synced: 'memory_cloud_sync_synced',
  unsynced: 'memory_cloud_sync_unsynced',
  syncing: 'memory_cloud_sync_syncing'
} as const

const label = computed(() => t(labelKey[props.state]))
</script>

<template>
  <span
    class="memory-cloud-sync"
    :class="`memory-cloud-sync--${state}`"
    role="img"
    :title="label"
    :aria-label="label"
  >
    <template v-if="state === 'syncing'">
      <AppIcon name="cloud" size="14px" class="memory-cloud-sync__cloud" aria-hidden="true" />
      <AppIcon name="refresh" size="10px" class="memory-cloud-sync__spin" aria-hidden="true" />
    </template>
    <AppIcon v-else-if="state === 'synced'" name="cloud_check" size="14px" aria-hidden="true" />
    <AppIcon v-else name="cloud_off" size="14px" aria-hidden="true" />
  </span>
</template>

<style scoped>
.memory-cloud-sync {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  vertical-align: middle;
}

.memory-cloud-sync--synced {
  color: var(--cloud-sync-muted, var(--asset-highlight-meta-muted));
}

.memory-cloud-sync--unsynced {
  color: var(--cloud-sync-unsynced, var(--asset-highlight));
}

.memory-cloud-sync--syncing {
  color: var(--cloud-sync-muted, var(--asset-highlight-meta-muted));
}

.memory-cloud-sync__cloud {
  display: block;
}

.memory-cloud-sync__spin {
  position: absolute;
  right: -1px;
  bottom: -1px;
  color: var(--cloud-sync-unsynced, var(--asset-highlight));
  animation: yiveno-spin var(--motion-duration-spin) var(--motion-easing-linear) infinite;
}

@media (prefers-reduced-motion: reduce) {
  .memory-cloud-sync__spin {
    animation: none;
  }
}
</style>
