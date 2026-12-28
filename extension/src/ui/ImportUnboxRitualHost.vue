<script setup lang="ts">
/**
 * 页级宿主：Settings 恢复备份完成态复用 ImportUnboxRitual（无撤销）。
 * 关闭入口只留右上 X（禁底栏重复关闭钮）。
 */
import { computed } from 'vue'

import AppModal from '@/ui/AppModal.vue'
import ImportUnboxRitual from '@/ui/ImportUnboxRitual.vue'
import type { ImportUnboxRitualLabels } from '@/ui/import-unbox-ritual-meta'
import { dismissImportUnboxRitual, useImportUnboxRitualState } from '@/ui/use-import-unbox-ritual'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'ImportUnboxRitualHost' })

const state = useImportUnboxRitualState()

const labels = computed<ImportUnboxRitualLabels>(() => ({
  regionAria: t('import_unbox_region_aria'),
  stageAria: t('import_unbox_stage_aria'),
  titlePreview: t('import_unbox_title_preview'),
  titleAnimating: t('import_unbox_title_animating'),
  titleAnimatingWithFails: t('import_unbox_title_animating_with_fails'),
  titleSettled: t('import_unbox_title_settled'),
  titleUndone: t('import_unbox_title_undone'),
  skip: t('import_unbox_skip'),
  statusUndone: t('import_unbox_status_undone'),
  shelvedCount: count => t('import_unbox_shelved_count', [count]),
  undoneCount: count => t('import_unbox_undone_count', [count]),
  failedBoth: (total, dup, unrec) => t('import_unbox_result_failed_both', [total, dup, unrec]),
  failedDupOnly: (total, dup) => t('import_unbox_result_failed_dup_only', [total, dup]),
  failedUnrecOnly: (total, unrec) => t('import_unbox_result_failed_unrec_only', [total, unrec]),
  failReasonEmptyName: t('import_unbox_fail_reason_empty_name'),
  failReasonTooLargeName: t('import_unbox_fail_reason_too_large_name'),
  notesCount: count => t('import_unbox_notes_count', [count]),
  failTagAria: t('import_unbox_fail_tag_aria'),
  failDrawerTitle: t('import_unbox_fail_drawer_title'),
  failDrawerClose: t('import_unbox_fail_drawer_close'),
  undo: t('import_unbox_undo')
}))

const visible = computed(() => state.value.open)
</script>

<template>
  <AppModal
    :open="visible"
    size="md"
    body-overflow="hidden"
    :title="t('settings_privacy_restore')"
    :show-close-button="true"
    :close-on-escape="true"
    @close="dismissImportUnboxRitual"
  >
    <ImportUnboxRitual
      act="result"
      :imported-count="state.importedCount"
      :failed-count="state.failedCount"
      :unrecognized-count="state.failedCount"
      :existing-count="0"
      :failures="state.failures"
      :notes-count="state.notesCount"
      :labels="labels"
      :show-undo="state.showUndo"
    />
  </AppModal>
</template>
