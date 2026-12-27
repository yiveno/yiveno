<script setup lang="ts">
/**
 * 页级宿主：挂 Settings / Vault；订阅 prepareExportParcelRitual。
 */
import { computed } from 'vue'

import ExportParcelRitual from '@/ui/ExportParcelRitual.vue'
import { buildExportParcelRitualLabels } from '@/ui/export-parcel-ritual-meta'
import {
  cancelExportParcelRitual,
  confirmExportParcelRitual,
  useExportParcelRitualState
} from '@/ui/use-export-parcel-ritual'

defineOptions({ name: 'ExportParcelRitualHost' })

const state = useExportParcelRitualState()

const labels = computed(() => buildExportParcelRitualLabels(state.value.recipientName))

const visible = computed(() => state.value.open && state.value.label != null)
const itemCount = computed(() => state.value.label?.itemCount ?? 0)
const fileSize = computed(() => state.value.label?.sizeLabel ?? '0 B')
const exportedAt = computed(() => state.value.label?.dateLabel ?? '')
const checksum = computed(() => state.value.label?.checksumShort ?? '')
</script>

<template>
  <ExportParcelRitual
    :visible="visible"
    :item-count="itemCount"
    :file-size="fileSize"
    :exported-at="exportedAt"
    :checksum="checksum"
    :labels="labels"
    @confirm="confirmExportParcelRitual"
    @cancel="cancelExportParcelRitual"
  />
</template>
