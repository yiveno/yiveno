/**
 * Recall 壳空状态 / 恢复文案选择（纯函数；文案经注入的 translate）。
 * i18n key 仍用 `popup_*` 前缀（遗留）；现行消费方为 Side Panel。
 *
 * 可见截断（宽度 / 省略号）交给 UI CSS；此处只归一空白与病态安全上限。
 */
import type { TranslateFn } from '@/core/i18n/translate'

/** 空态标题插值病态安全上限（非布局宽度）。 */
const NO_MATCH_CLUE_SAFETY_MAX = 200

/** Recall 壳侧金库是否已有可检内容。 */
export type RecallShellVaultState =
  | 'unknown' // 尚未判定（探测中；不展示可见「加载中」文案）
  | 'empty' // 空库
  | 'ready' // 有条目可找
  | 'error' // 探测失败（诚实错误 + 重试）

/**
 * 空库时书签同步燃料提示（决定文案分流，不单独挡 composer）。
 * - sync_off：未开书签同步（Settings / GS 关）
 * - importing：已开且首次全量 / bulk 进行中（pending/running；内部进度态）
 * - sync_on_empty：已开但库仍空（无书签 / 失败 / 已完成 0）
 */
export type RecallShellBookmarkFuel =
  | 'sync_off' // 未开书签同步
  | 'importing' // 已开且同步首次全量进行中
  | 'sync_on_empty' // 已开但库仍空

/** 空态正文片段：可内嵌「打开 Settings 书签同步 / 帮助区 / 金库 / 新找」等链接。 */
export type RecallShellTextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'open_bookmark_sync_settings'; text: string }
  | { kind: 'open_behavior_import_settings'; text: string }
  | { kind: 'open_ai_settings'; text: string }
  | { kind: 'open_account_settings'; text: string }
  | { kind: 'open_help_settings'; text: string }
  | { kind: 'open_vault'; text: string } // 看全部收藏 → 金库
  | { kind: 'start_new_find'; text: string } // 换个新查找 → New find
  | { kind: 'clear_type_retry'; text: string } // 换个类型 → 去掉类型锚再找

export interface RecallShellEmptyCopy {
  title: string
  /** 纯文本（片段拼接）；测试 / a11y 回退 */
  body: string
  /** 有「同步书签」可点链时提供；UI 优先渲染片段 */
  bodySegments?: RecallShellTextSegment[]
}

/** 归一空白；超安全上限才尾省略。 */
function normalizeClueForCopy(clue: string): string {
  const trimmed = clue.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= NO_MATCH_CLUE_SAFETY_MAX) {
    return trimmed
  }
  return `${trimmed.slice(0, NO_MATCH_CLUE_SAFETY_MAX - 1).trimEnd()}…`
}

function joinTextSegments(segments: RecallShellTextSegment[]): string {
  return segments.map(segment => segment.text).join('')
}

/**
 * 由同步开关 + 导入/全量状态推导空库燃料态。
 * 开关关时忽略进度状态（避免从未同步的残留 pending 误导文案）。
 * 入参 bookmarkSyncEnabled = Settings/权威同步开关（ADR-031）。
 */
export function resolveRecallShellBookmarkFuel(input: {
  bookmarkSyncEnabled: boolean
  importStatus?: 'pending' | 'running' | 'completed' | 'failed' | null | undefined
}): RecallShellBookmarkFuel {
  if (!input.bookmarkSyncEnabled) {
    return 'sync_off'
  }
  if (input.importStatus === 'running' || input.importStatus === 'pending') {
    return 'importing'
  }
  return 'sync_on_empty'
}

/** 空库 Idle：未开同步时展示「同步书签」CTA（非首存引导）。 */
export function shouldShowRecallEmptyImportCta(input: {
  vault: RecallShellVaultState
  firstSaveGuidance: boolean
  bookmarkFuel: RecallShellBookmarkFuel
}): boolean {
  return input.vault === 'empty' && !input.firstSaveGuidance && input.bookmarkFuel === 'sync_off'
}

/** 空库 Idle：已开同步但仍空时，提供打开书签设置的软后路。 */
export function shouldShowRecallEmptyBookmarkSettingsCta(input: {
  vault: RecallShellVaultState
  firstSaveGuidance: boolean
  bookmarkFuel: RecallShellBookmarkFuel
}): boolean {
  return (
    input.vault === 'empty' && !input.firstSaveGuidance && input.bookmarkFuel === 'sync_on_empty'
  )
}

/** 推入文本片段；仅跳过空串，保留故意的空白前缀（en Idle 链前空格）。 */
function pushTextSegment(segments: RecallShellTextSegment[], text: string): void {
  if (text.length === 0) {
    return
  }
  segments.push({ kind: 'text', text })
}

/** 未开同步：Idle 正文（「同步书签」可链到 Settings `#chrome-bookmark-sync`）。 */
function idleSyncOffSegments(translate: TranslateFn): RecallShellTextSegment[] {
  const segments: RecallShellTextSegment[] = []
  pushTextSegment(segments, translate('popup_empty_no_memory_body_prefix'))
  segments.push({
    kind: 'open_bookmark_sync_settings',
    text: translate('popup_empty_import_bookmarks')
  })
  pushTextSegment(segments, translate('popup_empty_no_memory_body_suffix'))
  return segments
}

/** 未开同步：空库 no_match 正文（同上链接）。 */
function noMatchSyncOffSegments(translate: TranslateFn): RecallShellTextSegment[] {
  const segments: RecallShellTextSegment[] = []
  pushTextSegment(segments, translate('popup_empty_vault_empty_body_prefix'))
  segments.push({
    kind: 'open_bookmark_sync_settings',
    text: translate('popup_empty_import_bookmarks')
  })
  pushTextSegment(segments, translate('popup_empty_vault_empty_body_suffix'))
  return segments
}

function idleBodyForFuel(
  fuel: RecallShellBookmarkFuel,
  translate: TranslateFn
): Pick<RecallShellEmptyCopy, 'body' | 'bodySegments'> {
  if (fuel === 'sync_off') {
    const bodySegments = idleSyncOffSegments(translate)
    return { body: joinTextSegments(bodySegments), bodySegments }
  }
  if (fuel === 'importing') {
    return { body: translate('popup_empty_no_memory_body_importing') }
  }
  return { body: translate('popup_empty_no_memory_body_ingest_on_empty') }
}

function noMatchEmptyBodyForFuel(
  fuel: RecallShellBookmarkFuel,
  translate: TranslateFn
): Pick<RecallShellEmptyCopy, 'body' | 'bodySegments'> {
  if (fuel === 'sync_off') {
    const bodySegments = noMatchSyncOffSegments(translate)
    return { body: joinTextSegments(bodySegments), bodySegments }
  }
  if (fuel === 'importing') {
    return { body: translate('popup_empty_vault_empty_body_importing') }
  }
  return { body: translate('popup_empty_vault_empty_body_ingest_on_empty') }
}

/** idle 区引导（有库时不展示额外空态块，除非仍在首存引导阶段）。 */
export function getRecallShellIdleEmptyCopy(
  vault: RecallShellVaultState,
  translate: TranslateFn,
  options: {
    firstSaveGuidance?: boolean
    /** GS 同窗开着：首存引导让位安静文案，避免双屏重复提示。 */
    gettingStartedOpen?: boolean
    /** 空库燃料分流；缺省按未开同步（双路径引导）。 */
    bookmarkFuel?: RecallShellBookmarkFuel
    /**
     * 首存正文导入态：仅 decision==='importing' 用 importing 文案；
     * pending 不再冒充 importing（燃料态 fuel 在其它路径仍可用）。
     */
    bookmarkImportDecision?:
      'not_chosen' | 'skipped' | 'waiting' | 'importing' | 'completed' | 'failed'
    /**
     * 朋友式欢迎问候（有名/时段）；首存引导标题优先用它，缺失时回退既有 title key。
     */
    greeting?: string
    /** 首次有数据鼓励：只出现一次，标题/正文走 popup_first_data_*。 */
    firstDataEncouragement?: boolean
  } = {}
): RecallShellEmptyCopy | null {
  const bookmarkFuel = options.bookmarkFuel ?? 'sync_off'
  const greetingTitle = options.greeting?.trim() || undefined

  // 库态未知：探测中不挂可见「正在确认」文案（§5.6）；读屏由 UI 视觉隐藏 status 承担
  if (vault === 'unknown') {
    return null
  }

  // 探测失败：诚实错误态（重试入口在 Side Panel 空态区）
  if (vault === 'error') {
    return {
      title: translate('popup_vault_probe_failed_title'),
      body: translate('popup_vault_probe_failed_body')
    }
  }

  if (options.firstSaveGuidance) {
    if (options.gettingStartedOpen) {
      return {
        title: greetingTitle ?? translate('popup_getting_started_quiet_title'),
        body: translate('popup_getting_started_quiet_body')
      }
    }
    // 同步首次全量进行中：纯文本（无帮助内联链）
    if (options.bookmarkImportDecision === 'importing') {
      return {
        title: greetingTitle ?? translate('popup_first_save_title'),
        body: translate('popup_first_save_body_importing')
      }
    }
    // 首存引导：正文内联「帮助」链到 Settings 帮助与法律区
    const firstSaveSegments: RecallShellTextSegment[] = []
    pushTextSegment(firstSaveSegments, translate('popup_first_save_body_prefix'))
    firstSaveSegments.push({
      kind: 'open_help_settings',
      text: translate('popup_first_save_help_link')
    })
    pushTextSegment(firstSaveSegments, translate('popup_first_save_body_suffix'))
    return {
      title: greetingTitle ?? translate('popup_first_save_title'),
      body: joinTextSegments(firstSaveSegments),
      bodySegments: firstSaveSegments
    }
  }

  // 首次有数据鼓励：库已 ready、首存已退，覆盖默认「无空态块」
  if (options.firstDataEncouragement && vault === 'ready') {
    return {
      title: translate('popup_first_data_title'),
      body: translate('popup_first_data_body')
    }
  }

  // ready：无额外空态块，模板走 popup_welcome_invite 瘦身邀请
  if (vault !== 'empty') {
    return null
  }

  const bodyPart = idleBodyForFuel(bookmarkFuel, translate)
  return {
    title: translate('popup_empty_no_memory_title'),
    body: bodyPart.body,
    ...(bodyPart.bodySegments ? { bodySegments: bodyPart.bodySegments } : {})
  }
}

/**
 * no_match 区文案。
 * 诚实终局：不附带「缩短再试」等暗示「换查询或许还有」的补救 CTA。
 * 空库时按书签同步燃料分流（与 Idle 同口径）。
 */
export function getRecallShellNoMatchCopy(
  input: {
    vault: RecallShellVaultState
    clue: string
    /** 空库燃料分流；缺省按未开同步。 */
    bookmarkFuel?: RecallShellBookmarkFuel
  },
  translate: TranslateFn
): RecallShellEmptyCopy {
  const clueLabel = normalizeClueForCopy(input.clue)
  const bookmarkFuel = input.bookmarkFuel ?? 'sync_off'

  if (input.vault === 'empty') {
    const bodyPart = noMatchEmptyBodyForFuel(bookmarkFuel, translate)
    return {
      title: translate('popup_empty_vault_empty_title'),
      body: bodyPart.body,
      ...(bodyPart.bodySegments ? { bodySegments: bodyPart.bodySegments } : {})
    }
  }

  return {
    title: clueLabel
      ? translate('popup_no_match_title_with_clue', clueLabel)
      : translate('popup_no_match_title'),
    body: translate('popup_no_match_body')
  }
}
