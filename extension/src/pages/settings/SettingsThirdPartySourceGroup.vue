<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import type { ThirdPartyCorpusSource } from '@/core/memory/third-party-corpus-source'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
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
  thirdPartyCorpusSummary,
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
    <h3 class="settings-group__label">{{ t(titleKey) }}</h3>
    <div class="settings-group__card">
      <div class="settings-field-row">
        <div class="settings-field-row__copy">
          <p class="settings-field-row__label">{{ t(titleKey) }}</p>
          <p class="settings-field-row__hint">{{ t(guideKey) }}</p>
        </div>
        <div class="settings-field-row__value">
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
        </div>
      </div>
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
        indeterminate
        indeterminate-reason="third-party-import-working"
        :aria-label="t('settings_third_party_importing')"
      />
      <!-- 计数行常驻槽：刷新保留旧文案；首载无值时同高空槽 -->
      <div class="settings-third-party-status" role="status">
        <p
          v-if="thirdPartySummaryLoading && thirdPartyCorpusSummary === null"
          class="settings-visually-hidden"
        >
          {{ t('settings_loading') }}
        </p>
        <p
          v-if="thirdPartyCorpusSummary !== null || !thirdPartySummaryLoading"
          class="settings-section-copy settings-third-party-status__copy"
        >
          {{ thirdPartySourceStatusCopy(source) }}
        </p>
        <span
          v-else
          class="settings-value-slot__line settings-value-slot__line--wide"
          aria-hidden="true"
        />
      </div>
      <div class="settings-field-row">
        <div class="settings-field-row__copy">
          <p class="settings-field-row__label">{{ deleteActionLabel }}</p>
        </div>
        <div class="settings-field-row__value">
          <AppButton
            type="button"
            variant="outlined"
            :busy="thirdPartyDeleteWorking"
            :busy-label="t('settings_privacy_working')"
            :disabled="
              deleteMode === 'none' || thirdPartyImportWorking || dataWorking || signingOut
            "
            :title="deleteActionLabel"
            @click="handleDeleteThirdPartyCorpus(source)"
          >
            {{ deleteActionLabel }}
          </AppButton>
        </div>
      </div>
    </div>
  </section>
</template>
