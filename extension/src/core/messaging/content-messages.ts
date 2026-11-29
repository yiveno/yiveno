import { z } from 'zod'

/** Content Script 消息 scope（与 Background 的 `background` 区分）。 */
export const CONTENT_MESSAGE_SCOPE = 'content' as const

export type ContentMessageScope = typeof CONTENT_MESSAGE_SCOPE

/**
 * 划词脚本挂在 isolated world `globalThis` 上的快捷键 API 键名。
 * SW 经 `scripting.executeScript` 调用（比 tabs.sendMessage 在程序注入后更可靠）。
 */
export const SELECTION_TOOLBAR_PAGE_API_KEY = '__yivenoSelectionToolbarApi' as const

/** Content Script ↔ SW keepalive port 名（扩展重载时靠 disconnect 拆旧实例）。 */
export const SELECTION_TOOLBAR_KEEPALIVE_PORT = 'yiveno-selection-toolbar' as const

/**
 * 划词浮层命令 type。
 * - SELECTION_SAVE：保存选区
 * - SELECTION_OPEN_NOTE：打开附注面板
 */
export type SelectionToolbarCommandType =
  | 'SELECTION_SAVE' // 保存选区
  | 'SELECTION_OPEN_NOTE' // 打开附注

const contentSelectionCommandSchema = z.object({
  scope: z.literal(CONTENT_MESSAGE_SCOPE),
  type: z.enum([
    'SELECTION_SAVE', // 保存选区
    'SELECTION_OPEN_NOTE' // 打开附注
  ])
})

/** SW → 划词浮层：快捷键触发保存 / 打开附注面板。 */
export type ContentSelectionCommandMessage = z.infer<typeof contentSelectionCommandSchema>

const contentSelectionErrorSchema = z.object({
  scope: z.literal(CONTENT_MESSAGE_SCOPE),
  type: z.literal('SHOW_SELECTION_ERROR'),
  errorCode: z.string()
})

/** SW → 划词浮层：右键等路径失败时在页内展示原因（errorCode 跨边界不校验枚举）。 */
export type ContentSelectionErrorMessage = z.infer<typeof contentSelectionErrorSchema>

export type ContentSelectionErrorResponse = {
  shown: boolean
}

const contentStartRegionCaptureSchema = z.object({
  scope: z.literal(CONTENT_MESSAGE_SCOPE),
  type: z.literal('START_REGION_CAPTURE')
})

/** SW → content：启动框选浮层（右键菜单 / region_capture 命令）。 */
export type ContentStartRegionCaptureMessage = z.infer<typeof contentStartRegionCaptureSchema>

export type ContentStartRegionCaptureResponse = {
  ok: true
}

const contentVoiceFeedbackSchema = z.object({
  scope: z.literal(CONTENT_MESSAGE_SCOPE),
  type: z.literal('SHOW_VOICE_FEEDBACK'),
  /** 页内横幅主文案（复用通知 i18n，不新开 key） */
  message: z.string().min(1),
  /** 可选标题；缺省仅展示 message */
  title: z.string().optional()
})

/** SW → 页内：语音快捷键反馈横幅（无候选 / 没听清 / 导航失败交接）。 */
export type ContentVoiceFeedbackMessage = z.infer<typeof contentVoiceFeedbackSchema>

export type ContentVoiceFeedbackResponse = {
  shown: boolean
}

export type ContentSelectionCommandSuccessResponse = {
  ok: true
  /** 无选区等：已忽略，调用方勿当失败提示 */
  skipped?: true
}

export type ContentSelectionCommandErrorResponse = {
  ok: false
  errorCode:
    | 'CAPTURE_EMPTY_SELECTION' // 无有效选区
    | 'CAPTURE_UNSAVABLE_PAGE' // 当前页不可存
    | 'SELECTION_COMMAND_FAILED' // 划词命令执行失败
}

export type ContentSelectionCommandResponse =
  ContentSelectionCommandSuccessResponse | ContentSelectionCommandErrorResponse

/** 页内 API：供 SW executeScript 调用。 */
export type SelectionToolbarPageApi = {
  runCommand: (type: SelectionToolbarCommandType) => Promise<ContentSelectionCommandResponse>
}

export function parseContentSelectionCommandMessage(
  value: unknown
): ContentSelectionCommandMessage | null {
  const parsed = contentSelectionCommandSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function parseContentSelectionErrorMessage(
  value: unknown
): ContentSelectionErrorMessage | null {
  const parsed = contentSelectionErrorSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function parseContentVoiceFeedbackMessage(
  value: unknown
): ContentVoiceFeedbackMessage | null {
  const parsed = contentVoiceFeedbackSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function parseContentStartRegionCaptureMessage(
  value: unknown
): ContentStartRegionCaptureMessage | null {
  const parsed = contentStartRegionCaptureSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function isContentScopedMessage(
  value: unknown
): value is { scope: ContentMessageScope; type: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'scope' in value &&
    (value as { scope: unknown }).scope === CONTENT_MESSAGE_SCOPE
  )
}
