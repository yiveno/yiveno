<script setup lang="ts">
import { inject, useId } from 'vue'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppConfirmModal from '@/infrastructure/ui/AppConfirmModal.vue'
import AppModal from '@/infrastructure/ui/AppModal.vue'
import BindOtpModal from '@/pages/shared/BindOtpModal.vue'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import type { SettingsPageController } from '@/pages/settings/use-settings-page'

defineOptions({ name: 'SettingsPageDialogs' })

/** 退出登录说明块 id → AppModal aria-describedby（可见文本真实关联） */
const signOutDescribedById = useId()

const {
  accountEmail,
  bindOtpModalOpen,
  closeBindOtpModal,
  closeConfirmDialog,
  closeDeleteAccountDialog,
  closeSignOutClearConfirm,
  closeSignOutDialog,
  confirmDeleteAccount,
  confirmDialogAction,
  confirmDialogBody,
  confirmDialogBodyLinkHref,
  confirmDialogBodyLinkLabel,
  confirmDialogConfirmDisabled,
  confirmDialogError,
  confirmDialogLoading,
  confirmDialogOpen,
  confirmDialogTitle,
  confirmDialogTone,
  confirmSignOut,
  privacySyncConsentChecked,
  confirmSignOutAnywayAfterFlushFail,
  dataError,
  dataWorking,
  deleteAccountDialogOpen,
  dismissDeleteAfterExport,
  exportBeforeSignOutAfterFlushFail,
  exportWorking,
  handleBindOtpSuccess,
  loginMigrationAction,
  loginMigrationBookmarkCount,
  loginMigrationDeleteAfterExportOpen,
  loginMigrationError,
  loginMigrationExcerptCount,
  loginMigrationLoading,
  loginMigrationOpen,
  loginMigrationRecommendedAction,
  requestSignOutClearConfirm,
  runConfirmDialog,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport,
  showSignOutClearAction,
  showSignOutFlushAction,
  signOutClearConfirmOpen,
  signOutDeleteLocalExcerpts,
  signOutDialogOpen,
  signOutError,
  signOutFlushFailed,
  signingOut,
  syncAccountOwnerCount,
  syncLocalProfileOwnerCount,
  syncRemoteCount,
  t
} = inject<SettingsPageController>('settingsPage')!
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

  <BindOtpModal
    :open="bindOtpModalOpen"
    @close="closeBindOtpModal"
    @success="handleBindOtpSuccess"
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
      <p class="settings-section-copy">{{ t('settings_sign_out_dialog_copy') }}</p>
    </div>
    <p class="settings-sync-counts">
      {{
        t('settings_sign_out_dialog_counts', [
          String(syncAccountOwnerCount),
          String(syncLocalProfileOwnerCount),
          String(syncRemoteCount)
        ])
      }}
    </p>

    <label class="settings-sign-out-opt-in">
      <input v-model="signOutDeleteLocalExcerpts" type="checkbox" :disabled="signingOut" />
      <span>{{ t('settings_sign_out_delete_excerpts_opt_in') }}</span>
    </label>

    <div class="settings-sign-out-options">
      <AppButton
        v-if="showSignOutFlushAction"
        type="button"
        :busy="signingOut"
        :busy-label="t('settings_account_signing_out')"
        variant="filled"
        @click="confirmSignOut('flush_then_keep')"
      >
        {{ t('settings_sign_out_flush_then_keep') }}
      </AppButton>
      <p v-if="showSignOutFlushAction" class="settings-sign-out-option-hint">
        {{ t('settings_sign_out_flush_then_keep_hint') }}
      </p>

      <AppButton
        type="button"
        :busy="signingOut"
        :busy-label="t('settings_account_signing_out')"
        :variant="showSignOutFlushAction ? 'outlined' : 'filled'"
        @click="confirmSignOut('keep_local')"
      >
        {{ t('settings_sign_out_keep_local') }}
      </AppButton>
      <p class="settings-sign-out-option-hint">{{ t('settings_sign_out_keep_local_hint') }}</p>

      <template v-if="showSignOutClearAction">
        <AppButton
          type="button"
          :busy="signingOut"
          :busy-label="t('settings_account_signing_out')"
          variant="outlined"
          tone="danger"
          @click="requestSignOutClearConfirm"
        >
          {{ t('settings_sign_out_clear_local') }}
        </AppButton>
        <p class="settings-sign-out-option-hint">
          {{ t('settings_sign_out_clear_local_hint') }}
        </p>
      </template>
    </div>

    <template v-if="signOutError" #error>{{ signOutError }}</template>

    <template #actions>
      <template v-if="signOutFlushFailed">
        <AppButton
          type="button"
          :busy="exportWorking"
          :busy-label="t('settings_privacy_working')"
          :disabled="signingOut"
          variant="outlined"
          @click="exportBeforeSignOutAfterFlushFail"
        >
          {{ t('settings_sign_out_flush_failed_export') }}
        </AppButton>
        <AppButton
          type="button"
          :busy="signingOut"
          :busy-label="t('settings_account_signing_out')"
          variant="filled"
          @click="confirmSignOutAnywayAfterFlushFail"
        >
          {{ t('settings_sign_out_flush_failed_still') }}
        </AppButton>
      </template>
      <AppButton type="button" :disabled="signingOut" variant="text" @click="closeSignOutDialog">
        {{ t('common_cancel') }}
      </AppButton>
    </template>
  </AppModal>

  <AppConfirmModal
    :open="signOutClearConfirmOpen"
    :title="t('settings_sign_out_clear_confirm_title')"
    :body="t('settings_sign_out_clear_confirm_body')"
    :cancel-label="t('common_cancel')"
    :confirm-label="t('settings_sign_out_clear_local')"
    :confirm-loading-label="t('settings_account_signing_out')"
    confirm-tone="danger"
    :error="signOutError || undefined"
    :loading="signingOut"
    @close="closeSignOutClearConfirm"
    @confirm="confirmSignOut('clear_local')"
  />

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
    :open="confirmDialogOpen"
    :title="confirmDialogTitle"
    :body="confirmDialogBody"
    :body-link-href="confirmDialogBodyLinkHref"
    :body-link-label="confirmDialogBodyLinkLabel"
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
    <label v-if="confirmDialogAction === 'privacy_sync'" class="settings-privacy-sync-consent">
      <input v-model="privacySyncConsentChecked" type="checkbox" :disabled="confirmDialogLoading" />
      <span>{{ t('settings_privacy_sync_consent_label') }}</span>
    </label>
  </AppConfirmModal>
</template>

<style scoped>
.settings-sign-out-opt-in {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: var(--space-sm) 0 var(--space-md);
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  cursor: pointer;
}

.settings-sign-out-opt-in input {
  flex-shrink: 0;
  margin-top: 0.15rem;
  accent-color: var(--accent);
}

.settings-sign-out-opt-in input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.settings-privacy-sync-consent {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: var(--space-sm) 0 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  cursor: pointer;
}

.settings-privacy-sync-consent input {
  flex-shrink: 0;
  margin-top: 0.15rem;
  accent-color: var(--accent);
}

.settings-privacy-sync-consent input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
