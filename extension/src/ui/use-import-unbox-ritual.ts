/**
 * Settings 恢复备份完成态：页级单例 prepare → 拆箱仪式（无撤销）。
 * 失败路径勿调 prepare（仍走 toast）。
 */
import { ref, type Ref } from 'vue'

import type { ImportFailureEntry } from '@/application/import/import-types'

export type ImportUnboxRitualPrepareInput = {
  importedCount: number
  failedCount: number
  failures: readonly ImportFailureEntry[]
  notesCount?: number
}

export type ImportUnboxRitualHostState = {
  open: boolean
  importedCount: number
  failedCount: number
  failures: ImportFailureEntry[]
  notesCount: number
}

const state: Ref<ImportUnboxRitualHostState> = ref({
  open: false,
  importedCount: 0,
  failedCount: 0,
  failures: [],
  notesCount: 0
})

/** 恢复成功后开仪式；替换既有进行中仪式。 */
export function prepareImportUnboxRitual(input: ImportUnboxRitualPrepareInput): void {
  state.value = {
    open: true,
    importedCount: input.importedCount,
    failedCount: input.failedCount,
    failures: [...input.failures],
    notesCount: input.notesCount ?? 0
  }
}

/** 用户关闭：结果先行可关。 */
export function dismissImportUnboxRitual(): void {
  state.value = {
    open: false,
    importedCount: 0,
    failedCount: 0,
    failures: [],
    notesCount: 0
  }
}

/** Host 订阅。 */
export function useImportUnboxRitualState(): Ref<ImportUnboxRitualHostState> {
  return state
}
