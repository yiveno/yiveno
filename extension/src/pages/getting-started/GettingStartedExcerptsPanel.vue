<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { openRecallSidePanelFromExtensionPage } from '@/infrastructure/browser/side-panel'
import { t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import { listMemoryItems } from '@/infrastructure/messaging/background-client'
import {
  readExcerptCaptureCount,
  writeRecallPrefill
} from '@/infrastructure/storage/first-recall-onboarding-storage'
import { markInstallOnboardingDone } from '@/infrastructure/storage/install-onboarding-storage'
import AppButton from '@/ui/AppButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { openGettingStartedRecallShell } from '@/pages/getting-started/getting-started-actions'
import {
  deriveGettingStartedExcerptPhase,
  shouldRefreshGettingStartedProgress,
  type GettingStartedVaultPhase
} from '@/pages/getting-started/getting-started-progress'
import GettingStartedPassage from '@/pages/getting-started/GettingStartedPassage.vue'
import GettingStartedRecallPanel from '@/pages/getting-started/GettingStartedRecallPanel.vue'
import { useGettingStartedInPageRecall } from '@/pages/getting-started/use-getting-started-in-page-recall'

defineOptions({ name: 'GettingStartedExcerptsPanel' })

/** 库存探测三态：首帧 loading 定版壳，禁 empty 演示文换脸；失败不装空。 */
const inventoryLoadState = ref<'loading' | 'ready' | 'error'>('loading')
const inventoryLoadError = ref('')
const vaultPhase = ref<GettingStartedVaultPhase>('ready')
/** Try it 开壳失败时的可见提示 */
const trySidePanelError = ref('')
/** Try it 开壳 busy（防重复；真实成功关页或失败后清） */
const trySidePanelBusy = ref(false)
/** 定稿示意 clue（Things we miss · 意义/感觉印象，非细节拼盘） */
const oralClues = computed(() => [t('getting_started_sample_clue')])
const sourceUnlocked = computed(() => true)

let pollTimer: ReturnType<typeof setInterval> | null = null

const {
  clueDraft,
  recallBusy,
  recallError,
  primaryCard,
  secondaryCard,
  emptyKind,
  recallDone,
  syncRecallDoneFlag,
  handleSubmitClue,
  handleOpenCard,
  handleFoundYes
} = useGettingStartedInPageRecall({
  vaultPhase,
  sourceUnlocked,
  logLabel: '摘录'
})

async function refreshExcerpts(): Promise<void> {
  const wasReady = inventoryLoadState.value === 'ready'
  if (!wasReady) {
    inventoryLoadState.value = 'loading'
  }
  inventoryLoadError.value = ''
  let excerptCount = 0

  try {
    const [listRes, count] = await Promise.all([
      listMemoryItems({ type: 'text_excerpt', limit: 1 }),
      readExcerptCaptureCount()
    ])
    excerptCount = count
    if (!listRes.ok) {
      inventoryLoadState.value = 'error'
      inventoryLoadError.value = t('getting_started_excerpts_load_failed')
      logger.warn('Onboarding', '摘录库存探测失败', { errorCode: listRes.errorCode })
      return
    }
    if ('items' in listRes) {
      excerptCount = Math.max(excerptCount, listRes.total, listRes.items.length)
    }
  } catch (error) {
    inventoryLoadState.value = 'error'
    inventoryLoadError.value = t('getting_started_excerpts_load_failed')
    logger.warn('Onboarding', '摘录库存探测异常', { error })
    return
  }

  vaultPhase.value = deriveGettingStartedExcerptPhase(excerptCount)
  inventoryLoadState.value = 'ready'
  await syncRecallDoneFlag()
}

/** Try it：预填定稿 clue → 开 Side Panel → 结束引导（与书签 tab 同出口）。 */
async function handleTrySidePanel(clue: string): Promise<void> {
  const trimmed = clue.trim()
  if (!trimmed || trySidePanelBusy.value) {
    return
  }
  trySidePanelBusy.value = true
  trySidePanelError.value = ''
  try {
    // 先开火开壳，再落 done + 预填（禁止先 await storage 丢手势）
    await openGettingStartedRecallShell({
      openShell: () => openRecallSidePanelFromExtensionPage(),
      markDone: () => markInstallOnboardingDone(),
      writePrefill: () => writeRecallPrefill(trimmed)
    })
    logger.info('Onboarding', 'GS 摘录 Try it 已开 Side Panel 并预填', {
      cluePreview: trimmed.slice(0, 48)
    })
    window.close()
  } catch (error) {
    logger.warn('Onboarding', 'GS 摘录 Try it 开壳失败', { error })
    trySidePanelError.value = t('getting_started_open_side_panel_failed')
  } finally {
    trySidePanelBusy.value = false
  }
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (!shouldRefreshGettingStartedProgress(changes, areaName)) {
    return
  }
  void refreshExcerpts()
}

function handleDocumentVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    void refreshExcerpts()
  }
}

onMounted(() => {
  void refreshExcerpts()
  chrome.storage.onChanged.addListener(handleStorageChanged)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
  pollTimer = setInterval(() => {
    if (inventoryLoadState.value === 'ready' && vaultPhase.value === 'empty') {
      void refreshExcerpts()
    }
  }, 2000)
})

onUnmounted(() => {
  chrome.storage.onChanged.removeListener(handleStorageChanged)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
})
</script>

<template>
  <div class="gs-excerpts">
    <!-- G3：首帧定版壳；失败诚实报错；ready 后再出演示文/召回区 -->
    <!-- DEF-25：loading 镜像 Passage 字号/导语/选文卡/按钮，禁 title 小字号推低 Continue -->
    <template v-if="inventoryLoadState === 'loading'">
      <div class="gs-excerpts__pending" aria-hidden="true">
        <div class="gs-excerpts__pending-intro">
          <h2 class="gs-excerpts__pending-title">{{ t('getting_started_excerpts_heading') }}</h2>
          <p class="gs-excerpts__pending-lead">{{ t('getting_started_excerpt_empty_body') }}</p>
          <p class="gs-excerpts__pending-lead">{{ t('getting_started_passage_lead') }}</p>
        </div>
        <div class="gs-excerpts__pending-body">
          <div class="gs-excerpts__value-slot gs-excerpts__value-slot--line" />
          <div class="gs-excerpts__value-slot gs-excerpts__value-slot--line" />
          <div
            class="gs-excerpts__value-slot gs-excerpts__value-slot--line gs-excerpts__value-slot--line-short"
          />
        </div>
        <div class="gs-excerpts__pending-actions">
          <div class="gs-excerpts__value-slot gs-excerpts__value-slot--cta" />
        </div>
      </div>
      <p class="gs-excerpts__visually-hidden" role="status">
        {{ t('getting_started_consent_progress_indeterminate') }}
      </p>
    </template>

    <div v-else-if="inventoryLoadState === 'error'" class="gs-excerpts__error-block" role="alert">
      <p class="gs-excerpts__error">
        {{ inventoryLoadError || t('getting_started_excerpts_load_failed') }}
      </p>
      <AppButton
        type="button"
        variant="tonal"
        :title="t('getting_started_consent_retry')"
        :aria-label="t('getting_started_consent_retry')"
        @click="refreshExcerpts"
      >
        <AppIcon name="refresh" size="18px" />
        {{ t('detail_retry') }}
      </AppButton>
    </div>

    <template v-else>
      <GettingStartedPassage v-if="vaultPhase === 'empty'" />

      <template v-else>
        <GettingStartedRecallPanel
          v-model:clue="clueDraft"
          clue-input-id="gs-recall-clue-excerpts"
          :section-aria-label="t('getting_started_excerpt_recall_aria')"
          :vault-phase="vaultPhase"
          :suggestions="[]"
          :oral-clues="oralClues"
          :busy="recallBusy"
          :error="recallError"
          :primary-card="primaryCard"
          :secondary-card="secondaryCard"
          :recall-done="recallDone"
          :empty-kind="emptyKind"
          :try-side-panel-busy="trySidePanelBusy"
          @submit="handleSubmitClue"
          @open-card="handleOpenCard"
          @found-yes="handleFoundYes"
          @try-side-panel="handleTrySidePanel"
        />
        <p v-if="trySidePanelError" class="gs-excerpts__error" role="alert">
          {{ trySidePanelError }}
        </p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.gs-excerpts {
  display: grid;
  gap: var(--space-md);
}

.gs-excerpts__pending {
  display: grid;
  gap: var(--space-sm);
}

.gs-excerpts__pending-intro {
  display: grid;
  gap: var(--space-2xs);
}

.gs-excerpts__pending-title {
  margin: 0;

  /* 与 .gs-passage__title 同字号，禁 --text-body 矮一截 */
  font-size: var(--text-title);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  color: var(--on-surface);
}

.gs-excerpts__pending-lead {
  max-width: 42ch;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.gs-excerpts__pending-body {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-card);
}

.gs-excerpts__pending-actions {
  display: grid;
  justify-items: start;
}

.gs-excerpts__value-slot {
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
}

.gs-excerpts__value-slot--line {
  width: 100%;
  height: calc(var(--text-body) * var(--leading-relaxed));
}

.gs-excerpts__value-slot--line-short {
  width: 62%;
}

.gs-excerpts__value-slot--cta {
  width: 9.5rem;
  height: 2.5rem;
}

.gs-excerpts__visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
  overflow: hidden;
  clip-path: inset(50%);
}

.gs-excerpts__error-block {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

.gs-excerpts__error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--danger);
}
</style>
