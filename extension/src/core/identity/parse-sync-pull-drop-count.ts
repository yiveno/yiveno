/**
 * 解析同步 pull 丢脏行计数（`pull_parse_dropped:N` / `pull_row_dropped:N`）。
 * 供 Settings Toast 明示计数；禁止把裸 error 整串塞进用户面。
 */

export type SyncPullDropKind = 'parse' | 'row'

export type SyncPullDropCount = {
  kind: SyncPullDropKind
  count: number
}

const PULL_DROP_RE = /^(pull_parse_dropped|pull_row_dropped):(\d+)$/

/** 从 handler `error` 字段解析丢行计数；非匹配返回 null。 */
export function parseSyncPullDropCount(error: string | undefined | null): SyncPullDropCount | null {
  if (!error) {
    return null
  }
  const match = PULL_DROP_RE.exec(error.trim())
  if (!match) {
    return null
  }
  const count = Number(match[2])
  if (!Number.isFinite(count) || count < 1) {
    return null
  }
  return {
    kind: match[1] === 'pull_row_dropped' ? 'row' : 'parse',
    count
  }
}
