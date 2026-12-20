<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import {
  getChromeBookmarkImportPercent,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state'
import { parseChromeBookmarkTreeChangedMessage } from '@/core/messaging/ui-messages'
import { tChromeBookmarkImportError, tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import {
  fetchBookmarkVaultTree,
  fetchChromeBookmarkImportStatus,
  fetchColdStartStatus,
  fetchUserSettings,
  generateGettingStartedClueSamplesMessage,
  updateUserSettings
} from '@/infrastructure/messaging/background-client'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { openRecallSidePanelFromExtensionPage } from '@/infrastructure/browser/side-panel'
import { openGettingStartedRecallShell } from '@/pages/getting-started/getting-started-actions'
import {
  readFirstRecallOpenDone,
  writeRecallPrefill
} from '@/infrastructure/storage/first-recall-onboarding-storage'
import { markInstallOnboardingDone } from '@/infrastructure/storage/install-onboarding-storage'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import {
  deriveGettingStartedProgress,
  isGettingStartedInventorySettling,
  resolveGettingStartedConsentUiPhase,
  shouldRefreshGettingStartedProgress,
  type GettingStartedVaultPhase
} from '@/pages/getting-started/getting-started-progress'
import GettingStartedRecallPanel from '@/pages/getting-started/GettingStartedRecallPanel.vue'
import { useGettingStartedInPageRecall } from '@/pages/getting-started/use-getting-started-in-page-recall'

defineOptions({ name: 'GettingStartedBookmarksPanel' })

const props = withDefaults(
  defineProps<{
    /** 授权卡旁「不同步，继续」文案（仅 need_consent）。 */
    skipContinueLabel?: string
    skipContinueBusy?: boolean
  }>(),
  {
    skipContinueLabel: '',
    skipContinueBusy: false
  }
)

const emit = defineEmits<{
  /** 授权卡旁软出口：不同步并继续进产品 */
  skipContinue: []
  /** 切到摘录 tab 试演示句（不 mark done、不 skip continue） */
  showExcerpts: []
}>()

/**
 * 书签同步是否开启（ADR-031 单一开关；与 settings.chromeBookmarkSyncEnabled 同步）。
 * ingest 由 handler 连带，本页不另轨。
 */
const bookmarkConsent = ref(false)
/**
 * 本机快照是否已定授权拓扑（DEF-24）：
 * true 后 loading 可走授权短卡，禁未授权大卡猜态。
 */
const consentTopologyKnown = ref(false)
/** 设置读取三态：首帧 loading 定版壳，禁未授权误导态换脸。 */
const consentLoadState = ref<'loading' | 'ready' | 'error'>('loading')
const consentLoadError = ref('')
const consentBusy = ref(false)
const consentError = ref('')
/** Try it 开壳失败时的可见提示 */
const trySidePanelError = ref('')
/** Try it 开壳 busy（防重复） */
const trySidePanelBusy = ref(false)
/** 未同意前不展示召回区。 */
const vaultPhase = ref<GettingStartedVaultPhase>('ready')
const oralClues = ref<string[]>([])
const oralCluesGenerating = ref(false)
const importState = ref<ChromeBookmarkImportState | null>(null)

const consentDetailKeys = [
  'getting_started_consent_detail_what',
  'getting_started_consent_detail_local',
  'getting_started_consent_detail_control'
] as const

let inventoryPollTimer: ReturnType<typeof setInterval> | null = null
let oralCluesRequestId = 0
let lastOralCluesPhase: GettingStartedVaultPhase | null = null

const sourceUnlocked = computed(() => bookmarkConsent.value)

const importPercent = computed(() => {
  if (!importState.value) {
    return undefined
  }
  if (!importState.value.totalCount || importState.value.totalCount <= 0) {
    return importState.value.status === 'completed' ? 1 : undefined
  }
  return getChromeBookmarkImportPercent(importState.value) / 100
})

/**
 * 授权卡 UI 阶段：征求 → 同步中 → 已授权 → 失败可重试。
 * 关同步只能去 Settings，本页不做 toggle。
 */
/** 同步失败正文：有结构化 errorCode 则用诚实归因，否则 GS 通用兜底。 */
const consentFailedBody = computed(() => {
  const code = importState.value?.errorCode
  if (code) {
    return tChromeBookmarkImportError(code)
  }
  return t('getting_started_consent_failed_body')
})

const consentUiPhase = computed(() =>
  resolveGettingStartedConsentUiPhase({
    bookmarkConsent: bookmarkConsent.value,
    importStatus: importState.value?.status ?? null
  })
)

const showRecall = computed(
  () =>
    bookmarkConsent.value &&
    (consentUiPhase.value === 'authorized' || consentUiPhase.value === 'failed')
)

const importDetailLine = computed(() => {
  const state = importState.value
  if (!state) {
    return t('getting_started_consent_progress_indeterminate')
  }
  if (state.totalCount && state.totalCount > 0) {
    return t('getting_started_consent_progress_detail', [
      String(state.importedCount),
      String(state.totalCount)
    ])
  }
  if (state.status === 'completed') {
    return t('getting_started_consent_progress_detail', [
      String(state.importedCount),
      String(Math.max(state.importedCount, 1))
    ])
  }
  return t('getting_started_consent_progress_indeterminate')
})

const {
  clueDraft,
  recallBusy,
  recallError,
  primaryCard,
  secondaryCard,
  emptyKind,
  recallDone,
  syncRecallDoneFlag,
  clearResults,
  handleSubmitClue,
  handleOpenCard,
  handleFoundYes
} = useGettingStartedInPageRecall({
  vaultPhase,
  sourceUnlocked,
  logLabel: '书签'
})

/**
 * 本机 chrome.storage 快照首帧定授权拓扑（DEF-24）：
 * 拓扑可定、不冒充库存/导入进度；SW fetchUserSettings 再校正。
 */
async function hydrateConsentTopologyFromLocalSnapshot(): Promise<void> {
  try {
    const settings = await getUserSettings()
    bookmarkConsent.value = settings.chromeBookmarkSyncEnabled === true
    consentTopologyKnown.value = true
    logger.info('Onboarding', 'GS 书签授权拓扑已本机定版', {
      bookmarkConsent: bookmarkConsent.value
    })
  } catch (error) {
    // 快照失败不挡主路径；仍等 loadConsentFromSettings
    logger.warn('Onboarding', 'GS 书签授权拓扑本机快照失败（保持 loading）', { error })
  }
}

async function loadConsentFromSettings(): Promise<void> {
  consentLoadState.value = 'loading'
  consentLoadError.value = ''
  try {
    const response = await fetchUserSettings()
    if (!response.ok) {
      consentLoadState.value = 'error'
      consentLoadError.value = tSettingsError(response.errorCode)
      logger.warn('Onboarding', '读取书签同步设置失败', { errorCode: response.errorCode })
      return
    }
    // 单一开关：只认 sync（ingest 为 handler 连带门闩）
    bookmarkConsent.value = response.settings.chromeBookmarkSyncEnabled
    consentTopologyKnown.value = true
    consentLoadState.value = 'ready'
  } catch (error) {
    logger.warn('Onboarding', '读取书签同步设置异常', { error })
    consentLoadState.value = 'error'
    consentLoadError.value = t('getting_started_consent_load_failed')
  }
}

/** 明示开启书签同步（handler 连带 ingest + ensure + 挂监听）。失败可再点重试。 */
async function handleAuthorize(): Promise<void> {
  if (consentBusy.value) {
    return
  }
  consentBusy.value = true
  consentError.value = ''
  try {
    const response = await updateUserSettings({ chromeBookmarkSyncEnabled: true })
    if (!response.ok) {
      consentError.value = tSettingsError(response.errorCode)
      logger.warn('Onboarding', '开启书签同步失败', { errorCode: response.errorCode })
      return
    }
    bookmarkConsent.value = response.settings.chromeBookmarkSyncEnabled
    logger.info('Onboarding', '书签同步已开启，开始全量对齐', { enabled: bookmarkConsent.value })
    if (bookmarkConsent.value) {
      vaultPhase.value = 'importing'
      void refreshInventory()
    }
  } catch (error) {
    consentError.value = t('getting_started_consent_failed')
    logger.warn('Onboarding', '开启书签同步异常', { error })
  } finally {
    consentBusy.value = false
  }
}

async function refreshInventory(): Promise<void> {
  if (!bookmarkConsent.value) {
    oralClues.value = []
    oralCluesGenerating.value = false
    vaultPhase.value = 'ready'
    importState.value = null
    lastOralCluesPhase = null
    return
  }

  let bookmarkCount = 0
  let coldStartStatus: string | null = null
  let coldStartStage: string | null = null
  let importStatus: string | null = null

  try {
    const [treeRes, coldRes, importRes] = await Promise.all([
      fetchBookmarkVaultTree(),
      fetchColdStartStatus(),
      fetchChromeBookmarkImportStatus()
    ])

    if (treeRes.ok) {
      bookmarkCount = treeRes.bookmarkCount
    }

    if (coldRes.ok && coldRes.state) {
      coldStartStatus = coldRes.state.status
      coldStartStage = coldRes.state.stage
      if (bookmarkCount === 0 && typeof coldRes.state.importImportedCount === 'number') {
        bookmarkCount = Math.max(bookmarkCount, coldRes.state.importImportedCount)
      }
    }

    if (importRes.ok) {
      importState.value = importRes.state
      if (importRes.state) {
        importStatus = importRes.state.status
        if (bookmarkCount === 0) {
          bookmarkCount = Math.max(bookmarkCount, importRes.state.importedCount)
        }
      }
    }
  } catch (error) {
    logger.warn('Onboarding', '书签库存探测失败（保持上一帧）', { error })
  }

  const firstRecallOpenDone = await readFirstRecallOpenDone()
  const progress = deriveGettingStartedProgress({
    bookmarkCount,
    firstRecallOpenDone,
    inventorySettling: isGettingStartedInventorySettling({
      coldStartStatus,
      coldStartStage,
      importStatus
    })
  })
  recallDone.value = progress.recallDone
  vaultPhase.value = progress.vaultPhase

  if (progress.vaultPhase === 'ready') {
    void loadOralCluesIfNeeded()
  } else {
    oralClues.value = []
    oralCluesGenerating.value = false
    lastOralCluesPhase = progress.vaultPhase
  }
}

/** 库 ready 后请求一次示意 clue（session 缓存命中则不烧配额）。 */
async function loadOralCluesIfNeeded(): Promise<void> {
  if (oralCluesGenerating.value) {
    return
  }
  if (lastOralCluesPhase === 'ready' && oralClues.value.length > 0) {
    return
  }
  lastOralCluesPhase = 'ready'
  const requestId = ++oralCluesRequestId
  oralCluesGenerating.value = true
  try {
    const response = await generateGettingStartedClueSamplesMessage({
      fallbackClue: t('getting_started_sample_clue_fallback')
    })
    if (requestId !== oralCluesRequestId) {
      return
    }
    if (response.ok && response.clues.length > 0) {
      oralClues.value = response.clues
      logger.info('Onboarding', 'GS 示意 clue 已就绪', {
        origin: response.origin,
        fromCache: response.fromCache,
        clueCount: response.clues.length
      })
    } else {
      oralClues.value = []
      logger.warn('Onboarding', 'GS 示意 clue 无结果', {
        ok: response.ok,
        errorCode: response.ok ? null : response.errorCode
      })
    }
  } catch (error) {
    if (requestId === oralCluesRequestId) {
      oralClues.value = []
    }
    logger.warn('Onboarding', 'GS 示意 clue 请求异常', { error })
  } finally {
    if (requestId === oralCluesRequestId) {
      oralCluesGenerating.value = false
    }
  }
}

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
    logger.info('Onboarding', 'GS Try it 已开 Side Panel 并预填', {
      cluePreview: trimmed.slice(0, 48)
    })
    window.close()
  } catch (error) {
    logger.warn('Onboarding', 'GS Try it 开壳失败', { error })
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
  if (bookmarkConsent.value) {
    void refreshInventory()
  } else {
    void syncRecallDoneFlag()
  }
}

function handleDocumentVisibilityChange(): void {
  if (document.visibilityState === 'visible' && bookmarkConsent.value) {
    void refreshInventory()
  }
}

function handleUiPushMessage(message: unknown): void {
  if (!parseChromeBookmarkTreeChangedMessage(message)) {
    return
  }
  if (bookmarkConsent.value) {
    void refreshInventory()
  }
}

function startInventoryPolling(): void {
  stopInventoryPolling()
  inventoryPollTimer = setInterval(() => {
    if (!bookmarkConsent.value) {
      return
    }
    if (consentUiPhase.value === 'importing' || vaultPhase.value === 'importing') {
      void refreshInventory()
    }
  }, 800)
}

function stopInventoryPolling(): void {
  if (inventoryPollTimer !== null) {
    clearInterval(inventoryPollTimer)
    inventoryPollTimer = null
  }
}

// 挂载前尽早读本机快照，缩短授权大卡 → 短卡空窗（DEF-24）
void hydrateConsentTopologyFromLocalSnapshot()

onMounted(() => {
  void (async () => {
    await loadConsentFromSettings()
    await syncRecallDoneFlag()
    if (bookmarkConsent.value) {
      await refreshInventory()
    } else {
      clearResults()
    }
  })()
  startInventoryPolling()
  chrome.storage.onChanged.addListener(handleStorageChanged)
  chrome.runtime.onMessage.addListener(handleUiPushMessage)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
})

onUnmounted(() => {
  stopInventoryPolling()
  chrome.storage.onChanged.removeListener(handleStorageChanged)
  chrome.runtime.onMessage.removeListener(handleUiPushMessage)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
})
</script>

<template>
  <div class="gs-bookmarks">
    <section class="gs-bookmarks__consent" :aria-label="t('getting_started_consent_aria')">
      <!-- G2 / DEF-24：本机拓扑定版；授权短卡 vs 未授权大卡，禁猜未授权换脸 -->
      <template v-if="consentLoadState === 'loading'">
        <div
          v-if="consentTopologyKnown && bookmarkConsent"
          class="gs-bookmarks__consent-copy gs-bookmarks__consent-copy--pending"
          aria-hidden="true"
        >
          <h2 class="gs-bookmarks__consent-title">
            {{ t('getting_started_consent_authorized_title') }}
          </h2>
          <p class="gs-bookmarks__consent-body">
            {{ t('getting_started_consent_authorized_body') }}
          </p>
        </div>
        <div
          v-else
          class="gs-bookmarks__consent-copy gs-bookmarks__consent-copy--pending"
          aria-hidden="true"
        >
          <h2 class="gs-bookmarks__consent-title">{{ t('getting_started_consent_title') }}</h2>
          <p class="gs-bookmarks__consent-body">{{ t('getting_started_consent_body') }}</p>
          <ul class="gs-bookmarks__consent-details">
            <li v-for="key in consentDetailKeys" :key="key">{{ t(key) }}</li>
          </ul>
          <div class="gs-bookmarks__value-slot gs-bookmarks__value-slot--cta" />
        </div>
        <p class="gs-bookmarks__visually-hidden" role="status">
          {{ t('getting_started_consent_progress_indeterminate') }}
        </p>
      </template>

      <template v-else-if="consentLoadState === 'error'">
        <div class="gs-bookmarks__consent-copy" role="alert">
          <h2 class="gs-bookmarks__consent-title">
            {{ t('getting_started_consent_failed_title') }}
          </h2>
          <p class="gs-bookmarks__consent-body">
            {{ consentLoadError || t('getting_started_consent_load_failed') }}
          </p>
          <AppIconButton
            type="button"
            class="gs-bookmarks__consent-cta"
            :disabled="consentBusy"
            :title="t('getting_started_consent_retry')"
            :aria-label="t('getting_started_consent_retry')"
            @click="loadConsentFromSettings"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>
        </div>
      </template>

      <template v-else-if="consentUiPhase === 'need_consent'">
        <div class="gs-bookmarks__consent-copy">
          <h2 class="gs-bookmarks__consent-title">{{ t('getting_started_consent_title') }}</h2>
          <p class="gs-bookmarks__consent-body">{{ t('getting_started_consent_body') }}</p>
          <ul class="gs-bookmarks__consent-details">
            <li v-for="key in consentDetailKeys" :key="key">{{ t(key) }}</li>
          </ul>
          <p v-if="consentError" class="gs-bookmarks__consent-error" role="alert">
            {{ consentError }}
          </p>
          <AppButtonGroup class="gs-bookmarks__consent-actions" align="center">
            <AppButton
              type="button"
              variant="filled"
              class="gs-bookmarks__consent-cta"
              :busy="consentBusy"
              :busy-label="t('settings_privacy_working')"
              :disabled="props.skipContinueBusy"
              @click="handleAuthorize"
            >
              {{ t('getting_started_consent_cta') }}
            </AppButton>
            <AppButton
              v-if="props.skipContinueLabel"
              type="button"
              variant="text"
              class="gs-bookmarks__consent-skip"
              :busy="props.skipContinueBusy"
              :busy-label="t('getting_started_opening_side_panel')"
              :disabled="consentBusy"
              @click="emit('skipContinue')"
            >
              {{ props.skipContinueLabel }}
            </AppButton>
            <AppButton
              type="button"
              variant="text"
              class="gs-bookmarks__consent-demo"
              :disabled="consentBusy || props.skipContinueBusy"
              @click="emit('showExcerpts')"
            >
              {{ t('getting_started_try_demo_line') }}
            </AppButton>
          </AppButtonGroup>
        </div>
      </template>

      <template v-else-if="consentUiPhase === 'importing'">
        <div class="gs-bookmarks__consent-copy" role="status" aria-live="polite">
          <h2 class="gs-bookmarks__consent-title">
            {{ t('getting_started_consent_importing_title') }}
          </h2>
          <p class="gs-bookmarks__consent-body">
            {{ t('getting_started_consent_importing_body') }}
          </p>
          <p class="gs-bookmarks__consent-detail">{{ importDetailLine }}</p>
          <AppLinearProgress
            v-if="importPercent !== undefined"
            class="gs-bookmarks__consent-bar"
            :value="importPercent"
            :sheen="true"
            :aria-label="t('getting_started_consent_progress_aria')"
          />
          <AppSpinner
            v-else
            class="gs-bookmarks__consent-spinner"
            size="var(--text-body)"
            :aria-label="t('getting_started_consent_progress_aria')"
          />
        </div>
      </template>

      <template v-else-if="consentUiPhase === 'failed'">
        <div class="gs-bookmarks__consent-copy">
          <h2 class="gs-bookmarks__consent-title">
            {{ t('getting_started_consent_failed_title') }}
          </h2>
          <p class="gs-bookmarks__consent-body">{{ consentFailedBody }}</p>
          <AppIconButton
            type="button"
            class="gs-bookmarks__consent-cta"
            :disabled="consentBusy"
            :title="t('getting_started_consent_retry')"
            :aria-label="t('getting_started_consent_retry')"
            @click="handleAuthorize"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>
        </div>
      </template>

      <template v-else>
        <div class="gs-bookmarks__consent-copy">
          <h2 class="gs-bookmarks__consent-title">
            {{ t('getting_started_consent_authorized_title') }}
          </h2>
          <p class="gs-bookmarks__consent-body">
            {{ t('getting_started_consent_authorized_body') }}
          </p>
        </div>
      </template>
    </section>

    <div v-if="showRecall" class="gs-bookmarks__recall">
      <GettingStartedRecallPanel
        v-model:clue="clueDraft"
        clue-input-id="gs-recall-clue-bookmarks"
        :section-aria-label="t('getting_started_recall_card_aria')"
        :vault-phase="vaultPhase"
        :suggestions="[]"
        :oral-clues="oralClues"
        :oral-clues-generating="oralCluesGenerating"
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
      <p v-if="trySidePanelError" class="gs-bookmarks__consent-error" role="alert">
        {{ trySidePanelError }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.gs-bookmarks {
  display: grid;
  gap: var(--space-lg);
}

.gs-bookmarks__consent {
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-card);
}

.gs-bookmarks__consent-copy {
  display: grid;
  gap: var(--space-sm);
  min-width: 0;
  justify-items: start;
}

.gs-bookmarks__value-slot {
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
}

.gs-bookmarks__value-slot--cta {
  width: 9.5rem;
  height: 2.5rem;

  /* 与 .gs-bookmarks__consent-actions 同顶距，禁 loading→need_consent +4px */
  margin-top: var(--space-2xs);
}

.gs-bookmarks__visually-hidden {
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

.gs-bookmarks__consent-title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
}

.gs-bookmarks__consent-body,
.gs-bookmarks__consent-detail {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  text-wrap: pretty;
}

.gs-bookmarks__consent-details {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  padding-left: 1.15em;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  text-wrap: pretty;
}

.gs-bookmarks__consent-error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--danger);
}

.gs-bookmarks__consent-actions {
  margin-top: var(--space-2xs);
}

.gs-bookmarks__consent-cta,
.gs-bookmarks__consent-skip {
  margin: 0;
}

.gs-bookmarks__consent-bar {
  width: 100%;
  max-width: 100%;
  margin-top: var(--space-2xs);
}

.gs-bookmarks__consent-spinner {
  display: inline-flex;
  margin-top: var(--space-2xs);
  min-height: calc(var(--text-body) * var(--leading-snug));
  color: var(--accent);
}

.gs-bookmarks__recall {
  margin: 0;
}
</style>
