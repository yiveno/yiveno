/** 设置页域：扩展命令 / 快捷键页（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import type { ExtensionCommandInfo } from '@/core/messaging/commands-messages'
import {
  fetchExtensionCommands,
  openChromeShortcutsPage
} from '@/infrastructure/messaging/background-client'
import { tCommandsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { shouldRefreshExtensionCommandsOnVisibility } from '@/pages/settings/settings-visibility-refresh'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageCommandsDeps = {
  commands: Ref<ExtensionCommandInfo[]>
  commandsState: Ref<SettingsLoadState>
  commandsError: Ref<string>
  awaitingShortcutsReturn: Ref<boolean>
  openingShortcuts: Ref<boolean>
  openShortcutsError: Ref<string>
}

export type UseSettingsPageCommandsApi = {
  loadCommands: (options?: { quiet?: boolean }) => Promise<void>
  refreshCommandsIfReturnedFromShortcuts: () => void
  handleOpenShortcutsPage: () => Promise<void>
}

export function useSettingsPageCommands(
  deps: UseSettingsPageCommandsDeps
): UseSettingsPageCommandsApi {
  const {
    commands,
    commandsState,
    commandsError,
    awaitingShortcutsReturn,
    openingShortcuts,
    openShortcutsError
  } = deps

  async function loadCommands(options?: { quiet?: boolean }) {
    const quiet = options?.quiet === true
    if (!quiet) {
      commandsState.value = 'loading'
    }
    commandsError.value = ''

    try {
      const response = await fetchExtensionCommands()
      if (!response.ok) {
        commandsState.value = 'error'
        commandsError.value = tCommandsError(response.errorCode)
        return
      }

      commands.value = response.commands
      commandsState.value = 'ready'
    } catch {
      commandsState.value = 'error'
      commandsError.value = t('settings_error_load_commands')
    }
  }

  /** 从 Chrome 快捷键页回到本页时刷新绑定展示。 */
  function refreshCommandsIfReturnedFromShortcuts() {
    if (
      !shouldRefreshExtensionCommandsOnVisibility({
        documentVisible: document.visibilityState === 'visible',
        awaitingShortcutsReturn: awaitingShortcutsReturn.value
      })
    ) {
      return
    }
    awaitingShortcutsReturn.value = false
    void loadCommands({ quiet: true })
  }

  async function handleOpenShortcutsPage() {
    openingShortcuts.value = true
    openShortcutsError.value = ''

    try {
      const response = await openChromeShortcutsPage()
      if (!response.ok) {
        openShortcutsError.value = tCommandsError(response.errorCode)
        return
      }
      awaitingShortcutsReturn.value = true
    } catch {
      openShortcutsError.value = t('settings_error_open_shortcuts')
    } finally {
      openingShortcuts.value = false
    }
  }

  return {
    loadCommands,
    refreshCommandsIfReturnedFromShortcuts,
    handleOpenShortcutsPage
  }
}
