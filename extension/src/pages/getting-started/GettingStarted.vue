<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'

import { openRecallSidePanelFromExtensionPage } from '@/infrastructure/browser/side-panel'
import { openGettingStartedRecallShell } from '@/pages/getting-started/getting-started-actions'
import { t } from '@/infrastructure/i18n/t'
import { logger } from '@/infrastructure/logging/logger'
import { fetchUserSettings } from '@/infrastructure/messaging/background-client'
import { readExcerptCaptureCount } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { writeBookmarkImportSkipped } from '@/infrastructure/storage/bookmark-import-decision-storage'
import { markInstallOnboardingDone } from '@/infrastructure/storage/install-onboarding-storage'
import AppButton from '@/ui/AppButton.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppSectionTabs from '@/ui/AppSectionTabs.vue'
import { GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS } from '@/pages/getting-started/getting-started-scroll-jump-inset'
import type { AppSectionTabItem } from '@/ui/AppSectionTabs.vue'
import GettingStartedBookmarksPanel from '@/pages/getting-started/GettingStartedBookmarksPanel.vue'
import GettingStartedExcerptsPanel from '@/pages/getting-started/GettingStartedExcerptsPanel.vue'
import { shouldRefreshGettingStartedProgress } from '@/pages/getting-started/getting-started-progress'
import { resolveGettingStartedExitVisibility } from '@/pages/getting-started/getting-started-exit-visibility'
import {
  DEFAULT_GETTING_STARTED_TAB,
  type GettingStartedTabId
} from '@/pages/getting-started/getting-started-tabs'

defineOptions({ name: 'GettingStartedPage' })

const activeTab = ref<GettingStartedTabId>(DEFAULT_GETTING_STARTED_TAB)
/** 已开启书签同步或已有摘录 → 强出口文案；否则弱出口 */
const hasVaultSeed = ref(false)
/** Continue 种子探测是否已 settle（成功或失败）；settle 前按钮禁用且不翻文案 */
const seedKnown = ref(false)
const continueBusy = ref(false)
/** Continue 开壳失败时的可见提示（footer 与 skip-continue 共用） */
const continueError = ref('')

const sectionTabsId = useId()
const panelId = `${sectionTabsId}-panel`
const activeTabButtonId = computed(() => `${sectionTabsId}-tab-${activeTab.value}`)

const tabItems = computed<AppSectionTabItem[]>(() => [
  { id: 'bookmarks', label: t('getting_started_tab_bookmarks') },
  { id: 'excerpts', label: t('getting_started_tab_excerpts') }
])

/** 强/弱两文案（定宽用；与 locale 同步）。 */
const continueLabelStrong = computed(() => t('getting_started_continue'))
const continueLabelWeak = computed(() => t('getting_started_continue_without'))

/**
 * seedKnown 前固定弱出口（不提前翻强）；settle 后一次切到真实文案。
 * 探测失败保持弱出口（hasVaultSeed 未改）。
 */
const continueLabel = computed(() => {
  if (!seedKnown.value) {
    return continueLabelWeak.value
  }
  return hasVaultSeed.value ? continueLabelStrong.value : continueLabelWeak.value
})

/** footer 恒显；授权卡旁 skip 不同时双显（弱出口留在 footer）。 */
const exitVisibility = resolveGettingStartedExitVisibility()
const showFooterContinue = computed(() => exitVisibility.showFooterContinue)

/** 授权卡弱出口：与 footer 互斥，恒不双显。 */
const skipContinueLabel = computed(() =>
  exitVisibility.showAuthCardSkipContinue ? continueLabelWeak.value : ''
)

function onTabUpdate(id: string): void {
  if (id === 'bookmarks' || id === 'excerpts') {
    activeTab.value = id
  }
}

async function refreshContinueState(): Promise<void> {
  try {
    const [settingsRes, excerptCount] = await Promise.all([
      fetchUserSettings(),
      readExcerptCaptureCount()
    ])
    // ADR-031：书签库种以 sync 权威（ingest 为连带门闩）
    const bookmarksOn = settingsRes.ok ? settingsRes.settings.chromeBookmarkSyncEnabled : false
    hasVaultSeed.value = bookmarksOn || excerptCount > 0
  } catch (error) {
    logger.warn('Onboarding', 'GS Continue 状态探测失败（保持上一帧）', { error })
  } finally {
    seedKnown.value = true
  }
}

/** 软出口：结束引导并开 Side Panel（不挡未导入用户）。 */
async function handleContinue(): Promise<void> {
  if (!seedKnown.value || continueBusy.value) {
    return
  }
  continueBusy.value = true
  continueError.value = ''
  try {
    // 先开火开壳，再落 done（禁止先 await storage 丢手势）；Panel mount 前 done 通常已写完
    await openGettingStartedRecallShell({
      openShell: () => openRecallSidePanelFromExtensionPage(),
      markDone: () => markInstallOnboardingDone()
    })
    logger.info('Onboarding', 'GS Continue 已开 Side Panel', {
      hasVaultSeed: hasVaultSeed.value
    })
    window.close()
  } catch (error) {
    logger.warn('Onboarding', 'GS Continue 开壳失败', { error })
    continueError.value = t('getting_started_open_side_panel_failed')
  } finally {
    continueBusy.value = false
  }
}

/** 授权卡「不同步，继续」：先记跳过，再走原 Continue。 */
async function handleSkipContinue(): Promise<void> {
  try {
    await writeBookmarkImportSkipped()
  } catch {
    // 写失败仍继续开壳，避免卡在 GS
  }
  await handleContinue()
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (!shouldRefreshGettingStartedProgress(changes, areaName)) {
    return
  }
  void refreshContinueState()
}

onMounted(() => {
  void refreshContinueState()
  chrome.storage.onChanged.addListener(handleStorageChanged)
})

onUnmounted(() => {
  chrome.storage.onChanged.removeListener(handleStorageChanged)
})
</script>

<template>
  <AppScrollJump target="document" :inset-bottom="GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS" />
  <main class="getting-started">
    <header class="getting-started__header">
      <p class="getting-started__eyebrow">{{ t('getting_started_eyebrow') }}</p>
      <h1 class="getting-started__title">{{ t('getting_started_hero_title') }}</h1>
      <p class="getting-started__lead">{{ t('getting_started_hero_body') }}</p>
      <p class="getting-started__disclosure" role="note">
        {{ t('getting_started_ai_cloud_disclosure') }}
      </p>
    </header>

    <div class="getting-started__layout">
      <AppSectionTabs
        :model-value="activeTab"
        class="getting-started__tabs"
        layout="top"
        :items="tabItems"
        :ariaLabel="t('getting_started_tabs_aria')"
        :panel-id="panelId"
        :id-prefix="sectionTabsId"
        @update:model-value="onTabUpdate"
      />

      <section
        :id="panelId"
        class="getting-started__panel"
        role="tabpanel"
        :aria-labelledby="activeTabButtonId"
        tabindex="0"
      >
        <GettingStartedBookmarksPanel
          v-if="activeTab === 'bookmarks'"
          :skip-continue-label="skipContinueLabel"
          :skip-continue-busy="continueBusy"
          @skip-continue="handleSkipContinue"
          @show-excerpts="onTabUpdate('excerpts')"
        />
        <GettingStartedExcerptsPanel v-else />
      </section>
    </div>

    <!-- 页底 Continue 与书签 skip-continue 共用；放 footer 外保证两条路径都可见 -->
    <p v-if="continueError" class="getting-started__continue-error" role="alert">
      {{ continueError }}
    </p>

    <div class="getting-started__footnotes" role="note">
      <p class="getting-started__footnote">{{ t('getting_started_plan_note') }}</p>
      <p class="getting-started__footnote">{{ t('getting_started_region_note') }}</p>
    </div>

    <!-- footer 恒显：探测中定宽占位；有库种强出口；无库种 settle 后仍留弱出口 -->
    <footer v-if="showFooterContinue" class="getting-started__footer">
      <AppButton
        type="button"
        variant="tonal"
        class="getting-started__continue"
        :disabled="!seedKnown"
        :busy="continueBusy"
        :busy-label="t('getting_started_opening_side_panel')"
        @click="handleContinue"
      >
        <span class="getting-started__continue-inner">
          <span class="getting-started__continue-sizer" aria-hidden="true">{{
            continueLabelStrong
          }}</span>
          <span class="getting-started__continue-sizer" aria-hidden="true">{{
            continueLabelWeak
          }}</span>
          <span class="getting-started__continue-label">{{ continueLabel }}</span>
        </span>
      </AppButton>
    </footer>
  </main>
</template>

<style scoped>
.getting-started {
  display: flex;
  flex-direction: column;

  /* H18：一屏 flex 列；panel 异步增高由 footer margin-top:auto 吸收，顶距恒等 */
  box-sizing: border-box;
  max-width: 640px;
  min-height: 100dvh;
  margin: 0 auto;

  /* 底距并入 sticky 定高条，避免与预留叠双重空白 */
  padding: var(--space-lg) var(--space-lg) 0;
  color: var(--on-surface);
  background: var(--surface);
}

.getting-started__header {
  display: grid;
  gap: var(--space-xs);
  margin-bottom: var(--space-md);
}

.getting-started__eyebrow {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: color-mix(in srgb, var(--on-surface-muted) 85%, transparent);
}

.getting-started__title {
  margin: 0;
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold, 600);
  line-height: var(--leading-tight);
  letter-spacing: -0.02em;
}

.getting-started__lead {
  max-width: 42ch;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.getting-started__disclosure {
  max-width: 52ch;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.getting-started__footnotes {
  display: grid;
  gap: var(--space-2xs);
  margin: 0 0 var(--space-md);
}

.getting-started__footnote {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.getting-started__layout {
  display: grid;
  flex: 1 1 auto;
  gap: var(--space-md);
  min-width: 0;

  /* 内容预留底距：承接原 footer margin-top 视觉缝，长内容不贴 sticky 条 */
  padding-bottom: var(--space-xl);
}

/*
 * GS 页内减弱 Tab 字阶：上下文切换，不是大按钮。
 * class 挂在 AppSectionTabs 根上（= .app-section-tabs）；经 --app-section-tabs-font-size。
 * 旧同根死选择器（曾误写后代穿透）已删；active 字重已由组件默认 semibold。
 */
.getting-started__tabs {
  --app-section-tabs-font-size: var(--text-meta);

  width: 100%;
}

.getting-started__panel {
  min-width: 0;
}

.getting-started__panel:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.getting-started__continue-error {
  flex: 0 0 auto;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  text-align: center;
  color: var(--danger);
}

.getting-started__footer {
  position: sticky;
  bottom: 0;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  flex: 0 0 auto;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;

  /*
   * 定高条：上 pad + AppButton min-height 40 + 下 pad（含原 page-shell 底呼吸）。
   * 表达式须与 GETTING_STARTED_FOOTER_HEIGHT_CSS 逐字一致（门禁测）。
   */
  height: calc(var(--space-md) + 40px + var(--space-md));

  /* 空/短 panel：自由空间吸收于此，footer 顶距不随 panel 增高跳 */
  margin-top: auto;
  background: var(--surface);
}

.getting-started__continue {
  /* 定宽：双 sizer 取两文案较长者，首帧与 settle 后同宽 */
  min-width: 0;
}

.getting-started__continue-inner {
  display: grid;
  justify-items: center;
}

.getting-started__continue-sizer,
.getting-started__continue-label {
  grid-area: 1 / 1;
  white-space: nowrap;
}

.getting-started__continue-sizer {
  visibility: hidden;
  pointer-events: none;
}
</style>
