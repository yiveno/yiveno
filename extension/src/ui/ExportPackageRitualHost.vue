<script setup lang="ts">
/**
 * 页级宿主：挂 Settings / Vault；订阅 playExportPackageRitual。
 */
import ExportPackageRitual from '@/ui/ExportPackageRitual.vue'
import {
  dismissExportPackageRitual,
  useExportPackageRitualState
} from '@/ui/use-export-package-ritual'

defineOptions({ name: 'ExportPackageRitualHost' })

const state = useExportPackageRitualState()
</script>

<template>
  <ExportPackageRitual
    :open="state.open"
    :label="state.label"
    @dismiss="dismissExportPackageRitual"
  />
</template>
