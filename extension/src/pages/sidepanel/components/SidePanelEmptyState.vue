<script setup lang="ts">
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { RecallShellTextSegment } from '@/core/recall/recall-shell-empty-copy'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'SidePanelEmptyState' })

const props = defineProps<{
  vaultState: string
  firstSaveGuidanceMode: boolean
  idleGreeting: string
  idleEmptyDisplay: SidePanelIdleEmptyDisplay
  showCloudFailureInEmpty: boolean
  cloudPrepFailedCopyKey: MessageKey
  showEmptyImportCta: boolean
  showEmptyBookmarkSettingsCta: boolean
  cloudPullRetryBusy: boolean
}>()

const emit = defineEmits<{
  probeMemoryVault: []
  retryCloudPull: []
  openGettingStarted: []
  openBookmarkIngestSettings: []
  openAiSettings: []
  openAccountSettings: []
  openHelpSettings: []
}>()

export type SidePanelIdleEmptyDisplay = {
  title: string
  body: string
  bodySegments?: RecallShellTextSegment[] | undefined
  showProgressBar: boolean
  progressRatio: number | null
  showSpinner: boolean
  showRetry: boolean
  suppressBookmarkCta: boolean
}

void props
</script>

<template>
  <section class="recall-empty" aria-live="polite">
    <!-- 问候槽单行定高（36.4px）：unknown 不猜业务文案；ready 填充，称呼变更不折行 -->
    <div class="recall-greeting-slot">
      <p v-if="vaultState === 'ready' && !firstSaveGuidanceMode" class="recall-greeting">
        {{ idleGreeting }}
      </p>
      <p
        v-else-if="vaultState === 'unknown'"
        class="ui-visually-hidden recall-visually-hidden"
        role="status"
      >
        {{ t('popup_vault_unknown_title') }}
      </p>
    </div>
    <div class="recall-empty-main">
      <!-- AUD-14：空态迁 AppEmptyState；问候槽仍在上方独立定高 -->
      <AppEmptyState
        v-if="vaultState === 'error'"
        icon="triangle_alert"
        :title="t('popup_vault_probe_failed_title')"
        :description="t('popup_vault_probe_failed_body')"
      >
        <template #action>
          <AppIconButton
            type="button"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="emit('probeMemoryVault')"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>
        </template>
      </AppEmptyState>
      <!-- unknown：同几何占位，禁止猜欢迎语 / 提前挂 CTA -->
      <AppEmptyState
        v-else-if="vaultState === 'unknown'"
        class="recall-empty--vault-pending"
        icon="inbox"
        title=""
        role="status"
      >
        <template #description>
          <div class="recall-empty-copy recall-empty-copy--pending" aria-hidden="true" />
        </template>
      </AppEmptyState>
      <AppEmptyState v-else icon="inbox" :title="idleEmptyDisplay.title">
        <template #description>
          <!-- AUD-15：内联链不得嵌在 p 内 → div -->
          <div class="recall-empty-copy">
            <template
              v-if="
                !idleEmptyDisplay.suppressBookmarkCta &&
                idleEmptyDisplay.bodySegments &&
                idleEmptyDisplay.bodySegments.length > 0
              "
            >
              <template v-for="(segment, segmentIndex) in idleEmptyDisplay.bodySegments">
                <button
                  v-if="segment.kind === 'open_bookmark_sync_settings'"
                  :key="`bookmark-${segmentIndex}`"
                  type="button"
                  class="recall-empty-inline-link ui-focus-ring--radius-2px"
                  :title="t('popup_empty_import_bookmarks_aria')"
                  :aria-label="t('popup_empty_import_bookmarks_aria')"
                  @click="emit('openBookmarkIngestSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_ai_settings'"
                  :key="`ai-${segmentIndex}`"
                  type="button"
                  class="recall-empty-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openAiSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_account_settings'"
                  :key="`account-${segmentIndex}`"
                  type="button"
                  class="recall-empty-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openAccountSettings')"
                >
                  {{ segment.text }}
                </button>
                <button
                  v-else-if="segment.kind === 'open_help_settings'"
                  :key="`help-${segmentIndex}`"
                  type="button"
                  class="recall-empty-inline-link ui-focus-ring--radius-2px"
                  :title="segment.text"
                  :aria-label="segment.text"
                  @click="emit('openHelpSettings')"
                >
                  {{ segment.text }}
                </button>
                <span v-else :key="`text-${segmentIndex}`">{{ segment.text }}</span>
              </template>
            </template>
            <template v-else>{{ idleEmptyDisplay.body }}</template>
          </div>
          <AppLinearProgress
            v-if="idleEmptyDisplay.showProgressBar && idleEmptyDisplay.progressRatio !== null"
            class="recall-empty-cloud-pull-bar"
            :value="idleEmptyDisplay.progressRatio"
            :sheen="true"
            :aria-label="idleEmptyDisplay.title"
          />
          <AppSpinner
            v-else-if="idleEmptyDisplay.showSpinner"
            class="recall-empty-cloud-pull-spinner"
            size="var(--text-title)"
            :aria-label="idleEmptyDisplay.title"
          />
          <p
            v-if="showCloudFailureInEmpty"
            class="recall-empty-cloud-status recall-empty-cloud-status--failed"
            role="status"
          >
            {{ t(cloudPrepFailedCopyKey) }}
          </p>
        </template>
        <template
          v-if="
            idleEmptyDisplay.showRetry ||
            (!idleEmptyDisplay.suppressBookmarkCta && showEmptyImportCta) ||
            (!idleEmptyDisplay.suppressBookmarkCta && showEmptyBookmarkSettingsCta)
          "
          #action
        >
          <AppIconButton
            v-if="idleEmptyDisplay.showRetry"
            type="button"
            :disabled="cloudPullRetryBusy"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="emit('retryCloudPull')"
          >
            <AppIcon name="refresh" size="18px" />
          </AppIconButton>
          <AppButtonGroup v-else-if="showEmptyImportCta || showEmptyBookmarkSettingsCta">
            <AppButton
              type="button"
              variant="tonal"
              :title="t('sidepanel_empty_primary_highlight')"
              :aria-label="t('sidepanel_empty_primary_highlight_aria')"
              @click="emit('openGettingStarted')"
            >
              {{ t('sidepanel_empty_primary_highlight') }}
            </AppButton>
            <AppButton
              v-if="showEmptyImportCta"
              type="button"
              variant="text"
              :title="t('popup_empty_import_bookmarks')"
              :aria-label="t('popup_empty_import_bookmarks_aria')"
              @click="emit('openBookmarkIngestSettings')"
            >
              {{ t('popup_empty_import_bookmarks') }}
            </AppButton>
            <AppButton
              v-else-if="showEmptyBookmarkSettingsCta"
              type="button"
              variant="text"
              :title="t('popup_open_bookmark_settings')"
              :aria-label="t('popup_open_bookmark_settings')"
              @click="emit('openBookmarkIngestSettings')"
            >
              <AppIcon name="bookmark" size="18px" />
              <span>{{ t('popup_open_bookmark_settings') }}</span>
            </AppButton>
          </AppButtonGroup>
        </template>
      </AppEmptyState>
    </div>
  </section>
</template>

<style scoped>
@keyframes recall-greeting-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .recall-greeting {
    animation: none;
  }
}

.recall-empty {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-md);
  width: 100%;
  min-height: 0;
  padding: var(--space-2xs) var(--space-2xs) var(--space-md);
  text-align: left;
  background: transparent;
}

/*
 * 问候单行定高：text-display × leading-tight = 36.4px；
 * 称呼长短只改字面（ellipsis），盒高恒等。
 */
.recall-greeting-slot {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  box-sizing: border-box;
  height: calc(var(--text-display) * var(--leading-tight));
  min-height: calc(var(--text-display) * var(--leading-tight));
  max-height: calc(var(--text-display) * var(--leading-tight));
  padding: 0;
}

.recall-greeting {
  width: 100%;
  max-width: 100%;
  height: calc(var(--text-display) * var(--leading-tight));
  margin: 0;
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  letter-spacing: -0.03em;
  white-space: nowrap;
  color: var(--on-surface);
  animation: recall-greeting-in var(--motion-duration-medium) var(--motion-easing-emphasized) both;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* unknown 库态：与 AppEmptyState 标题行同几何（--app-empty-state-title-min-height） */
.recall-empty--vault-pending {
  --app-empty-state-title-min-height: calc(var(--text-body) * var(--leading-snug));
}

.recall-empty-copy--pending {
  min-height: calc(var(--text-meta) * var(--leading-relaxed) * 2);
}

.recall-empty-main {
  display: grid;
  flex: 1 1 auto;
  justify-items: start;
  flex-shrink: 0;
  gap: var(--space-xs);
  width: 100%;
  max-width: 44ch;
}

.recall-empty-copy {
  max-width: 32ch;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  text-wrap: pretty;
}

.recall-empty-cloud-status {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.recall-empty-cloud-status--failed {
  color: var(--on-surface);
}

.recall-empty-inline-link {
  display: inline;
  margin: 0;
  padding: 0;
  border: none;
  font-family: inherit;
  line-height: inherit;
  text-decoration: underline;
  color: var(--accent);
  background: none;
  cursor: pointer;
  text-underline-offset: 0.12em;
}

.recall-empty-inline-link:hover,
.recall-empty-inline-link:focus-visible {
  outline: none;
  opacity: 0.85;
}
</style>
