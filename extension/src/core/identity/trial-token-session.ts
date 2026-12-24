/**
 * 安装级试用令牌本机会话（非账号：无 userId）。
 */

import { z } from 'zod'
import { STORAGE_KEYS } from '@yiveno/types'

/** chrome.storage.local：试用令牌（与 device_session 解耦） */
export const TRIAL_TOKEN_SESSION_STORAGE_KEY = STORAGE_KEYS.TRIAL_TOKEN_SESSION

export const TrialTokenSessionSchema = z.object({
  trialToken: z.string().min(1), // opaque ytt_ Bearer
  installId: z.string().uuid(), // 签发时的扩展安装 id
  createdAt: z.string().min(1), // ISO
  hostedLimit: z.number().int().nonnegative(), // LLM 终身上限
  embedLimit: z.number().int().nonnegative(), // embed 终身上限
  /** 最近一次已知用量（可选缓存；权威在 Worker） */
  hostedUsed: z.number().int().nonnegative().optional(),
  embedUsed: z.number().int().nonnegative().optional()
})

export type TrialTokenSession = z.infer<typeof TrialTokenSessionSchema>
