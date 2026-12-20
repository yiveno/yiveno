<script setup lang="ts">
import { provide, ref } from 'vue'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppSectionTabs from '@/ui/AppSectionTabs.vue'
import AppToastHost from '@/ui/AppToastHost.vue'
import SettingsPageDialogs from '@/pages/settings/SettingsPageDialogs.vue'
import SettingsSectionPanels from '@/pages/settings/SettingsSectionPanels.vue'
import { useSettingsPage } from '@/pages/settings/use-settings-page'
import { t } from '@/infrastructure/i18n/t'

defineOptions({ name: 'SettingsPage' })

const page = useSettingsPage()
provide('settingsPage', page)

const {
  activeSection,
  settingsSectionTabItems,
  settingsPanelId,
  settingsSectionTabsId,
  settingsActiveTabId,
  activeSectionLabel
} = page

/** 右侧面板为内部滚动容器；跳转胶囊 absolute 贴宿主。 */
const settingsPanelRef = ref<HTMLElement | null>(null)
</script>

<template>
  <AppToastHost />
  <main class="settings-shell">
    <header class="settings-header">
      <AppPageHeader current="settings" class="settings-header-top" />
      <h1 class="settings-title">{{ t('settings_title') }}</h1>
      <p class="settings-subtitle">{{ t('settings_subtitle') }}</p>
    </header>

    <div class="settings-layout">
      <AppSectionTabs
        v-model="activeSection"
        class="settings-section-tabs"
        appearance="plain"
        :items="settingsSectionTabItems"
        :ariaLabel="t('settings_tabs_aria')"
        :panel-id="settingsPanelId"
        :id-prefix="settingsSectionTabsId"
      />

      <div class="settings-panel-host">
        <section
          :id="settingsPanelId"
          ref="settingsPanelRef"
          class="settings-panel"
          role="tabpanel"
          :aria-labelledby="settingsActiveTabId"
          :aria-label="activeSectionLabel"
        >
          <SettingsSectionPanels />
        </section>
        <AppScrollJump :target="settingsPanelRef" />
      </div>
    </div>

    <SettingsPageDialogs />
  </main>
</template>

<style scoped>
.settings-shell {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  max-width: 960px;
  height: 100%;
  margin: 0 auto;
  padding: var(--page-shell-padding-top) var(--page-shell-padding-x)
    var(--page-shell-padding-bottom-compact);
  color: var(--on-surface);
  overflow: hidden;
}

.settings-header {
  flex-shrink: 0;
  margin-bottom: var(--space-lg);
}

.settings-header-top {
  margin-bottom: var(--space-2xs);
}

.settings-title {
  margin: 0 0 var(--space-xs);
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold, 600);
  line-height: var(--leading-tight);
}

.settings-subtitle {
  margin: 0;

  /* 页副标题降一档到 meta，与字段名 body 拉开，梯度：display > title > body > meta/caption */
  font-size: var(--text-meta);
  font-weight: var(--font-weight-regular);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.settings-layout {
  display: grid;
  flex: 1;
  align-items: stretch;

  /* 左栏↔右栏：space-lg（24）对齐 8 节奏 */
  gap: var(--space-lg);

  /* 双栏壳左栏 176px（§6.3.1；与 Vault 对齐） */
  grid-template-columns: 176px minmax(0, 1fr);
  min-height: 0;
}

/*
 * 侧栏：随内容收缩；sticky 钉在壳内可视区（§6.3 一屏装下 + 溢出仍可见）
 * max-height：栅格行高 100% 与视口扣页壳 padding 取小（矮屏独立滚动）
 */
.settings-section-tabs {
  position: sticky;
  top: 0;
  align-self: start;
  max-height: min(
    100%,
    calc(100dvh - var(--page-shell-padding-top) - var(--page-shell-padding-bottom-compact))
  );

  /*
   * 仅纵滚（shorthand = x hidden / y auto）；横 hidden 避免焦环外扩。
   * 顶距由 AppSectionTabs plain 的 --app-outlined-group-label-overhang 承担，
   * 首组嵌边 label 在 scrollTop=0 / sticky 钉住时不被裁。
   */
  overflow: hidden auto;

  /* both-edges：左右对称预留；出条不横跳 */
  scrollbar-gutter: stable both-edges;
}

.settings-panel-host {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.settings-panel-host > .settings-panel {
  flex: 1;
}

.settings-panel {
  min-width: 0;
  min-height: 0;
  padding: var(--space-md);
  overflow: hidden auto;

  /* both-edges：左右对称预留；异步出条不横跳 */
  scrollbar-gutter: stable both-edges;
}

@media (width <= 640px) {
  .settings-layout {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }
}
</style>

<style>
/* 本页独立入口：锁死视口，避免整页滚动条；仅右侧面板滚动 */
html,
body,
:where(#app) {
  height: 100%;
  overflow: hidden;
}
</style>
