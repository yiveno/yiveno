/**
 * 容量语料 / 线索集确定性哈希冻结。
 */

import { createHash } from 'node:crypto'

/** 把若干字符串折叠为稳定 sha256 hex（Node；仅 harness）。 */
export function sha256Hex(parts: readonly string[]): string {
  const h = createHash('sha256')
  for (const part of parts) {
    h.update(part)
    h.update('\n')
  }
  return h.digest('hex')
}
