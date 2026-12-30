<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppModal from '@/ui/AppModal.vue'
import { t } from '@/infrastructure/i18n/t'
import type { LoginMigrationRecommendedAction } from '@/application/identity/login-migration'
import type { LoginMigrationAction } from '@/pages/shared/use-login-migration-dialog'

defineOptions({ name: 'LoginMigrationDialog' })

const props = withDefaults(
  defineProps<{
    open: boolean
    loading: boolean
    /** 当前进行中的动作；配合 loading 分按钮 busy */
    action?: LoginMigrationAction | null
    error: string
    excerptCount: number
    bookmarkCount: number
    recommendedAction: LoginMigrationRecommendedAction
    deleteAfterExportOpen: boolean
  }>(),
  {
    action: null
  }
)

const emit = defineEmits<{
  import: []
  export: []
  delete: []
  dismissDeleteAfterExport: []
  confirmDeleteAfterExport: []
}>()

/** Delete 二次确认（与「导出后删」分开）。 */
const deleteConfirmOpen = ref(false)

const totalCount = computed(() => props.excerptCount + props.bookmarkCount)

watch(
  () => props.open,
  open => {
    if (!open) {
      deleteConfirmOpen.value = false
    }
  }
)

function openDeleteConfirm(): void {
  if (props.loading) {
    return
  }
  deleteConfirmOpen.value = true
}

function dismissDeleteConfirm(): void {
  deleteConfirmOpen.value = false
}

function confirmDelete(): void {
  deleteConfirmOpen.value = false
  emit('delete')
}

function actionLabel(
  action: LoginMigrationRecommendedAction | 'delete',
  baseKey: 'settings_login_migration_import' | 'settings_login_migration_export'
): string {
  const base = t(baseKey)
  if (action === props.recommendedAction) {
    return `${base}${t('settings_login_migration_recommended')}`
  }
  return base
}

function variantFor(action: LoginMigrationRecommendedAction | 'delete'): 'filled' | 'outlined' {
  return action === props.recommendedAction ? 'filled' : 'outlined'
}
</script>

<template>
  <!-- 一次决策：禁 Esc / 遮罩关闭；@close 无副作用（受控 open 由父层处置后关闭） -->
  <AppModal
    :open="open"
    :title="t('settings_login_migration_title')"
    :loading="loading"
    :close-on-escape="false"
    size="md"
    @close="() => undefined"
  >
    <p class="settings-section-copy">{{ t('settings_login_migration_copy') }}</p>
    <p class="settings-sync-counts">
      {{ t('settings_login_migration_counts_excerpts', [String(excerptCount)]) }}
    </p>
    <p class="settings-sync-counts">
      {{ t('settings_login_migration_counts_bookmarks', [String(bookmarkCount)]) }}
    </p>

    <div class="settings-sign-out-options">
      <AppButton
        type="button"
        :busy="loading && action === 'import'"
        :busy-label="t('settings_privacy_working')"
        :disabled="loading"
        :variant="variantFor('import')"
        @click="emit('import')"
      >
        <AppMicroConfirm channel="login-migration:import" size="18px">
          <AppIcon name="upload" size="18px" />
        </AppMicroConfirm>
        {{ actionLabel('import', 'settings_login_migration_import') }}
      </AppButton>
      <p class="settings-sign-out-option-hint">{{ t('settings_login_migration_import_hint') }}</p>

      <AppButton
        type="button"
        :busy="loading && action === 'export'"
        :busy-label="t('settings_privacy_working')"
        :disabled="loading"
        :variant="variantFor('export')"
        :title="t('settings_login_migration_export')"
        :aria-label="t('settings_login_migration_export')"
        @click="emit('export')"
      >
        <AppMicroConfirm channel="login-migration:export" size="18px">
          <AppIcon name="download" size="18px" />
        </AppMicroConfirm>
        {{ actionLabel('export', 'settings_login_migration_export') }}
      </AppButton>
      <p class="settings-sign-out-option-hint">{{ t('settings_login_migration_export_hint') }}</p>

      <AppButton
        type="button"
        :busy="loading && action === 'delete'"
        :busy-label="t('settings_privacy_working')"
        :disabled="loading"
        variant="outlined"
        tone="danger"
        :title="t('settings_login_migration_delete')"
        :aria-label="t('settings_login_migration_delete')"
        @click="openDeleteConfirm"
      >
        <AppIcon name="delete" size="18px" />
        <span>{{ t('settings_login_migration_delete') }}</span>
      </AppButton>
      <p class="settings-sign-out-option-hint">{{ t('settings_login_migration_delete_hint') }}</p>
    </div>

    <template v-if="error" #error>{{ error }}</template>
  </AppModal>

  <AppConfirmModal
    :open="deleteConfirmOpen"
    :title="t('settings_login_migration_delete_confirm_title')"
    :body="t('settings_login_migration_delete_confirm_body', [String(totalCount)])"
    :cancel-label="t('common_cancel')"
    :confirm-label="t('settings_login_migration_delete')"
    :confirm-loading-label="t('settings_privacy_working')"
    confirm-tone="danger"
    confirm-icon="delete"
    :loading="loading"
    @close="dismissDeleteConfirm"
    @confirm="confirmDelete"
  />

  <AppConfirmModal
    :open="deleteAfterExportOpen"
    :title="t('settings_login_migration_delete_after_export_title')"
    :body="t('settings_login_migration_delete_after_export_body')"
    :cancel-label="t('settings_login_migration_keep_copies')"
    :confirm-label="t('settings_login_migration_delete')"
    :confirm-loading-label="t('settings_privacy_working')"
    confirm-tone="danger"
    confirm-icon="delete"
    :loading="loading"
    @close="emit('dismissDeleteAfterExport')"
    @confirm="emit('confirmDeleteAfterExport')"
  />
</template>

<style scoped src="../settings/settings-panel.css"></style>
