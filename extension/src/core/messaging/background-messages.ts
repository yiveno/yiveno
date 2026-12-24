import { z } from 'zod'

import type {
  AccountSyncBackgroundMessage,
  AccountSyncBackgroundResponse
} from '@/core/messaging/account-sync-messages'
import { BACKGROUND_MESSAGE_SCOPE } from '@/core/messaging/constants'
import type {
  CommandsBackgroundMessage,
  CommandsBackgroundResponse
} from '@/core/messaging/commands-messages'
import type {
  DebugBackgroundMessage,
  DebugBackgroundResponse
} from '@/core/messaging/debug-messages'
import type {
  ImportBackgroundMessage,
  ImportBackgroundResponse
} from '@/core/messaging/import-messages'
import type { McpBackgroundMessage, McpBackgroundResponse } from '@/core/messaging/mcp-messages'
import type {
  CaptureRegionPreviewResponse,
  MemoryBackgroundMessage,
  MemoryBackgroundResponse
} from '@/core/messaging/memory-messages'
import type {
  GeneratePortraitClustersResponse,
  GeneratePortraitNarrativeResponse,
  GetPortraitSummaryResponse,
  GetRecallPageContextResponse,
  PortraitMutationResponse,
  RecallBackgroundMessage,
  RecallBackgroundResponse,
  RecallCancelResponse,
  ResolveClueUrlDisplayResponse
} from '@/core/messaging/recall-messages'
import type {
  SettingsBackgroundMessage,
  SettingsBackgroundResponse
} from '@/core/messaging/settings-messages'
import type {
  DualThreadBackgroundMessage,
  DualThreadBackgroundResponse
} from '@/core/messaging/dual-thread-messages'
import type {
  DailyReviewBackgroundMessage,
  DailyReviewBackgroundResponse
} from '@/core/messaging/daily-review-messages'
import type {
  PreferenceBackgroundMessage,
  ClearAllPortraitUnderstandingResponse,
  CreateUserPreferenceResponse,
  DeletePortraitUnderstandingResponse,
  DeleteUserPreferenceResponse,
  ExportPersonalizationResponse,
  ListPortraitUnderstandingResponse,
  ListUserPreferencesResponse,
  OptimizePreferenceTextResponse,
  ParsePreferenceImportResponse,
  UpdateUserPreferenceResponse
} from '@/core/messaging/preference-messages'

export { BACKGROUND_MESSAGE_SCOPE }

/** 消息分发层失败（未知 type / handler 抛错 / 无回执 / 发送失败）。 */
export const DispatchErrorCodeSchema = z.enum([
  'UNKNOWN_MESSAGE_TYPE', // 未知消息 type
  'MESSAGE_HANDLER_FAILED', // SW handler 未捕获异常
  'MESSAGE_NO_RESPONSE', // sendMessage 回执 undefined（通道断开/未 return true）
  'MESSAGE_SEND_FAILED', // chrome.runtime.sendMessage 本身抛错
  'MESSAGE_DISPATCH_FAILED' // 旧码：兼容存量调用方；新路径改用上面细分码
])

export type DispatchErrorCode = z.infer<typeof DispatchErrorCodeSchema>

/** Background 存活探测。 */
export type PingBackgroundMessage = {
  scope: typeof BACKGROUND_MESSAGE_SCOPE
  type: 'PING'
}

export type PingBackgroundResponse = {
  ok: true
}

/** 消息分发失败响应（不对应单一业务 type）。 */
export type BackgroundDispatchErrorResponse = {
  ok: false
  errorCode: DispatchErrorCode
  error?: string
}

export type BackgroundMessage =
  | PingBackgroundMessage
  | MemoryBackgroundMessage
  | RecallBackgroundMessage
  | McpBackgroundMessage
  | ImportBackgroundMessage
  | CommandsBackgroundMessage
  | SettingsBackgroundMessage
  | DualThreadBackgroundMessage
  | DailyReviewBackgroundMessage
  | AccountSyncBackgroundMessage
  | PreferenceBackgroundMessage
  | DebugBackgroundMessage

/** Background 消息 type 字面量联合（与 MESSAGE_MAP / callBackground 对齐）。 */
export type BackgroundMessageType = BackgroundMessage['type']

export type BackgroundMessageResponse =
  | PingBackgroundResponse
  | MemoryBackgroundResponse
  | CaptureRegionPreviewResponse
  | RecallBackgroundResponse
  | RecallCancelResponse
  | GetRecallPageContextResponse
  | ResolveClueUrlDisplayResponse
  | PortraitMutationResponse
  | GetPortraitSummaryResponse
  | GeneratePortraitClustersResponse
  | GeneratePortraitNarrativeResponse
  | McpBackgroundResponse
  | ImportBackgroundResponse
  | CommandsBackgroundResponse
  | SettingsBackgroundResponse
  | DualThreadBackgroundResponse
  | DailyReviewBackgroundResponse
  | AccountSyncBackgroundResponse
  | ListUserPreferencesResponse
  | CreateUserPreferenceResponse
  | UpdateUserPreferenceResponse
  | DeleteUserPreferenceResponse
  | ListPortraitUnderstandingResponse
  | DeletePortraitUnderstandingResponse
  | ClearAllPortraitUnderstandingResponse
  | ParsePreferenceImportResponse
  | OptimizePreferenceTextResponse
  | ExportPersonalizationResponse
  | DebugBackgroundResponse
  | BackgroundDispatchErrorResponse

/** 判断是否为 Background scope 消息。 */
export function isBackgroundScopedMessage(
  value: unknown
): value is { scope: typeof BACKGROUND_MESSAGE_SCOPE; type: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'scope' in value &&
    value.scope === BACKGROUND_MESSAGE_SCOPE &&
    'type' in value &&
    typeof value.type === 'string'
  )
}
