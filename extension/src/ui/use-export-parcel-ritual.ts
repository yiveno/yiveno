/**
 * 导出包裹确认中间态：页级单例 prepare → 核对 → confirm 真下载 / cancel 丢弃。
 * 失败路径勿调 prepare。
 */
import { ref, type Ref } from 'vue'

import { downloadBlobFile } from '@/infrastructure/browser/clipboard-and-download'
import type { ExportParcelRitualLabel } from '@/ui/export-parcel-ritual-meta'

type PendingExportParcelBlob = {
  filename: string
  blob: Blob
}

type ExportParcelRitualPrepareInput = ExportParcelRitualLabel & {
  /** 收件人显示名（已解析） */
  recipientName: string
  pending: PendingExportParcelBlob
  /** confirm 真下载后可选回调（如 Vault 含图提示） */
  onConfirmed?: () => void
}

type ExportParcelRitualState = {
  open: boolean
  label: ExportParcelRitualLabel | null
  recipientName: string
}

const state: Ref<ExportParcelRitualState> = ref({
  open: false,
  label: null,
  recipientName: ''
})

let pendingBlob: PendingExportParcelBlob | null = null
let pendingOnConfirmed: (() => void) | null = null

function clearPending(): void {
  pendingBlob = null
  pendingOnConfirmed = null
}

/** 组包成功后开仪式；替换既有进行中仪式并丢弃旧 pending。 */
export function prepareExportParcelRitual(input: ExportParcelRitualPrepareInput): void {
  clearPending()
  pendingBlob = {
    filename: input.pending.filename,
    blob: input.pending.blob
  }
  pendingOnConfirmed = input.onConfirmed ?? null
  state.value = {
    open: true,
    label: {
      itemCount: input.itemCount,
      byteLength: input.byteLength,
      sizeLabel: input.sizeLabel,
      dateLabel: input.dateLabel,
      checksumShort: input.checksumShort
    },
    recipientName: input.recipientName
  }
}

/** 用户确认：触发真下载并关仪式。 */
export function confirmExportParcelRitual(): void {
  const pending = pendingBlob
  const onConfirmed = pendingOnConfirmed
  clearPending()
  state.value = { open: false, label: null, recipientName: '' }
  if (pending) {
    downloadBlobFile({ filename: pending.filename, blob: pending.blob })
  }
  onConfirmed?.()
}

/** 用户取消 / Esc：丢弃 pending，不下载。 */
export function cancelExportParcelRitual(): void {
  clearPending()
  state.value = { open: false, label: null, recipientName: '' }
}

/** Host 订阅。 */
export function useExportParcelRitualState(): Ref<ExportParcelRitualState> {
  return state
}
