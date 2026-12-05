/**
 * harness 内存语料仓：按 persona 注入冻结 MemoryItem。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

let activeCorpus: MemoryItem[] = []

export function setEvalCorpus(items: readonly MemoryItem[]): void {
  activeCorpus = [...items]
}

export function getEvalCorpus(): MemoryItem[] {
  return activeCorpus
}

export function clearEvalCorpus(): void {
  activeCorpus = []
}
