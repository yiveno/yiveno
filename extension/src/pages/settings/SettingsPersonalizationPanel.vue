<script setup lang="ts">
/**
 * Settings「偏好与了解」：canonical 常驻文本域 + 导入弹窗 + 了解清单 + 导出。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import { buildPreferenceExportInstruction } from '@/core/preferences/preference-export-instruction'
import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import {
  beginPreferenceAutosave,
  completePreferenceAutosaveFailure,
  completePreferenceAutosaveSuccess,
  onPreferenceDraftEdited,
  type PreferenceAutosaveSnapshot
} from '@/core/preferences/preference-autosave-state'
import { resolvePreferenceImportStatementText } from '@/core/preferences/resolve-preference-import-statement-text'
import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  portraitFactHasNonDeletableSourceHere,
  type DeletePortraitUnderstandingMode
} from '@/core/preferences/delete-portrait-understanding-mode'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { TranslateFn } from '@/core/i18n/translate'
import type { UiLocaleId } from '@/core/i18n/ui-locale'
import {
  clearAllPortraitUnderstanding,
  createUserPreference,
  deletePortraitUnderstandingFact,
  deleteUserPreference,
  exportPersonalization,
  listPortraitUnderstanding,
  listUserPreferences,
  parsePreferenceImport,
  savePreferenceImport,
  updateUserPreference
} from '@/infrastructure/messaging/background-client'
import {
  focusOrOpenReviewTab,
  focusOrOpenSettingsTab
} from '@/infrastructure/browser/extension-tab'
import {
  copyTextToClipboard,
  downloadTextFile
} from '@/infrastructure/browser/clipboard-and-download'
import { useAppToast } from '@/infrastructure/ui/use-app-toast'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppInput from '@/infrastructure/ui/AppInput.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import AppTextarea from '@/infrastructure/ui/AppTextarea.vue'

defineOptions({ name: 'SettingsPersonalizationPanel' })

const props = defineProps<{
  t: TranslateFn
  locale: UiLocaleId
  /** null = 设置未就绪，镜像显示未知 */
  dualThreadLocalLearningEnabled: boolean | null
  /** null = 设置未就绪，镜像显示未知 */
  behaviorHistoryEnabled: boolean | null
}>()

const { success: showToastSuccess, error: showToastError } = useAppToast()

const TEXTAREA_MIN_PX = 120
const TEXTAREA_MAX_PX = 280
const AUTOSAVE_MS = 800

const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const preference = ref<UserPreferenceRecord | null>(null)
const facts = ref<PortraitFactRecord[]>([])
const noteCount = ref(0)

const draftText = ref('')
const autosave = ref<PreferenceAutosaveSnapshot>({
  status: 'idle',
  lastSavedText: '',
  resaveQueued: false
})
/** AppTextarea 暴露 textareaEl，供自动增高读取 scrollHeight */
const textareaRef = ref<{ textareaEl: HTMLTextAreaElement | null } | null>(null)
let autosaveTimer: ReturnType<typeof setTimeout> | null = null
/** 跳过首次 draft 赋值触发的 dirty */
let suppressDraftWatch = false

const importModalOpen = ref(false)
const importPaste = ref('')
const importSourceLabel = ref('')
const importBusy = ref(false)
const copyInstructionBusy = ref(false)
const copyInstructionDone = ref(false)
const aiConfirmPending = ref(false)
const previewCandidates = ref<PreferenceImportCandidate[]>([])
const previewStatements = ref<string[]>([])
const previewUnrecognized = ref<string[]>([])
/** 无候选时是否写入 previewStatements（消费 statementsKeepDefault） */
const previewStatementsKeep = ref(true)
const previewParsePath = ref<'template' | 'ai' | 'ai_fallback' | null>(null)
const previewQuotaCharged = ref<boolean | null>(null)
const mergeMode = ref<'append' | 'replace'>('append')
const replaceConfirmPending = ref(false)
const saveImportBusy = ref(false)

/** 重新提炼：复用预览区，不改亲写正文 */
const reextractModalOpen = ref(false)
const reextractBusy = ref(false)
const reextractSaveBusy = ref(false)
const reextractCandidates = ref<(PreferenceImportCandidate & { alreadyExists: boolean })[]>([])
const reextractAiConfirm = ref(false)
const reextractParsePath = ref<'template' | 'ai' | 'ai_fallback' | null>(null)
const reextractQuotaCharged = ref<boolean | null>(null)

const deleteFactId = ref<string | null>(null)
const deleteMode = ref<DeletePortraitUnderstandingMode>('fact_only')
const deleteBusy = ref(false)
const deleteWithSourceBlockedHint = ref<'behavior' | 'inference' | null>(null)

const clearAllBusy = ref(false)
const clearAllConfirm = ref(false)

const exportBusy = ref(false)
const exportIncludeBehavior = ref(false)

const instructionText = computed(() => buildPreferenceExportInstruction(props.locale))

const selectedCandidateCount = computed(
  () => previewCandidates.value.filter(c => c.selected).length
)

const statementTextForSave = computed(() =>
  resolvePreferenceImportStatementText({
    candidates: previewCandidates.value,
    previewStatements: previewStatements.value,
    statementsKeep: previewStatementsKeep.value
  })
)

const showStatementsKeepToggle = computed(
  () => previewCandidates.value.length === 0 && previewStatements.value.some(s => s.trim())
)

const overLimit = computed(() => draftText.value.length > USER_PREFERENCE_TEXT_MAX)

const saveStatus = computed(() => autosave.value.status)

const existingFactValues = computed(() => {
  const set = new Set<string>()
  for (const fact of facts.value) {
    if (fact.state === 'invalid') {
      continue
    }
    set.add(normalizePortraitValue(fact.value))
  }
  return set
})

const sourceMetaLine = computed(() => {
  const row = preference.value
  if (!row) {
    return ''
  }
  if (row.source !== 'imported' && !row.sourceLabel) {
    return ''
  }
  return props.t('settings_personalization_note_source', [
    row.sourceLabel || row.source,
    row.updatedAt.slice(0, 10)
  ])
})

const canReextract = computed(
  () =>
    loadState.value === 'ready' &&
    draftText.value.trim().length > 0 &&
    !overLimit.value &&
    autosave.value.status !== 'saving' &&
    autosave.value.status !== 'dirty' &&
    autosave.value.status !== 'error'
)

function resizeTextarea(): void {
  const el = textareaRef.value?.textareaEl
  if (!el) {
    return
  }
  el.style.height = 'auto'
  const next = Math.min(Math.max(el.scrollHeight, TEXTAREA_MIN_PX), TEXTAREA_MAX_PX)
  el.style.height = `${next}px`
}

async function reload(): Promise<void> {
  loadState.value = 'loading'
  try {
    const [prefRes, factRes] = await Promise.all([
      listUserPreferences(),
      listPortraitUnderstanding()
    ])
    if (!prefRes.ok || !factRes.ok) {
      loadState.value = 'error'
      return
    }
    preference.value = prefRes.preferences[0] ?? null
    facts.value = factRes.facts
    noteCount.value = factRes.noteCount
    suppressDraftWatch = true
    draftText.value = preference.value?.text ?? ''
    autosave.value = {
      status: 'idle',
      lastSavedText: draftText.value,
      resaveQueued: false
    }
    loadState.value = 'ready'
    await nextTick()
    suppressDraftWatch = false
    resizeTextarea()
  } catch {
    loadState.value = 'error'
  }
}

onMounted(() => {
  void reload()
})

onUnmounted(() => {
  if (autosaveTimer != null) {
    clearTimeout(autosaveTimer)
  }
})

function scheduleAutosave(): void {
  if (autosaveTimer != null) {
    clearTimeout(autosaveTimer)
  }
  autosaveTimer = setTimeout(() => {
    void persistDraft()
  }, AUTOSAVE_MS)
}

watch(draftText, () => {
  if (suppressDraftWatch || loadState.value !== 'ready') {
    return
  }
  resizeTextarea()
  autosave.value = onPreferenceDraftEdited(autosave.value, draftText.value)
  if (autosave.value.status === 'dirty') {
    scheduleAutosave()
  }
})

async function persistDraft(): Promise<void> {
  if (loadState.value !== 'ready') {
    return
  }
  const begun = beginPreferenceAutosave(autosave.value)
  if ('blocked' in begun) {
    autosave.value = begun.state
    return
  }
  autosave.value = begun

  const text = draftText.value
  if (text === autosave.value.lastSavedText) {
    autosave.value = {
      status: 'idle',
      lastSavedText: text,
      resaveQueued: false
    }
    return
  }
  if (text.length > USER_PREFERENCE_TEXT_MAX) {
    autosave.value = completePreferenceAutosaveFailure(autosave.value)
    showToastError(props.t('settings_personalization_err_preference_text_too_long'))
    return
  }
  const trimmed = text.trim()
  try {
    let persistedText = ''
    if (!trimmed) {
      if (preference.value) {
        const res = await deleteUserPreference({
          id: preference.value.id,
          alsoDeleteChips: false
        })
        if (!res.ok) {
          autosave.value = completePreferenceAutosaveFailure(autosave.value)
          showToastError(props.t('settings_personalization_err_failed'))
          return
        }
        preference.value = null
      }
      persistedText = text
    } else {
      const res = preference.value
        ? await updateUserPreference({ id: preference.value.id, text: trimmed })
        : await createUserPreference({ text: trimmed })
      if (!res.ok) {
        autosave.value = completePreferenceAutosaveFailure(autosave.value)
        showToastError(props.t(`settings_personalization_err_${res.errorCode.toLowerCase()}`))
        return
      }
      preference.value = res.preference
      persistedText = res.preference.text
      if (draftText.value.trim() === res.preference.text) {
        suppressDraftWatch = true
        draftText.value = res.preference.text
        await nextTick()
        suppressDraftWatch = false
      }
    }
    const done = completePreferenceAutosaveSuccess(autosave.value, {
      persistedText,
      draftText: draftText.value
    })
    autosave.value = {
      status: done.status,
      lastSavedText: done.lastSavedText,
      resaveQueued: done.resaveQueued
    }
    if (done.shouldResave) {
      scheduleAutosave()
    }
  } catch {
    autosave.value = completePreferenceAutosaveFailure(autosave.value)
    showToastError(props.t('settings_personalization_err_failed'))
  }
}

function handleTextareaBlur(): void {
  if (autosaveTimer != null) {
    clearTimeout(autosaveTimer)
    autosaveTimer = null
  }
  void persistDraft()
}

async function handleCopyInstruction(): Promise<void> {
  if (copyInstructionBusy.value) {
    return
  }
  copyInstructionBusy.value = true
  copyInstructionDone.value = false
  try {
    const ok = await copyTextToClipboard(instructionText.value)
    if (!ok) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    copyInstructionDone.value = true
    showToastSuccess(props.t('settings_personalization_instruction_copied'))
  } catch {
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    copyInstructionBusy.value = false
  }
}

function setSourceQuick(label: string): void {
  importSourceLabel.value = label
}

function openImportModal(): void {
  importModalOpen.value = true
  replaceConfirmPending.value = false
}

function closeImportModal(): void {
  // 关闭不丢本次会话粘贴草稿；仅收起预览确认态
  importModalOpen.value = false
  replaceConfirmPending.value = false
  aiConfirmPending.value = false
}

function clearImportPreview(): void {
  previewCandidates.value = []
  previewStatements.value = []
  previewUnrecognized.value = []
  previewStatementsKeep.value = true
  aiConfirmPending.value = false
  previewParsePath.value = null
  previewQuotaCharged.value = null
  replaceConfirmPending.value = false
}

async function handlePreviewImport(confirmAi = false): Promise<void> {
  if (importBusy.value) {
    return
  }
  const text = importPaste.value.trim()
  if (!text) {
    return
  }
  importBusy.value = true
  aiConfirmPending.value = false
  replaceConfirmPending.value = false
  try {
    const res = await parsePreferenceImport({
      text,
      confirmAi,
      locale: props.locale === 'zh_CN' ? 'zh_CN' : 'en'
    })
    if (!res.ok) {
      showToastError(props.t('settings_personalization_err_parse_failed'))
      return
    }
    if (res.path === 'ai_confirm_required') {
      aiConfirmPending.value = true
      previewParsePath.value = null
      previewQuotaCharged.value = null
      return
    }
    if (res.path === 'template') {
      previewParsePath.value = 'template'
      previewQuotaCharged.value = null
      previewCandidates.value = res.candidates.map(c => ({ ...c }))
      previewStatements.value = [...res.statementTexts]
      previewUnrecognized.value = [...res.unrecognized]
      // 有候选走勾选 gated；无候选时模板原文默认可存
      previewStatementsKeep.value = res.candidates.length > 0 ? true : res.statementTexts.length > 0
      return
    }
    previewParsePath.value = res.path
    previewQuotaCharged.value = res.quotaCharged
    previewCandidates.value = res.candidates.map(c => ({ ...c }))
    previewStatements.value = [...res.statementTexts]
    previewUnrecognized.value = [...res.unrecognized]
    // 消费 statementsKeepDefault：AI 无芯片默认不存 statements
    previewStatementsKeep.value =
      res.candidates.length > 0
        ? res.statementsKeepDefault || res.candidates.some(c => c.selected)
        : res.statementsKeepDefault
  } catch {
    showToastError(props.t('settings_personalization_err_parse_failed'))
  } finally {
    importBusy.value = false
  }
}

async function handleConfirmAiParse(): Promise<void> {
  aiConfirmPending.value = false
  await handlePreviewImport(true)
}

async function handleSaveImport(): Promise<void> {
  if (saveImportBusy.value) {
    return
  }
  if (mergeMode.value === 'replace' && !replaceConfirmPending.value) {
    replaceConfirmPending.value = true
    return
  }
  saveImportBusy.value = true
  try {
    const statementText = statementTextForSave.value
    const chips = previewCandidates.value.filter(c => c.selected).map(c => c.text)
    if (!statementText && chips.length === 0) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    if (statementText.length > USER_PREFERENCE_TEXT_MAX) {
      showToastError(props.t('settings_personalization_err_preference_text_too_long'))
      return
    }
    const sourceLabel = importSourceLabel.value.trim()
    const res = await savePreferenceImport({
      statementText,
      mergeMode: mergeMode.value,
      chips,
      ...(sourceLabel ? { sourceLabel } : {})
    })
    if (!res.ok) {
      showToastError(props.t(`settings_personalization_err_${res.errorCode.toLowerCase()}`))
      return
    }
    showToastSuccess(
      props.t('settings_personalization_import_saved', [
        String(res.savedStatements),
        String(res.savedChips)
      ])
    )
    importPaste.value = ''
    importSourceLabel.value = ''
    clearImportPreview()
    importModalOpen.value = false
    await reload()
  } catch {
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    saveImportBusy.value = false
  }
}

function promoteUnrecognized(index: number): void {
  const block = previewUnrecognized.value[index]
  if (!block) {
    return
  }
  previewCandidates.value = [
    ...previewCandidates.value,
    {
      id: `unrec-${Date.now()}`,
      text: block.slice(0, 80),
      sectionKey: 'Other preferences',
      sensitive: false,
      inferred: false,
      suppressed: false,
      selected: true,
      chipEligible: true
    }
  ]
  previewUnrecognized.value = previewUnrecognized.value.filter((_, i) => i !== index)
}

async function openReextractModal(): Promise<void> {
  if (!canReextract.value) {
    return
  }
  // 先落盘未保存改动
  await persistDraft()
  if (saveStatus.value === 'error' || !draftText.value.trim()) {
    return
  }
  reextractModalOpen.value = true
  reextractCandidates.value = []
  reextractAiConfirm.value = false
  reextractParsePath.value = null
  reextractQuotaCharged.value = null
  await runReextractParse(false)
}

function closeReextractModal(): void {
  reextractModalOpen.value = false
  reextractAiConfirm.value = false
}

function annotateExisting(
  candidates: PreferenceImportCandidate[]
): (PreferenceImportCandidate & { alreadyExists: boolean })[] {
  return candidates.map(c => ({
    ...c,
    alreadyExists: existingFactValues.value.has(normalizePortraitValue(c.text))
  }))
}

async function runReextractParse(confirmAi: boolean): Promise<void> {
  if (reextractBusy.value) {
    return
  }
  const text = draftText.value.trim()
  if (!text) {
    return
  }
  reextractBusy.value = true
  reextractAiConfirm.value = false
  try {
    const res = await parsePreferenceImport({
      text,
      confirmAi,
      locale: props.locale === 'zh_CN' ? 'zh_CN' : 'en'
    })
    if (!res.ok) {
      showToastError(props.t('settings_personalization_err_parse_failed'))
      return
    }
    if (res.path === 'ai_confirm_required') {
      reextractAiConfirm.value = true
      reextractParsePath.value = null
      return
    }
    if (res.path === 'template') {
      reextractParsePath.value = 'template'
      reextractQuotaCharged.value = null
      reextractCandidates.value = annotateExisting(res.candidates)
      return
    }
    reextractParsePath.value = res.path
    reextractQuotaCharged.value = res.quotaCharged
    reextractCandidates.value = annotateExisting(res.candidates)
  } catch {
    showToastError(props.t('settings_personalization_err_parse_failed'))
  } finally {
    reextractBusy.value = false
  }
}

async function handleSaveReextract(): Promise<void> {
  if (reextractSaveBusy.value || !preference.value) {
    return
  }
  const chips = reextractCandidates.value.filter(c => c.selected).map(c => c.text)
  if (chips.length === 0) {
    showToastError(props.t('settings_personalization_err_failed'))
    return
  }
  reextractSaveBusy.value = true
  try {
    const res = await updateUserPreference({
      id: preference.value.id,
      text: preference.value.text,
      chips
    })
    if (!res.ok) {
      showToastError(props.t(`settings_personalization_err_${res.errorCode.toLowerCase()}`))
      return
    }
    showToastSuccess(
      props.t('settings_personalization_reextract_saved', [String(res.chipsWritten)])
    )
    reextractModalOpen.value = false
    await reload()
  } catch {
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    reextractSaveBusy.value = false
  }
}

async function confirmDeleteFact(): Promise<void> {
  if (!deleteFactId.value || deleteBusy.value) {
    return
  }
  deleteBusy.value = true
  try {
    const res = await deletePortraitUnderstandingFact({
      factId: deleteFactId.value,
      mode: deleteMode.value
    })
    if (!res.ok) {
      if (res.errorCode === 'SOURCE_NOT_DELETABLE_HERE') {
        showToastError(
          props.t(
            res.hint === 'behavior'
              ? 'settings_personalization_delete_source_behavior_hint'
              : 'settings_personalization_delete_source_inference_hint'
          )
        )
      } else {
        showToastError(props.t('settings_personalization_err_failed'))
      }
      return
    }
    deleteFactId.value = null
    deleteMode.value = 'fact_only'
    await reload()
  } finally {
    deleteBusy.value = false
  }
}

async function handleClearAll(): Promise<void> {
  if (!clearAllConfirm.value || clearAllBusy.value) {
    return
  }
  clearAllBusy.value = true
  try {
    const res = await clearAllPortraitUnderstanding()
    if (!res.ok) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    clearAllConfirm.value = false
    showToastSuccess(props.t('settings_personalization_cleared_all'))
    await reload()
  } finally {
    clearAllBusy.value = false
  }
}

async function handleExport(format: 'md' | 'json'): Promise<void> {
  if (exportBusy.value) {
    return
  }
  exportBusy.value = true
  try {
    const res = await exportPersonalization({
      includeBehaviorSummaries: exportIncludeBehavior.value
    })
    if (!res.ok) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    const day = new Date().toISOString().slice(0, 10)
    if (format === 'md') {
      downloadTextFile({
        filename: `yiveno-personalization-${day}.md`,
        content: res.markdown,
        mimeType: 'text/markdown'
      })
    } else {
      downloadTextFile({
        filename: `yiveno-personalization-${day}.json`,
        content: JSON.stringify(res.envelope, null, 2),
        mimeType: 'application/json'
      })
    }
    showToastSuccess(props.t('settings_personalization_export_done'))
  } catch {
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    exportBusy.value = false
  }
}

function openPrivacyLearning(): void {
  void focusOrOpenSettingsTab({ section: 'privacy' })
}

function openDeleteFact(factId: string): void {
  deleteFactId.value = factId
  deleteMode.value = 'fact_only'
  const fact = facts.value.find(f => f.id === factId)
  if (!fact) {
    deleteWithSourceBlockedHint.value = null
    return
  }
  const gate = portraitFactHasNonDeletableSourceHere(fact.sources)
  deleteWithSourceBlockedHint.value = gate.blocked ? gate.hint : null
}

function openDailyReview(): void {
  void focusOrOpenReviewTab()
}

function sourceLine(fact: PortraitFactRecord): string {
  return fact.sources.map(s => `${s.type} · ${s.observedAt.slice(0, 10)}`).join(' · ')
}

const activeFacts = computed(() => facts.value.filter(f => f.state !== 'invalid'))

watch(importPaste, () => {
  clearImportPreview()
})
</script>

<template>
  <div class="settings-block" aria-labelledby="settings-personalization-heading">
    <div class="settings-section-head">
      <h2 id="settings-personalization-heading" class="settings-section-title">
        {{ t('settings_tab_personalization') }}
      </h2>
      <p class="settings-section-intro">{{ t('settings_personalization_intro') }}</p>
    </div>

    <div v-if="loadState === 'error'" class="settings-card-stack">
      <p class="settings-error" role="alert">{{ t('settings_personalization_load_error') }}</p>
      <AppButton type="button" variant="outlined" @click="reload">{{
        t('action_retry')
      }}</AppButton>
    </div>

    <div class="settings-card-stack" :aria-busy="loadState === 'loading'">
      <!-- 我的偏好（canonical 文本域） -->
      <section class="settings-group" :aria-label="t('settings_personalization_block_notes')">
        <div class="settings-personalization-title-row">
          <h3 class="settings-group__label">{{ t('settings_personalization_block_notes') }}</h3>
          <AppButton
            type="button"
            variant="text"
            :disabled="loadState !== 'ready'"
            :title="t('settings_personalization_import_open')"
            :aria-label="t('settings_personalization_import_open')"
            @click="openImportModal"
          >
            {{ t('settings_personalization_import_open') }}
          </AppButton>
        </div>
        <div class="settings-group__card">
          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_notes_hint') }}
          </p>

          <div v-if="loadState === 'loading'" class="settings-field-row">
            <p class="settings-field-row__hint">{{ t('settings_personalization_placeholder') }}</p>
          </div>

          <template v-else>
            <label class="settings-field-row__label" for="personalization-canonical">
              {{ t('settings_personalization_write_label') }}
            </label>
            <AppTextarea
              id="personalization-canonical"
              ref="textareaRef"
              v-model="draftText"
              class="settings-personalization-textarea"
              :rows="5"
              resize="none"
              :invalid="overLimit"
              :placeholder="t('settings_personalization_write_placeholder')"
              :disabled="loadState !== 'ready'"
              @blur="handleTextareaBlur"
            />
            <p
              v-if="overLimit"
              class="settings-field-row__hint settings-personalization-status settings-personalization-status--error"
              role="alert"
            >
              {{ t('settings_personalization_err_preference_text_too_long') }}
            </p>
            <div class="settings-personalization-status-row">
              <p
                class="settings-field-row__hint settings-personalization-status"
                :class="{
                  'settings-personalization-status--error': saveStatus === 'error'
                }"
                aria-live="polite"
              >
                <template v-if="saveStatus === 'saving'">{{
                  t('settings_personalization_save_status_saving')
                }}</template>
                <template v-else-if="saveStatus === 'saved'">{{
                  t('settings_personalization_save_status_saved')
                }}</template>
                <template v-else-if="saveStatus === 'error'">
                  {{ t('settings_personalization_save_status_error') }}
                  <AppButton type="button" variant="text" @click="persistDraft">{{
                    t('action_retry')
                  }}</AppButton>
                </template>
                <template v-else-if="saveStatus === 'dirty'">{{
                  t('settings_personalization_save_status_dirty')
                }}</template>
                <template v-else>&nbsp;</template>
              </p>
              <p v-if="sourceMetaLine" class="settings-field-row__hint">{{ sourceMetaLine }}</p>
            </div>
            <AppButton
              type="button"
              variant="text"
              class="settings-personalization-reextract"
              :disabled="!canReextract"
              @click="openReextractModal"
            >
              {{ t('settings_personalization_reextract') }}
            </AppButton>
          </template>
        </div>
      </section>

      <!-- Yiveno 对我的了解 -->
      <section
        class="settings-group"
        :aria-label="t('settings_personalization_block_understanding')"
      >
        <h3 class="settings-group__label">
          {{ t('settings_personalization_block_understanding') }}
        </h3>
        <div class="settings-group__card">
          <template v-if="activeFacts.length === 0 && loadState === 'ready'">
            <p class="settings-field-row__hint settings-field-row__hint--block">
              {{ t('settings_personalization_understanding_empty') }}
            </p>
          </template>
          <div v-for="fact in activeFacts" :key="fact.id" class="settings-field-row">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">{{ fact.value }}</p>
              <p class="settings-field-row__hint">
                {{ t(`settings_personalization_state_${fact.state}`) }} · {{ sourceLine(fact) }}
              </p>
            </div>
            <div class="settings-field-row__value">
              <AppButton
                type="button"
                variant="text"
                :title="t('settings_personalization_delete_fact')"
                :aria-label="t('settings_personalization_delete_fact')"
                @click="openDeleteFact(fact.id)"
              >
                <AppIcon name="delete" />
              </AppButton>
            </div>
          </div>

          <div class="settings-field-row settings-field-row--nav-row" @click="openDailyReview">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">
                {{ t('settings_personalization_notes_count') }}
              </p>
              <p class="settings-field-row__hint">
                {{ t('settings_personalization_notes_count_value', [String(noteCount)]) }}
              </p>
            </div>
            <AppIcon name="chevron_right" />
          </div>

          <div class="settings-field-row settings-field-row--nav-row" @click="openPrivacyLearning">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">
                {{ t('settings_personalization_learning_mirror') }}
              </p>
              <p class="settings-field-row__hint">
                {{
                  dualThreadLocalLearningEnabled == null
                    ? t('settings_personalization_learning_unknown')
                    : dualThreadLocalLearningEnabled
                      ? t('settings_personalization_learning_on')
                      : t('settings_personalization_learning_off')
                }}
              </p>
            </div>
            <AppIcon name="chevron_right" />
          </div>

          <div class="settings-field-row settings-field-row--nav-row" @click="openPrivacyLearning">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">
                {{ t('settings_personalization_behavior_mirror') }}
              </p>
              <p class="settings-field-row__hint">
                {{
                  behaviorHistoryEnabled == null
                    ? t('settings_personalization_behavior_unknown')
                    : behaviorHistoryEnabled
                      ? t('settings_personalization_behavior_on')
                      : t('settings_personalization_behavior_off')
                }}
              </p>
            </div>
            <AppIcon name="chevron_right" />
          </div>

          <div class="settings-field-row settings-field-row--danger">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">
                {{ t('settings_personalization_clear_all') }}
              </p>
              <p class="settings-field-row__hint">
                {{ t('settings_personalization_clear_all_hint') }}
              </p>
            </div>
            <div class="settings-field-row__value">
              <AppButton
                v-if="!clearAllConfirm"
                type="button"
                variant="outlined"
                @click="clearAllConfirm = true"
              >
                {{ t('settings_personalization_clear_all') }}
              </AppButton>
              <template v-else>
                <AppButton
                  type="button"
                  variant="filled"
                  :busy="clearAllBusy"
                  @click="handleClearAll"
                >
                  {{ t('settings_personalization_clear_all_confirm') }}
                </AppButton>
                <AppButton type="button" variant="text" @click="clearAllConfirm = false">
                  {{ t('common_cancel') }}
                </AppButton>
              </template>
            </div>
          </div>
        </div>
      </section>

      <!-- 导出 -->
      <section class="settings-group" :aria-label="t('settings_personalization_block_export')">
        <h3 class="settings-group__label">{{ t('settings_personalization_block_export') }}</h3>
        <div class="settings-group__card">
          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_export_v2_hint') }}
          </p>
          <label class="settings-field-row">
            <input v-model="exportIncludeBehavior" type="checkbox" />
            <span>{{ t('settings_personalization_export_behavior') }}</span>
          </label>
          <div class="settings-field-row">
            <div class="settings-field-row__value">
              <AppButton
                type="button"
                variant="outlined"
                :busy="exportBusy"
                @click="handleExport('md')"
              >
                {{ t('settings_personalization_export_md') }}
              </AppButton>
              <AppButton
                type="button"
                variant="outlined"
                :busy="exportBusy"
                @click="handleExport('json')"
              >
                {{ t('settings_personalization_export_json') }}
              </AppButton>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 从其他 AI 导入弹窗 -->
    <AppModal
      :open="importModalOpen"
      :title="t('settings_personalization_import_modal_title')"
      :description="t('settings_personalization_import_modal_desc')"
      size="md"
      :loading="saveImportBusy || importBusy"
      @close="closeImportModal"
    >
      <p class="settings-field-row__hint">{{ t('settings_personalization_import_step1') }}</p>
      <div class="settings-personalization-instruction-box">
        <pre class="settings-personalization-instruction">{{ instructionText }}</pre>
        <AppButton
          type="button"
          variant="text"
          :busy="copyInstructionBusy"
          :title="t('settings_personalization_copy_instruction')"
          :aria-label="t('settings_personalization_copy_instruction')"
          @click="handleCopyInstruction"
        >
          <AppIcon :name="copyInstructionDone ? 'check_circle' : 'content_copy'" />
        </AppButton>
      </div>

      <p class="settings-field-row__hint">{{ t('settings_personalization_import_step2') }}</p>
      <AppTextarea
        v-model="importPaste"
        class="settings-personalization-textarea"
        :rows="5"
        resize="none"
        :aria-label="t('settings_personalization_paste_placeholder')"
        :placeholder="t('settings_personalization_paste_placeholder')"
      />
      <div class="settings-personalization-source-row">
        <AppInput
          v-model="importSourceLabel"
          class="settings-personalization-source-input"
          :aria-label="t('settings_personalization_source_placeholder')"
          :placeholder="t('settings_personalization_source_placeholder')"
        />
        <AppButton type="button" variant="text" @click="setSourceQuick('ChatGPT')">
          ChatGPT
        </AppButton>
        <AppButton type="button" variant="text" @click="setSourceQuick('Claude')">
          Claude
        </AppButton>
        <AppButton type="button" variant="text" @click="setSourceQuick('Gemini')">
          Gemini
        </AppButton>
      </div>

      <p class="settings-field-row__hint">
        {{
          aiConfirmPending
            ? t('settings_personalization_privacy_ai')
            : previewParsePath === 'template'
              ? t('settings_personalization_privacy_local')
              : previewParsePath === 'ai'
                ? t('settings_personalization_privacy_ai_done')
                : previewParsePath === 'ai_fallback'
                  ? previewQuotaCharged
                    ? t('settings_personalization_privacy_ai_fallback_charged')
                    : t('settings_personalization_privacy_ai_fallback_free')
                  : t('settings_personalization_privacy_before')
        }}
      </p>

      <div v-if="!aiConfirmPending" class="settings-field-row__value">
        <AppButton
          type="button"
          variant="outlined"
          :busy="importBusy"
          :disabled="!importPaste.trim()"
          @click="handlePreviewImport(false)"
        >
          {{ t('settings_personalization_preview') }}
        </AppButton>
      </div>
      <div v-else class="settings-field-row__value">
        <AppButton type="button" variant="filled" :busy="importBusy" @click="handleConfirmAiParse">
          {{ t('settings_personalization_confirm_ai') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="aiConfirmPending = false">
          {{ t('common_cancel') }}
        </AppButton>
      </div>

      <template
        v-if="previewCandidates.length || previewStatements.length || previewUnrecognized.length"
      >
        <p class="settings-field-row__hint">{{ t('settings_personalization_import_step3') }}</p>
        <p class="settings-field-row__hint">
          {{ t('settings_personalization_statements_exclude_hint') }}
        </p>
        <div
          v-for="cand in previewCandidates"
          :key="cand.id"
          class="settings-field-row settings-personalization-candidate"
        >
          <input v-model="cand.selected" type="checkbox" />
          <AppInput
            v-model="cand.text"
            class="settings-personalization-source-input"
            :aria-label="t('settings_personalization_preview')"
          />
          <span v-if="cand.sensitive" class="settings-field-row__hint">{{
            t('settings_personalization_sensitive_tag')
          }}</span>
          <span v-if="cand.inferred" class="settings-field-row__hint">{{
            t('settings_personalization_inferred_tag')
          }}</span>
          <span v-if="cand.suppressed" class="settings-field-row__hint">{{
            t('settings_personalization_suppressed_tag')
          }}</span>
          <AppButton
            type="button"
            variant="text"
            @click="previewCandidates = previewCandidates.filter(c => c.id !== cand.id)"
          >
            {{ t('settings_personalization_remove') }}
          </AppButton>
        </div>
        <div v-if="previewUnrecognized.length" class="settings-personalization-unrecognized">
          <p class="settings-field-row__label">{{ t('settings_personalization_unrecognized') }}</p>
          <div
            v-for="(block, index) in previewUnrecognized"
            :key="`u-${index}`"
            class="settings-field-row"
          >
            <p class="settings-field-row__hint">{{ block }}</p>
            <AppButton type="button" variant="text" @click="promoteUnrecognized(index)">
              {{ t('settings_personalization_unrecognized_to_chip') }}
            </AppButton>
            <AppButton
              type="button"
              variant="text"
              @click="previewUnrecognized = previewUnrecognized.filter((_, i) => i !== index)"
            >
              {{ t('settings_personalization_unrecognized_ignore') }}
            </AppButton>
          </div>
        </div>

        <label v-if="showStatementsKeepToggle" class="settings-field-row">
          <input v-model="previewStatementsKeep" type="checkbox" />
          <span>{{ t('settings_personalization_keep_statements') }}</span>
        </label>
        <p
          v-if="showStatementsKeepToggle && !previewStatementsKeep"
          class="settings-field-row__hint"
        >
          {{ t('settings_personalization_statements_no_chips_hint') }}
        </p>

        <fieldset class="settings-personalization-merge">
          <legend class="settings-field-row__label">
            {{ t('settings_personalization_merge_legend') }}
          </legend>
          <label>
            <input v-model="mergeMode" type="radio" value="append" />
            {{ t('settings_personalization_merge_append') }}
          </label>
          <label>
            <input v-model="mergeMode" type="radio" value="replace" />
            {{ t('settings_personalization_merge_replace') }}
          </label>
          <p
            v-if="mergeMode === 'replace' && replaceConfirmPending"
            class="settings-field-row__hint"
            role="alert"
          >
            {{ t('settings_personalization_merge_replace_confirm') }}
          </p>
        </fieldset>
      </template>

      <template #actions>
        <AppButton type="button" variant="text" @click="closeImportModal">
          {{ t('common_cancel') }}
        </AppButton>
        <AppButton
          v-if="previewCandidates.length || previewStatements.length || selectedCandidateCount > 0"
          type="button"
          variant="filled"
          :busy="saveImportBusy"
          :disabled="!statementTextForSave && selectedCandidateCount === 0"
          @click="handleSaveImport"
        >
          {{
            replaceConfirmPending && mergeMode === 'replace'
              ? t('settings_personalization_merge_replace_confirm_btn')
              : t('settings_personalization_save_import', [
                  statementTextForSave ? '1' : '0',
                  String(selectedCandidateCount)
                ])
          }}
        </AppButton>
      </template>
    </AppModal>

    <!-- 重新提炼了解 -->
    <AppModal
      :open="reextractModalOpen"
      :title="t('settings_personalization_reextract_title')"
      :description="t('settings_personalization_reextract_desc')"
      size="md"
      :loading="reextractBusy || reextractSaveBusy"
      @close="closeReextractModal"
    >
      <p class="settings-field-row__hint">
        {{
          reextractAiConfirm
            ? t('settings_personalization_privacy_ai')
            : reextractParsePath === 'template'
              ? t('settings_personalization_privacy_local')
              : reextractParsePath === 'ai'
                ? t('settings_personalization_privacy_ai_done')
                : reextractParsePath === 'ai_fallback'
                  ? reextractQuotaCharged
                    ? t('settings_personalization_privacy_ai_fallback_charged')
                    : t('settings_personalization_privacy_ai_fallback_free')
                  : t('settings_personalization_privacy_before')
        }}
      </p>
      <div v-if="reextractAiConfirm" class="settings-field-row__value">
        <AppButton
          type="button"
          variant="filled"
          :busy="reextractBusy"
          @click="runReextractParse(true)"
        >
          {{ t('settings_personalization_confirm_ai') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="reextractAiConfirm = false">
          {{ t('common_cancel') }}
        </AppButton>
      </div>
      <p class="settings-field-row__hint">{{ t('settings_personalization_reextract_hint') }}</p>
      <div
        v-for="cand in reextractCandidates"
        :key="cand.id"
        class="settings-field-row settings-personalization-candidate"
      >
        <input v-model="cand.selected" type="checkbox" />
        <AppInput
          v-model="cand.text"
          class="settings-personalization-source-input"
          :aria-label="t('settings_personalization_preview')"
        />
        <span
          class="settings-field-row__hint"
          :class="{ 'settings-personalization-chip-existing': cand.alreadyExists }"
        >
          {{
            cand.alreadyExists
              ? t('settings_personalization_chip_existing')
              : t('settings_personalization_chip_new')
          }}
        </span>
        <span v-if="cand.sensitive" class="settings-field-row__hint">{{
          t('settings_personalization_sensitive_tag')
        }}</span>
        <span v-if="cand.inferred" class="settings-field-row__hint">{{
          t('settings_personalization_inferred_tag')
        }}</span>
      </div>
      <template #actions>
        <AppButton type="button" variant="text" @click="closeReextractModal">
          {{ t('common_cancel') }}
        </AppButton>
        <AppButton
          type="button"
          variant="filled"
          :busy="reextractSaveBusy"
          :disabled="reextractCandidates.filter(c => c.selected).length === 0"
          @click="handleSaveReextract"
        >
          {{ t('settings_personalization_reextract_confirm') }}
        </AppButton>
      </template>
    </AppModal>

    <!-- 删了解三选一 -->
    <div v-if="deleteFactId" class="settings-personalization-dialog" role="dialog">
      <p>{{ t('settings_personalization_delete_fact_title') }}</p>
      <label>
        <input v-model="deleteMode" type="radio" value="fact_only" />
        {{ t('settings_personalization_delete_mode_fact_only') }}
      </label>
      <label>
        <input
          v-model="deleteMode"
          type="radio"
          value="with_source"
          :disabled="deleteWithSourceBlockedHint != null"
        />
        {{ t('settings_personalization_delete_mode_with_source') }}
      </label>
      <p v-if="deleteWithSourceBlockedHint" class="settings-field-row__hint">
        {{
          t(
            deleteWithSourceBlockedHint === 'behavior'
              ? 'settings_personalization_delete_source_behavior_hint'
              : 'settings_personalization_delete_source_inference_hint'
          )
        }}
      </p>
      <label>
        <input v-model="deleteMode" type="radio" value="suppress_source_type" />
        {{ t('settings_personalization_delete_mode_suppress') }}
      </label>
      <div>
        <AppButton type="button" variant="filled" :busy="deleteBusy" @click="confirmDeleteFact">
          {{ t('settings_personalization_confirm') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="deleteFactId = null">
          {{ t('common_cancel') }}
        </AppButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-personalization-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}

.settings-personalization-title-row .settings-group__label {
  margin: 0;
}

.settings-personalization-textarea {
  width: 100%;
}

.settings-personalization-textarea :deep(.app-textarea) {
  min-height: 7.5rem;
  max-height: 17.5rem;
  overflow-y: auto;
}

.settings-personalization-status-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.35rem;
  align-items: center;
  min-height: 1.5rem;
}

.settings-personalization-status {
  margin: 0;
}

.settings-personalization-status--error {
  color: var(--danger, #b42318);
}

.settings-personalization-reextract {
  margin-top: 0.25rem;
  font-size: var(--text-meta, 0.8125rem);
}

.settings-personalization-source-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  align-items: center;
  margin-top: 0.5rem;
}

.settings-personalization-source-input {
  flex: 1;
  min-width: 8rem;
}

.settings-personalization-candidate {
  align-items: center;
  gap: 0.5rem;
}

.settings-personalization-instruction-box {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.35rem;
  align-items: start;
}

.settings-personalization-instruction {
  margin: 0;
  max-height: 10rem;
  overflow: auto;
  padding: 0.5rem 0.65rem;
  border-radius: 0.5rem;
  border: 1px solid color-mix(in srgb, CanvasText 14%, transparent);
  background: color-mix(in srgb, CanvasText 4%, Canvas);
  font: inherit;
  font-size: 0.8125rem;
  white-space: pre-wrap;
}

.settings-personalization-merge {
  display: grid;
  gap: 0.35rem;
  border: none;
  margin: 0.5rem 0 0;
  padding: 0;
}

.settings-personalization-dialog {
  position: sticky;
  bottom: 0.75rem;
  margin-top: 1rem;
  padding: 0.85rem 1rem;
  border-radius: 0.65rem;
  border: 1px solid color-mix(in srgb, CanvasText 16%, transparent);
  background: Canvas;
  display: grid;
  gap: 0.5rem;
  z-index: 2;
}

.settings-personalization-unrecognized {
  margin-top: 0.5rem;
}

.settings-personalization-chip-existing {
  opacity: 0.75;
}
</style>
