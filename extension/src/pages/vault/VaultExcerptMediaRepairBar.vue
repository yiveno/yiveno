<script setup lang="ts">
/**
 * Vault 摘录区：存量 https 图一键修复条。
 * 定高槽位——有/无内容同几何，禁推挤列表；计数为 0 时槽空（无可见文案）。
 * 云端拉回未排空时显示「拉回中」，不显示「存本机」（抑制盘点时序误报）。
 */
import { computed, inject, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'

import { STORAGE_KEYS } from '@yiveno/types'

import { resolveExcerptMediaRepairBarSurface } from '@/core/memory/excerpt-media-repair-prompt-visibility'
import { VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY } from '@/pages/vault/vault-batch-delete-progress'
import { t } from '@/infrastructure/i18n/t'
import {
  cancelExcerptMediaRepair,
  getExcerptMediaRepairInventory,
  getExcerptMediaRepairProgress,
  startExcerptMediaRepair
} from '@/infrastructure/messaging/background-client'
import { EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache-key'
import { EXCERPT_MEDIA_REPAIR_JOB_KEY } from '@/infrastructure/storage/excerpt-media-repair-job-key'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import { logger } from '@/infrastructure/logging/logger'
import AppButton from '@/ui/AppButton.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'

defineOptions({ name: 'VaultExcerptMediaRepairBar' })

type Phase = 'idle' | 'running' | 'summary'

/** 多条批删期间推迟 vaultRevision 盘点；批末 suppress 落回后统一 force 一次。 */
const suppressInventoryDuringBatchDelete = inject<Ref<boolean> | undefined>(
  VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY,
  undefined
)
let deferredInventoryAfterBatchDelete = false

const excerptCount = ref(0)
const imageCount = ref(0)
const cloudMediaPullInFlight = ref(false)
const sourceFetchQueueRemaining = ref(0)
const sourceMediaFetchInFlight = ref(false)
const phase = ref<Phase>('idle')
const busy = ref(false)
const completed = ref(0)
const failed = ref(0)
const remaining = ref(0)
const total = ref(0)
const goneCount = ref(0)
const authRequiredCount = ref(0)
const failureSummary = ref('')

/** 进度监听是否已挂上（running 期间听 session job）。 */
let progressListening = false

const barSurface = computed(() =>
  resolveExcerptMediaRepairBarSurface({
    repairPhase: phase.value,
    excerptCount: excerptCount.value,
    cloudMediaPullInFlight: cloudMediaPullInFlight.value,
    sourceMediaFetchInFlight: sourceMediaFetchInFlight.value
  })
)

const showContent = computed(() => barSurface.value !== 'hidden')

/** 真计数条：total>0 时 0–1；否则 null（旁侧 spinner）。 */
const progressValue = computed((): number | null => {
  if (total.value <= 0) {
    return null
  }
  const done = completed.value + failed.value
  return Math.min(1, done / total.value)
})

async function refreshInventory(forceRefresh = false): Promise<void> {
  try {
    const res = await getExcerptMediaRepairInventory(
      forceRefresh ? { forceRefresh: true } : undefined
    )
    if (!res.ok) {
      // 失败保留上次计数，不闪烁、不装零
      return
    }
    excerptCount.value = res.excerptCount
    imageCount.value = res.imageCount
    cloudMediaPullInFlight.value = res.cloudMediaPullInFlight === true
    sourceFetchQueueRemaining.value = Math.max(0, res.sourceFetchQueueRemaining ?? 0)
    sourceMediaFetchInFlight.value = res.sourceMediaFetchInFlight === true
  } catch (error) {
    logger.warn('Memory', 'Vault 存量媒体盘点失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

async function refreshProgress(): Promise<void> {
  try {
    const res = await getExcerptMediaRepairProgress()
    if (!res.ok) {
      return
    }
    completed.value = res.completed
    failed.value = res.failed
    remaining.value = res.remaining
    total.value = res.total
    goneCount.value = res.goneCount
    authRequiredCount.value = res.authRequiredCount

    if (res.status === 'running') {
      phase.value = 'running'
      startProgressListening()
      return
    }
    if (res.status === 'completed' || res.status === 'cancelled') {
      stopProgressListening()
      busy.value = false
      phase.value = 'summary'
      const parts: string[] = [
        t('vault_excerpt_media_repair_summary', [String(res.completed), String(res.failed)])
      ]
      if (res.goneCount > 0) {
        parts.push(t('vault_excerpt_media_repair_summary_gone', [String(res.goneCount)]))
      }
      if (res.authRequiredCount > 0) {
        parts.push(t('vault_excerpt_media_repair_summary_auth', [String(res.authRequiredCount)]))
      }
      failureSummary.value = parts.join(' ')
      await refreshInventory(true)
      return
    }
    if (res.status === 'idle' && phase.value === 'running') {
      stopProgressListening()
      busy.value = false
      phase.value = 'idle'
      await refreshInventory(true)
    }
  } catch (error) {
    logger.warn('Memory', 'Vault 存量媒体修复进度失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

function startProgressListening(): void {
  progressListening = true
}

function stopProgressListening(): void {
  progressListening = false
}

async function handleRepairClick(): Promise<void> {
  if (
    busy.value ||
    phase.value === 'running' ||
    cloudMediaPullInFlight.value ||
    sourceMediaFetchInFlight.value
  ) {
    return
  }
  busy.value = true
  failureSummary.value = ''
  try {
    const res = await startExcerptMediaRepair()
    if (!res.ok) {
      busy.value = false
      return
    }
    if (!res.started) {
      busy.value = false
      await refreshInventory(true)
      return
    }
    phase.value = 'running'
    total.value = res.imageCount
    completed.value = 0
    failed.value = 0
    remaining.value = res.enqueuedCount
    startProgressListening()
    await refreshProgress()
  } catch (error) {
    busy.value = false
    logger.warn('Memory', 'Vault 启动存量媒体修复失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

async function handleCancelClick(): Promise<void> {
  try {
    await cancelExcerptMediaRepair()
    await refreshProgress()
    await refreshInventory(true)
  } catch (error) {
    logger.warn('Memory', 'Vault 取消存量媒体修复失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

function handleDismissSummary(): void {
  phase.value = 'idle'
  failureSummary.value = ''
}

function handleStorageChanged(
  changes: { [key: string]: chrome.storage.StorageChange },
  areaName: string
): void {
  if (areaName === 'local') {
    if (MEMORY_VAULT_REVISION_LOCAL_KEY in changes || STORAGE_KEYS.SYNC_RUNTIME in changes) {
      if (phase.value !== 'running') {
        if (suppressInventoryDuringBatchDelete?.value === true) {
          deferredInventoryAfterBatchDelete = true
          return
        }
        void refreshInventory(true)
      }
    }
    return
  }
  if (areaName !== 'session') {
    return
  }
  if (EXCERPT_MEDIA_REPAIR_JOB_KEY in changes && progressListening) {
    void refreshProgress()
  }
  if (EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY in changes && phase.value !== 'running') {
    if (suppressInventoryDuringBatchDelete?.value === true) {
      deferredInventoryAfterBatchDelete = true
      return
    }
    void refreshInventory(false)
  }
}

watch(
  () => suppressInventoryDuringBatchDelete?.value === true,
  (suppressing, wasSuppressing) => {
    if (wasSuppressing && !suppressing && deferredInventoryAfterBatchDelete) {
      deferredInventoryAfterBatchDelete = false
      if (phase.value !== 'running') {
        void refreshInventory(true)
      }
    }
  }
)

onMounted(() => {
  void (async () => {
    await refreshInventory()
    const progress = await getExcerptMediaRepairProgress()
    if (progress.ok && progress.status === 'running') {
      phase.value = 'running'
      busy.value = true
      startProgressListening()
      await refreshProgress()
    }
  })()
  // 生产必有 chrome；单测无全局时 fail-open，勿拖垮 Vault 保活用例
  try {
    chrome.storage.onChanged.addListener(handleStorageChanged)
  } catch {
    // ignore
  }
})

onUnmounted(() => {
  stopProgressListening()
  try {
    chrome.storage.onChanged.removeListener(handleStorageChanged)
  } catch {
    // ignore
  }
})

watch(showContent, () => {
  // 槽位几何由 CSS 定高；此 watch 仅保证响应式依赖被读取
})
</script>

<template>
  <div
    v-if="showContent"
    class="vault-excerpt-media-repair-slot"
    data-testid="vault-excerpt-media-repair-slot"
    :data-phase="barSurface"
  >
    <div
      v-if="barSurface === 'manual'"
      class="vault-excerpt-media-repair"
      role="status"
      data-testid="vault-excerpt-media-repair-idle"
    >
      <p class="vault-excerpt-media-repair__copy">
        {{ t('vault_excerpt_media_repair_prompt', [String(excerptCount), String(imageCount)]) }}
      </p>
      <AppButton
        type="button"
        variant="tonal"
        data-testid="vault-excerpt-media-repair-start"
        :disabled="busy"
        :title="t('vault_excerpt_media_repair_action')"
        :aria-label="t('vault_excerpt_media_repair_action')"
        @click="handleRepairClick"
      >
        <AppIcon name="download" size="18px" />
        {{ t('vault_excerpt_media_repair_action') }}
      </AppButton>
    </div>

    <div
      v-else-if="barSurface === 'source_fetching'"
      class="vault-excerpt-media-repair"
      role="status"
      data-testid="vault-excerpt-media-repair-source-fetching"
    >
      <p class="vault-excerpt-media-repair__copy">
        {{ t('vault_excerpt_media_source_fetching', [String(sourceFetchQueueRemaining)]) }}
      </p>
      <AppSpinner
        class="vault-excerpt-media-repair__spinner"
        size="var(--text-body)"
        :aria-label="t('vault_excerpt_media_source_fetching_aria')"
      />
    </div>

    <div
      v-else-if="barSurface === 'cloud_pulling'"
      class="vault-excerpt-media-repair"
      role="status"
      data-testid="vault-excerpt-media-repair-cloud-pulling"
    >
      <p class="vault-excerpt-media-repair__copy">
        {{ t('vault_excerpt_media_repair_cloud_pulling') }}
      </p>
      <AppSpinner
        class="vault-excerpt-media-repair__spinner"
        size="var(--text-body)"
        :aria-label="t('vault_excerpt_media_repair_cloud_pulling_aria')"
      />
    </div>

    <div
      v-else-if="barSurface === 'running'"
      class="vault-excerpt-media-repair"
      role="status"
      data-testid="vault-excerpt-media-repair-running"
    >
      <p class="vault-excerpt-media-repair__copy">
        {{
          t('vault_excerpt_media_repair_progress', [
            String(completed),
            String(failed),
            String(remaining)
          ])
        }}
      </p>
      <AppLinearProgress
        v-if="progressValue !== null"
        class="vault-excerpt-media-repair__bar"
        :value="progressValue"
        :sheen="true"
        :aria-label="t('vault_excerpt_media_repair_progress_aria')"
      />
      <AppSpinner
        v-else
        class="vault-excerpt-media-repair__spinner"
        size="var(--text-body)"
        :aria-label="t('vault_excerpt_media_repair_progress_aria')"
      />
      <AppButton
        type="button"
        variant="outlined"
        data-testid="vault-excerpt-media-repair-cancel"
        :title="t('vault_excerpt_media_repair_cancel')"
        :aria-label="t('vault_excerpt_media_repair_cancel')"
        @click="handleCancelClick"
      >
        <AppIcon name="square" size="16px" />
        <span>{{ t('vault_excerpt_media_repair_cancel') }}</span>
      </AppButton>
    </div>

    <div
      v-else-if="barSurface === 'summary'"
      class="vault-excerpt-media-repair"
      role="status"
      data-testid="vault-excerpt-media-repair-summary"
    >
      <p class="vault-excerpt-media-repair__copy">{{ failureSummary }}</p>
      <AppIconButton
        type="button"
        data-testid="vault-excerpt-media-repair-dismiss"
        :title="t('common_close')"
        :aria-label="t('common_close')"
        @click="handleDismissSummary"
      >
        <AppIcon name="close" size="18px" />
      </AppIconButton>
    </div>
  </div>
</template>

<style scoped>
/* 定高槽：有/无内容同几何，禁异步插入下推列表 */
.vault-excerpt-media-repair-slot {
  display: grid;
  flex-shrink: 0;
  align-content: start;
  min-height: calc(
    (var(--text-meta) * var(--leading-snug) * 2) + var(--space-xs) + 32px + var(--space-sm)
  );
  margin-bottom: var(--space-sm);
}

.vault-excerpt-media-repair {
  display: grid;
  gap: var(--space-xs);
  justify-items: start;
}

.vault-excerpt-media-repair__copy {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-excerpt-media-repair__bar {
  width: 100%;
  max-width: 20rem;
}

.vault-excerpt-media-repair__spinner {
  min-height: calc(var(--text-body) * var(--leading-snug));
  color: var(--accent);
}
</style>
