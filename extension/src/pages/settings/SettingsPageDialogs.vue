<script setup lang="ts">
import { computed, inject, useId } from 'vue'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppCheckbox from '@/ui/AppCheckbox.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppModal from '@/ui/AppModal.vue'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import {
  resolveSignOutExportComposition,
  resolveSignOutExportCompositionFooterKind,
  shouldShowSignOutExportComposition,
  type SignOutExportCompositionCategory,
  type SignOutExportCompositionFooterKind
} from '@/pages/settings/resolve-sign-out-dialog-branch'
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
  confirmDialogIcon,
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
  revokeDeviceError,
  pendingRevokeDevice,
  accountDevicesBusyId,
  dismissDeleteAfterExport,
  exportWorking,
  localProfileBookmarkNoteCount,
  localProfilePreferenceCount,
  localProfileSyncableCount,
  loginMigrationAction,
  loginMigrationBookmarkCount,
  loginMigrationDeleteAfterExportOpen,
  loginMigrationError,
  loginMigrationExcerptCount,
  loginMigrationLoading,
  loginMigrationOpen,
  loginMigrationRecommendedAction,
  pendingBookmarkNoteCount,
  pendingPreferenceCount,
  pendingPushCount,
  pendingImageCount,
  imagePrivacyBlockedImageCount,
  localProfileImageCount,
  unpreservableImageCount,
  runConfirmDialog,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport,
  runSignOutExportThenClear,
  runSignOutSyncThenClear,
  signOutDialogBranch,
  signOutDialogBusy,
  signOutBusyAction,
  signOutDialogOpen,
  signOutError,
  signOutExportAwaitingSaveConfirm,
  signOutProgressLabel,
  signingOut,
  t
} = inject<SettingsPageController>('settingsPage')!

/** 退出确认钮可见文案：busy 时换进度/signing_out，保留 icon */
function signOutConfirmLabel(busy: boolean, idleLabel: string, fallbackBusyLabel: string): string {
  if (!busy) {
    return idleLabel
  }
  return signOutProgressLabel.value || fallbackBusyLabel
}

/** 英文复数：one / other */
function signOutCountCopy(kind: 'can_sync' | 'cannot_sync', count: number): string {
  const plural = new Intl.PluralRules('en').select(count) === 'one' ? 'one' : 'other'
  const key =
    kind === 'can_sync'
      ? (`settings_sign_out_unsynced_can_sync_${plural}` as const)
      : (`settings_sign_out_unsynced_cannot_sync_${plural}` as const)
  return t(key, [String(count)])
}

/** 构成类别 → i18n 键干（再拼 one/other） */
const COMPOSITION_CATEGORY_KEY: Record<SignOutExportCompositionCategory, string> = {
  unsynced_excerpts: 'settings_sign_out_export_composition_unsynced_excerpts',
  bookmark_notes: 'settings_sign_out_export_composition_bookmark_notes',
  written_preferences: 'settings_sign_out_export_composition_written_preferences',
  saved_images: 'settings_sign_out_export_composition_saved_images'
}

/** 构成尾句种类 → i18n key */
const COMPOSITION_FOOTER_KEY: Record<
  SignOutExportCompositionFooterKind,
  | 'settings_sign_out_export_composition_footer_non_excerpt'
  | 'settings_sign_out_export_composition_footer_image_privacy_only'
  | 'settings_sign_out_export_composition_footer_excerpts_only'
  | 'settings_sign_out_export_composition_footer_mixed'
  | 'settings_sign_out_export_composition_footer_mixed_image_privacy'
> = {
  non_excerpt_only: 'settings_sign_out_export_composition_footer_non_excerpt',
  image_privacy_only: 'settings_sign_out_export_composition_footer_image_privacy_only',
  excerpts_only: 'settings_sign_out_export_composition_footer_excerpts_only',
  mixed: 'settings_sign_out_export_composition_footer_mixed',
  mixed_image_privacy: 'settings_sign_out_export_composition_footer_mixed_image_privacy'
}

/** 按当前文档语言拼明细片段连接符（中文顿号 / 英文逗号） */
function compositionJoiner(): string {
  return document.documentElement.lang.toLowerCase().startsWith('zh') ? '、' : ', '
}

/** 单类别构成片段：真实计数 + 用户语言类别名 */
function compositionPartCopy(category: SignOutExportCompositionCategory, count: number): string {
  const plural = new Intl.PluralRules('en').select(count) === 'one' ? 'one' : 'other'
  const key = `${COMPOSITION_CATEGORY_KEY[category]}_${plural}` as
    | 'settings_sign_out_export_composition_unsynced_excerpts_one'
    | 'settings_sign_out_export_composition_unsynced_excerpts_other'
    | 'settings_sign_out_export_composition_bookmark_notes_one'
    | 'settings_sign_out_export_composition_bookmark_notes_other'
    | 'settings_sign_out_export_composition_written_preferences_one'
    | 'settings_sign_out_export_composition_written_preferences_other'
    | 'settings_sign_out_export_composition_saved_images_one'
    | 'settings_sign_out_export_composition_saved_images_other'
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

/**
 * 仅导出分支（unsynced_cannot_sync）展示构成明细；同步 / 已同步 / 其它分支零高度。
 * 明细由真实五类计数动态生成，严禁固定模板冒充构成。
 */
const signOutExportCompositionCopy = computed(() => {
  if (signOutExportAwaitingSaveConfirm.value) {
    return ''
  }
  if (!shouldShowSignOutExportComposition(signOutDialogBranch.value)) {
    return ''
  }
  const parts = resolveSignOutExportComposition({
    pendingPushCount: pendingPushCount.value,
    pendingPreferenceCount: pendingPreferenceCount.value,
    pendingBookmarkNoteCount: pendingBookmarkNoteCount.value,
    localProfileSyncableCount: localProfileSyncableCount.value,
    localProfilePreferenceCount: localProfilePreferenceCount.value,
    localProfileBookmarkNoteCount: localProfileBookmarkNoteCount.value,
    pendingImageCount: pendingImageCount.value,
    imagePrivacyBlockedImageCount: imagePrivacyBlockedImageCount.value,
    localProfileImageCount: localProfileImageCount.value,
    unpreservableImageCount: unpreservableImageCount.value
  })
  if (parts.length === 0) {
    return ''
  }
  const footerKind = resolveSignOutExportCompositionFooterKind({
    parts,
    imagePrivacyBlockedImageCount: imagePrivacyBlockedImageCount.value,
    unpreservableImageCount: unpreservableImageCount.value,
    localProfileImageCount: localProfileImageCount.value,
    pendingImageCount: pendingImageCount.value
  })
  if (!footerKind) {
    return ''
  }
  const details = parts
    .map(part => compositionPartCopy(part.category, part.count))
    .join(compositionJoiner())
  const footer = t(COMPOSITION_FOOTER_KEY[footerKind])
  return t('settings_sign_out_export_composition', [details, footer])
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
    :show-close-button="!signingOut"
    size="md"
    @close="closeSignOutDialog"
  >
    <div :id="signOutDescribedById" class="settings-dialog-copy">
      <p v-if="accountEmail" class="settings-section-copy">{{ accountEmail }}</p>
      <p class="settings-section-copy">{{ signOutBodyCopy }}</p>
      <p
        v-if="signOutExportCompositionCopy"
        class="settings-section-copy settings-sign-out-export-composition"
      >
        {{ signOutExportCompositionCopy }}
      </p>
      <!-- busy 文案只落在触发钮 busyLabel；无独立进度信息 → 不渲染进度行（禁与按钮重复） -->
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
        :busy="signOutBusyAction === 'clear'"
        :busy-label="signOutProgressLabel || t('settings_account_signing_out')"
        :disabled="signingOut && signOutBusyAction !== 'clear'"
        variant="filled"
        @click="confirmSignOutExportSaved"
      >
        {{ t('settings_sign_out_confirm_saved') }}
      </AppButton>

      <!-- 关闭入口只留右上 X；底栏不再放取消/关闭重复钮 -->

      <!-- 状态未知：仍然退出 -->
      <AppButton
        v-if="!signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'status_unknown'"
        type="button"
        :busy="signOutBusyAction === 'anyway'"
        :disabled="signOutButtonsDisabled && signOutBusyAction !== 'anyway'"
        variant="filled"
        tone="danger"
        :title="t('settings_sign_out_anyway')"
        @click="confirmSignOutAnyway"
      >
        <AppIcon name="logout" size="18px" />
        <span>{{
          signOutConfirmLabel(
            signOutBusyAction === 'anyway',
            t('settings_sign_out_anyway'),
            t('settings_account_signing_out')
          )
        }}</span>
      </AppButton>

      <!-- 已同步 / 空库：退出登录 -->
      <AppButton
        v-else-if="!signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'all_synced'"
        type="button"
        :busy="signOutBusyAction === 'clear'"
        :disabled="signOutButtonsDisabled && signOutBusyAction !== 'clear'"
        variant="filled"
        tone="danger"
        :title="t('settings_account_sign_out')"
        @click="confirmSignOutClear"
      >
        <AppIcon name="logout" size="18px" />
        <span>{{
          signOutConfirmLabel(
            signOutBusyAction === 'clear',
            t('settings_account_sign_out'),
            t('settings_account_signing_out')
          )
        }}</span>
      </AppButton>

      <!-- 仅账号待同步且能同步：同步后退出 / 仍然退出 -->
      <AppButtonGroup
        v-else-if="
          !signOutExportAwaitingSaveConfirm && signOutDialogBranch.kind === 'unsynced_can_sync'
        "
      >
        <AppButton
          type="button"
          :busy="signOutBusyAction === 'anyway'"
          :disabled="signOutButtonsDisabled && signOutBusyAction !== 'anyway'"
          variant="outlined"
          tone="danger"
          :title="t('settings_sign_out_anyway')"
          @click="confirmSignOutAnyway"
        >
          <AppIcon name="logout" size="18px" />
          <span>{{
            signOutConfirmLabel(
              signOutBusyAction === 'anyway',
              t('settings_sign_out_anyway'),
              t('settings_account_signing_out')
            )
          }}</span>
        </AppButton>
        <AppButton
          type="button"
          :busy="signOutBusyAction === 'sync'"
          :busy-label="signOutProgressLabel || t('settings_sign_out_syncing')"
          :disabled="signOutButtonsDisabled && signOutBusyAction !== 'sync'"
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
          :busy="signOutBusyAction === 'anyway'"
          :disabled="signOutButtonsDisabled && signOutBusyAction !== 'anyway'"
          variant="outlined"
          tone="danger"
          :title="t('settings_sign_out_anyway')"
          @click="confirmSignOutAnyway"
        >
          <AppIcon name="logout" size="18px" />
          <span>{{
            signOutConfirmLabel(
              signOutBusyAction === 'anyway',
              t('settings_sign_out_anyway'),
              t('settings_account_signing_out')
            )
          }}</span>
        </AppButton>
        <AppButton
          type="button"
          :busy="signOutBusyAction === 'export'"
          :busy-label="signOutProgressLabel || t('settings_sign_out_exporting')"
          :disabled="signOutButtonsDisabled && signOutBusyAction !== 'export'"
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
    confirm-icon="delete"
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
    confirm-icon="delete"
    :error="revokeDeviceError || undefined"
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
    :confirm-icon="confirmDialogIcon || undefined"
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
        class="settings-privacy-sync-consent__link ui-focus-ring--radius-2px"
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

.settings-privacy-sync-consent__link:hover {
  color: var(--accent-hover);
}

/* 导出分支构成明细：略弱于主警告，无明细时整段不渲染（零高度） */
.settings-sign-out-export-composition {
  opacity: 0.85;
}
</style>
