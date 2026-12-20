<script setup lang="ts">
/**
 * Vault 摘录区：存量 https 图一键修复条。
 * 定高槽位——有/无内容同几何，禁推挤列表；计数为 0 时槽空（无可见文案）。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import {
  cancelExcerptMediaRepair,
  getExcerptMediaRepairInventory,
  getExcerptMediaRepairProgress,
  startExcerptMediaRepair
} from '@/infrastructure/messaging/background-client'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import AppButton from '@/ui/AppButton.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import { logger } from '@/infrastructure/logging/logger'

defineOptions({ name: 'VaultExcerptMediaRepairBar' })

/** 修复作业进度轮询间隔。 */
const PROGRESS_POLL_MS = 2_000 as const
/** idle 且仍有未入库图时，盘点轮询间隔（靠 meta 指纹失效拿新数）。 */
const INVENTORY_POLL_MS = 3_000 as const

type Phase = 'idle' | 'running' | 'summary'

const excerptCount = ref(0)
const imageCount = ref(0)
const phase = ref<Phase>('idle')
const busy = ref(false)
const completed = ref(0)
const failed = ref(0)
const remaining = ref(0)
const total = ref(0)
const goneCount = ref(0)
const authRequiredCount = ref(0)
const failureSummary = ref('')

let progressPollTimer: ReturnType<typeof setInterval> | null = null
let inventoryPollTimer: ReturnType<typeof setInterval> | null = null

const showContent = computed(
  () => excerptCount.value > 0 || phase.value === 'running' || phase.value === 'summary'
)

/** 真计数条：total>0 时 0–1；否则 null（旁侧 spinner）。 */
const progressValue = computed((): number | null => {
  if (total.value <= 0) {
    return null
  }
  const done = completed.value + failed.value
  return Math.min(1, done / total.value)
})

function stopInventoryPoll(): void {
  if (inventoryPollTimer != null) {
    clearInterval(inventoryPollTimer)
    inventoryPollTimer = null
  }
}

/** 计数大于零且非修复运行中 → 轮询盘点；否则停。 */
function syncInventoryPoll(): void {
  const needsPoll = phase.value !== 'running' && (excerptCount.value > 0 || imageCount.value > 0)
  if (!needsPoll) {
    stopInventoryPoll()
    return
  }
  if (inventoryPollTimer != null) {
    return
  }
  inventoryPollTimer = setInterval(() => {
    void refreshInventory(false)
  }, INVENTORY_POLL_MS)
}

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
    syncInventoryPoll()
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
      stopInventoryPoll()
      return
    }
    if (res.status === 'completed' || res.status === 'cancelled') {
      stopProgressPoll()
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
      stopProgressPoll()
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

function startProgressPoll(): void {
  stopProgressPoll()
  stopInventoryPoll()
  progressPollTimer = setInterval(() => {
    void refreshProgress()
  }, PROGRESS_POLL_MS)
}

function stopProgressPoll(): void {
  if (progressPollTimer != null) {
    clearInterval(progressPollTimer)
    progressPollTimer = null
  }
}

async function handleRepairClick(): Promise<void> {
  if (busy.value || phase.value === 'running') {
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
    startProgressPoll()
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

function handleVaultRevisionChanged(
  changes: { [key: string]: chrome.storage.StorageChange },
  areaName: string
): void {
  if (areaName !== 'local') {
    return
  }
  if (!(MEMORY_VAULT_REVISION_LOCAL_KEY in changes)) {
    return
  }
  if (phase.value === 'running') {
    return
  }
  void refreshInventory(true)
}

onMounted(() => {
  void (async () => {
    await refreshInventory()
    const progress = await getExcerptMediaRepairProgress()
    if (progress.ok && progress.status === 'running') {
      phase.value = 'running'
      busy.value = true
      startProgressPoll()
      await refreshProgress()
    }
  })()
  // 单测 / 无扩展宿主时可能无 chrome；勿抛错拖垮 Vault 保活测试
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(handleVaultRevisionChanged)
  }
})

onUnmounted(() => {
  stopProgressPoll()
  stopInventoryPoll()
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.removeListener(handleVaultRevisionChanged)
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
    :data-phase="phase"
  >
    <div
      v-if="phase === 'idle'"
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
      v-else-if="phase === 'running'"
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
      <AppIconButton
        type="button"
        data-testid="vault-excerpt-media-repair-cancel"
        :title="t('vault_excerpt_media_repair_cancel')"
        :aria-label="t('vault_excerpt_media_repair_cancel')"
        @click="handleCancelClick"
      >
        <AppIcon name="close" size="18px" />
      </AppIconButton>
    </div>

    <div
      v-else-if="phase === 'summary'"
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
  color: var(--accent);
  min-height: calc(var(--text-body) * var(--leading-snug));
}
</style>
