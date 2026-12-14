<script setup lang="ts">
import { computed, inject, useId } from 'vue'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppButtonGroup from '@/infrastructure/ui/AppButtonGroup.vue'
import AppCheckbox from '@/infrastructure/ui/AppCheckbox.vue'
import AppConfirmModal from '@/infrastructure/ui/AppConfirmModal.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import type { SettingsPageController } from '@/pages/settings/use-settings-page'

defineOptions({ name: 'SettingsPageDialogs' })

/** 退出登录说明块 id → AppModal aria-describedby（可见文本真实关联） */
const signOutDescribedById = useId()

const {
  accountEmail,
  closeConfirmDialog,
  closeDeleteAccountDialog,
  closeSignOutDialog,
  confirmDeleteAccount,
  confirmDialogAction,
  confirmDialogBody,
  confirmDialogConfirmDisabled,
  confirmDialogError,
  confirmDialogLoading,
  confirmDialogOpen,
  confirmDialogTitle,
  confirmDialogTone,
  confirmSignOutClear,
  confirmSignOutAnyway,
  confirmSignOutExportSaved,
  confirmRevokeAccountDevice,
  closeRevokeDeviceDialog,
  dismissSignOutExportSaveConfirm,
  privacyPolicyUrl,
  privacySyncConsentChecked,
  dataError,
  dataWorking,
  deleteAccountDialogOpen,
  revokeDeviceDialogOpen,
  pendingRevokeDevice,
  accountDevicesBusyId,
  dismissDeleteAfterExport,
  exportWorking,
  loginMigrationAction,
  loginMigrationBookmarkCount,
  loginMigrationDeleteAfterExportOpen,
  loginMigrationError,
  loginMigrationExcerptCount,
  loginMigrationLoading,
  loginMigrationOpen,
  loginMigrationRecommendedAction,
  runConfirmDialog,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport,
  runSignOutExportThenClear,
  runSignOutSyncThenClear,
  signOutDialogBranch,
  signOutDialogBusy,
  signOutDialogOpen,
  signOutError,
  signOutExportAwaitingSaveConfirm,
  signOutProgressLabel,
  signingOut,
  t
} = inject<SettingsPageController>('settingsPage')!

/** 英文复数：one / other */
function signOutCountCopy(kind: 'can_sync' | 'cannot_sync', count: number): string {
  const plural = new Intl.PluralRules('en').select(count) === 'one' ? 'one' : 'other'
  const key =
    kind === 'can_sync'
      ? (`settings_sign_out_unsynced_can_sync_${plural}` as const)
      : (`settings_sign_out_unsynced_cannot_sync_${plural}` as const)
  return t(key, [String(count)])
}

const signOutBodyCopy = computed(() => {
  if (signOutExportAwaitingSaveConfirm.value) {
    return t('settings_sign_out_confirm_saved_body')
  }
  const branch = signOutDialogBranch.value
  if (branch.kind === 'loading') {
    return t('settings_sign_out_status_loading')
  }
  if (branch.kind === 'status_unknown') {
    return t('settings_sign_out_status_unknown')
  }
  if (branch.kind === 'all_synced') {
    return branch.localSyncableCount === 0
      ? t('settings_sign_out_empty_copy')
      : t('settings_sign_out_synced_copy')
  }
  if (branch.kind === 'unsynced_can_sync') {
    return signOutCountCopy('can_sync', branch.unsyncedCount)
  }
  return signOutCountCopy('cannot_sync', branch.unsyncedCount)
})

const signOutButtonsDisabled = computed(
  () =>
    signOutDialogBusy.value ||
    signingOut.value ||
    exportWorking.value ||
    signOutExportAwaitingSaveConfirm.value
)
</script>

<template>
  <LoginMigrationDialog
    :open="loginMigrationOpen"
    :loading="loginMigrationLoading"
    :action="loginMigrationAction"
    :error="loginMigrationError"
    :excerpt-count="loginMigrationExcerptCount"
    :bookmark-count="loginMigrationBookmarkCount"
    :recommended-action="loginMigrationRecommendedAction"
    :delete-after-export-open="loginMigrationDeleteAfterExportOpen"
    @import="runLoginMigrationImport"
    @export="runLoginMigrationExport"
    @delete="runLoginMigrationDelete"
    @dismiss-delete-after-export="dismissDeleteAfterExport"
    @confirm-delete-after-export="runLoginMigrationDelete"
  />

  <AppModal
    :open="signOutDialogOpen"
    :title="t('settings_sign_out_dialog_title')"
    :described-by-ids="signOutDescribedById"
    :loading="signingOut"
    size="md"
    @close="closeSignOutDialog"
  >
    <div :id="signOutDescribedById" class="settings-dialog-copy">
      <p v-if="accountEmail" class="settings-section-copy">{{ accountEmail }}</p>
      <p class="settings-section-copy">{{ signOutBodyCopy }}</p>
      <p v-if="signOutProgressLabel" class="settings-section-copy settings-sign-out-progress">
        {{ signOutProgressLabel }}
      </p>
    </div>

    <template v-if="signOutError" #error>{{ signOutError }}</template>

    <template #actions>
      <!-- 下载回退：须确认已保存才清空（#actions 直挂；勿再套 template 以免间距契约红） -->
      <AppButton
        v-if="signOutExportAwaitingSaveConfirm"
        type="button"
        :disabled="signingOut"
        variant="text"
        @click="dismissSignOutExportSaveConfirm"
      >
        {{ t('common_cancel') }}
      </AppButton>
      <AppButton
        v-if="signOutExportAwaitingSaveConfirm"
        type="button"
        :busy="signingOut"
        :busy-label="t('settings_account_signing_out')"
        :disabled="signingOut"
        variant="filled"
        @click="confirmSignOutExportSaved"
      >
        {{ t('settings_sign_out_confirm_saved') }}
      </AppButton>

      <AppButton
        v-if="!signOutExportAwaitingSaveConfirm"
        type="button"
        :disabled="signOutButtonsDisabled"
        variant="text"
        @click="closeSignOutDialog"
      >
        {{ t('common_cancel') }}
      </AppButton>

      <!-- 状态未知：仅取消 + 仍然退出 -->
      <AppButton
        v-if="!signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'status_unknown'"
        type="button"
        :busy="signingOut"
        :busy-label="t('settings_account_signing_out')"
        :disabled="signOutButtonsDisabled && !signingOut"
        variant="filled"
        tone="danger"
        @click="confirmSignOutAnyway"
      >
        {{ t('settings_sign_out_anyway') }}
      </AppButton>

      <!-- 已同步 / 空库：取消 + 退出登录 -->
      <AppButton
        v-else-if="!signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'all_synced'"
        type="button"
        :busy="signingOut"
        :busy-label="t('settings_account_signing_out')"
        :disabled="signOutButtonsDisabled && !signingOut"
        variant="filled"
        @click="confirmSignOutClear"
      >
        {{ t('settings_account_sign_out') }}
      </AppButton>

      <!-- 仅账号待同步且能同步：同步后退出 / 仍然退出 / 取消 -->
      <AppButtonGroup
        v-else-if="
          !signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'unsynced_can_sync'
        "
      >
        <AppButton
          type="button"
          :busy="signingOut"
          :busy-label="t('settings_account_signing_out')"
          :disabled="signOutButtonsDisabled && !signingOut"
          variant="outlined"
          tone="danger"
          @click="confirmSignOutAnyway"
        >
          {{ t('settings_sign_out_anyway') }}
        </AppButton>
        <AppButton
          type="button"
          :busy="signOutDialogBusy || signingOut"
          :busy-label="signOutProgressLabel || t('settings_account_signing_out')"
          :disabled="signOutButtonsDisabled && !signingOut && !signOutDialogBusy"
          variant="filled"
          @click="runSignOutSyncThenClear"
        >
          {{ t('settings_sign_out_sync_then_exit') }}
        </AppButton>
      </AppButtonGroup>

      <!-- 须导出保全：导出后退出 / 仍然退出 / 取消（无升级文案） -->
      <AppButtonGroup
        v-else-if="
          !signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'unsynced_cannot_sync'
        "
      >
        <AppButton
          type="button"
          :busy="signingOut"
          :busy-label="t('settings_account_signing_out')"
          :disabled="signOutButtonsDisabled && !signingOut"
          variant="outlined"
          tone="danger"
          @click="confirmSignOutAnyway"
        >
          {{ t('settings_sign_out_anyway') }}
        </AppButton>
        <AppButton
          type="button"
          :busy="exportWorking || signingOut"
          :busy-label="signOutProgressLabel || t('settings_account_signing_out')"
          :disabled="signOutButtonsDisabled && !signingOut && !exportWorking"
          variant="filled"
          @click="runSignOutExportThenClear"
        >
          {{ t('settings_sign_out_export_then_exit') }}
        </AppButton>
      </AppButtonGroup>
    </template>
  </AppModal>

  <AppConfirmModal
    :open="deleteAccountDialogOpen"
    :title="t('settings_privacy_delete_account')"
    :description="t('settings_privacy_delete_account_hint')"
    :body="t('settings_privacy_delete_account_confirm')"
    :cancel-label="t('common_cancel')"
    :confirm-label="t('settings_privacy_delete_account')"
    :confirm-loading-label="t('settings_privacy_working')"
    confirm-tone="danger"
    :error="dataError || undefined"
    :loading="dataWorking"
    @close="closeDeleteAccountDialog"
    @confirm="confirmDeleteAccount"
  />

  <AppConfirmModal
    :open="revokeDeviceDialogOpen"
    :title="t('settings_account_devices_revoke_confirm_title')"
    :body="
      pendingRevokeDevice
        ? `${t('settings_account_devices_revoke_confirm_body')}\n${pendingRevokeDevice.name}`
        : t('settings_account_devices_revoke_confirm_body')
    "
    :cancel-label="t('common_cancel')"
    :confirm-label="t('settings_account_devices_revoke')"
    :confirm-loading-label="t('settings_account_devices_revoke')"
    confirm-tone="danger"
    :loading="Boolean(pendingRevokeDevice && accountDevicesBusyId === pendingRevokeDevice.deviceId)"
    @close="closeRevokeDeviceDialog"
    @confirm="confirmRevokeAccountDevice"
  />

  <AppConfirmModal
    :open="confirmDialogOpen"
    :title="confirmDialogTitle"
    :body="confirmDialogBody"
    :cancel-label="t('common_cancel')"
    :confirm-label="confirmDialogTitle"
    :confirm-loading-label="t('settings_privacy_working')"
    :confirm-tone="confirmDialogTone"
    :confirm-disabled="confirmDialogConfirmDisabled"
    :error="confirmDialogError || undefined"
    :loading="confirmDialogLoading"
    @close="closeConfirmDialog"
    @confirm="runConfirmDialog"
  >
    <AppCheckbox
      v-if="confirmDialogAction === 'privacy_sync'"
      v-model="privacySyncConsentChecked"
      class="settings-privacy-sync-consent"
      :disabled="confirmDialogLoading"
    >
      {{ t('settings_privacy_sync_consent_before')
      }}<a
        class="settings-privacy-sync-consent__link"
        :href="privacyPolicyUrl"
        :title="t('settings_privacy_open_policy')"
        target="_blank"
        rel="noopener noreferrer"
        @click.stop
        >{{ t('settings_privacy_sync_consent_link') }}</a
      >
    </AppCheckbox>
  </AppConfirmModal>
</template>

<style scoped>
.settings-privacy-sync-consent {
  display: flex;
  margin: var(--space-sm) 0 0;
}

.settings-privacy-sync-consent__link {
  text-decoration: none;
  color: var(--accent);
}

.settings-privacy-sync-consent__link:hover,
.settings-privacy-sync-consent__link:focus-visible {
  text-decoration: underline;
  text-underline-offset: 0.12em;
}

.settings-privacy-sync-consent__link:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.settings-privacy-sync-consent__link:hover {
  color: var(--accent-hover);
}

.settings-sign-out-progress {
  opacity: 0.85;
}
</style>
