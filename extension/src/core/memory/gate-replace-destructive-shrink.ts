/**
 * replace 盖云缩量门禁：pull/对齐时记录的云端条数与 replace 前 status 须一致，防并发 he端新条目被缩量删掉。
 */

export type ReplaceShrinkGateInput = {
  /** pull 或对齐开段时观测的云端条数（status.remoteCount） */
  remoteCountAtPull: number
  /** replace HTTP 前再次 fetch 的云端条数 */
  remoteCountBeforeReplace: number
  /** 本轮出站 replace 条数（ADR-017 摘录面） */
  outboundCount: number
}

export type ReplaceShrinkGateResult =
  | { proceed: true; allowDestructiveShrink: boolean }
  | { proceed: false; reason: 'remote_count_raced' }

/** 条数漂移 → 拒绝 replace；条数一致且出站更少 → 受控 allowDestructiveShrink（摘历史 bookmark 等）。 */
export function gateReplaceDestructiveShrink(
  input: ReplaceShrinkGateInput
): ReplaceShrinkGateResult {
  if (input.remoteCountBeforeReplace !== input.remoteCountAtPull) {
    return { proceed: false, reason: 'remote_count_raced' }
  }
  const allowDestructiveShrink = input.outboundCount < input.remoteCountAtPull
  return { proceed: true, allowDestructiveShrink }
}
