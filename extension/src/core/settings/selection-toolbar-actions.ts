/**
 * 划选浮层可配置动作（save / note）。
 * find 固定第二位、不进配置；全关须走总开关 selectionToolbarEnabled，不写空动作表。
 */

/** 可配置动作 id（find 不在此闭集）。 */
export type SelectionToolbarConfigurableActionId = 'save' | 'note'

/** 单条动作：可见性 + 在可配置序列中的顺序。 */
export type SelectionToolbarActionConfig = {
  /** 动作 id */
  id: SelectionToolbarConfigurableActionId
  /** 是否在浮层显示；至少须留一条可见 */
  visible: boolean
}

/** 默认可配置序列：save → note，全可见。 */
export const DEFAULT_SELECTION_TOOLBAR_ACTIONS: readonly SelectionToolbarActionConfig[] = [
  { id: 'save', visible: true },
  { id: 'note', visible: true }
] as const

/** 可配置 id 闭集（顺序 = 缺项补齐顺序）。 */
const CONFIGURABLE_ACTION_IDS: readonly SelectionToolbarConfigurableActionId[] = [
  'save',
  'note'
] as const

/** 全关回落 / 写拒绝共用理由码（日志与 error 调试串）。 */
export const SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON =
  'selection_toolbar_actions_all_hidden' as const

export type SanitizeSelectionToolbarActionsResult = {
  /** 规范化后的有序动作表（读路径全关时已回落默认） */
  actions: SelectionToolbarActionConfig[]
  /** 清洗后是否「可配置项全部不可见」 */
  allHidden: boolean
  /** 读路径是否因全关回落了默认 */
  usedFallback: boolean
  /** 回落 / 拒绝理由（有则写） */
  fallbackReason?: typeof SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
}

function isConfigurableActionId(value: unknown): value is SelectionToolbarConfigurableActionId {
  return value === 'save' || value === 'note'
}

/**
 * 清洗原始动作表：未知 id 丢弃、重复保首、缺项按默认顺序补全（visible=true）。
 * 不在此回落全关——写路径要先判 allHidden 再决定拒写或读回落。
 */
export function collectSelectionToolbarActions(raw: unknown): {
  actions: SelectionToolbarActionConfig[]
  allHidden: boolean
} {
  const seen = new Set<SelectionToolbarConfigurableActionId>()
  const ordered: SelectionToolbarActionConfig[] = []

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue
      }
      const record = entry as Record<string, unknown>
      if (!isConfigurableActionId(record.id)) {
        continue
      }
      if (typeof record.visible !== 'boolean') {
        continue
      }
      if (seen.has(record.id)) {
        continue
      }
      seen.add(record.id)
      ordered.push({ id: record.id, visible: record.visible })
    }
  }

  for (const id of CONFIGURABLE_ACTION_IDS) {
    if (!seen.has(id)) {
      ordered.push({ id, visible: true })
      seen.add(id)
    }
  }

  const allHidden = ordered.length > 0 && ordered.every(action => action.visible === false)
  return { actions: ordered, allHidden }
}

/**
 * 读路径容错：全关 → 回落默认并带理由；其它情况返回清洗结果。
 */
export function sanitizeSelectionToolbarActions(
  raw: unknown
): SanitizeSelectionToolbarActionsResult {
  const collected = collectSelectionToolbarActions(raw)
  if (collected.allHidden) {
    return {
      actions: DEFAULT_SELECTION_TOOLBAR_ACTIONS.map(action => ({ ...action })),
      allHidden: true,
      usedFallback: true,
      fallbackReason: SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
    }
  }
  return {
    actions: collected.actions,
    allHidden: false,
    usedFallback: false
  }
}

/**
 * 写路径：清洗后若全关则拒绝；否则返回可持久化序列。
 */
export function resolveSelectionToolbarActionsForWrite(raw: unknown):
  | { ok: true; actions: SelectionToolbarActionConfig[] }
  | {
      ok: false
      reason: typeof SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
    } {
  const collected = collectSelectionToolbarActions(raw)
  if (collected.allHidden) {
    return { ok: false, reason: SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON }
  }
  return { ok: true, actions: collected.actions }
}

/** 设置页动作行：可配置项或固定 find 说明。 */
export type SelectionToolbarSettingsRow =
  | {
      kind: 'action'
      action: SelectionToolbarActionConfig
      /** 在可配置序列中能否上移 */
      canMoveUp: boolean
      /** 在可配置序列中能否下移 */
      canMoveDown: boolean
    }
  | { kind: 'find' }

/**
 * 设置页展示序：可配置项按配置顺序，find 固定插在第二位（与浮层一致）。
 */
export function buildSelectionToolbarSettingsRows(
  actions: readonly SelectionToolbarActionConfig[]
): SelectionToolbarSettingsRow[] {
  const sanitized = sanitizeSelectionToolbarActions(actions).actions
  const rows: SelectionToolbarSettingsRow[] = []
  for (let index = 0; index < sanitized.length; index += 1) {
    // find 固定浮层第二位：插在第二条可配置动作之前
    if (index === 1) {
      rows.push({ kind: 'find' })
    }
    rows.push({
      kind: 'action',
      action: sanitized[index]!,
      canMoveUp: index > 0,
      canMoveDown: index < sanitized.length - 1
    })
  }
  return rows
}

/**
 * 切换单条可见性；全关则拒写（与 handler 同口径）。
 */
export function setSelectionToolbarActionVisible(
  actions: readonly SelectionToolbarActionConfig[],
  id: SelectionToolbarConfigurableActionId,
  visible: boolean
):
  | { ok: true; actions: SelectionToolbarActionConfig[] }
  | {
      ok: false
      reason: typeof SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
    } {
  const next = sanitizeSelectionToolbarActions(actions).actions.map(action =>
    action.id === id ? { ...action, visible } : { ...action }
  )
  return resolveSelectionToolbarActionsForWrite(next)
}

/**
 * 在可配置序列中上/下移一条；越界返回 null（调用方应禁用按钮）。
 */
export function moveSelectionToolbarAction(
  actions: readonly SelectionToolbarActionConfig[],
  id: SelectionToolbarConfigurableActionId,
  direction: 'up' | 'down'
): SelectionToolbarActionConfig[] | null {
  const ordered = sanitizeSelectionToolbarActions(actions).actions.map(action => ({ ...action }))
  const index = ordered.findIndex(action => action.id === id)
  if (index < 0) {
    return null
  }
  const target = direction === 'up' ? index - 1 : index + 1
  if (target < 0 || target >= ordered.length) {
    return null
  }
  const current = ordered[index]!
  ordered[index] = ordered[target]!
  ordered[target] = current
  return ordered
}
