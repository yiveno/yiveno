/**
 * 语音快捷键 → Side Panel 交接（session，消费一次）。
 * - start_dictation：命令同步前缀开面板请求麦授权听写
 * - show_result：低置信 / 零候选退路；面板由通知点击 / 用户手势打开后消费渲染
 *   · 点击通知 = 开面板定位邻域（消费本 handoff），**不是**开原页、**不**写 open_confirm
 *   · 过门自动打开成功才是开原页（通知带 tabId 聚焦）
 * - restore_clue：转写已得但 Recall 失败等；只把原文填回 composer，不 seed 结果
 *
 * 归属：ownerWindowId + ownerSessionId；跨窗抢消费时窗口不匹配则不 remove，留给本窗。
 */

import type { RecallResult } from '@/core/recall/recall-result'

export const VOICE_RECALL_HANDOFF_SESSION_KEY = 'yiveno.voiceRecallHandoff'

/** handoff 窗口/会话归属（写侧钉；消费侧校验）。 */
export type VoiceRecallHandoffOwnership = {
  /** 目标窗口；跨窗 Side Panel 不得抢消费 */
  ownerWindowId: number
  /** 语音快捷键会话世代；观测 / 与写侧对齐 */
  ownerSessionId: number
}

/** 消费时的归属声明（本面板窗口）。 */
export type VoiceRecallHandoffClaim = {
  windowId: number
}

/** 语音快捷键面板交接载荷。 */
export type VoiceRecallHandoffPayload =
  | ({
      /** offscreen 失败 → 开面板并自动点麦 */
      kind: 'start_dictation'
    } & Partial<VoiceRecallHandoffOwnership>)
  | ({
      /** 分差不足 / need_a_clue / no_match → 开面板展示完整结果 */
      kind: 'show_result'
      clue: string
      result: RecallResult
      /**
       * true：展示结果后把 clue 填回 composer，供改写重试（零候选等）。
       * 默认 false（低置信有候选时结果区已够用，不必强行回填）。
       */
      restoreComposerClue?: boolean
    } & Partial<VoiceRecallHandoffOwnership>)
  | ({
      /** Recall 失败等：仅预填 clue，不 seed 结果 */
      kind: 'restore_clue'
      clue: string
    } & Partial<VoiceRecallHandoffOwnership>)

/** 从 raw 抽出可选归属字段。 */
function parseOwnership(record: Record<string, unknown>): Partial<VoiceRecallHandoffOwnership> {
  const ownership: Partial<VoiceRecallHandoffOwnership> = {}
  if (typeof record.ownerWindowId === 'number' && Number.isFinite(record.ownerWindowId)) {
    ownership.ownerWindowId = record.ownerWindowId
  }
  if (typeof record.ownerSessionId === 'number' && Number.isFinite(record.ownerSessionId)) {
    ownership.ownerSessionId = record.ownerSessionId
  }
  return ownership
}

/**
 * 是否可被本窗认领。
 * 无 ownerWindowId（旧载荷）→ 任意窗可消费；有则必须窗口一致。
 */
export function isVoiceRecallHandoffClaimable(
  payload: VoiceRecallHandoffPayload,
  claim: VoiceRecallHandoffClaim
): boolean {
  if (typeof payload.ownerWindowId !== 'number') {
    return true
  }
  return payload.ownerWindowId === claim.windowId
}

/** 解析 session 原始值为载荷；非法 → null。 */
function parseVoiceRecallHandoffPayload(raw: unknown): VoiceRecallHandoffPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  const ownership = parseOwnership(record)
  if (record.kind === 'start_dictation') {
    return { kind: 'start_dictation', ...ownership }
  }
  if (record.kind === 'restore_clue' && typeof record.clue === 'string') {
    const clue = record.clue.trim()
    return clue ? { kind: 'restore_clue', clue, ...ownership } : null
  }
  if (record.kind === 'show_result' && typeof record.clue === 'string' && record.result) {
    return {
      kind: 'show_result',
      clue: record.clue,
      result: record.result as RecallResult,
      ...(record.restoreComposerClue === true ? { restoreComposerClue: true } : {}),
      ...ownership
    }
  }
  return null
}

/** 写入交接（覆盖旧值）。 */
export async function writeVoiceRecallHandoff(payload: VoiceRecallHandoffPayload): Promise<void> {
  await chrome.storage.session.set({ [VOICE_RECALL_HANDOFF_SESSION_KEY]: payload })
}

/**
 * 读取并清除交接。
 * @param claim 本面板窗口；若载荷带 ownerWindowId 且不匹配 → 不 remove、返回 null（防跨窗串台）。
 */
export async function consumeVoiceRecallHandoff(
  claim?: VoiceRecallHandoffClaim
): Promise<VoiceRecallHandoffPayload | null> {
  const bag = await chrome.storage.session.get(VOICE_RECALL_HANDOFF_SESSION_KEY)
  const raw = bag[VOICE_RECALL_HANDOFF_SESSION_KEY]
  const payload = parseVoiceRecallHandoffPayload(raw)
  if (!payload) {
    await chrome.storage.session.remove(VOICE_RECALL_HANDOFF_SESSION_KEY)
    return null
  }
  if (claim && !isVoiceRecallHandoffClaimable(payload, claim)) {
    return null
  }
  await chrome.storage.session.remove(VOICE_RECALL_HANDOFF_SESSION_KEY)
  return payload
}
