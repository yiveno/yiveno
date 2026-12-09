<script setup lang="ts">
/**
 * Settings「偏好与了解」栏：亲写说明 / AI 导入 / 了解清单 / 导出。
 */
import { computed, onMounted, ref, watch } from 'vue'

import { buildPreferenceExportInstruction } from '@/core/preferences/preference-export-instruction'
import {
  buildPreferenceImportStatementTexts,
  type PreferenceImportCandidate
} from '@/core/preferences/parse-preference-import'
import {
  USER_PREFERENCE_COUNT_MAX,
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  portraitFactHasNonDeletableSourceHere,
  type DeletePortraitUnderstandingMode
} from '@/core/preferences/delete-portrait-understanding-mode'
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

const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const preferences = ref<UserPreferenceRecord[]>([])
const facts = ref<PortraitFactRecord[]>([])
const noteCount = ref(0)

const draftText = ref('')
/** 非空时「保存」走更新而非新建 */
const editingPreferenceId = ref<string | null>(null)
const saveBusy = ref(false)
const expandedIds = ref<Set<string>>(new Set())

const importPaste = ref('')
const importSourceLabel = ref('')
const importBusy = ref(false)
const copyInstructionBusy = ref(false)
const copyInstructionDone = ref(false)
const aiConfirmPending = ref(false)
const previewCandidates = ref<PreferenceImportCandidate[]>([])
const previewStatements = ref<string[]>([])
const previewUnrecognized = ref<string[]>([])
const previewStatementKeep = ref(true)
const saveImportBusy = ref(false)

const deleteFactId = ref<string | null>(null)
const deleteMode = ref<DeletePortraitUnderstandingMode>('fact_only')
const deleteBusy = ref(false)
/** 当前删除目标若含行为/命题源，with_source 预禁用 */
const deleteWithSourceBlockedHint = ref<'behavior' | 'inference' | null>(null)
/** 预览后解析路径：用于隐私文案（检测前不宣称本机解析） */
const previewParsePath = ref<'template' | 'ai' | 'ai_fallback' | null>(null)
/** AI 成功/失败是否已计配额（仅 ai / ai_fallback） */
const previewQuotaCharged = ref<boolean | null>(null)

const deletePrefId = ref<string | null>(null)
const deletePrefAlsoChips = ref(false)
const deletePrefBusy = ref(false)

const clearAllBusy = ref(false)
const clearAllConfirm = ref(false)

const exportBusy = ref(false)
const exportIncludeBehavior = ref(false)

const instructionText = computed(() => buildPreferenceExportInstruction(props.locale))

const selectedCandidateCount = computed(
  () => previewCandidates.value.filter(c => c.selected).length
)
/** 将保存的原文段：按勾选重算，敏感/推断/抑制仅勾选后进原文 */
const statementsForSave = computed(() => {
  if (!previewStatementKeep.value) {
    return [] as string[]
  }
  if (previewCandidates.value.length > 0) {
    return buildPreferenceImportStatementTexts(previewCandidates.value)
  }
  return previewStatements.value.filter(s => s.trim())
})

const statementSaveCount = computed(() => statementsForSave.value.length)

const activeFacts = computed(() => facts.value.filter(f => f.state !== 'invalid'))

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
    preferences.value = prefRes.preferences
    facts.value = factRes.facts
    noteCount.value = factRes.noteCount
    loadState.value = 'ready'
  } catch {
    loadState.value = 'error'
  }
}

onMounted(() => {
  void reload()
})

function toggleExpand(id: string): void {
  const next = new Set(expandedIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  expandedIds.value = next
}

function isCollapsed(text: string, id: string): boolean {
  const lines = text.split(/\r?\n/).length
  return lines > 3 && !expandedIds.value.has(id)
}

function beginEditPreference(row: UserPreferenceRecord): void {
  editingPreferenceId.value = row.id
  draftText.value = row.text
}

function cancelEditPreference(): void {
  editingPreferenceId.value = null
  draftText.value = ''
}

async function handleSaveDraft(): Promise<void> {
  if (saveBusy.value) {
    return
  }
  const text = draftText.value.trim()
  if (!text) {
    return
  }
  if (text.length > USER_PREFERENCE_TEXT_MAX) {
    showToastError(props.t('settings_personalization_err_text_too_long'))
    return
  }
  const editingId = editingPreferenceId.value
  if (editingId == null && preferences.value.length >= USER_PREFERENCE_COUNT_MAX) {
    showToastError(props.t('settings_personalization_err_count_exceeded'))
    return
  }
  saveBusy.value = true
  try {
    const res =
      editingId != null
        ? await updateUserPreference({ id: editingId, text })
        : await createUserPreference({ text })
    if (!res.ok) {
      showToastError(props.t(`settings_personalization_err_${res.errorCode.toLowerCase()}`))
      return
    }
    draftText.value = ''
    editingPreferenceId.value = null
    showToastSuccess(props.t('settings_personalization_saved'))
    await reload()
  } catch {
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    saveBusy.value = false
  }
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
      previewStatementKeep.value = res.statementTexts.length > 0 || res.candidates.length > 0
      return
    }
    previewParsePath.value = res.path
    previewQuotaCharged.value = res.quotaCharged
    previewCandidates.value = res.candidates.map(c => ({ ...c }))
    previewStatements.value = [...res.statementTexts]
    previewUnrecognized.value = [...res.unrecognized]
    // AI 无候选时默认不 keep；有候选则跟 statementsKeepDefault
    previewStatementKeep.value =
      res.path === 'ai_fallback'
        ? false
        : res.statementsKeepDefault || res.candidates.some(c => c.selected)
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
  saveImportBusy.value = true
  try {
    const statements = statementsForSave.value
    const chips = previewCandidates.value.filter(c => c.selected).map(c => c.text)
    if (statements.length === 0 && chips.length === 0) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    const sourceLabel = importSourceLabel.value.trim()
    const res = await savePreferenceImport({
      statements,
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
    previewCandidates.value = []
    previewStatements.value = []
    previewUnrecognized.value = []
    previewParsePath.value = null
    previewQuotaCharged.value = null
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

async function confirmDeletePreference(): Promise<void> {
  if (!deletePrefId.value || deletePrefBusy.value) {
    return
  }
  deletePrefBusy.value = true
  try {
    const res = await deleteUserPreference({
      id: deletePrefId.value,
      alsoDeleteChips: deletePrefAlsoChips.value
    })
    if (!res.ok) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    deletePrefId.value = null
    deletePrefAlsoChips.value = false
    await reload()
  } finally {
    deletePrefBusy.value = false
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

watch(importPaste, () => {
  previewCandidates.value = []
  previewStatements.value = []
  previewUnrecognized.value = []
  aiConfirmPending.value = false
  previewParsePath.value = null
  previewQuotaCharged.value = null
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
      <!-- 我的偏好说明 -->
      <section class="settings-group" :aria-label="t('settings_personalization_block_notes')">
        <h3 class="settings-group__label">{{ t('settings_personalization_block_notes') }}</h3>
        <div class="settings-group__card">
          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_notes_hint') }}
          </p>

          <div v-if="loadState === 'loading'" class="settings-field-row">
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">
                {{ t('settings_personalization_notes_list') }}
              </p>
              <p class="settings-field-row__hint">
                {{ t('settings_personalization_placeholder') }}
              </p>
            </div>
          </div>

          <template v-else-if="preferences.length === 0">
            <p class="settings-field-row__hint settings-field-row__hint--block">
              {{ t('settings_personalization_notes_empty') }}
            </p>
          </template>

          <div
            v-for="row in preferences"
            :key="row.id"
            class="settings-field-row settings-personalization-note"
          >
            <div class="settings-field-row__copy">
              <p
                class="settings-field-row__hint"
                :class="{ 'settings-personalization-note__clamp': isCollapsed(row.text, row.id) }"
              >
                {{ row.text }}
              </p>
              <p class="settings-field-row__hint">
                {{
                  t('settings_personalization_note_source', [
                    row.sourceLabel || row.source,
                    row.createdAt.slice(0, 10)
                  ])
                }}
              </p>
              <AppButton
                v-if="row.text.split(/\r?\n/).length > 3"
                type="button"
                variant="text"
                @click="toggleExpand(row.id)"
              >
                {{
                  expandedIds.has(row.id)
                    ? t('settings_personalization_collapse')
                    : t('settings_personalization_expand')
                }}
              </AppButton>
            </div>
            <div class="settings-field-row__value settings-personalization-note__actions">
              <AppButton
                type="button"
                variant="text"
                :title="t('settings_personalization_edit_note')"
                :aria-label="t('settings_personalization_edit_note')"
                @click="beginEditPreference(row)"
              >
                <AppIcon name="edit_note" />
              </AppButton>
              <AppButton
                type="button"
                variant="text"
                :title="t('settings_personalization_delete_note')"
                :aria-label="t('settings_personalization_delete_note')"
                @click="deletePrefId = row.id"
              >
                <AppIcon name="delete" />
              </AppButton>
            </div>
          </div>

          <div class="settings-field-row">
            <div class="settings-field-row__copy" style="flex: 1">
              <label class="settings-field-row__label" for="personalization-draft">
                {{
                  editingPreferenceId
                    ? t('settings_personalization_edit_label')
                    : t('settings_personalization_write_label')
                }}
              </label>
              <textarea
                id="personalization-draft"
                v-model="draftText"
                class="settings-personalization-textarea"
                rows="4"
                :maxlength="USER_PREFERENCE_TEXT_MAX"
                :placeholder="t('settings_personalization_write_placeholder')"
              />
            </div>
          </div>
          <div class="settings-field-row">
            <div class="settings-field-row__value settings-personalization-note__actions">
              <AppButton
                v-if="editingPreferenceId"
                type="button"
                variant="text"
                @click="cancelEditPreference"
              >
                {{ t('common_cancel') }}
              </AppButton>
              <AppButton
                type="button"
                variant="filled"
                :busy="saveBusy"
                :disabled="loadState !== 'ready' || !draftText.trim()"
                @click="handleSaveDraft"
              >
                {{ t('settings_personalization_save_note') }}
              </AppButton>
            </div>
          </div>
        </div>
      </section>

      <!-- 从常用 AI 导入 -->
      <section class="settings-group" :aria-label="t('settings_personalization_block_import')">
        <h3 class="settings-group__label">{{ t('settings_personalization_block_import') }}</h3>
        <div class="settings-group__card">
          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_import_step1') }}
          </p>
          <div class="settings-field-row">
            <div class="settings-field-row__value">
              <AppButton
                type="button"
                variant="outlined"
                :busy="copyInstructionBusy"
                @click="handleCopyInstruction"
              >
                {{
                  copyInstructionDone
                    ? t('settings_personalization_instruction_copied_btn')
                    : t('settings_personalization_copy_instruction')
                }}
              </AppButton>
            </div>
          </div>

          <p class="settings-field-row__hint settings-field-row__hint--block">
            {{ t('settings_personalization_import_step2') }}
          </p>
          <div class="settings-field-row">
            <div class="settings-field-row__copy" style="flex: 1">
              <textarea
                v-model="importPaste"
                class="settings-personalization-textarea"
                rows="6"
                :placeholder="t('settings_personalization_paste_placeholder')"
              />
              <div class="settings-personalization-source-row">
                <input
                  v-model="importSourceLabel"
                  class="settings-personalization-source-input"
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
            </div>
          </div>

          <p class="settings-field-row__hint settings-field-row__hint--block">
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
          <div class="settings-field-row">
            <div class="settings-field-row__value">
              <AppButton
                v-if="!aiConfirmPending"
                type="button"
                variant="outlined"
                :busy="importBusy"
                :disabled="!importPaste.trim()"
                @click="handlePreviewImport(false)"
              >
                {{ t('settings_personalization_preview') }}
              </AppButton>
              <template v-else>
                <AppButton
                  type="button"
                  variant="filled"
                  :busy="importBusy"
                  @click="handleConfirmAiParse"
                >
                  {{ t('settings_personalization_confirm_ai') }}
                </AppButton>
                <AppButton type="button" variant="text" @click="aiConfirmPending = false">
                  {{ t('common_cancel') }}
                </AppButton>
              </template>
            </div>
          </div>

          <template
            v-if="
              previewCandidates.length || previewStatements.length || previewUnrecognized.length
            "
          >
            <p class="settings-field-row__hint settings-field-row__hint--block">
              {{ t('settings_personalization_import_step3') }}
            </p>
            <label class="settings-field-row">
              <input v-model="previewStatementKeep" type="checkbox" />
              <span>{{ t('settings_personalization_keep_statements') }}</span>
            </label>
            <p class="settings-field-row__hint settings-field-row__hint--block">
              {{ t('settings_personalization_statements_exclude_hint') }}
            </p>
            <p
              v-if="
                previewCandidates.length === 0 &&
                previewStatements.length > 0 &&
                (previewParsePath === 'ai' || previewParsePath === 'ai_fallback')
              "
              class="settings-field-row__hint settings-field-row__hint--block"
            >
              {{ t('settings_personalization_statements_no_chips_hint') }}
            </p>
            <p
              v-if="!previewStatementKeep && selectedCandidateCount > 0"
              class="settings-field-row__hint settings-field-row__hint--block"
            >
              {{ t('settings_personalization_chips_without_notes_hint') }}
            </p>
            <div
              v-for="cand in previewCandidates"
              :key="cand.id"
              class="settings-field-row settings-personalization-candidate"
            >
              <input v-model="cand.selected" type="checkbox" />
              <input v-model="cand.text" class="settings-personalization-source-input" />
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
              <p class="settings-field-row__label">
                {{ t('settings_personalization_unrecognized') }}
              </p>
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
            <div class="settings-field-row">
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="filled"
                  :busy="saveImportBusy"
                  @click="handleSaveImport"
                >
                  {{
                    t('settings_personalization_save_import', [
                      String(statementSaveCount),
                      String(selectedCandidateCount)
                    ])
                  }}
                </AppButton>
              </div>
            </div>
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

    <!-- 删亲写确认 -->
    <div v-if="deletePrefId" class="settings-personalization-dialog" role="dialog">
      <p>{{ t('settings_personalization_delete_note_confirm') }}</p>
      <p class="settings-field-row__hint">
        {{ t('settings_personalization_delete_note_chips_keep') }}
      </p>
      <label>
        <input v-model="deletePrefAlsoChips" type="checkbox" />
        {{ t('settings_personalization_delete_note_also_chips') }}
      </label>
      <div>
        <AppButton
          type="button"
          variant="filled"
          :busy="deletePrefBusy"
          @click="confirmDeletePreference"
        >
          {{ t('settings_personalization_confirm') }}
        </AppButton>
        <AppButton type="button" variant="text" @click="deletePrefId = null">
          {{ t('common_cancel') }}
        </AppButton>
      </div>
    </div>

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
.settings-personalization-textarea {
  width: 100%;
  min-height: 5rem;
  resize: vertical;
  font: inherit;
  padding: 0.5rem 0.65rem;
  border-radius: 0.5rem;
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  background: Canvas;
  color: CanvasText;
}

.settings-personalization-note__clamp {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.settings-personalization-note__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  align-items: center;
  justify-content: flex-end;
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
  font: inherit;
  padding: 0.35rem 0.5rem;
  border-radius: 0.4rem;
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  background: Canvas;
  color: CanvasText;
}

.settings-personalization-candidate {
  align-items: center;
  gap: 0.5rem;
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
</style>
