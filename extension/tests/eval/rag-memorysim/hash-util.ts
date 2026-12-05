/**
 * 文件 / 对象 sha256（冻结与 manifest）。
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>
      const sorted: Record<string, unknown> = {}
      for (const key of Object.keys(obj).sort()) {
        sorted[key] = obj[key]
      }
      return sorted
    }
    return v
  })
}
