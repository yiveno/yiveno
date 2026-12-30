<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { pickNextDistinctClueIndex } from '@/core/onboarding/gs-clue-samples'
import AppButton from '@/ui/AppButton.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { t } from '@/infrastructure/i18n/t'
import { shouldSubmitGsComposerOnEnter } from '@/pages/getting-started/gs-composer-enter'
import type { GettingStartedRecallCard } from '@/pages/getting-started/map-getting-started-recall-card'
import type { GettingStartedVaultPhase } from '@/pages/getting-started/getting-started-progress'

defineOptions({ name: 'GettingStartedRecallPanel' })

const props = withDefaults(
  defineProps<{
    vaultPhase: GettingStartedVaultPhase
    suggestions: GettingStartedSuggestion[]
    /** 书签 tab：LLM/模板示意 clue（单条展示 + 随机切换） */
    oralClues?: string[]
    oralCluesGenerating?: boolean
    /** 默认 true：页内 composer 为试用输入；Try it 仍走 Side Panel */
    showComposer?: boolean
    busy: boolean
    error: string
    primaryCard: GettingStartedRecallCard | null
    secondaryCard: GettingStartedRecallCard | null
    recallDone: boolean
    emptyKind: 'none' | 'no_match' | 'need_a_clue' | null
    /** composer input id（双 tab 防重复） */
    clueInputId?: string
    /** section aria-label（经 t()） */
    sectionAriaLabel?: string
    /** Try it 开壳 busy（父级真相） */
    trySidePanelBusy?: boolean
  }>(),
  {
    clueInputId: 'gs-recall-clue',
    oralClues: () => [],
    oralCluesGenerating: false,
    showComposer: true,
    trySidePanelBusy: false
  }
)

const emit = defineEmits<{
  submit: [clue: string]
  openCard: [card: GettingStartedRecallCard]
  foundYes: []
  trySidePanel: [clue: string]
}>()

/** 口语建议最小 shape（摘录 tab 芯片列表）。 */
export type GettingStartedSuggestion = {
  title: string
  clue: string
}

const clueDraft = defineModel<string>('clue', { required: true })

const oralIndex = ref(0)

const showOralSample = computed(
  () =>
    props.vaultPhase === 'ready' &&
    (props.oralCluesGenerating || props.oralClues.length > 0) &&
    !props.primaryCard &&
    !props.busy
)

const currentOralClue = computed(() => {
  if (props.oralClues.length === 0) {
    return ''
  }
  const index = Math.min(oralIndex.value, props.oralClues.length - 1)
  return props.oralClues[index] ?? ''
})

const canShuffleOral = computed(() => props.oralClues.length > 1 && !props.oralCluesGenerating)

watch(
  () => props.oralClues,
  clues => {
    oralIndex.value = 0
    const first = clues[0]?.trim()
    if (first && !clueDraft.value.trim()) {
      clueDraft.value = first
    }
  },
  { deep: true }
)

watch(currentOralClue, clue => {
  if (clue && showOralSample.value) {
    clueDraft.value = clue
  }
})

const canSubmit = computed(
  () => props.vaultPhase === 'ready' && !props.busy && clueDraft.value.trim().length > 0
)

function handleSubmit(): void {
  if (!canSubmit.value) {
    return
  }
  emit('submit', clueDraft.value.trim())
}

function handleKeydown(event: KeyboardEvent): void {
  // Enter 提交；Shift+Enter 换行；IME 组字中不提交（拼音选词）
  if (!shouldSubmitGsComposerOnEnter(event)) {
    return
  }
  event.preventDefault()
  handleSubmit()
}

function applySuggestion(clue: string): void {
  clueDraft.value = clue
}

function handleShuffleOral(): void {
  if (!canShuffleOral.value) {
    return
  }
  oralIndex.value = pickNextDistinctClueIndex(oralIndex.value, props.oralClues)
}

function handleTrySidePanel(): void {
  const clue = (currentOralClue.value || clueDraft.value).trim()
  if (!clue || props.vaultPhase !== 'ready' || props.trySidePanelBusy) {
    return
  }
  emit('trySidePanel', clue)
}

const inputRef = ref<HTMLTextAreaElement | null>(null)

defineExpose({
  focusInput: () => inputRef.value?.focus()
})
</script>

<template>
  <section
    class="gs-recall"
    :aria-label="sectionAriaLabel ?? t('getting_started_recall_card_aria')"
  >
    <!-- 导入中：进度专用面（豁免 AppEmptyState；与 Vault 导入等待同口径） -->
    <template v-if="vaultPhase === 'importing'">
      <p class="gs-recall__status-title">{{ t('getting_started_importing_title') }}</p>
      <p class="gs-recall__status-body ui-muted-meta">{{ t('getting_started_importing_body') }}</p>
    </template>

    <AppEmptyState
      v-else-if="vaultPhase === 'empty'"
      icon="bookmark"
      :title="t('getting_started_empty_title')"
      :description="t('getting_started_empty_body')"
    />

    <template v-else>
      <p class="gs-recall__disclosure ui-muted-meta" role="note">
        {{ t('getting_started_ai_cloud_disclosure') }}
      </p>
      <div v-if="showComposer" class="gs-recall__composer">
        <label class="gs-recall__label" :for="clueInputId">
          {{ t('getting_started_composer_label') }}
        </label>
        <textarea
          :id="clueInputId"
          ref="inputRef"
          v-model="clueDraft"
          class="gs-recall__input"
          rows="3"
          :placeholder="t('getting_started_composer_placeholder')"
          :disabled="busy"
          :aria-busy="busy ? 'true' : undefined"
          @keydown="handleKeydown"
        />
        <div class="gs-recall__composer-actions">
          <!-- G4：可见「正在找」清零 → 按钮 busy + busy-label（白名单豁免） -->
          <AppIconButton
            type="button"
            class="gs-recall__send"
            :disabled="(!canSubmit && !busy) || busy"
            :title="busy ? t('getting_started_looking') : t('getting_started_composer_submit')"
            :aria-label="busy ? t('getting_started_looking') : t('getting_started_composer_submit')"
            @click="handleSubmit"
          >
            <AppIcon name="arrow_upward" size="18px" />
          </AppIconButton>
        </div>
      </div>

      <div
        v-if="showOralSample"
        class="gs-recall__oral"
        aria-live="polite"
        :data-oral-count="oralClues.length"
        :data-oral-index="oralIndex"
      >
        <p class="gs-recall__suggestions-lead">{{ t('getting_started_oral_sample_lead') }}</p>
        <!-- 样句生成：同高槽位占位，禁可见加载文案 -->
        <template v-if="oralCluesGenerating && oralClues.length === 0">
          <p class="ui-visually-hidden gs-recall__visually-hidden" role="status">
            {{ t('getting_started_oral_sample_generating') }}
          </p>
          <div class="gs-recall__oral-slot" aria-hidden="true">
            <div class="gs-recall__value-slot gs-recall__value-slot--oral" />
            <div class="gs-recall__value-slot gs-recall__value-slot--cta" />
          </div>
        </template>
        <template v-else-if="currentOralClue">
          <div class="gs-recall__oral-row">
            <p class="gs-recall__oral-text">{{ currentOralClue }}</p>
            <button
              type="button"
              class="gs-recall__oral-shuffle"
              :disabled="!canShuffleOral"
              :title="t('getting_started_oral_sample_shuffle_aria')"
              :aria-label="t('getting_started_oral_sample_shuffle_aria')"
              data-gs-oral-shuffle
              @click="handleShuffleOral"
            >
              <AppIcon name="shuffle" :size="20" />
            </button>
          </div>
          <AppButton
            type="button"
            variant="filled"
            class="gs-recall__oral-try"
            :busy="trySidePanelBusy"
            :busy-label="t('getting_started_opening_side_panel')"
            :title="t('getting_started_oral_sample_try')"
            :aria-label="t('getting_started_oral_sample_try')"
            @click="handleTrySidePanel"
          >
            <AppIcon name="celebration" size="18px" />
            {{ t('getting_started_oral_sample_try') }}
          </AppButton>
        </template>
      </div>

      <div
        v-else-if="suggestions.length > 0 && !primaryCard && !busy"
        class="gs-recall__suggestions"
      >
        <p class="gs-recall__suggestions-lead">{{ t('getting_started_suggestions_lead') }}</p>
        <ul class="gs-recall__suggestion-list">
          <li v-for="sample in suggestions" :key="sample.clue">
            <button
              type="button"
              class="gs-recall__suggestion"
              @click="applySuggestion(sample.clue)"
            >
              {{ sample.clue }}
            </button>
          </li>
        </ul>
      </div>

      <p v-if="error" class="gs-recall__error ui-muted-meta" role="alert">{{ error }}</p>

      <div v-if="primaryCard" class="gs-recall__results" aria-live="polite">
        <article
          class="gs-recall__card gs-recall__card--primary"
          :class="
            primaryCard.itemKind === 'text_excerpt'
              ? 'gs-recall__card--excerpt'
              : 'gs-recall__card--bookmark'
          "
        >
          <button
            type="button"
            class="gs-recall__card-hit"
            :aria-label="t('getting_started_open_result_aria', primaryCard.title)"
            @click="emit('openCard', primaryCard)"
          >
            <h3 class="gs-recall__card-title">{{ primaryCard.title }}</h3>
            <p v-if="primaryCard.host" class="gs-recall__card-host">{{ primaryCard.host }}</p>
            <p v-if="primaryCard.reasonLine" class="gs-recall__card-reason">
              {{ primaryCard.reasonLine }}
            </p>
            <p v-if="primaryCard.preview" class="gs-recall__card-preview">
              {{ primaryCard.preview }}
            </p>
          </button>
        </article>

        <article
          v-if="secondaryCard"
          class="gs-recall__card gs-recall__card--secondary"
          :class="
            secondaryCard.itemKind === 'text_excerpt'
              ? 'gs-recall__card--excerpt'
              : 'gs-recall__card--bookmark'
          "
        >
          <button
            type="button"
            class="gs-recall__card-hit"
            :aria-label="t('getting_started_open_result_aria', secondaryCard.title)"
            @click="emit('openCard', secondaryCard)"
          >
            <h3 class="gs-recall__card-title">{{ secondaryCard.title }}</h3>
            <p v-if="secondaryCard.host" class="gs-recall__card-host">{{ secondaryCard.host }}</p>
            <p v-if="secondaryCard.reasonLine" class="gs-recall__card-reason">
              {{ secondaryCard.reasonLine }}
            </p>
          </button>
        </article>

        <div v-if="!recallDone" class="gs-recall__found">
          <p class="gs-recall__found-label">{{ t('getting_started_found_it') }}</p>
          <AppButton type="button" variant="tonal" @click="emit('foundYes')">
            {{ t('getting_started_found_yes') }}
          </AppButton>
        </div>
        <p v-else class="gs-recall__done ui-muted-meta">
          {{ t('getting_started_you_found_something') }}
        </p>
      </div>

      <AppEmptyState
        v-else-if="emptyKind === 'no_match'"
        icon="search_x"
        :title="t('getting_started_no_match_title')"
        :description="t('getting_started_no_match_body')"
      />
    </template>
  </section>
</template>

<style scoped>
.gs-recall {
  display: grid;
  gap: var(--space-md);
  min-width: 0;
}

.gs-recall__status-title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
}

.gs-recall__oral-slot {
  display: grid;
  gap: var(--space-sm);
  justify-items: start;
  width: 100%;
}

.gs-recall__value-slot {
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
}

.gs-recall__value-slot--oral {
  box-sizing: border-box;
  width: 100%;

  /* DEF-25：镜像 .gs-recall__oral-row 框体（padding + border），禁裸条失配 */
  min-height: calc(var(--text-meta) * var(--leading-relaxed) * 2 + var(--space-sm) * 2);
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--on-surface) 4%, var(--surface-card));
}

.gs-recall__value-slot--cta {
  width: 8.5rem;
  height: 2.5rem;
}

.gs-recall__error {
  color: var(--danger);
}

.gs-recall__composer {
  display: grid;
  gap: var(--space-sm);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-card);
}

.gs-recall__label {
  font-size: var(--text-meta);
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface);
}

.gs-recall__input {
  width: 100%;
  min-height: 4.5rem;
  field-sizing: content;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  background: var(--surface-card);
  overscroll-behavior: contain;
  resize: vertical;
}

.gs-recall__input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.gs-recall__composer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

/* 提交钮与 Side Panel 发送同形：accent 底 + on-accent 箭 */
.gs-recall__send {
  width: 36px;
  height: 36px;
  color: var(--on-accent);
  background: var(--accent);
}

.gs-recall__send:hover:not(:disabled),
.gs-recall__send:active:not(:disabled) {
  color: var(--on-accent);
  background: var(--accent-hover);
}

.gs-recall__oral,
.gs-recall__suggestions {
  display: grid;
  gap: var(--space-sm);
  min-width: 0;
}

.gs-recall__suggestions-lead {
  margin: 0;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-semibold);
  color: var(--on-surface-muted);
}

.gs-recall__oral-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--on-surface) 4%, var(--surface-card));
}

.gs-recall__oral-text {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.gs-recall__oral-shuffle {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: var(--radius);
  color: var(--accent);
  background: transparent;
  cursor: pointer;
}

.gs-recall__oral-shuffle:hover:not(:disabled),
.gs-recall__oral-shuffle:focus-visible:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-hover-opacity) * 100%),
    transparent
  );
}

.gs-recall__oral-shuffle:active:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(
    in srgb,
    var(--accent) calc(var(--state-pressed-opacity) * 100%),
    transparent
  );
}

.gs-recall__oral-shuffle:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.gs-recall__oral-shuffle:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.gs-recall__oral-try {
  justify-self: start;
}

.gs-recall__suggestion-list {
  display: grid;
  gap: var(--space-xs);
  margin: 0;
  padding: 0;
  list-style: none;
}

.gs-recall__suggestion {
  width: 100%;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  text-align: start;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 4%, var(--surface-card));
  cursor: pointer;
  overflow-wrap: anywhere;
}

.gs-recall__suggestion:hover:not(:disabled),
.gs-recall__suggestion:focus-visible:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-hover-opacity) * 100%),
    var(--surface-card)
  );
}

.gs-recall__suggestion:active:not(:disabled) {
  background: color-mix(
    in srgb,
    var(--on-surface) calc(var(--state-pressed-opacity) * 100%),
    var(--surface-card)
  );
}

.gs-recall__suggestion:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.gs-recall__results {
  display: grid;
  gap: var(--space-sm);
}

.gs-recall__card {
  --gs-card-bg-hover: var(--asset-bookmark-bg-hover);
  --gs-card-border-hover: var(--asset-bookmark-border-hover);
  --gs-card-meta-muted: var(--asset-bookmark-meta-muted);
  --gs-card-note-text: var(--asset-bookmark-note-text);

  border: 1px solid var(--asset-bookmark-border);
  border-radius: var(--radius-lg);
  background: var(--asset-bookmark-bg);
  overflow: hidden;
}

.gs-recall__card--excerpt {
  --gs-card-bg-hover: var(--asset-highlight-bg-hover);
  --gs-card-border-hover: var(--asset-highlight-border-hover);
  --gs-card-meta-muted: var(--asset-highlight-meta-muted);
  --gs-card-note-text: var(--asset-highlight-note-text);

  border-color: var(--asset-highlight-border);
  background: var(--asset-highlight-bg);
}

.gs-recall__card:hover {
  border-color: var(--gs-card-border-hover);
}

.gs-recall__card--secondary {
  opacity: 0.92;
}

.gs-recall__card-hit {
  display: grid;
  gap: var(--space-2xs);
  width: 100%;
  padding: var(--space-md);
  border: none;
  text-align: start;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font: inherit;
}

.gs-recall__card-hit:hover,
.gs-recall__card-hit:focus-visible {
  background: var(--gs-card-bg-hover);
}

.gs-recall__card-hit:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.gs-recall__card-title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  overflow-wrap: anywhere;
}

.gs-recall__card-host,
.gs-recall__card-reason {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--gs-card-meta-muted);
  overflow-wrap: anywhere;
}

.gs-recall__card-preview {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--gs-card-note-text);
  overflow-wrap: anywhere;
}

.gs-recall__found {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
}

.gs-recall__found-label {
  margin: 0;
  font-size: var(--text-meta);
  color: var(--on-surface-muted);
}
</style>
