/**
 * 偏好文本域自动保存状态机（纯函数）：saving 期间编辑不得被 saved 掩盖。
 */

export type PreferenceAutosaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

export type PreferenceAutosaveSnapshot = {
  status: PreferenceAutosaveStatus
  /** 上次成功落库（或清空）的正文，与 draft 对账 */
  lastSavedText: string
  /** saving 期间又改过 → 完成后须再存 */
  resaveQueued: boolean
}

/**
 * 用户编辑 draft：相对 lastSaved 有差 → dirty；saving 中则只挂 resaveQueued。
 */
export function onPreferenceDraftEdited(
  state: PreferenceAutosaveSnapshot,
  draftText: string
): PreferenceAutosaveSnapshot {
  if (draftText === state.lastSavedText) {
    if (state.status === 'saving') {
      return { ...state, resaveQueued: false }
    }
    return {
      ...state,
      status: state.status === 'error' ? 'error' : 'idle',
      resaveQueued: false
    }
  }
  if (state.status === 'saving') {
    return { ...state, resaveQueued: true }
  }
  return { ...state, status: 'dirty', resaveQueued: false }
}

/**
 * 开始保存：仅 idle/dirty/saved/error 可进入 saving；已 saving 则挂队列。
 */
export function beginPreferenceAutosave(
  state: PreferenceAutosaveSnapshot
): PreferenceAutosaveSnapshot | { blocked: true; state: PreferenceAutosaveSnapshot } {
  if (state.status === 'saving') {
    return { blocked: true, state: { ...state, resaveQueued: true } }
  }
  return { ...state, status: 'saving', resaveQueued: false }
}

/**
 * 保存成功：以 persistedText 为 lastSaved；若 draft 已变或曾挂队列 → dirty + shouldResave。
 */
export function completePreferenceAutosaveSuccess(
  state: PreferenceAutosaveSnapshot,
  input: { persistedText: string; draftText: string }
): PreferenceAutosaveSnapshot & { shouldResave: boolean } {
  const nextSaved = input.persistedText
  const draftDiverged = input.draftText !== nextSaved
  const shouldResave = draftDiverged || state.resaveQueued
  if (shouldResave) {
    return {
      status: 'dirty',
      lastSavedText: nextSaved,
      resaveQueued: false,
      shouldResave: true
    }
  }
  return {
    status: 'saved',
    lastSavedText: nextSaved,
    resaveQueued: false,
    shouldResave: false
  }
}

/**
 * 保存失败：回到 error；若 saving 期间有编辑仍记 resaveQueued（重试后可再存）。
 */
export function completePreferenceAutosaveFailure(
  state: PreferenceAutosaveSnapshot
): PreferenceAutosaveSnapshot {
  return {
    ...state,
    status: 'error'
  }
}
