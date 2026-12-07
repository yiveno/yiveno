<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import type { ThirdPartyCorpusSource } from '@/core/memory/third-party-corpus-source'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppSkeleton from '@/infrastructure/ui/AppSkeleton.vue'
import SettingsActionRow from '@/pages/settings/SettingsActionRow.vue'
import type { SettingsPageController } from '@/pages/settings/use-settings-page'

defineOptions({ name: 'SettingsThirdPartySourceGroup' })

const props = defineProps<{
  source: ThirdPartyCorpusSource
  titleKey: string
  guideKey: string
  accept: string
  bindFileInput: (el: Element | ComponentPublicInstance | null) => void
  onPickFile: () => void
  onFileSelected: (event: Event) => void
}>()

const {
  dataWorking,
  exportWorking,
  handleDeleteThirdPartyCorpus,
  restoreWorking,
  signingOut,
  t,
  thirdPartyDeleteMode,
  thirdPartyDeleteWorking,
  thirdPartyImportWorking,
  thirdPartySourceStatusCopy,
  thirdPartySummaryLoading
} = inject<SettingsPageController>('settingsPage')!

/** 当前来源删除模式（items / record / none）。 */
const deleteMode = computed(() => thirdPartyDeleteMode(props.source))
/** 删除/清除按钮与行标题文案。 */
const deleteActionLabel = computed(() =>
  deleteMode.value === 'record'
    ? t('settings_third_party_clear_record')
    : t('settings_third_party_delete_all')
)
</script>

<template>
  <section class="settings-group" :aria-label="t(titleKey)">
    <div class="settings-group__card">
      <SettingsActionRow surface="embedded" :title="t(titleKey)" :subtitle="t(guideKey)">
        <input
          :ref="bindFileInput"
          type="file"
          class="settings-file-input"
          :accept="accept"
          tabindex="-1"
          aria-hidden="true"
          :aria-label="t(titleKey)"
          @change="onFileSelected"
        />
        <AppButton
          type="button"
          :busy="thirdPartyImportWorking"
          :busy-label="t('settings_privacy_working')"
          :disabled="restoreWorking || dataWorking || exportWorking || signingOut"
          :title="t(titleKey)"
          variant="outlined"
          @click="onPickFile"
        >
          {{ t('settings_data_import_action') }}
        </AppButton>
      </SettingsActionRow>
      <p
        v-if="thirdPartyImportWorking"
        class="settings-section-copy settings-third-party-status"
        role="status"
      >
        {{ t('settings_third_party_importing') }}
      </p>
      <AppLinearProgress
        v-if="thirdPartyImportWorking"
        class="settings-long-running-progress"
        :aria-label="t('settings_third_party_importing')"
      />
      <!-- 计数行常驻槽：加载中同高骨架，到达后只填充文案 -->
      <div class="settings-third-party-status" role="status">
        <template v-if="thirdPartySummaryLoading">
          <p class="settings-visually-hidden">{{ t('settings_loading') }}</p>
          <div class="settings-third-party-status__skeleton" aria-hidden="true">
            <AppSkeleton width="56%" height="12px" />
          </div>
        </template>
        <p v-else class="settings-section-copy settings-third-party-status__copy">
          {{ thirdPartySourceStatusCopy(source) }}
        </p>
      </div>
      <SettingsActionRow surface="embedded" :title="deleteActionLabel">
        <AppButton
          type="button"
          variant="outlined"
          :busy="thirdPartyDeleteWorking"
          :busy-label="t('settings_privacy_working')"
          :disabled="deleteMode === 'none' || thirdPartyImportWorking || dataWorking || signingOut"
          :title="deleteActionLabel"
          @click="handleDeleteThirdPartyCorpus(source)"
        >
          {{ deleteActionLabel }}
        </AppButton>
      </SettingsActionRow>
    </div>
  </section>
</template>
