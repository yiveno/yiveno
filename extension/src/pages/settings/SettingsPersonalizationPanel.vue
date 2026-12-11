<script setup lang="ts">
/**
 * Settings「偏好与了解」：canonical 文本域（右下角 AI 菜单）+ 瘦身导入弹窗 + 了解清单 + 导出。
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
import {
  COPY_INSTRUCTION_FEEDBACK_MS,
  beginCopyInstructionFeedback,
  failCopyInstructionFeedback,
  resetCopyInstructionFeedback,
  succeedCopyInstructionFeedback
} from '@/core/preferences/copy-instruction-feedback'
import { PREFERENCE_OPTIMIZE_TEXT_MAX } from '@/core/preferences/preference-optimize-limit'
import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  portraitFactHasNonDeletableSourceHere,
  type DeletePortraitUnderstandingMode
} from '@/core/preferences/delete-portrait-understanding-mode'
import { partitionPortraitUnderstandingFacts } from '@/core/portrait/partition-portrait-understanding'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { ConditionSource } from '@/core/recall/condition-credibility'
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
  optimizePreferenceText,
  parsePreferenceImport,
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
import { getUILanguage } from '@/infrastructure/i18n/t'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppCheckbox from '@/infrastructure/ui/AppCheckbox.vue'
import AppConfirmModal from '@/infrastructure/ui/AppConfirmModal.vue'
import AppFieldRow from '@/infrastructure/ui/AppFieldRow.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppInput from '@/infrastructure/ui/AppInput.vue'
import AppMenuButton from '@/infrastructure/ui/AppMenuButton.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import AppRadioGroup from '@/infrastructure/ui/AppRadioGroup.vue'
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
const copyInstructionBusy = ref(false)
const copyInstructionDone = ref(false)
/** 复制成功 check 图标复位定时器 */
let copyInstructionResetTimer: ReturnType<typeof setTimeout> | null = null
/** 未确认推断折叠：默认收起，展开不持久化 */
const unconfirmedInferredExpanded = ref(false)

/** 提炼为了解：复用预览区，不改亲写正文 */
const reextractModalOpen = ref(false)
const reextractBusy = ref(false)
const reextractSaveBusy = ref(false)
const reextractCandidates = ref<(PreferenceImportCandidate & { alreadyExists: boolean })[]>([])
const reextractAiConfirm = ref(false)
const reextractParsePath = ref<'template' | 'ai' | 'ai_fallback' | null>(null)
const reextractQuotaCharged = ref<boolean | null>(null)

/** 优化表达 */
const optimizeConfirmOpen = ref(false)
const optimizePreviewOpen = ref(false)
const optimizeBusy = ref(false)
const optimizeApplyBusy = ref(false)
const optimizeOriginal = ref('')
const optimizeResult = ref('')

const deleteFactId = ref<string | null>(null)
const deleteMode = ref<DeletePortraitUnderstandingMode>('fact_only')
const deleteBusy = ref(false)
const deleteWithSourceBlockedHint = ref<'behavior' | 'inference' | null>(null)

const clearAllBusy = ref(false)
const clearAllConfirm = ref(false)

const exportBusy = ref(false)
const exportIncludeBehavior = ref(false)

const instructionText = computed(() => buildPreferenceExportInstruction(props.locale))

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
    row.sourceLabel || props.t(`settings_personalization_source_type_${row.source}`),
    formatSourceDate(row.updatedAt)
  ])
})

/** 保存态是否有可见文案（idle 不占位） */
const preferenceSaveStatusLabel = computed(() => {
  if (loadState.value !== 'ready') {
    return false
  }
  return (
    saveStatus.value === 'saving' ||
    saveStatus.value === 'saved' ||
    saveStatus.value === 'error' ||
    saveStatus.value === 'dirty'
  )
})

/** 状态条：有保存态或来源行才挂 DOM，绝对定位不占布局高 */
const showPreferenceStatusChrome = computed(
  () => preferenceSaveStatusLabel.value || Boolean(sourceMetaLine.value)
)

const hasDraftText = computed(() => draftText.value.trim().length > 0)

/** 提炼 / 优化进行中：图标 loading，禁重复触发；编辑不阻塞 */
const aiActionBusy = computed(
  () =>
    reextractBusy.value || reextractSaveBusy.value || optimizeBusy.value || optimizeApplyBusy.value
)

const canOpenAiMenu = computed(
  () => loadState.value === 'ready' && hasDraftText.value && !overLimit.value && !aiActionBusy.value
)

const aiMenuItems = computed(() => [
  { id: 'extract', label: props.t('settings_personalization_ai_extract') },
  { id: 'optimize', label: props.t('settings_personalization_ai_optimize') }
])

const aiMenuIcon = computed(() => (aiActionBusy.value ? 'loader_circle' : 'sparkles'))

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
  clearCopyInstructionResetTimer()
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

function clearCopyInstructionResetTimer(): void {
  if (copyInstructionResetTimer != null) {
    clearTimeout(copyInstructionResetTimer)
    copyInstructionResetTimer = null
  }
}

async function handleCopyInstruction(): Promise<void> {
  if (copyInstructionBusy.value) {
    return
  }
  clearCopyInstructionResetTimer()
  const begun = beginCopyInstructionFeedback()
  copyInstructionBusy.value = begun.busy
  copyInstructionDone.value = begun.done
  try {
    const ok = await copyTextToClipboard(instructionText.value)
    if (!ok) {
      const failed = failCopyInstructionFeedback()
      copyInstructionBusy.value = failed.busy
      copyInstructionDone.value = failed.done
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    const succeeded = succeedCopyInstructionFeedback()
    copyInstructionBusy.value = succeeded.busy
    copyInstructionDone.value = succeeded.done
    showToastSuccess(props.t('settings_personalization_instruction_copied'))
    // 可见反馈：check 图标保持约 1.5s 后复位
    copyInstructionResetTimer = setTimeout(() => {
      const reset = resetCopyInstructionFeedback()
      copyInstructionBusy.value = reset.busy
      copyInstructionDone.value = reset.done
      copyInstructionResetTimer = null
    }, COPY_INSTRUCTION_FEEDBACK_MS)
  } catch {
    const failed = failCopyInstructionFeedback()
    copyInstructionBusy.value = failed.busy
    copyInstructionDone.value = failed.done
    showToastError(props.t('settings_personalization_err_failed'))
  }
}

function openImportModal(): void {
  importModalOpen.value = true
  clearCopyInstructionResetTimer()
  const reset = resetCopyInstructionFeedback()
  copyInstructionBusy.value = reset.busy
  copyInstructionDone.value = reset.done
}

function closeImportModal(): void {
  importModalOpen.value = false
}

function handleAiMenuSelect(id: string): void {
  if (id === 'extract') {
    void openReextractModal()
    return
  }
  if (id === 'optimize') {
    openOptimizeConfirm()
  }
}

async function openReextractModal(): Promise<void> {
  if (!hasDraftText.value || overLimit.value || loadState.value !== 'ready' || aiActionBusy.value) {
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
  if (reextractBusy.value || reextractSaveBusy.value) {
    return
  }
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

function openOptimizeConfirm(): void {
  if (!hasDraftText.value || overLimit.value || loadState.value !== 'ready' || aiActionBusy.value) {
    return
  }
  // 触发前诚实提示：超可优化上限不打开配额确认、不调 AI
  if (draftText.value.trim().length > PREFERENCE_OPTIMIZE_TEXT_MAX) {
    showToastError(
      props.t('settings_personalization_err_optimize_input_too_long', [
        String(PREFERENCE_OPTIMIZE_TEXT_MAX)
      ])
    )
    return
  }
  optimizeConfirmOpen.value = true
}

function closeOptimizeConfirm(): void {
  if (optimizeBusy.value) {
    return
  }
  optimizeConfirmOpen.value = false
}

async function confirmOptimizeQuota(): Promise<void> {
  if (optimizeBusy.value) {
    return
  }
  const text = draftText.value.trim()
  if (!text) {
    return
  }
  optimizeConfirmOpen.value = false
  optimizeBusy.value = true
  optimizeOriginal.value = text
  optimizeResult.value = ''
  try {
    const res = await optimizePreferenceText({
      text,
      confirmAi: true,
      locale: props.locale === 'zh_CN' ? 'zh_CN' : 'en'
    })
    if (!res.ok) {
      const code = res.errorCode
      if (code === 'PREFERENCE_OPTIMIZE_QUOTA') {
        showToastError(props.t('settings_personalization_err_optimize_quota'))
      } else if (code === 'PREFERENCE_OPTIMIZE_SCHEMA') {
        showToastError(props.t('settings_personalization_err_optimize_schema'))
      } else if (code === 'PREFERENCE_OPTIMIZE_PROVIDER') {
        showToastError(props.t('settings_personalization_err_optimize_provider'))
      } else if (code === 'PREFERENCE_OPTIMIZE_INPUT_TOO_LONG') {
        showToastError(
          props.t('settings_personalization_err_optimize_input_too_long', [
            String(PREFERENCE_OPTIMIZE_TEXT_MAX)
          ])
        )
      } else {
        showToastError(props.t('settings_personalization_err_optimize_failed'))
      }
      return
    }
    optimizeResult.value = res.optimizedText
    optimizePreviewOpen.value = true
  } catch {
    showToastError(props.t('settings_personalization_err_optimize_failed'))
  } finally {
    optimizeBusy.value = false
  }
}

function closeOptimizePreview(): void {
  if (optimizeApplyBusy.value) {
    return
  }
  optimizePreviewOpen.value = false
  optimizeResult.value = ''
  optimizeOriginal.value = ''
}

async function applyOptimizeResult(): Promise<void> {
  if (optimizeApplyBusy.value || !optimizeResult.value.trim()) {
    return
  }
  if (optimizeResult.value.length > USER_PREFERENCE_TEXT_MAX) {
    showToastError(props.t('settings_personalization_err_preference_text_too_long'))
    return
  }
  optimizeApplyBusy.value = true
  try {
    suppressDraftWatch = true
    draftText.value = optimizeResult.value
    await nextTick()
    suppressDraftWatch = false
    autosave.value = onPreferenceDraftEdited(autosave.value, draftText.value)
    await persistDraft()
    if (autosave.value.status === 'error') {
      return
    }
    showToastSuccess(props.t('settings_personalization_optimize_applied'))
    optimizePreviewOpen.value = false
    optimizeResult.value = ''
    optimizeOriginal.value = ''
    resizeTextarea()
  } finally {
    optimizeApplyBusy.value = false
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
        content: JSON.stringify(res.envelope),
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

function closeDeleteFact(): void {
  if (deleteBusy.value) {
    return
  }
  deleteFactId.value = null
  deleteMode.value = 'fact_only'
  deleteWithSourceBlockedHint.value = null
}

function openDailyReview(): void {
  void focusOrOpenReviewTab()
}

/** 来源观察日：跟 UI locale 本地格式化。 */
function formatSourceDate(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso.slice(0, 10)
  }
  try {
    return new Intl.DateTimeFormat(getUILanguage(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(new Date(ms))
  } catch {
    return iso.slice(0, 10)
  }
}

function sourceTypeLabel(type: ConditionSource): string {
  return props.t(`settings_personalization_source_type_${type}`)
}

function sourceLine(fact: PortraitFactRecord): string {
  return fact.sources
    .map(s => `${sourceTypeLabel(s.type)} · ${formatSourceDate(s.observedAt)}`)
    .join(' · ')
}

const understandingPartition = computed(() => partitionPortraitUnderstandingFacts(facts.value))

/** 默认展示：亲写 / 导入 / 已佐证（含行为核实、有争议） */
const confirmedFacts = computed(() => understandingPartition.value.confirmed)

/** 未确认推断：折叠为一行计数入口 */
const unconfirmedInferredFacts = computed(() => understandingPartition.value.unconfirmedInferred)

const unconfirmedInferredCount = computed(() => unconfirmedInferredFacts.value.length)

const showUnderstandingEmpty = computed(
  () =>
    loadState.value === 'ready' &&
    confirmedFacts.value.length === 0 &&
    unconfirmedInferredCount.value === 0
)

function toggleUnconfirmedInferred(): void {
  unconfirmedInferredExpanded.value = !unconfirmedInferredExpanded.value
}
</script>

<template>
  <div class="settings-block" aria-labelledby="settings-personalization-heading">
    <div class="settings-section-head">
      <h2 id="settings-personalization-heading" class="settings-section-title">
        {{ t('settings_tab_personalization') }}
      </h2>
      <p class="settings-section-copy">{{ t('settings_personalization_intro') }}</p>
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
        <!-- 包裹层仅相对定位：无卡片边框/内边距；边框只在 AppTextarea -->
        <div class="settings-personalization-notes-wrap">
          <!-- 首帧直出文本域同几何；仅一个「我的偏好」标题；loading 仅禁用 -->
          <div class="settings-personalization-editor">
            <AppTextarea
              id="personalization-canonical"
              ref="textareaRef"
              v-model="draftText"
              class="settings-personalization-textarea"
              :rows="5"
              resize="none"
              :invalid="overLimit"
              :placeholder="t('settings_personalization_write_placeholder')"
              :aria-label="t('settings_personalization_block_notes')"
              :disabled="loadState !== 'ready'"
              @blur="handleTextareaBlur"
            />
            <div
              class="settings-personalization-ai-anchor"
              :class="{ 'settings-personalization-ai-anchor--busy': aiActionBusy }"
            >
              <AppMenuButton
                :label="t('settings_personalization_ai_menu_aria')"
                :aria-label="
                  aiActionBusy
                    ? t('settings_personalization_ai_busy')
                    : t('settings_personalization_ai_menu_aria')
                "
                :icon="aiMenuIcon"
                icon-only
                variant="text"
                placement="top"
                :disabled="!canOpenAiMenu"
                :items="aiMenuItems"
                @select="handleAiMenuSelect"
              />
            </div>
          </div>
          <p
            v-if="overLimit"
            class="settings-field-row__hint settings-personalization-status settings-personalization-status--error"
            role="alert"
          >
            {{ t('settings_personalization_err_preference_text_too_long') }}
          </p>
          <!-- F1：绝对定位，无状态不占高；出现/消失零跳动 -->
          <div v-if="showPreferenceStatusChrome" class="settings-personalization-status-row">
            <p
              v-if="preferenceSaveStatusLabel"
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
            </p>
            <p v-if="sourceMetaLine" class="settings-field-row__hint">{{ sourceMetaLine }}</p>
          </div>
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
        <div class="settings-group__card settings-personalization-card">
          <template v-if="showUnderstandingEmpty">
            <p class="settings-field-row__hint settings-field-row__hint--block">
              {{ t('settings_personalization_understanding_empty') }}
            </p>
          </template>
          <AppFieldRow
            v-for="fact in confirmedFacts"
            :key="fact.id"
            :label="fact.value"
            :hint="`${t(`settings_personalization_state_${fact.state}`)} · ${sourceLine(fact)}`"
          >
            <template #value>
              <AppIconButton
                type="button"
                tone="danger"
                :title="t('settings_personalization_delete_fact')"
                :aria-label="t('settings_personalization_delete_fact')"
                @click="openDeleteFact(fact.id)"
              >
                <AppIcon name="delete" />
              </AppIconButton>
            </template>
          </AppFieldRow>

          <AppFieldRow
            v-if="unconfirmedInferredCount > 0"
            variant="nav"
            :label="
              t('settings_personalization_unconfirmed_inferred_count', [
                String(unconfirmedInferredCount)
              ])
            "
            :hint="
              unconfirmedInferredExpanded
                ? t('settings_personalization_unconfirmed_inferred_collapse')
                : t('settings_personalization_unconfirmed_inferred_expand')
            "
            :aria-label="
              t('settings_personalization_unconfirmed_inferred_count', [
                String(unconfirmedInferredCount)
              ])
            "
            @click="toggleUnconfirmedInferred"
          />
          <AppFieldRow
            v-for="fact in unconfirmedInferredExpanded ? unconfirmedInferredFacts : []"
            :key="fact.id"
            :label="fact.value"
            :hint="`${t(`settings_personalization_state_${fact.state}`)} · ${sourceLine(fact)}`"
          >
            <template #value>
              <AppIconButton
                type="button"
                tone="danger"
                :title="t('settings_personalization_delete_fact')"
                :aria-label="t('settings_personalization_delete_fact')"
                @click="openDeleteFact(fact.id)"
              >
                <AppIcon name="delete" />
              </AppIconButton>
            </template>
          </AppFieldRow>

          <AppFieldRow
            variant="nav"
            :label="t('settings_personalization_notes_count')"
            :hint="t('settings_personalization_notes_count_value', [String(noteCount)])"
            :aria-label="t('settings_personalization_notes_count')"
            @click="openDailyReview"
          />

          <AppFieldRow
            variant="nav"
            :label="t('settings_personalization_learning_mirror')"
            :hint="
              dualThreadLocalLearningEnabled == null
                ? t('settings_personalization_learning_unknown')
                : dualThreadLocalLearningEnabled
                  ? t('settings_personalization_learning_on')
                  : t('settings_personalization_learning_off')
            "
            :aria-label="t('settings_personalization_learning_mirror')"
            @click="openPrivacyLearning"
          />

          <AppFieldRow
            variant="nav"
            :label="t('settings_personalization_behavior_mirror')"
            :hint="
              behaviorHistoryEnabled == null
                ? t('settings_personalization_behavior_unknown')
                : behaviorHistoryEnabled
                  ? t('settings_personalization_behavior_on')
                  : t('settings_personalization_behavior_off')
            "
            :aria-label="t('settings_personalization_behavior_mirror')"
            @click="openPrivacyLearning"
          />

          <AppFieldRow
            tone="danger"
            :label="t('settings_personalization_clear_all')"
            :hint="t('settings_personalization_clear_all_hint')"
          >
            <template #value>
              <AppButton
                v-if="!clearAllConfirm"
                type="button"
                variant="outlined"
                @click="clearAllConfirm = true"
              >
                {{ t('settings_personalization_clear_all_btn') }}
              </AppButton>
              <template v-else>
                <AppButton type="button" variant="text" @click="clearAllConfirm = false">
                  {{ t('common_cancel') }}
                </AppButton>
                <AppButton
                  type="button"
                  variant="filled"
                  :busy="clearAllBusy"
                  @click="handleClearAll"
                >
                  {{ t('settings_personalization_clear_all_confirm') }}
                </AppButton>
              </template>
            </template>
          </AppFieldRow>
        </div>
      </section>

      <!-- 导出 -->
      <section class="settings-group" :aria-label="t('settings_personalization_block_export')">
        <h3 class="settings-group__label">{{ t('settings_personalization_block_export') }}</h3>
        <div class="settings-group__card settings-personalization-card">
          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_export_v2_hint') }}
          </p>
          <AppCheckbox v-model="exportIncludeBehavior" class="settings-field-row">
            {{ t('settings_personalization_export_behavior') }}
          </AppCheckbox>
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

    <!-- 从其他 AI 导入（Gemini 形态：圆角浅灰 prompt 框 + 框内复制胶囊；无底部取消；右上角 X） -->
    <AppModal
      :open="importModalOpen"
      :title="t('settings_personalization_import_modal_title')"
      :description="t('settings_personalization_import_modal_desc')"
      size="md"
      show-close-button
      @close="closeImportModal"
    >
      <div class="settings-personalization-instruction-box">
        <pre class="settings-personalization-instruction">{{ instructionText }}</pre>
        <div class="settings-personalization-instruction-fade" aria-hidden="true" />
        <AppButton
          type="button"
          variant="outlined"
          class="settings-personalization-copy-capsule"
          :disabled="copyInstructionBusy"
          :data-copy-state="copyInstructionDone ? 'done' : copyInstructionBusy ? 'busy' : 'idle'"
          :title="
            copyInstructionDone
              ? t('settings_personalization_instruction_copied_btn')
              : t('settings_personalization_copy_instruction')
          "
          :aria-label="
            copyInstructionDone
              ? t('settings_personalization_instruction_copied_btn')
              : t('settings_personalization_copy_instruction')
          "
          @click="handleCopyInstruction"
        >
          <AppIcon :name="copyInstructionDone ? 'check_circle' : 'content_copy'" />
          <span>{{
            copyInstructionDone
              ? t('settings_personalization_instruction_copied_btn')
              : t('settings_personalization_copy_instruction')
          }}</span>
        </AppButton>
      </div>
    </AppModal>

    <!-- 提炼为了解 -->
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
        <AppButton type="button" variant="text" @click="reextractAiConfirm = false">
          {{ t('common_cancel') }}
        </AppButton>
        <AppButton
          type="button"
          variant="filled"
          :busy="reextractBusy"
          @click="runReextractParse(true)"
        >
          {{ t('settings_personalization_confirm_ai') }}
        </AppButton>
      </div>
      <p class="settings-field-row__hint">{{ t('settings_personalization_reextract_hint') }}</p>
      <div
        v-for="cand in reextractCandidates"
        :key="cand.id"
        class="settings-field-row settings-personalization-candidate"
      >
        <AppCheckbox
          v-model="cand.selected"
          :aria-label="t('settings_personalization_chip_candidate_aria')"
        />
        <AppInput
          v-model="cand.text"
          class="settings-personalization-chip-input"
          :aria-label="t('settings_personalization_chip_candidate_aria')"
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

    <!-- 优化表达：配额确认 -->
    <AppConfirmModal
      :open="optimizeConfirmOpen"
      :title="t('settings_personalization_optimize_confirm_title')"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('settings_personalization_optimize_confirm_btn')"
      :loading="optimizeBusy"
      @close="closeOptimizeConfirm"
      @confirm="confirmOptimizeQuota"
    >
      <p class="settings-field-row__hint settings-field-row__hint--block">
        {{ t('settings_personalization_optimize_confirm_desc') }}
      </p>
    </AppConfirmModal>

    <!-- 优化表达：原文 / 改写对照 -->
    <AppModal
      :open="optimizePreviewOpen"
      :title="t('settings_personalization_optimize_preview_title')"
      :description="t('settings_personalization_optimize_preview_desc')"
      size="md"
      :loading="optimizeApplyBusy"
      @close="closeOptimizePreview"
    >
      <p class="settings-field-row__label">{{ t('settings_personalization_optimize_original') }}</p>
      <pre class="settings-personalization-compare">{{ optimizeOriginal }}</pre>
      <p class="settings-field-row__label">{{ t('settings_personalization_optimize_result') }}</p>
      <pre class="settings-personalization-compare">{{ optimizeResult }}</pre>
      <template #actions>
        <AppButton type="button" variant="text" @click="closeOptimizePreview">
          {{ t('common_cancel') }}
        </AppButton>
        <AppButton
          type="button"
          variant="filled"
          :busy="optimizeApplyBusy"
          :disabled="!optimizeResult.trim()"
          @click="applyOptimizeResult"
        >
          {{ t('settings_personalization_optimize_apply') }}
        </AppButton>
      </template>
    </AppModal>

    <!-- 删了解三选一 -->
    <AppConfirmModal
      :open="deleteFactId != null"
      :title="t('settings_personalization_delete_fact_title')"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('settings_personalization_confirm')"
      confirm-tone="danger"
      :loading="deleteBusy"
      @close="closeDeleteFact"
      @confirm="confirmDeleteFact"
    >
      <AppRadioGroup
        v-model="deleteMode"
        name="personalization-delete-mode"
        :aria-label="t('settings_personalization_delete_fact_title')"
        :options="[
          {
            value: 'fact_only',
            label: t('settings_personalization_delete_mode_fact_only')
          },
          {
            value: 'with_source',
            label: t('settings_personalization_delete_mode_with_source'),
            disabled: deleteWithSourceBlockedHint != null
          },
          {
            value: 'suppress_source_type',
            label: t('settings_personalization_delete_mode_suppress')
          }
        ]"
      />
      <p v-if="deleteWithSourceBlockedHint" class="settings-field-row__hint">
        {{
          t(
            deleteWithSourceBlockedHint === 'behavior'
              ? 'settings_personalization_delete_source_behavior_hint'
              : 'settings_personalization_delete_source_inference_hint'
          )
        }}
      </p>
    </AppConfirmModal>
  </div>
</template>

<style scoped>
.settings-personalization-title-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-xs);
  margin-bottom: var(--space-2xs);
}

.settings-personalization-title-row .settings-group__label {
  margin: 0;
}

/**
 * 了解 / 导出卡：默认 settings-group__card overflow:hidden 会裁焦环 → visible。
 * 偏好文本域已脱离卡片，见 .settings-personalization-notes-wrap。
 */
.settings-personalization-card {
  overflow: visible;
}

/**
 * H1/H2：仅相对定位 + overflow visible，无边框/背景/内边距；
 * 供 sparkles 与状态行绝对定位；焦环四边不被裁。
 */
.settings-personalization-notes-wrap {
  position: relative;
  overflow: visible;
}

.settings-personalization-editor {
  position: relative;
}

.settings-personalization-textarea {
  width: 100%;
}

.settings-personalization-textarea :deep(.app-textarea) {
  min-height: 120px;
  max-height: 280px;

  /* 右下角 AI 图标留位（热区对齐 --space-section=40），避免遮字 */
  padding-right: calc(var(--space-section) + var(--space-sm));
  padding-bottom: calc(var(--space-section) + var(--space-2xs));
  overflow-y: auto;
}

.settings-personalization-ai-anchor {
  position: absolute;
  right: var(--space-2xs);
  bottom: var(--space-2xs);
  z-index: 1;
}

.settings-personalization-ai-anchor--busy :deep(.app-icon) {
  animation: settings-personalization-ai-spin 0.85s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .settings-personalization-ai-anchor--busy :deep(.app-icon) {
    animation: none;
  }
}

@keyframes settings-personalization-ai-spin {
  to {
    transform: rotate(360deg);
  }
}

/* F1：挂在包裹层底外，不占布局高度；不压下方「了解」标题 */
.settings-personalization-status-row {
  position: absolute;
  top: 100%;
  right: var(--space-xs);
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2xs);
  margin-top: var(--space-2xs);
  pointer-events: none;
}

.settings-personalization-status-row :deep(.app-button) {
  pointer-events: auto;
}

.settings-personalization-status {
  margin: 0;
}

.settings-personalization-status--error {
  color: var(--danger);
}

.settings-personalization-candidate {
  align-items: center;
  gap: var(--space-xs);
}

.settings-personalization-chip-input {
  flex: 1;
  min-width: 128px;
}

/* E1：语义浅灰圆角 prompt 容器 */
.settings-personalization-instruction-box {
  position: relative;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  overflow: hidden;
}

.settings-personalization-instruction {
  max-height: 200px;
  margin: 0;

  /* 底边为复制胶囊 + 渐隐留位，避免遮挡首行与末行可读 */
  padding: var(--space-sm) var(--space-sm) calc(var(--space-section) + var(--space-sm));
  border: none;
  border-radius: 0;
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: inherit;
  white-space: pre-wrap;
  color: var(--on-surface);
  background: transparent;
  overflow: auto;
}

/* 底部渐隐：色跟 surface-2，深浅模式自动正确 */
.settings-personalization-instruction-fade {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  height: calc(var(--space-section) + var(--space-sm));
  background: linear-gradient(to top, var(--surface-2) 28%, transparent);
  pointer-events: none;
}

/* E2：框内右下角复制胶囊；定高定最小宽，复制态不挤弹窗 */
.settings-personalization-instruction-box :deep(.settings-personalization-copy-capsule) {
  position: absolute;
  right: var(--space-sm);
  bottom: var(--space-sm);
  z-index: 2;
  min-width: 5.5rem;
  min-height: 32px;
  padding: 0 var(--space-sm);
  border-radius: var(--radius-full);
  font-size: var(--text-caption);
  color: var(--on-surface);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-sm);
}

.settings-personalization-instruction-box
  :deep(.settings-personalization-copy-capsule:hover:not(:disabled)) {
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-raised));
}

.settings-personalization-instruction-box
  :deep(.settings-personalization-copy-capsule:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.settings-personalization-compare {
  max-height: 160px;
  margin: 0 0 var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: inherit;
  white-space: pre-wrap;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 4%, var(--surface-card));
  overflow: auto;
}

.settings-personalization-chip-existing {
  opacity: 0.75;
}
</style>
