<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'
import RecallPageContextControls from '@/pages/sidepanel/components/RecallPageContextControls.vue'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'SidePanelFloatDock' })

const props = defineProps<{
  setComposerRef: (el: InstanceType<typeof RecallComposer> | null) => void
  showOutcomeExitStrip: boolean
  outcomeExitPromptText: string
  showOutcomeExitPickList: boolean
  outcomeExitDisplayCandidates: SidePanelOutcomeExitCandidate[]
  outcomeExitTabbableIndex: number
  showThreadPivotStrip: boolean
  threadFindTitle: string | null
  threadFindTitleDisplay: string | null
  pendingPivotClue: string | null
  showOfflineBanner: boolean
  composerPlaceholder: string
  isComposerProminent: boolean
  voiceDictationAutoSubmit: boolean
  pageContextDomain: string | null
  pageContextExpanded: boolean
  onOutcomeExitPicksKeyDown: (event: KeyboardEvent) => void
  onPageContextExpanded: (next: boolean) => void
}>()

const emit = defineEmits<{
  outcomeExitSkip: []
  outcomeExitNone: []
  outcomeExitFound: [id: string | undefined]
  threadPivotContinue: []
  threadPivotNew: []
  threadPivotEdit: []
  threadPivotDismiss: []
  sendTurn: []
  voiceAutoFlagsClear: []
}>()

export type SidePanelOutcomeExitCandidate = {
  id: string
  title: string
}

const clue = defineModel<string>('clue', { required: true })
const selectedExitFoundId = defineModel<string | null>('selectedExitFoundId', { required: true })
const pageContextMode = defineModel<PageContextMode>('pageContextMode', { required: true })
const recallSourceScope = defineModel<RecallSourceScope>('recallSourceScope', { required: true })

function bindComposerRef(el: Element | ComponentPublicInstance | null): void {
  props.setComposerRef((el as InstanceType<typeof RecallComposer> | null) ?? null)
}

function emitOutcomeExitFound(): void {
  if (props.showOutcomeExitPickList) {
    emit('outcomeExitFound', selectedExitFoundId.value ?? undefined)
    return
  }
  emit(
    'outcomeExitFound',
    props.outcomeExitDisplayCandidates.length === 1
      ? props.outcomeExitDisplayCandidates[0]?.id
      : undefined
  )
}
</script>

<template>
  <div class="recall-float-dock">
    <div
      v-if="showOutcomeExitStrip"
      class="recall-outcome-exit"
      role="group"
      :aria-label="outcomeExitPromptText"
    >
      <div class="recall-outcome-exit__header">
        <p class="recall-outcome-exit__prompt">
          {{ outcomeExitPromptText }}
        </p>
        <AppIconButton
          type="button"
          :title="t('popup_outcome_exit_close')"
          :aria-label="t('popup_outcome_exit_close')"
          @click="emit('outcomeExitSkip')"
        >
          <AppIcon name="close" size="16px" />
        </AppIconButton>
      </div>
      <div
        v-if="showOutcomeExitPickList"
        class="recall-outcome-exit__picks"
        role="listbox"
        :aria-label="t('popup_outcome_exit_pick_prompt')"
        @keydown="onOutcomeExitPicksKeyDown"
      >
        <button
          v-for="(candidate, index) in outcomeExitDisplayCandidates"
          :key="candidate.id"
          type="button"
          class="recall-outcome-exit__pick list-selection-item"
          :class="{ 'list-selection-item--selected': selectedExitFoundId === candidate.id }"
          role="option"
          :aria-selected="selectedExitFoundId === candidate.id"
          :tabindex="index === outcomeExitTabbableIndex ? 0 : -1"
          @click="selectedExitFoundId = candidate.id"
        >
          {{ candidate.title }}
        </button>
      </div>
      <AppButtonGroup class="recall-outcome-exit__actions">
        <AppButton type="button" variant="filled" @click="emitOutcomeExitFound">
          {{ t('popup_outcome_exit_found') }}
        </AppButton>
        <AppButton type="button" variant="outlined" @click="emit('outcomeExitNone')">
          {{ t('popup_outcome_exit_none') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="emit('outcomeExitSkip')">
          {{ t('popup_outcome_exit_skip') }}
        </AppButton>
      </AppButtonGroup>
    </div>

    <div
      v-if="showThreadPivotStrip"
      class="recall-thread-pivot"
      role="group"
      :aria-label="
        threadFindTitleDisplay
          ? t('popup_thread_pivot_prompt', threadFindTitle || '')
          : t('popup_thread_pivot_prompt_no_title')
      "
    >
      <p class="recall-thread-pivot__prompt">
        {{
          threadFindTitleDisplay
            ? t('popup_thread_pivot_prompt', threadFindTitleDisplay)
            : t('popup_thread_pivot_prompt_no_title')
        }}
      </p>
      <pre v-if="pendingPivotClue" class="recall-thread-pivot__pending">{{ pendingPivotClue }}</pre>
      <AppButtonGroup class="recall-thread-pivot__actions">
        <AppButton type="button" variant="filled" @click="emit('threadPivotContinue')">
          {{ t('popup_thread_pivot_continue') }}
        </AppButton>
        <AppButton type="button" variant="outlined" @click="emit('threadPivotNew')">
          {{ t('popup_thread_pivot_new') }}
        </AppButton>
        <AppButton type="button" variant="outlined" @click="emit('threadPivotEdit')">
          {{ t('popup_thread_pivot_edit') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="emit('threadPivotDismiss')">
          {{ t('popup_thread_pivot_dismiss') }}
        </AppButton>
      </AppButtonGroup>
    </div>

    <div class="recall-bottom-chrome">
      <!-- 离线 composer 提示：在线不挂载（容器原则）；离线才占高，dock clearance 由 RO 实测 -->
      <p
        v-if="showOfflineBanner"
        class="recall-offline-composer-hint"
        role="status"
        data-testid="recall-offline-composer-hint-slot"
      >
        {{ t('sidepanel_offline_composer_hint') }}
      </p>
      <div class="recall-composer-dock">
        <RecallComposer
          :ref="bindComposerRef"
          v-model="clue"
          :ariaLabel="t('popup_clue_input_aria')"
          :placeholder="composerPlaceholder"
          :sendLabel="t('popup_submit')"
          :voiceStartLabel="t('sidepanel_voice_start')"
          :voiceStopLabel="t('sidepanel_voice_stop')"
          :voiceUnavailableLabel="t('sidepanel_voice_unavailable')"
          :prominent="isComposerProminent"
          :autoSubmitOnSilence="voiceDictationAutoSubmit"
          @send="emit('sendTurn')"
          @voice-auto-flags-clear="emit('voiceAutoFlagsClear')"
        >
          <template #leading>
            <RecallPageContextControls
              :domain="pageContextDomain"
              :mode="pageContextMode"
              :source-scope="recallSourceScope"
              :expanded="pageContextExpanded"
              :toggle-label="t('sidepanel_recall_settings_toggle')"
              :dismiss-label="t('sidepanel_recall_settings_dismiss')"
              :context-group-label="t('sidepanel_page_context_group')"
              :source-group-label="t('sidepanel_recall_source_group')"
              :none-label="t('sidepanel_page_context_none')"
              :combine-label="t('sidepanel_page_context_combine')"
              :combine-hint="t('sidepanel_page_context_combine_hint')"
              :only-site-label="t('sidepanel_page_context_only_site')"
              :only-site-hint="t('sidepanel_page_context_only_site_hint')"
              :no-site-hint="t('sidepanel_page_context_no_site_hint')"
              :source-all-label="t('sidepanel_recall_source_all')"
              :source-all-hint="t('sidepanel_recall_source_all_hint')"
              :source-excerpts-label="t('sidepanel_recall_source_excerpts')"
              :source-excerpts-hint="t('sidepanel_recall_source_excerpts_hint')"
              :source-bookmarks-label="t('sidepanel_recall_source_bookmarks')"
              :source-bookmarks-hint="t('sidepanel_recall_source_bookmarks_hint')"
              @update:expanded="onPageContextExpanded"
              @update:mode="pageContextMode = $event"
              @update:source-scope="recallSourceScope = $event"
            />
          </template>
        </RecallComposer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.recall-float-dock {
  /* 会话底垫 / AppScrollJump 避让吃 anchor-size(--recall-float-dock height) */
  anchor-name: --recall-float-dock;
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: calc(var(--z-base) + 3);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  box-sizing: border-box;

  /* 与 shell 左右 gutter 对齐后再略内收，滚动条可贴面板右缘 */
  padding: 0 calc(var(--space-md) + var(--space-xs)) var(--space-md);
  pointer-events: none;
}

.recall-float-dock > * {
  pointer-events: auto;
}

/*
 * 底栏 chrome：composer 壳定高承接空/输入/听写；outcome/pivot/离线 hint 按需叠加以上，
 * 不卸挂 composer。min-height = 壳 chrome（与 --recall-composer-chrome-min 同算式）。
 */
.recall-bottom-chrome {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: var(--space-sm);
  min-width: 0;
  min-height: calc(var(--space-sm) + var(--space-xs) + 22px + var(--space-2xs) + 36px);
}

.recall-outcome-exit {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-chrome) 88%, transparent);
  backdrop-filter: blur(10px);
}

.recall-outcome-exit__header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
}

.recall-outcome-exit__header .recall-outcome-exit__prompt {
  flex: 1 1 auto;
  min-width: 0;
}

.recall-outcome-exit__picks {
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

.recall-outcome-exit__pick {
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: left;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 3%, transparent);
  cursor: pointer;
  overflow-wrap: anywhere;
}

.recall-outcome-exit__pick.list-selection-item--selected {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: var(--list-selection-fill);
}

/* 焦点 outline：list-selection-item */

.recall-thread-pivot {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-card) 88%, transparent);
  backdrop-filter: blur(10px);
}

.recall-thread-pivot__prompt {
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.recall-thread-pivot__pending {
  box-sizing: border-box;
  max-height: 7.2em;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface) 4%, transparent);
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}

.recall-outcome-exit__prompt {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.recall-offline-composer-hint {
  flex-shrink: 0;
  box-sizing: border-box;
  margin: 0 var(--space-2xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.recall-composer-dock {
  position: relative;
  z-index: calc(var(--z-base) + 2);
  flex-shrink: 0;

  /* 与 shell --recall-composer-chrome-min 同算式：态切换只填充，不把 dock 顶缘顶走 */
  min-height: calc(var(--space-sm) + var(--space-xs) + 22px + var(--space-2xs) + 36px);
}

/*
 * 底栏 chrome 的 gap 已管纵向节奏；去掉 composer 内额外上边距避免叠距。
 * .recall-form 在 RecallComposer 根上 → 子根可无 :deep 命中。
 */
.recall-bottom-chrome .recall-composer-dock .recall-form {
  margin-top: 0;
  padding-top: 0;
}
</style>
