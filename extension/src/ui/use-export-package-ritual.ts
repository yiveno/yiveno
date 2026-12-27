/**
 * 导出包裹仪式页级单例：文件先落地后旁演；失败路径勿调 play。
 */
import { ref, type Ref } from 'vue'

import type { ExportPackageRitualLabel } from '@/ui/export-package-ritual-meta'

export type ExportPackageRitualPlayInput = ExportPackageRitualLabel

export type ExportPackageRitualState = {
  open: boolean
  label: ExportPackageRitualLabel | null
}

const state: Ref<ExportPackageRitualState> = ref({
  open: false,
  label: null
})

/** 成功下载后旁演；替换既有进行中仪式。 */
export function playExportPackageRitual(input: ExportPackageRitualPlayInput): void {
  state.value = {
    open: true,
    label: {
      itemCount: input.itemCount,
      byteLength: input.byteLength,
      sizeLabel: input.sizeLabel,
      dateLabel: input.dateLabel,
      checksumShort: input.checksumShort
    }
  }
}

/** 关仪式（跳过 / 播完 / 卸载）。 */
export function dismissExportPackageRitual(): void {
  state.value = { open: false, label: null }
}

/** Host 订阅。 */
export function useExportPackageRitualState(): Ref<ExportPackageRitualState> {
  return state
}
