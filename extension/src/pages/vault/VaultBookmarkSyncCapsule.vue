<script setup lang="ts">
/**
 * 金库书签 tab 顶栏：同步状态胶囊（icon+短文案整体可点，无内嵌 Switch）。
 * 挂在「共 N 项」之后；空态与列表共用，不在结果区占行。
 */
import { computed } from 'vue'

import { formatLocalizedDateTime } from '@/infrastructure/i18n/format-vault-saved-at'
import { t } from '@/infrastructure/i18n/t'
import AppIcon from '@/ui/icons/AppIcon.vue'
import {
  isVaultBookmarkSyncCapsuleInteractive,
  resolveVaultBookmarkSyncCapsuleIcon,
  resolveVaultBookmarkSyncCapsuleKind,
  resolveVaultBookmarkSyncCapsuleMessageKey
} from '@/pages/vault/vault-bookmark-sync-capsule'

defineOptions({ name: 'VaultBookmarkSyncCapsule' })

const props = withDefaults(
  defineProps<{
    /** 书签同步开关；`null`=未知期不预设。 */
    chromeBookmarkSyncEnabled: boolean | null
    /** 首次全量导入或增量同步进行中。 */
    syncing?: boolean
    /** 写入中（与 Settings savingChromeBookmarkSync 同语义）。 */
    toggleBusy?: boolean
    /**
     * 最近一次同步完成时刻（ISO）；无记录不编造 tooltip。
     */
    lastCompletedAt?: string | null
  }>(),
  {
    syncing: false,
    toggleBusy: false,
    lastCompletedAt: null
  }
)

const emit = defineEmits<{
  toggle: [enabled: boolean]
}>()

const kind = computed(() =>
  resolveVaultBookmarkSyncCapsuleKind({
    chromeBookmarkSyncEnabled: props.chromeBookmarkSyncEnabled,
    syncing: props.syncing
  })
)

const statusText = computed(() => {
  const key = resolveVaultBookmarkSyncCapsuleMessageKey(kind.value)
  return key ? t(key) : ''
})

const iconName = computed(() => resolveVaultBookmarkSyncCapsuleIcon(kind.value))

const interactive = computed(
  () => isVaultBookmarkSyncCapsuleInteractive(kind.value) && !props.toggleBusy
)

/** aria-checked：同步中视作已开；未知不挂 switch。 */
const ariaChecked = computed((): boolean | undefined => {
  if (kind.value === 'unknown') {
    return undefined
  }
  if (kind.value === 'off') {
    return false
  }
  return true
})

/** tooltip 只留最后同步时间；无记录不编造。 */
const tooltipText = computed(() => {
  if (kind.value === 'unknown') {
    return ''
  }
  const raw = props.lastCompletedAt?.trim() ?? ''
  if (!raw) {
    return ''
  }
  const timeLabel = formatLocalizedDateTime(raw)
  if (!timeLabel) {
    return ''
  }
  return t('vault_bookmark_sync_capsule_last_synced', [timeLabel])
})

function handleActivate(): void {
  if (!interactive.value) {
    return
  }
  const next = props.chromeBookmarkSyncEnabled !== true
  emit('toggle', next)
}
</script>

<template>
  <div class="vault-bookmark-sync-capsule-slot" data-testid="vault-bookmark-sync-capsule-slot">
    <!-- 未知：定高空槽，不预设开/关 -->
    <div
      v-if="kind === 'unknown'"
      class="vault-bookmark-sync-capsule vault-bookmark-sync-capsule--unknown"
      data-testid="vault-bookmark-sync-capsule"
      data-kind="unknown"
      aria-hidden="true"
    />
    <button
      v-else
      type="button"
      class="vault-bookmark-sync-capsule"
      :class="[
        `vault-bookmark-sync-capsule--${kind}`,
        { 'vault-bookmark-sync-capsule--busy': toggleBusy }
      ]"
      data-testid="vault-bookmark-sync-capsule"
      :data-kind="kind"
      role="switch"
      :aria-checked="ariaChecked ? 'true' : 'false'"
      :aria-label="statusText"
      :title="tooltipText || undefined"
      :disabled="!interactive"
      @click="handleActivate"
    >
      <AppIcon
        v-if="iconName"
        class="vault-bookmark-sync-capsule__icon"
        :class="{ 'vault-bookmark-sync-capsule__icon--spin': kind === 'syncing' }"
        :name="iconName"
        size="16px"
        aria-hidden="true"
      />
      <span class="vault-bookmark-sync-capsule__label">{{ statusText }}</span>
    </button>
  </div>
</template>

<style scoped>
/* 定高槽：未知空壳与有内容胶囊同高；可收缩以免挤右侧 icon */
.vault-bookmark-sync-capsule-slot {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  min-width: 0;
  min-height: calc(var(--text-meta) * var(--leading-snug) + var(--space-xs) * 2);
}

.vault-bookmark-sync-capsule {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  max-width: 100%;
  min-height: calc(var(--text-meta) * var(--leading-snug) + var(--space-xs) * 2);
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: none;
  border-radius: var(--radius-full);
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  cursor: pointer;
  font: inherit;
}

.vault-bookmark-sync-capsule--unknown {
  width: 8rem;
  max-width: 100%;
  padding: 0;
  background: transparent;
  pointer-events: none;
}

.vault-bookmark-sync-capsule--on,
.vault-bookmark-sync-capsule--syncing {
  color: var(--accent);
  background: var(--surface-accent-soft);
}

.vault-bookmark-sync-capsule--off {
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
}

.vault-bookmark-sync-capsule--on:hover:not(:disabled),
.vault-bookmark-sync-capsule--syncing:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 22%, var(--surface));
}

.vault-bookmark-sync-capsule--off:hover:not(:disabled) {
  background: color-mix(in srgb, var(--on-surface) 14%, var(--surface));
}

.vault-bookmark-sync-capsule:disabled {
  filter: var(--disabled-filter);
  cursor: not-allowed;
}

.vault-bookmark-sync-capsule:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.vault-bookmark-sync-capsule__icon {
  flex-shrink: 0;
}

.vault-bookmark-sync-capsule__icon--spin {
  animation: vault-bookmark-sync-capsule-spin var(--motion-duration-spin) linear infinite;
}

.vault-bookmark-sync-capsule__label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@keyframes vault-bookmark-sync-capsule-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .vault-bookmark-sync-capsule__icon--spin {
    animation: none;
  }
}
</style>
