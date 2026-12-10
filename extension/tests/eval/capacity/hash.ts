/**
 * 容量语料 / 线索集确定性哈希冻结。
 * 复用 eval stringHashU32；多段折叠为 16 位 hex。
 */

import { createHash } from 'node:crypto'

import { stringHashU32 } from '../string-hash-u32'

/** 把若干字符串折叠为稳定 sha256 hex（Node；仅 harness）。 */
export function sha256Hex(parts: readonly string[]): string {
  const h = createHash('sha256')
  for (const part of parts) {
    h.update(part)
    h.update('\n')
  }
  return h.digest('hex')
}

/** 轻量 32-bit 混叠（浏览器兼容路径 / 快速断言）。 */
export function foldU32(parts: readonly string[]): string {
  let acc = 0x811c9dc5
  for (const part of parts) {
    acc = (acc ^ stringHashU32(part)) >>> 0
    acc = Math.imul(acc, 0x9e3779b1) >>> 0
  }
  return acc.toString(16).padStart(8, '0')
}

/** 规范化数值数组指纹（只取长度 + 首末各 4 维，避免整向量进哈希）。 */
export function embeddingFingerprint(vec: readonly number[] | undefined): string {
  if (!vec || vec.length === 0) return 'empty'
  const head = vec
    .slice(0, 4)
    .map(n => n.toFixed(6))
    .join(',')
  const tail = vec
    .slice(-4)
    .map(n => n.toFixed(6))
    .join(',')
  return `${vec.length}|${head}|${tail}`
}
