<script setup lang="ts">
/**
 * Settings「偏好与了解」：canonical 文本域（右下角 sparkles 单击优化）+ 瘦身导入弹窗 + 了解清单 + 导出。
 * 芯片自动提炼：正文保存成功后后台跑；失败静默只记日志。
 * 优化表达：结果直接填入 → 待确认（暂停防抖、回退常驻）；失焦保存成功后回退消失。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import { buildPreferenceExportInstruction } from '@/core/preferences/preference-export-instruction'
import {
  beginPreferenceAutosave,
  completePreferenceAutosaveFailure,
  completePreferenceAutosaveSuccess,
  onPreferenceDraftEdited,
  type PreferenceAutosaveSnapshot
} from '@/core/preferences/preference-autosave-state'
import {
  decideOptimizeInlineArrival,
  shouldClearOptimizeRevertAfterSave,
  shouldScheduleDebouncedAutosave
} from '@/core/preferences/preference-optimize-inline'
import { DREAMING_PREFER_READ_ENABLED } from '@/core/dreaming/dreaming-constants'
import { PREFERENCE_OPTIMIZE_TEXT_MAX } from '@/core/preferences/preference-optimize-limit'
import { selectAutoExtractChipTexts } from '@/core/preferences/select-auto-extract-chips'
import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  formatPortraitSourceLine,
  joinMiddleDotSegments
} from '@/core/portrait/format-portrait-sources'
import { partitionPortraitUnderstandingFacts } from '@/core/portrait/partition-portrait-understanding'
import {
  portraitTrustTierMessageKey,
  resolvePortraitTrustTier
} from '@/core/portrait/portrait-trust-tier'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import type { UiLocaleId } from '@/core/i18n/ui-locale'
import type { PreferenceErrorCode } from '@/core/messaging/preference-messages'
import type { UserPreferenceSource } from '@/core/preferences/user-preference'
import type { ConditionSource } from '@/core/recall/condition-credibility'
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
import { logger } from '@/infrastructure/logging/logger'
import { useAppToast } from '@/ui/use-app-toast'
import { getUILanguage } from '@/infrastructure/i18n/t'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppCheckbox from '@/ui/AppCheckbox.vue'
import AppFieldRow from '@/ui/AppFieldRow.vue'
import AppInfoTip from '@/ui/AppInfoTip.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/ui/icons/icon-paths'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppModal from '@/ui/AppModal.vue'
import AppOutlinedGroupLabel from '@/ui/AppOutlinedGroupLabel.vue'
import AppTextarea from '@/ui/AppTextarea.vue'
import { getMicroConfirmChannel, triggerMicroConfirm } from '@/ui/use-micro-confirm'
import {
  buildUnderstandingLayoutHint,
  readUnderstandingLayoutHint,
  writeUnderstandingLayoutHint,
  type UnderstandingLayoutHint
} from '@/pages/settings/personalization-understanding-layout-hint'

defineOptions({ name: 'SettingsPersonalizationPanel' })

const props = defineProps<{
  t: TranslateFn
  locale: UiLocaleId
  /** null = 设置未就绪，镜像显示未知 */
  dualThreadLocalLearningEnabled: boolean | null
  /** null = 设置未就绪，镜像显示未知 */
  behaviorHistoryEnabled: boolean | null
  /** null = 设置未就绪；false 时优化按钮禁用（icon 仍在） */
  aiFeaturesEnabled: boolean | null
}>()

/** 条件/亲写来源 → i18n（禁模板拼接）。 */
const SOURCE_TYPE_MESSAGE_KEYS: Record<ConditionSource, MessageKey> = {
  behavior: 'settings_personalization_source_type_behavior',
  statement: 'settings_personalization_source_type_statement',
  inference: 'settings_personalization_source_type_inference',
  correction: 'settings_personalization_source_type_correction',
  manual: 'settings_personalization_source_type_manual',
  imported: 'settings_personalization_source_type_imported'
}

/** 偏好写入失败 → 用户文案；未登记码回落 failed。 */
const PREFERENCE_ERROR_MESSAGE_KEYS: Record<PreferenceErrorCode, MessageKey> = {
  PREFERENCE_FAILED: 'settings_personalization_err_preference_failed',
  PREFERENCE_TEXT_TOO_LONG: 'settings_personalization_err_preference_text_too_long',
  PREFERENCE_COUNT_EXCEEDED: 'settings_personalization_err_preference_count_exceeded',
  FACT_NOT_FOUND: 'settings_personalization_err_failed',
  TOMBSTONE_NOT_PENDING: 'settings_personalization_err_failed',
  PREFERENCE_AI_CONFIRM_REQUIRED: 'settings_personalization_err_failed',
  PREFERENCE_AI_PARSE_FAILED: 'settings_personalization_err_failed',
  PREFERENCE_AI_OFF: 'settings_personalization_err_ai_off',
  PREFERENCE_OPTIMIZE_PROVIDER: 'settings_personalization_err_optimize_provider',
  PREFERENCE_OPTIMIZE_SCHEMA: 'settings_personalization_err_optimize_schema',
  PREFERENCE_OPTIMIZE_QUOTA: 'settings_personalization_err_optimize_quota',
  PREFERENCE_OPTIMIZE_INPUT_TOO_LONG: 'settings_personalization_err_optimize_input_too_long',
  PREFERENCE_OPTIMIZE_FAILED: 'settings_personalization_err_optimize_failed'
}

const {
  success: showToastSuccess,
  error: showToastError,
  info: showToastInfo,
  show: showToast
} = useAppToast()

const AUTOSAVE_MS = 800
/** 保存成功后合并自动提炼（本机模板）；避免连敲重复解析 */
const AUTO_EXTRACT_SETTLE_MS = 2500

const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const preference = ref<UserPreferenceRecord | null>(null)
const facts = ref<PortraitFactRecord[]>([])
/** null = 未 settle；禁 loading 猜 0 */
const noteCount = ref<number | null>(null)
/**
 * 了解卡异步区布局提示（同步 sessionStorage）。
 * 有提示 → 首帧骨架同几何；无提示 → 门控到 ready，禁无预留插入。
 */
const layoutHint = ref<UnderstandingLayoutHint | null>(readUnderstandingLayoutHint())

const draftText = ref('')
const autosave = ref<PreferenceAutosaveSnapshot>({
  status: 'idle',
  lastSavedText: '',
  resaveQueued: false
})
let autosaveTimer: ReturnType<typeof setTimeout> | null = null
/** 跳过首次 draft 赋值触发的 dirty */
let suppressDraftWatch = false

const importModalOpen = ref(false)
const copyInstructionBusy = ref(false)
const COPY_INSTRUCTION_CHANNEL = 'settings:copy-instruction'
const copyInstructionChannel = getMicroConfirmChannel(COPY_INSTRUCTION_CHANNEL)

/** 自动提炼：不挡编辑；不转 sparkles loading */
let autoExtractTimer: ReturnType<typeof setTimeout> | null = null
let autoExtractBusy = false
let autoExtractQueuedText: string | null = null
/** 已对这段正文跑过自动提炼（成功或无可写芯片），同文不重跑 */
let lastAutoExtractText = ''

/** 优化表达：单击 sparkles 即调；结果内联填入，可回退到优化前 */
const optimizeBusy = ref(false)
/** 非空 = 可回退；值为优化前草稿快照 */
const optimizeRevertTo = ref<string | null>(null)

const deleteBusy = ref(false)
/** soft 删除待提交墓碑：撤销窗内可恢复且不记 tombstone */
type PendingDelete = {
  factId: string
  restoreFact: PortraitFactRecord
  commitTimer: ReturnType<typeof setTimeout>
}
let pendingDelete: PendingDelete | null = null
const UNDO_DELETE_MS = 5000

const clearAllBusy = ref(false)
const clearAllConfirm = ref(false)

const exportBusy = ref(false)
const exportIncludeBehavior = ref(false)
/** 敏感条目明示：下载前待确认的导出结果 */
const pendingSensitiveExport = ref<{
  format: 'md' | 'json'
  markdown: string
  envelope: unknown
  sensitiveItems: string[]
} | null>(null)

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
    row.sourceLabel || preferenceSourceTypeLabel(row.source),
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

/** 状态条：有保存态或来源行才填文案；底栏容器恒在（流内定高，禁 absolute 压下节） */
const showPreferenceStatusChrome = computed(
  () => preferenceSaveStatusLabel.value || Boolean(sourceMetaLine.value)
)

const hasDraftText = computed(() => draftText.value.trim().length > 0)

/** 优化进行中：sparkles 转 loading，禁重复触发；编辑与自动提炼不阻塞 */
const aiActionBusy = computed(() => optimizeBusy.value)

const optimizeRevertPending = computed(() => optimizeRevertTo.value != null)

const canTriggerOptimize = computed(
  () =>
    loadState.value === 'ready' &&
    hasDraftText.value &&
    !overLimit.value &&
    !aiActionBusy.value &&
    props.aiFeaturesEnabled === true
)

const optimizeButtonTitle = computed(() => {
  if (aiActionBusy.value) {
    return props.t('settings_personalization_ai_busy')
  }
  if (props.aiFeaturesEnabled === false) {
    return props.t('settings_personalization_ai_optimize_ai_off')
  }
  return props.t('settings_personalization_ai_optimize')
})

const aiActionIcon = computed((): AppIconName =>
  aiActionBusy.value ? 'loader_circle' : 'sparkles'
)

/** 写入 facts + 刷新布局提示（reload / 删除 / 清空 / 导入后路径） */
function applyUnderstandingFacts(nextFacts: PortraitFactRecord[], nextNoteCount: number): void {
  facts.value = nextFacts
  noteCount.value = nextNoteCount
  const hint = buildUnderstandingLayoutHint(nextFacts)
  layoutHint.value = hint
  writeUnderstandingLayoutHint(hint)
}

async function reload(): Promise<void> {
  loadState.value = 'loading'
  noteCount.value = null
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
    applyUnderstandingFacts(factRes.facts, factRes.noteCount)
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
  if (autoExtractTimer != null) {
    clearTimeout(autoExtractTimer)
    autoExtractTimer = null
  }
  // 卸载前补记墓碑，避免撤销窗未关就丢抑制
  if (pendingDelete != null) {
    const factId = pendingDelete.factId
    clearPendingDeleteTimer()
    void commitPendingTombstone(factId)
  }
  copyInstructionChannel.reset()
})

function clearAutosaveTimer(): void {
  if (autosaveTimer != null) {
    clearTimeout(autosaveTimer)
    autosaveTimer = null
  }
}

function scheduleAutosave(): void {
  clearAutosaveTimer()
  autosaveTimer = setTimeout(() => {
    void persistDraft()
  }, AUTOSAVE_MS)
}

watch(draftText, () => {
  if (suppressDraftWatch || loadState.value !== 'ready') {
    return
  }
  autosave.value = onPreferenceDraftEdited(autosave.value, draftText.value)
  const dirty = autosave.value.status === 'dirty'
  if (
    shouldScheduleDebouncedAutosave({
      draftDirty: dirty,
      optimizePendingConfirm: optimizeRevertTo.value != null
    })
  ) {
    scheduleAutosave()
    return
  }
  // 待确认态或未 dirty：清掉已排队防抖，避免定时先于失焦保存
  if (optimizeRevertTo.value != null) {
    clearAutosaveTimer()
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
    // 与已存正文一致：回退入口不再需要
    if (
      shouldClearOptimizeRevertAfterSave({
        revertPending: optimizeRevertTo.value != null,
        saveSucceeded: true
      })
    ) {
      optimizeRevertTo.value = null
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
      // 正文清空：下次再写同文仍可自动提炼；旧芯片不在此删
      lastAutoExtractText = ''
    } else {
      const res = preference.value
        ? await updateUserPreference({ id: preference.value.id, text: trimmed })
        : await createUserPreference({ text: trimmed })
      if (!res.ok) {
        autosave.value = completePreferenceAutosaveFailure(autosave.value)
        showToastError(props.t(PREFERENCE_ERROR_MESSAGE_KEYS[res.errorCode]))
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
    // 正文保存已跑否定 contested 同步：刷新了解清单（不等提炼/整页 reload）
    const factRes = await listPortraitUnderstanding()
    if (factRes.ok) {
      applyUnderstandingFacts(factRes.facts, factRes.noteCount)
    }
    if (
      shouldClearOptimizeRevertAfterSave({
        revertPending: optimizeRevertTo.value != null,
        saveSucceeded: true
      })
    ) {
      optimizeRevertTo.value = null
    }
    if (done.shouldResave) {
      scheduleAutosave()
    } else if (preference.value != null && persistedText.trim()) {
      // 正文已落盘且无排队再存 → 合并调度自动提炼
      scheduleAutoExtract(persistedText.trim())
    }
  } catch {
    autosave.value = completePreferenceAutosaveFailure(autosave.value)
    showToastError(props.t('settings_personalization_err_failed'))
  }
}

function scheduleAutoExtract(text: string): void {
  const trimmed = text.trim()
  if (!trimmed || trimmed === lastAutoExtractText) {
    return
  }
  if (autoExtractTimer != null) {
    clearTimeout(autoExtractTimer)
  }
  autoExtractTimer = setTimeout(() => {
    autoExtractTimer = null
    void runAutoExtract(trimmed)
  }, AUTO_EXTRACT_SETTLE_MS)
}

/**
 * 系统自动提炼芯片：敏感/推断/抑制默认不写；已存在跳过；旧芯片不删。
 * 失败只打日志，不打扰正文保存态。
 */
async function runAutoExtract(text: string): Promise<void> {
  const trimmed = text.trim()
  if (!trimmed || trimmed === lastAutoExtractText) {
    return
  }
  if (autoExtractBusy) {
    autoExtractQueuedText = trimmed
    return
  }
  const pref = preference.value
  if (!pref || loadState.value !== 'ready') {
    return
  }
  autoExtractBusy = true
  autoExtractQueuedText = null
  try {
    // A0：只走本机模板；非模板不发 AI、不扣配额
    const parseRes = await parsePreferenceImport({
      text: trimmed,
      localOnly: true,
      locale: props.locale === 'zh_CN' ? 'zh_CN' : 'en'
    })
    if (!parseRes.ok) {
      logger.warn('Preferences', '自动提炼解析失败（静默）', { errorCode: parseRes.errorCode })
      return
    }
    if (parseRes.path === 'local_skip' || parseRes.path === 'ai_confirm_required') {
      lastAutoExtractText = trimmed
      return
    }
    const candidates = 'candidates' in parseRes ? parseRes.candidates : []
    const chipTexts = selectAutoExtractChipTexts(candidates, existingFactValues.value, trimmed)
    if (chipTexts.length === 0) {
      lastAutoExtractText = trimmed
      return
    }
    const writeRes = await updateUserPreference({
      id: pref.id,
      text: pref.text,
      chips: chipTexts
    })
    if (!writeRes.ok) {
      logger.warn('Preferences', '自动提炼写芯片失败（静默）', { errorCode: writeRes.errorCode })
      return
    }
    lastAutoExtractText = trimmed
    const added = writeRes.chipsWritten
    if (added > 0) {
      showToastSuccess(props.t('settings_personalization_auto_extract_added', [String(added)]))
      const factRes = await listPortraitUnderstanding()
      if (factRes.ok) {
        applyUnderstandingFacts(factRes.facts, factRes.noteCount)
      }
    }
  } catch (error) {
    logger.warn('Preferences', '自动提炼异常（静默）', {
      error: error instanceof Error ? error.message : String(error)
    })
  } finally {
    autoExtractBusy = false
    const queued = autoExtractQueuedText
    autoExtractQueuedText = null
    if (queued != null && queued !== lastAutoExtractText) {
      scheduleAutoExtract(queued)
    }
  }
}

function handleTextareaBlur(): void {
  clearAutosaveTimer()
  void persistDraft()
}

async function handleCopyInstruction(): Promise<void> {
  if (copyInstructionBusy.value) {
    return
  }
  copyInstructionBusy.value = true
  try {
    const ok = await copyTextToClipboard(instructionText.value)
    if (!ok) {
      triggerMicroConfirm(COPY_INSTRUCTION_CHANNEL, 'error', {
        label: props.t('micro_confirm_copy_failed'),
        labelIcon: 'circle_alert',
        announce: props.t('settings_personalization_err_failed')
      })
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    triggerMicroConfirm(COPY_INSTRUCTION_CHANNEL, 'success', {
      label: props.t('micro_confirm_copied'),
      labelIcon: 'content_copy',
      confetti: true,
      announce: props.t('settings_personalization_instruction_copied')
    })
  } catch {
    triggerMicroConfirm(COPY_INSTRUCTION_CHANNEL, 'error', {
      label: props.t('micro_confirm_copy_failed'),
      labelIcon: 'circle_alert',
      announce: props.t('settings_personalization_err_failed')
    })
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    copyInstructionBusy.value = false
  }
}

function openImportModal(): void {
  importModalOpen.value = true
  copyInstructionChannel.reset()
}

function closeImportModal(): void {
  importModalOpen.value = false
}

/** sparkles 单击：直接触发优化表达（无菜单、无配额确认弹窗、无对照确认弹窗）。 */
async function handleOptimizeClick(): Promise<void> {
  if (!canTriggerOptimize.value) {
    return
  }
  const snapshotAtRequest = draftText.value
  const text = snapshotAtRequest.trim()
  if (!text) {
    return
  }
  // 触发前诚实门禁：超可优化上限不调 AI
  if (text.length > PREFERENCE_OPTIMIZE_TEXT_MAX) {
    showToastError(
      props.t('settings_personalization_err_optimize_input_too_long', [
        String(PREFERENCE_OPTIMIZE_TEXT_MAX)
      ])
    )
    return
  }
  optimizeBusy.value = true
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
    const decision = decideOptimizeInlineArrival({
      currentDraft: draftText.value,
      snapshotAtRequest,
      optimizedText: res.optimizedText,
      maxTextLength: USER_PREFERENCE_TEXT_MAX
    })
    if (decision.kind === 'skip') {
      showToastInfo(props.t('settings_personalization_optimize_skipped'))
      return
    }
    if (decision.kind === 'reject_too_long') {
      showToastError(props.t('settings_personalization_err_preference_text_too_long'))
      return
    }
    // 先入待确认：清已排队防抖，再写草稿（watch 见 pending 不再 schedule）
    clearAutosaveTimer()
    optimizeRevertTo.value = decision.revertTo
    suppressDraftWatch = true
    draftText.value = decision.nextDraft
    await nextTick()
    suppressDraftWatch = false
    autosave.value = onPreferenceDraftEdited(autosave.value, draftText.value)
    // 待确认态：不 scheduleAutosave；失焦才 persistDraft
  } catch {
    showToastError(props.t('settings_personalization_err_optimize_failed'))
  } finally {
    optimizeBusy.value = false
  }
}

/** 回退到优化前正文；退出待确认并恢复正常防抖保存。 */
function handleOptimizeRevert(): void {
  const revertTo = optimizeRevertTo.value
  if (revertTo == null) {
    return
  }
  clearAutosaveTimer()
  suppressDraftWatch = true
  draftText.value = revertTo
  void nextTick().then(() => {
    suppressDraftWatch = false
    optimizeRevertTo.value = null
    autosave.value = onPreferenceDraftEdited(autosave.value, draftText.value)
    if (
      shouldScheduleDebouncedAutosave({
        draftDirty: autosave.value.status === 'dirty',
        optimizePendingConfirm: false
      })
    ) {
      scheduleAutosave()
    }
  })
}

function clearPendingDeleteTimer(): void {
  if (pendingDelete != null) {
    clearTimeout(pendingDelete.commitTimer)
    pendingDelete = null
  }
}

async function commitPendingTombstone(factId: string): Promise<void> {
  const res = await deletePortraitUnderstandingFact({
    factId,
    mode: 'commit_tombstone'
  })
  if (!res.ok) {
    logger.warn('Preferences', '补记墓碑失败', { errorCode: res.errorCode, factId })
  }
}

async function handleDeleteFact(factId: string): Promise<void> {
  if (deleteBusy.value) {
    return
  }
  // 若有未提交墓碑的上一条，先提交再删下一条
  if (pendingDelete != null) {
    const prev = pendingDelete
    clearPendingDeleteTimer()
    await commitPendingTombstone(prev.factId)
  }
  deleteBusy.value = true
  try {
    const res = await deletePortraitUnderstandingFact({
      factId,
      mode: 'soft'
    })
    if (!res.ok || !res.restoreFact) {
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    const restoreFact = res.restoreFact
    const commitTimer = setTimeout(() => {
      if (pendingDelete?.factId !== factId) {
        return
      }
      pendingDelete = null
      void commitPendingTombstone(factId)
    }, UNDO_DELETE_MS)
    pendingDelete = { factId, restoreFact, commitTimer }
    await reload()
    showToast({
      tone: 'success',
      message: props.t('settings_personalization_deleted'),
      durationMs: UNDO_DELETE_MS,
      action: {
        label: props.t('settings_personalization_undo_delete'),
        icon: 'undo',
        onClick: () => {
          void undoDeleteFact(factId, restoreFact)
        }
      }
    })
  } finally {
    deleteBusy.value = false
  }
}

async function undoDeleteFact(factId: string, restoreFact: PortraitFactRecord): Promise<void> {
  if (pendingDelete?.factId === factId) {
    clearTimeout(pendingDelete.commitTimer)
    pendingDelete = null
  }
  const res = await deletePortraitUnderstandingFact({
    factId,
    mode: 'undo',
    restoreFact
  })
  if (!res.ok) {
    showToastError(props.t('settings_personalization_err_failed'))
    return
  }
  showToastSuccess(props.t('settings_personalization_undo_done'))
  await reload()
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

function downloadPersonalizationExport(input: {
  format: 'md' | 'json'
  markdown: string
  envelope: unknown
}): void {
  const day = new Date().toISOString().slice(0, 10)
  if (input.format === 'md') {
    downloadTextFile({
      filename: `yiveno-personalization-${day}.md`,
      content: input.markdown,
      mimeType: 'text/markdown'
    })
  } else {
    downloadTextFile({
      filename: `yiveno-personalization-${day}.json`,
      content: JSON.stringify(input.envelope),
      mimeType: 'application/json'
    })
  }
  triggerMicroConfirm(`settings:personalization-export-${input.format}`, 'success', {
    label: props.t('micro_confirm_exported'),
    confetti: true,
    announce: props.t('settings_personalization_export_done')
  })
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
      triggerMicroConfirm(`settings:personalization-export-${format}`, 'error', {
        label: props.t('micro_confirm_export_failed'),
        announce: props.t('settings_personalization_err_failed')
      })
      showToastError(props.t('settings_personalization_err_failed'))
      return
    }
    if (res.sensitiveItems.length > 0) {
      pendingSensitiveExport.value = {
        format,
        markdown: res.markdown,
        envelope: res.envelope,
        sensitiveItems: res.sensitiveItems
      }
      return
    }
    downloadPersonalizationExport({
      format,
      markdown: res.markdown,
      envelope: res.envelope
    })
  } catch {
    triggerMicroConfirm(`settings:personalization-export-${format}`, 'error', {
      label: props.t('micro_confirm_export_failed'),
      announce: props.t('settings_personalization_err_failed')
    })
    showToastError(props.t('settings_personalization_err_failed'))
  } finally {
    exportBusy.value = false
  }
}

function closeSensitiveExportConfirm(): void {
  pendingSensitiveExport.value = null
}

function confirmSensitiveExport(): void {
  const pending = pendingSensitiveExport.value
  if (!pending) {
    return
  }
  pendingSensitiveExport.value = null
  downloadPersonalizationExport(pending)
}

const sensitiveExportConfirmBody = computed(() => {
  const pending = pendingSensitiveExport.value
  if (!pending) {
    return ''
  }
  return props.t('settings_personalization_export_sensitive_body', [
    pending.sensitiveItems.join(' · ')
  ])
})

function openPrivacyLearning(): void {
  void focusOrOpenSettingsTab({ section: 'privacy' })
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
  return props.t(SOURCE_TYPE_MESSAGE_KEYS[type])
}

function preferenceSourceTypeLabel(source: UserPreferenceSource): string {
  return props.t(SOURCE_TYPE_MESSAGE_KEYS[source])
}

function sourceLine(fact: PortraitFactRecord): string {
  return formatPortraitSourceLine(fact.sources, {
    typeLabel: sourceTypeLabel,
    formatDate: formatSourceDate,
    countLabel: (typeLabel, count) =>
      props.t('settings_personalization_source_type_count', [typeLabel, String(count)])
  })
}

function factTrustHint(fact: PortraitFactRecord): string {
  if (fact.state === 'invalid' || (fact.validTo != null && fact.validTo !== '')) {
    return joinMiddleDotSegments([
      props.t('settings_personalization_trust_expired'),
      sourceLine(fact)
    ])
  }
  const tier = resolvePortraitTrustTier(fact)
  const tierLabel = tier
    ? props.t(portraitTrustTierMessageKey(tier))
    : props.t('settings_personalization_state_invalid')
  return joinMiddleDotSegments([tierLabel, sourceLine(fact)])
}

const understandingPartition = computed(() => partitionPortraitUnderstandingFacts(facts.value))

/** 默认展示：亲写 / 导入 / 已佐证（含行为核实、有争议） */
const confirmedFacts = computed(() => understandingPartition.value.confirmed)

/** 未确认推断：折叠为一行计数入口 */
const unconfirmedInferredFacts = computed(() => understandingPartition.value.unconfirmedInferred)

const unconfirmedInferredCount = computed(() => unconfirmedInferredFacts.value.length)

/** 已失效：默认不展示，展开可查 */
const expiredUnderstandingFacts = computed(() => understandingPartition.value.expired)

const expiredUnderstandingCount = computed(() => expiredUnderstandingFacts.value.length)

/**
 * 了解 + 导出壳：ready / 有同步布局提示 / 本轮仍持有 facts（reload 中）才挂。
 * 无提示的首帧不挂固定行，避免 facts 到达后无预留插入顶移。
 */
const understandingShellReady = computed(
  () => loadState.value === 'ready' || layoutHint.value != null || facts.value.length > 0
)

/**
 * 首帧骨架：loading 且尚无 facts 正文、但有布局提示。
 * 不展示计数文案，只占 AppFieldRow 同几何。
 */
const showUnderstandingSkeleton = computed(
  () => loadState.value === 'loading' && layoutHint.value != null && facts.value.length === 0
)

const understandingSkeletonConfirmedCount = computed(() =>
  showUnderstandingSkeleton.value ? (layoutHint.value?.confirmedCount ?? 0) : 0
)

const understandingSkeletonShowUnconfirmed = computed(
  () => showUnderstandingSkeleton.value && Boolean(layoutHint.value?.hasUnconfirmedRow)
)

const understandingSkeletonShowExpired = computed(
  () => showUnderstandingSkeleton.value && Boolean(layoutHint.value?.hasExpiredRow)
)
</script>

<template>
  <section class="settings-block" aria-labelledby="settings-personalization-heading">
    <div class="settings-section-head">
      <h2 id="settings-personalization-heading" class="settings-section-title">
        {{ t('settings_tab_personalization') }}
      </h2>
    </div>
    <p class="settings-section-copy settings-personalization-intro">
      <span>{{ t('settings_personalization_intro') }}</span>
      <AppInfoTip
        :text="t('settings_personalization_intro_tip')"
        :ariaLabel="t('app_info_tip_more')"
      />
    </p>

    <div v-if="loadState === 'error'" class="settings-card-stack">
      <p class="settings-error" role="alert">{{ t('settings_personalization_load_error') }}</p>
      <AppButton
        type="button"
        variant="outlined"
        class="settings-retry-btn"
        :title="t('action_retry')"
        :aria-label="t('action_retry')"
        @click="reload"
      >
        <AppIcon name="refresh" size="18px" />
        <span>{{ t('action_retry') }}</span>
      </AppButton>
    </div>

    <div class="settings-card-stack" :aria-busy="loadState === 'loading'">
      <!-- 我的偏好（canonical 文本域） -->
      <section
        class="settings-group app-outlined-group settings-personalization-notes-group"
        :aria-label="t('settings_personalization_block_notes')"
      >
        <AppOutlinedGroupLabel>{{
          t('settings_personalization_block_notes')
        }}</AppOutlinedGroupLabel>
        <!-- 包裹层仅相对定位：无卡片边框/内边距；边框只在 AppTextarea -->
        <div class="settings-personalization-notes-wrap">
          <!-- 首帧直出文本域同几何；仅一个「我的偏好」标题；loading 仅禁用 -->
          <div class="settings-personalization-editor">
            <AppTextarea
              id="personalization-canonical"
              v-model="draftText"
              class="settings-personalization-textarea"
              :rows="3"
              resize="vertical"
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
              <AppButtonGroup>
                <AppIconButton
                  v-if="optimizeRevertPending"
                  type="button"
                  :title="t('settings_personalization_optimize_revert')"
                  :aria-label="t('settings_personalization_optimize_revert')"
                  @click="handleOptimizeRevert"
                >
                  <AppIcon name="undo" />
                </AppIconButton>
                <AppButton
                  type="button"
                  variant="outlined"
                  class="settings-personalization-ai-btn"
                  :disabled="!canTriggerOptimize"
                  :aria-busy="aiActionBusy ? 'true' : undefined"
                  :title="optimizeButtonTitle"
                  :aria-label="optimizeButtonTitle"
                  @click="handleOptimizeClick"
                >
                  <AppIcon :name="aiActionIcon" size="18px" />
                  <span>{{
                    aiActionBusy
                      ? t('settings_personalization_ai_busy')
                      : t('settings_personalization_ai_optimize')
                  }}</span>
                </AppButton>
              </AppButtonGroup>
            </div>
          </div>
          <p
            v-if="overLimit"
            class="settings-field-row__hint settings-personalization-status settings-personalization-status--error"
            role="alert"
          >
            {{ t('settings_personalization_err_preference_text_too_long') }}
          </p>
          <!-- 底栏同行：左状态自适应，右导入钮定宽 -->
          <div class="settings-personalization-footer-row">
            <div class="settings-personalization-status-row" aria-live="polite">
              <p
                v-if="optimizeRevertPending"
                class="settings-field-row__hint settings-personalization-status"
              >
                {{ t('settings_personalization_optimize_quota_hint') }}
              </p>
              <template v-if="showPreferenceStatusChrome">
                <p
                  v-if="preferenceSaveStatusLabel"
                  class="settings-field-row__hint settings-personalization-status"
                  :class="{
                    'settings-personalization-status--error': saveStatus === 'error'
                  }"
                >
                  <template v-if="saveStatus === 'saving'">{{
                    t('settings_personalization_save_status_saving')
                  }}</template>
                  <template v-else-if="saveStatus === 'saved'">{{
                    t('settings_personalization_save_status_saved')
                  }}</template>
                  <template v-else-if="saveStatus === 'error'">
                    {{ t('settings_personalization_save_status_error') }}
                    <AppIconButton
                      type="button"
                      :title="t('action_retry')"
                      :aria-label="t('action_retry')"
                      @click="persistDraft"
                    >
                      <AppIcon name="refresh" size="18px" />
                    </AppIconButton>
                  </template>
                  <template v-else-if="saveStatus === 'dirty'">{{
                    t('settings_personalization_save_status_dirty')
                  }}</template>
                </p>
                <p v-if="sourceMetaLine" class="settings-field-row__hint">{{ sourceMetaLine }}</p>
              </template>
            </div>
            <AppButton
              type="button"
              class="settings-personalization-import-btn"
              variant="outlined"
              :disabled="loadState !== 'ready'"
              :title="t('settings_personalization_import_open')"
              :aria-label="t('settings_personalization_import_open')"
              @click="openImportModal"
            >
              <AppIcon name="clipboard_paste" size="18px" />
              <span>{{ t('settings_personalization_import_open') }}</span>
            </AppButton>
          </div>
        </div>
      </section>

      <!--
        了解 + 导出：无布局提示的首帧门控到 ready；
        有提示则首帧骨架占异步区，固定行（命题/学习/习惯/清除）与导出不顶移。
      -->
      <template v-if="understandingShellReady">
        <!-- Yiveno 对我的了解 -->
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_personalization_block_understanding')"
        >
          <AppOutlinedGroupLabel>{{
            t('settings_personalization_block_understanding')
          }}</AppOutlinedGroupLabel>
          <div
            class="settings-group__card settings-personalization-card settings-personalization-card--understanding"
          >
            <!-- 异步区：骨架或 ready 内容；固定行在下方，loading→ready 不移位 -->
            <div
              class="settings-personalization-understanding-async"
              data-testid="personalization-understanding-async"
            >
              <template v-if="showUnderstandingSkeleton">
                <div
                  v-for="idx in understandingSkeletonConfirmedCount"
                  :key="`understanding-skel-confirmed-${idx}`"
                  class="settings-field-row settings-personalization-understanding-skeleton-row"
                  aria-hidden="true"
                >
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">
                      <span class="settings-value-slot__line settings-value-slot__line--mid" />
                    </p>
                    <p class="settings-field-row__hint">
                      <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                    </p>
                  </div>
                  <div class="settings-field-row__value" aria-hidden="true">
                    <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                  </div>
                </div>
                <div
                  v-if="understandingSkeletonShowUnconfirmed"
                  class="settings-field-row settings-field-row--nav-row settings-personalization-understanding-skeleton-row"
                  aria-hidden="true"
                >
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">
                      <span class="settings-value-slot__line settings-value-slot__line--mid" />
                    </p>
                    <p class="settings-field-row__hint">
                      <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                    </p>
                  </div>
                  <span class="settings-field-row__trail" aria-hidden="true">
                    <AppIcon name="chevron_right" size="18px" />
                  </span>
                </div>
                <div
                  v-if="understandingSkeletonShowExpired"
                  class="settings-field-row settings-field-row--nav-row settings-personalization-understanding-skeleton-row"
                  aria-hidden="true"
                >
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">
                      <span class="settings-value-slot__line settings-value-slot__line--mid" />
                    </p>
                    <p class="settings-field-row__hint">
                      <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                    </p>
                  </div>
                  <span class="settings-field-row__trail" aria-hidden="true">
                    <AppIcon name="chevron_right" size="18px" />
                  </span>
                </div>
              </template>
              <template v-else>
                <AppFieldRow
                  v-for="fact in confirmedFacts"
                  :key="fact.id"
                  :label="fact.value"
                  :hint="factTrustHint(fact)"
                >
                  <template #value>
                    <AppIconButton
                      type="button"
                      tone="danger"
                      :title="t('settings_personalization_delete_fact')"
                      :aria-label="t('settings_personalization_delete_fact')"
                      @click="handleDeleteFact(fact.id)"
                    >
                      <AppIcon name="delete" />
                    </AppIconButton>
                  </template>
                </AppFieldRow>

                <details
                  v-if="unconfirmedInferredCount > 0"
                  class="settings-details settings-personalization-fold"
                  data-testid="personalization-unconfirmed-fold"
                >
                  <summary class="settings-details__summary ui-focus-ring--radius-sm">
                    <span class="settings-details__summary-label ui-focus-ring--radius-sm">
                      {{
                        t('settings_personalization_unconfirmed_inferred_count', [
                          String(unconfirmedInferredCount)
                        ])
                      }}
                    </span>
                    <AppIcon
                      class="settings-details__chevron ui-dual-toggle-chevron"
                      name="expand_more"
                      size="18px"
                      aria-hidden="true"
                    />
                  </summary>
                  <AppFieldRow
                    v-for="fact in unconfirmedInferredFacts"
                    :key="fact.id"
                    :label="fact.value"
                    :hint="factTrustHint(fact)"
                  >
                    <template #value>
                      <AppIconButton
                        type="button"
                        tone="danger"
                        :title="t('settings_personalization_delete_fact')"
                        :aria-label="t('settings_personalization_delete_fact')"
                        @click="handleDeleteFact(fact.id)"
                      >
                        <AppIcon name="delete" />
                      </AppIconButton>
                    </template>
                  </AppFieldRow>
                </details>

                <details
                  v-if="expiredUnderstandingCount > 0"
                  class="settings-details settings-personalization-fold"
                  data-testid="personalization-expired-fold"
                >
                  <summary class="settings-details__summary ui-focus-ring--radius-sm">
                    <span class="settings-details__summary-label ui-focus-ring--radius-sm">
                      {{
                        t('settings_personalization_expired_count', [
                          String(expiredUnderstandingCount)
                        ])
                      }}
                    </span>
                    <AppIcon
                      class="settings-details__chevron ui-dual-toggle-chevron"
                      name="expand_more"
                      size="18px"
                      aria-hidden="true"
                    />
                  </summary>
                  <AppFieldRow
                    v-for="fact in expiredUnderstandingFacts"
                    :key="`expired:${fact.id}`"
                    :label="fact.value"
                    :hint="factTrustHint(fact)"
                  >
                    <template #value>
                      <AppIconButton
                        type="button"
                        tone="danger"
                        :title="t('settings_personalization_delete_fact')"
                        :aria-label="t('settings_personalization_delete_fact')"
                        @click="handleDeleteFact(fact.id)"
                      >
                        <AppIcon name="delete" />
                      </AppIconButton>
                    </template>
                  </AppFieldRow>
                </details>
              </template>
            </div>

            <div
              class="settings-personalization-understanding-fixed"
              data-testid="personalization-understanding-fixed"
            >
              <AppFieldRow
                v-if="DREAMING_PREFER_READ_ENABLED"
                variant="nav"
                :label="t('settings_personalization_notes_count')"
                :aria-label="t('settings_personalization_notes_count')"
                @click="openDailyReview"
              >
                <template #hint>
                  <span
                    v-if="noteCount === null"
                    class="settings-value-slot__line settings-value-slot__line--narrow"
                    aria-hidden="true"
                  />
                  <template v-else>{{
                    t('settings_personalization_notes_count_value', [String(noteCount)])
                  }}</template>
                </template>
              </AppFieldRow>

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
                    tone="danger"
                    :title="t('settings_personalization_clear_all_btn')"
                    :aria-label="t('settings_personalization_clear_all_btn')"
                    @click="clearAllConfirm = true"
                  >
                    <AppIcon name="delete" size="18px" />
                    <span>{{ t('settings_personalization_clear_all_btn') }}</span>
                  </AppButton>
                  <AppButtonGroup v-else justify="end">
                    <AppButton type="button" variant="text" @click="clearAllConfirm = false">
                      {{ t('common_cancel') }}
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="filled"
                      tone="danger"
                      :busy="clearAllBusy"
                      :title="t('settings_personalization_clear_all_confirm')"
                      @click="handleClearAll"
                    >
                      <AppIcon name="delete" size="18px" />
                      <span>{{ t('settings_personalization_clear_all_confirm') }}</span>
                    </AppButton>
                  </AppButtonGroup>
                </template>
              </AppFieldRow>
            </div>
          </div>
        </section>

        <!-- 导出 -->
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_personalization_block_export')"
        >
          <AppOutlinedGroupLabel>{{
            t('settings_personalization_block_export')
          }}</AppOutlinedGroupLabel>
          <div class="settings-group__card settings-personalization-card">
            <p
              class="settings-field-row__hint settings-field-row__hint--block settings-personalization-export-lead"
            >
              <span>{{ t('settings_personalization_export_v2_hint') }}</span>
              <AppInfoTip
                :text="t('settings_personalization_export_v2_tip')"
                :ariaLabel="t('app_info_tip_more')"
              />
            </p>
            <AppFieldRow>
              <template #label>
                <AppCheckbox v-model="exportIncludeBehavior">
                  {{ t('settings_personalization_export_behavior') }}
                </AppCheckbox>
              </template>
            </AppFieldRow>
            <div class="settings-field-row">
              <AppButtonGroup justify="end" class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="outlined"
                  :busy="exportBusy"
                  :title="t('settings_personalization_export_md')"
                  @click="handleExport('md')"
                >
                  <AppMicroConfirm channel="settings:personalization-export-md" size="18px">
                    <AppIcon name="download" size="18px" />
                  </AppMicroConfirm>
                  <span>{{ t('settings_personalization_export_md') }}</span>
                </AppButton>
                <AppButton
                  type="button"
                  variant="outlined"
                  :busy="exportBusy"
                  :title="t('settings_personalization_export_json')"
                  @click="handleExport('json')"
                >
                  <AppMicroConfirm channel="settings:personalization-export-json" size="18px">
                    <AppIcon name="download" size="18px" />
                  </AppMicroConfirm>
                  <span>{{ t('settings_personalization_export_json') }}</span>
                </AppButton>
              </AppButtonGroup>
            </div>
          </div>
        </section>
      </template>
    </div>

    <AppConfirmModal
      :open="pendingSensitiveExport != null"
      :title="t('settings_personalization_export_sensitive_title')"
      :body="sensitiveExportConfirmBody"
      :cancel-label="t('common_cancel')"
      :confirm-label="t('settings_personalization_export_sensitive_confirm')"
      @close="closeSensitiveExportConfirm"
      @confirm="confirmSensitiveExport"
    />

    <!-- 从AI导入（Gemini 形态：圆角浅灰 prompt 框 + 框内复制胶囊；无底部取消；右上角 X） -->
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
        <AppIconButton
          type="button"
          class="settings-personalization-copy-capsule"
          :disabled="copyInstructionBusy"
          :data-copy-state="
            copyInstructionChannel.state.value === 'success'
              ? 'done'
              : copyInstructionChannel.state.value === 'error'
                ? 'error'
                : copyInstructionBusy
                  ? 'busy'
                  : 'idle'
          "
          :title="
            copyInstructionChannel.state.value === 'success'
              ? t('settings_personalization_instruction_copied_btn')
              : t('settings_personalization_copy_instruction')
          "
          :aria-label="
            copyInstructionChannel.state.value === 'success'
              ? t('settings_personalization_instruction_copied_btn')
              : t('settings_personalization_copy_instruction')
          "
          @click="handleCopyInstruction"
        >
          <AppMicroConfirm :channel="COPY_INSTRUCTION_CHANNEL" label-align="end" size="18px">
            <AppIcon name="content_copy" size="18px" />
          </AppMicroConfirm>
        </AppIconButton>
      </div>
    </AppModal>
  </section>
</template>

<style scoped>
.settings-personalization-intro {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
  margin-bottom: var(--space-md);
}

.settings-personalization-export-lead {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2xs);
}

.settings-personalization-notes-group {
  padding-top: var(--space-md);
}

/**
 * 了解 / 导出卡：默认 settings-group__card overflow:hidden 会裁焦环 → visible。
 * 偏好文本域已脱离卡片，见 .settings-personalization-notes-wrap。
 */
.settings-personalization-card {
  overflow: visible;
}

/**
 * 了解卡：异步区（骨架/facts）在上，固定行（命题/学习/习惯/清除）在下。
 * 禁止仅靠整卡 min-height 冒充异步行预留；无提示时门控到 ready。
 */
.settings-personalization-understanding-async {
  display: block;
}

.settings-personalization-understanding-fixed {
  display: block;
}

.settings-personalization-understanding-skeleton-row {
  pointer-events: none;
}

/**
 * 仅相对定位 + overflow visible；无卡片边框/背景。
 * 内边距 ≥ outline(2)+offset(2)：祖先 .settings-block 的
 * content-visibility:auto 带 paint containment，全宽控件左右边/焦环会被裁。
 */
.settings-personalization-notes-wrap {
  position: relative;
  padding: var(--space-xs);
  overflow: visible;
}

/**
 * 变量挂在本页真实 DOM 包裹层（非 AppTextarea 根）：
 * AppTextarea inheritAttrs:false 时，父 scoped 选子组件 class 常挂不上 → 空态无变化。
 * 自定义属性向下继承进 .app-textarea。
 */
.settings-personalization-editor {
  /*
   * 默认三行高（pad 上 sm + 下 section/2xs + body×relaxed×3）；
   * field-sizing:fixed 防止空态/placeholder 被 content 压成一行。
   * 溢出内部滚动；sparkles+回退双图标右留位。
   */
  --app-textarea-field-sizing: fixed;
  --app-textarea-height: calc(
    var(--space-sm) + (var(--space-section) + var(--space-2xs)) +
      (var(--text-body) * var(--leading-relaxed) * 3)
  );
  --app-textarea-min-height: var(--app-textarea-height);
  --app-textarea-max-height: 280px;
  --app-textarea-padding-right: calc(
    (var(--app-icon-button-size, 40px) * 2) + var(--space-2xs) + var(--space-sm)
  );
  --app-textarea-padding-bottom: calc(var(--space-section) + var(--space-2xs));
  --app-textarea-overflow-y: auto;

  position: relative;
}

.settings-personalization-textarea {
  width: 100%;
}

.settings-personalization-ai-anchor {
  position: absolute;
  right: var(--space-2xs);
  bottom: var(--space-2xs);
  z-index: calc(var(--z-base) + 1);
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2xs);
}

.settings-personalization-ai-anchor--busy {
  --app-icon-animation: yiveno-spin var(--motion-duration-spin) var(--motion-easing-linear) infinite;
}

.settings-personalization-ai-btn {
  min-height: 36px;
  padding: 0 var(--space-sm);
  font-size: var(--text-meta);
  white-space: nowrap;
  background: var(--surface-raised);
}

.settings-personalization-ai-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-raised));
}

@media (prefers-reduced-motion: reduce) {
  .settings-personalization-ai-anchor--busy {
    --app-icon-animation: none;
  }
}

/* 文本域下底栏：左状态自适应剩余宽，右导入钮（clipboard_paste + 短文案） */
.settings-personalization-footer-row {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
  margin-top: var(--space-xs);
}

/* 流内定高：空/有文案同高，不压下方「了解」标题 */
.settings-personalization-status-row {
  display: flex;
  flex-wrap: wrap;
  flex: 1 1 0;
  justify-content: flex-start;
  align-items: center;
  gap: var(--space-2xs);
  box-sizing: border-box;
  min-width: 0;
  min-height: calc(var(--text-caption) * var(--leading-snug));
}

/* 右端：左 clipboard_paste + 短文案；不挤占左侧状态行 */
.settings-personalization-import-btn {
  flex: 0 0 auto;
  white-space: nowrap;
}

.settings-personalization-status {
  margin: 0;
}

.settings-personalization-status--error {
  color: var(--danger);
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
  overscroll-behavior: contain;
}

/* 底部渐隐：色跟 surface-2，深浅模式自动正确 */
.settings-personalization-instruction-fade {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: calc(var(--z-base) + 1);
  height: calc(var(--space-section) + var(--space-sm));
  background: linear-gradient(to top, var(--surface-2) 28%, transparent);
  pointer-events: none;
}

/*
 * E2：框内右下角纯 icon 复制；挂 AppIconButton 根 class → 子根可无 :deep。
 * 40×40 热区与 AppIconButton 对齐，态切换零位移。
 */
.settings-personalization-instruction-box .settings-personalization-copy-capsule {
  position: absolute;
  right: var(--space-sm);
  bottom: var(--space-sm);
  z-index: calc(var(--z-base) + 2);
  color: var(--on-surface);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-sm);
}

.settings-personalization-instruction-box
  .settings-personalization-copy-capsule:hover:not(:disabled) {
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-raised));
}
</style>
