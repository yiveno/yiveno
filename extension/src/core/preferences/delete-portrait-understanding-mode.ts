/**
 * 删除了解相位（批 A：直接删除 + 撤销窗；清除全部走 immediate）。
 */

/** 删除 / 补记墓碑 / 撤销。 */
export type DeletePortraitUnderstandingMode =
  | 'soft' // 仅置 invalid，暂不记 tombstone（撤销窗内）
  | 'commit_tombstone' // 对已 invalid 行补记 tombstone
  | 'undo' // 撤销 soft：恢复快照且不留 tombstone
  | 'immediate' // 立即 invalid + tombstone（清除全部逐条）
