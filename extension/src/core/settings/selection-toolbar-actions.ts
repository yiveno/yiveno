/**
 * 划选浮层可配置动作（save / find / note）。
 * 三动作均可隐藏可换位；全取消 = 整条菜单关闭（不写拒全关）。
 * selectionToolbarEnabled 由「是否任一可见」派生，不另作独立权威。
 */

/** 划选浮层动作 id（闭集；均可进配置表）。 */
export type SelectionToolbarActionId = 'save' | 'find' | 'note'

/** 单条动作：可见性 + 在序列中的顺序。 */
export type SelectionToolbarActionConfig = {
  /** 动作 id */
  id: SelectionToolbarActionId
  /** 是否在浮层显示；允许全关（= 关闭菜单） */
  visible: boolean
}

/** 默认序列：save → find → note，全可见。 */
export const DEFAULT_SELECTION_TOOLBAR_ACTIONS: readonly SelectionToolbarActionConfig[] = [
  { id: 'save', visible: true },
  { id: 'find', visible: true },
  { id: 'note', visible: true }
] as const

/** 闭集 id（顺序 = 缺项补齐参照序；旧表无 find 时插到第二位）。 */
const ACTION_IDS: readonly SelectionToolbarActionId[] = ['save', 'find', 'note'] as const

function isActionId(value: unknown): value is SelectionToolbarActionId {
  return value === 'save' || value === 'find' || value === 'note'
}

/**
 * 清洗原始动作表：未知 id 丢弃、重复保首、缺项补全。
 * 旧两动作表（仅 save/note）缺 find → 插到第二位（对齐旧「find 固定第二位」）。
 * 允许全关（不回落）。
 */
export function collectSelectionToolbarActions(raw: unknown): {
  actions: SelectionToolbarActionConfig[]
  allHidden: boolean
} {
  const seen = new Set<SelectionToolbarActionId>()
  const ordered: SelectionToolbarActionConfig[] = []
  let sawFindInRaw = false

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue
      }
      const record = entry as Record<string, unknown>
      if (!isActionId(record.id)) {
        continue
      }
      if (typeof record.visible !== 'boolean') {
        continue
      }
      if (seen.has(record.id)) {
        continue
      }
      if (record.id === 'find') {
        sawFindInRaw = true
      }
      seen.add(record.id)
      ordered.push({ id: record.id, visible: record.visible })
    }
  }

  // 旧存储无 find：插第二位，保持 save/note 相对序与旧浮层视觉一致
  if (!sawFindInRaw && !seen.has('find')) {
    const insertAt = Math.min(1, ordered.length)
    ordered.splice(insertAt, 0, { id: 'find', visible: true })
    seen.add('find')
  }

  for (const id of ACTION_IDS) {
    if (!seen.has(id)) {
      ordered.push({ id, visible: true })
      seen.add(id)
    }
  }

  const allHidden = ordered.length > 0 && ordered.every(action => action.visible === false)
  return { actions: ordered, allHidden }
}

export type SanitizeSelectionToolbarActionsResult = {
  /** 规范化后的有序动作表（允许全关） */
  actions: SelectionToolbarActionConfig[]
  /** 清洗后是否全部不可见 */
  allHidden: boolean
  /** 读路径是否用了默认表（仅缺省/非法结构时） */
  usedFallback: boolean
}

/**
 * 读路径容错：缺省/非数组 → 默认全可见；合法数组（含全关）原样清洗返回。
 */
export function sanitizeSelectionToolbarActions(
  raw: unknown
): SanitizeSelectionToolbarActionsResult {
  if (raw == null || !Array.isArray(raw)) {
    return {
      actions: DEFAULT_SELECTION_TOOLBAR_ACTIONS.map(action => ({ ...action })),
      allHidden: false,
      usedFallback: true
    }
  }
  const collected = collectSelectionToolbarActions(raw)
  return {
    actions: collected.actions,
    allHidden: collected.allHidden,
    usedFallback: false
  }
}

/**
 * 由动作表派生总开关：任一可见 = 开；全关 = 关。
 */
export function deriveSelectionToolbarEnabled(
  actions: readonly Pick<SelectionToolbarActionConfig, 'visible'>[]
): boolean {
  return actions.some(action => action.visible === true)
}

/**
 * 旧总开关 false → 全取消保序（visible 全 false，顺序不变）。
 */
export function applySelectionToolbarEnabledFalseMigration(
  actions: readonly SelectionToolbarActionConfig[]
): SelectionToolbarActionConfig[] {
  return actions.map(action => ({ ...action, visible: false }))
}

/**
 * 写路径：清洗后始终可持久化（含全关）。
 */
export function resolveSelectionToolbarActionsForWrite(raw: unknown): {
  ok: true
  actions: SelectionToolbarActionConfig[]
} {
  const collected = collectSelectionToolbarActions(raw)
  return { ok: true, actions: collected.actions }
}

/** 设置页标签行（三动作同行；无固定 find 特例）。 */
export type SelectionToolbarSettingsRow = {
  kind: 'action'
  action: SelectionToolbarActionConfig
}

/**
 * 设置页展示序：与配置表一致（含 find）。
 */
export function buildSelectionToolbarSettingsRows(
  actions: readonly SelectionToolbarActionConfig[]
): SelectionToolbarSettingsRow[] {
  const sanitized = sanitizeSelectionToolbarActions(actions).actions
  return sanitized.map(action => ({ kind: 'action' as const, action }))
}

/**
 * 切换单条可见性；允许全关。
 */
export function setSelectionToolbarActionVisible(
  actions: readonly SelectionToolbarActionConfig[],
  id: SelectionToolbarActionId,
  visible: boolean
): { ok: true; actions: SelectionToolbarActionConfig[] } {
  const next = sanitizeSelectionToolbarActions(actions).actions.map(action =>
    action.id === id ? { ...action, visible } : { ...action }
  )
  return resolveSelectionToolbarActionsForWrite(next)
}

/**
 * 在序列中上/下移一条；越界返回 null。
 */
export function moveSelectionToolbarAction(
  actions: readonly SelectionToolbarActionConfig[],
  id: SelectionToolbarActionId,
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

/**
 * 按目标 id 序列重排（拖拽落位）；未知 id 忽略；缺项按默认补到末尾。
 */
export function reorderSelectionToolbarActions(
  actions: readonly SelectionToolbarActionConfig[],
  orderedIds: readonly SelectionToolbarActionId[]
): SelectionToolbarActionConfig[] {
  const sanitized = sanitizeSelectionToolbarActions(actions).actions
  const byId = new Map(sanitized.map(action => [action.id, action] as const))
  const next: SelectionToolbarActionConfig[] = []
  const seen = new Set<SelectionToolbarActionId>()
  for (const id of orderedIds) {
    if (!isActionId(id) || seen.has(id)) {
      continue
    }
    const existing = byId.get(id)
    if (!existing) {
      continue
    }
    next.push({ ...existing })
    seen.add(id)
  }
  for (const action of sanitized) {
    if (!seen.has(action.id)) {
      next.push({ ...action })
      seen.add(action.id)
    }
  }
  return next
}
