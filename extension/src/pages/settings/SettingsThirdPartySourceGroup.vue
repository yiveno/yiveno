<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import type { ThirdPartyCorpusSource } from '@/core/memory/third-party-corpus-source'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppFieldRow from '@/infrastructure/ui/AppFieldRow.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import type { SettingsPageController } from '@/pages/settings/use-settings-page'
import { resolveThirdPartySourceStatusView } from '@/pages/settings/third-party-source-status-copy'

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

/** 状态 view：尚未导入并入导入行 hint，不独占整行 status strip。 */
const statusView = computed(() =>
  resolveThirdPartySourceStatusView({
    summary: thirdPartyCorpusSummary.value,
    summaryLoading: thirdPartySummaryLoading.value,
    source: props.source
  })
)

const isNotImported = computed(() => statusView.value.kind === 'not_imported')

/** 独立 status 行：加载骨架 / 失败 / 已导入计数；尚未导入走 extra-hint。 */
const showStatusStrip = computed(() => statusView.value.kind !== 'not_imported')
</script>

<template>
  <section class="settings-group" :aria-label="t(titleKey)">
    <h4 class="settings-group__label">{{ t(titleKey) }}</h4>
    <div class="settings-group__card">
      <AppFieldRow :label="t('settings_data_import_action')" :hint="t(guideKey)">
        <template v-if="isNotImported" #extra-hint>
          <p class="settings-field-row__hint" role="status">
            {{ t('settings_third_party_not_imported') }}
          </p>
        </template>
        <template #value>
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
        </template>
      </AppFieldRow>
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
      <!-- 计数/失败/加载槽：尚未导入不渲染，避免独占整行 -->
      <div v-if="showStatusStrip" class="settings-third-party-status" role="status">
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
      <AppFieldRow tone="danger" :label="deleteActionLabel">
        <template #value>
          <AppButton
            type="button"
            variant="outlined"
            tone="danger"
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
        </template>
      </AppFieldRow>
    </div>
  </section>
</template>
