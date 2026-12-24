/** 设置页壳：分区 URL / 快捷键行 / 登录入口（纯重构）。 */
import { computed, useId } from 'vue'
import {
  formatExtensionCommandShortcut,
  getExtensionCommandDisplayTitle
} from '@/core/commands/command-display'
import { EXTENSION_COMMAND_IDS, OPEN_RECALL_ACTION_COMMAND } from '@/core/commands/command-ids'
import type { ExtensionCommandInfo } from '@/core/messaging/commands-messages'
import {
  resolveSettingsSectionTab,
  SETTINGS_SECTION_TABS,
  type SettingsSectionId
} from '@/core/settings/settings-sections'
import { authSignIn } from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'
import {
  readSettingsSectionFromLocation,
  resolveSettingsHistoryWriteMode,
  writeSettingsSectionToHistory
} from '@/pages/settings/settings-page-url-sync'
import type { SettingsPageState } from '@/pages/settings/use-settings-page-state'

export function useSettingsPageShell(
  state: Pick<
    SettingsPageState,
    | 'activeSection'
    | 'commands'
    | 'hasCompletedInitialSectionSync'
    | 'syncingFromPopstateCell'
    | 'signingIn'
    | 'markAwaitingWebsiteReturn'
  >,
  showToastError: (message: string) => void
) {
  const {
    activeSection,
    commands,
    hasCompletedInitialSectionSync,
    syncingFromPopstateCell,
    signingIn,
    markAwaitingWebsiteReturn
  } = state

  const STATIC_SETTINGS_COMMAND_NAMES = [
    OPEN_RECALL_ACTION_COMMAND,
    ...EXTENSION_COMMAND_IDS.filter(id => id !== 'voice_recall_open'),
    'voice_recall_open'
  ] as const

  const commandRows = computed(() => {
    const byName = new Map(commands.value.map(command => [command.name, command]))
    return STATIC_SETTINGS_COMMAND_NAMES.map(name => {
      const live = byName.get(name)
      const command: ExtensionCommandInfo = live ?? {
        name,
        description: name,
        shortcut: ''
      }
      return {
        name,
        title: getExtensionCommandDisplayTitle(command, t),
        shortcutLabel: formatExtensionCommandShortcut(command.shortcut, t),
        unbound: command.shortcut.trim().length === 0
      }
    })
  })

  const activeSectionTab = computed(() => resolveSettingsSectionTab(activeSection.value))
  const activeSectionLabel = computed(() => t(activeSectionTab.value.labelKey))

  const settingsSectionTabsId = useId()
  const settingsPanelId = `${settingsSectionTabsId}-panel`
  const settingsActiveTabId = computed(() => `${settingsSectionTabsId}-tab-${activeSection.value}`)

  const settingsSectionTabItems = computed(() =>
    SETTINGS_SECTION_TABS.map(tab => ({
      id: tab.id,
      label: t(tab.labelKey),
      icon: tab.icon,
      ...(tab.groupLabelKey ? { groupLabel: t(tab.groupLabelKey) } : {})
    }))
  )

  function openSettingsSection(id: SettingsSectionId): void {
    if (activeSection.value === id) {
      return
    }
    activeSection.value = id
  }

  function syncActiveSectionToUrl(section: SettingsSectionId): void {
    const writeMode = resolveSettingsHistoryWriteMode({
      isInitialSync: !hasCompletedInitialSectionSync.value,
      fromPopstate: syncingFromPopstateCell.value
    })
    if (writeMode === 'skip') {
      return
    }
    writeSettingsSectionToHistory(section, window.location, window.history, writeMode)
  }

  function handlePopState(): void {
    syncingFromPopstateCell.value = true
    try {
      const next = readSettingsSectionFromLocation(window.location)
      if (next !== activeSection.value) {
        activeSection.value = next
      }
    } finally {
      syncingFromPopstateCell.value = false
    }
  }

  async function handleSignIn(): Promise<void> {
    if (signingIn.value) {
      return
    }
    signingIn.value = true
    try {
      const response = await authSignIn()
      if (!response.ok) {
        showToastError(t('settings_error_auth_sign_in'))
        return
      }
      markAwaitingWebsiteReturn('login')
    } catch {
      showToastError(t('settings_error_auth_sign_in'))
    } finally {
      signingIn.value = false
    }
  }

  return {
    commandRows,
    activeSectionTab,
    activeSectionLabel,
    settingsSectionTabsId,
    settingsPanelId,
    settingsActiveTabId,
    settingsSectionTabItems,
    openSettingsSection,
    syncActiveSectionToUrl,
    handlePopState,
    handleSignIn
  }
}

export type SettingsPageShell = ReturnType<typeof useSettingsPageShell>
