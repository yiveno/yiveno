<script setup lang="ts">
/**
 * Side Panel 顶栏横幅栈（离线 / 登出 remap / 冷启动后释放）。
 * 从 SidePanel.vue 垂直抽出，零行为。
 */
import AppButton from '@/ui/AppButton.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { t } from '@/infrastructure/i18n/t'
import type { SidepanelBannerId } from '@/pages/sidepanel/sidepanel-banner-stack'
import type { SignOutRemapNotice } from '@/infrastructure/storage/sign-out-remap-notice-storage'

defineOptions({ name: 'SidePanelBannerStack' })

const props = defineProps<{
  renderedBannerIds: readonly SidepanelBannerId[]
  signOutRemapNotice: SignOutRemapNotice | null
  signOutRemapExportBusy: boolean
  coldStartPostReleaseBannerLabel: string
  showColdStartEnrichmentProgressBar: boolean
  coldStartEnrichmentProgressRatio: number
  showBannerMoreRow: boolean
  bannerOverflowCount: number
}>()

const emit = defineEmits<{
  dismissSignOutRemap: []
  exportAfterSignOutRemap: []
  dismissPostRelease: []
  expandBannerStack: []
}>()

function isBannerRendered(id: SidepanelBannerId): boolean {
  return props.renderedBannerIds.includes(id)
}
</script>

<template>
  <!--
    横幅栈（容器原则）：0 横幅不挂载、不占高；有横幅按实高渲染，同屏 cap=2，
    超上限内部滚动；「更多」行仅 overflow 时挂载（非恒在空槽）。
  -->
  <div
    v-if="renderedBannerIds.length > 0"
    class="recall-banner-stack"
    data-testid="recall-banner-stack"
    :data-banner-count="renderedBannerIds.length"
  >
    <div class="recall-banner-stack__body">
      <section
        v-if="isBannerRendered('offline')"
        class="recall-website-connect recall-website-connect--offline"
        role="status"
        aria-live="polite"
        :aria-label="t('sidepanel_offline_banner_aria')"
      >
        <AppIcon class="recall-offline-icon" name="wifi_off" size="18px" aria-hidden="true" />
        <div class="recall-offline-copy">
          <p class="recall-website-connect-label">{{ t('sidepanel_offline_banner') }}</p>
          <p class="recall-offline-mode-chip">{{ t('sidepanel_offline_mode_chip') }}</p>
        </div>
      </section>

      <section
        v-if="isBannerRendered('sign_out_remap') && signOutRemapNotice"
        class="recall-website-connect recall-website-connect--remap"
        role="status"
        aria-live="polite"
      >
        <AppIconButton
          class="recall-website-connect-close"
          type="button"
          :title="t('sidepanel_sign_out_remap_dismiss_aria')"
          :aria-label="t('sidepanel_sign_out_remap_dismiss_aria')"
          @click="emit('dismissSignOutRemap')"
        >
          <AppIcon name="close" size="16px" />
        </AppIconButton>
        <p class="recall-website-connect-label">
          {{
            signOutRemapNotice.flushOk
              ? t('sidepanel_sign_out_remap_flush_ok')
              : t('sidepanel_sign_out_remap_flush_failed')
          }}
        </p>
        <AppButton
          v-if="!signOutRemapNotice.flushOk"
          type="button"
          variant="outlined"
          class="recall-website-connect-cta"
          :disabled="signOutRemapExportBusy"
          :aria-busy="signOutRemapExportBusy ? 'true' : undefined"
          :title="
            signOutRemapExportBusy
              ? t('settings_privacy_working')
              : t('sidepanel_sign_out_remap_export')
          "
          :aria-label="
            signOutRemapExportBusy
              ? t('settings_privacy_working')
              : t('sidepanel_sign_out_remap_export')
          "
          @click="emit('exportAfterSignOutRemap')"
        >
          <AppIcon name="download" size="18px" />
          <span>{{
            signOutRemapExportBusy
              ? t('settings_privacy_working')
              : t('sidepanel_sign_out_remap_export')
          }}</span>
        </AppButton>
      </section>

      <section
        v-if="isBannerRendered('post_release')"
        class="recall-post-release"
        role="status"
        aria-live="polite"
      >
        <div class="recall-post-release-main">
          <p class="recall-post-release-label">{{ coldStartPostReleaseBannerLabel }}</p>
          <AppLinearProgress
            v-if="showColdStartEnrichmentProgressBar"
            class="recall-post-release-bar"
            :value="coldStartEnrichmentProgressRatio"
            :sheen="true"
            :aria-label="t('cold_start_post_release_progress_aria')"
          />
        </div>
        <AppIconButton
          type="button"
          class="recall-post-release-dismiss"
          :title="t('cold_start_post_release_dismiss_aria')"
          :aria-label="t('cold_start_post_release_dismiss_aria')"
          @click="emit('dismissPostRelease')"
        >
          <AppIcon name="close" size="16px" />
        </AppIconButton>
      </section>
    </div>

    <!-- 「更多」行：仅有 overflow 时挂载；0 overflow 不占高 -->
    <div
      v-if="showBannerMoreRow"
      class="recall-banner-more-slot"
      data-testid="recall-banner-more-slot"
    >
      <button
        type="button"
        class="recall-banner-more"
        :title="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
        :aria-label="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
        @click="emit('expandBannerStack')"
      >
        <AppIcon name="chevrons_down" size="14px" aria-hidden="true" />
        <span>{{ t('sidepanel_banner_more_hints', String(bannerOverflowCount)) }}</span>
      </button>
    </div>
  </div>
</template>
