/** 设置页域：划选浮层动作表（纯重构，零行为变化）。 */
import { computed, type ComputedRef, type Ref } from 'vue'
import {
  deriveSelectionToolbarEnabled,
  reorderSelectionToolbarActions,
  sanitizeSelectionToolbarActions,
  setSelectionToolbarActionVisible,
  type SelectionToolbarActionConfig,
  type SelectionToolbarActionId
} from '@/core/settings/selection-toolbar-actions'
import { logger } from '@/infrastructure/logging/logger'
import { updateUserSettings } from '@/infrastructure/messaging/background-client'
import { tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageSelectionDeps = {
  selectionToolbarActions: Ref<SelectionToolbarActionConfig[]>
  selectionToolbarEnabled: Ref<boolean>
  selectionAutoTitleEnabled: Ref<boolean>
  savingSelectionToolbar: Ref<boolean>
  savingSelectionToolbarActions: Ref<boolean>
  savingSelectionAutoTitle: Ref<boolean>
  settingsState: Ref<SettingsLoadState>
  settingsError: Ref<string>
}

export type UseSettingsPageSelectionApi = {
  copySelectionToolbarActionsFromResponse: (raw: unknown) => SelectionToolbarActionConfig[]
  selectionToolbarActionsDisabled: ComputedRef<boolean>
  selectionAutoTitleToggleDisabled: ComputedRef<boolean>
  persistSelectionToolbarActions: (nextActions: SelectionToolbarActionConfig[]) => Promise<boolean>
  handleSelectionToolbarActionVisibility: (
    id: SelectionToolbarActionId,
    visible: boolean
  ) => Promise<void>
  handleSelectionToolbarActionToggle: (id: SelectionToolbarActionId) => Promise<void>
  handleSelectionToolbarActionsReorder: (
    orderedIds: readonly SelectionToolbarActionId[]
  ) => Promise<void>
  handleSelectionAutoTitleToggle: (nextValue: boolean) => Promise<void>
}

export function useSettingsPageSelection(
  deps: UseSettingsPageSelectionDeps
): UseSettingsPageSelectionApi {
  const {
    selectionToolbarActions,
    selectionToolbarEnabled,
    selectionAutoTitleEnabled,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingSelectionAutoTitle,
    settingsState,
    settingsError
  } = deps

  /**
   * 从响应拷贝划选动作表；缺字段 / 旧 SW / 非法值 → sanitize 回落默认，禁止整页崩溃。
   */
  function copySelectionToolbarActionsFromResponse(raw: unknown): SelectionToolbarActionConfig[] {
    if (raw == null) {
      logger.warn('Settings', '划选动作表缺字段，设置页回落默认', {
        reason: 'selection_toolbar_actions_missing'
      })
    }
    return sanitizeSelectionToolbarActions(raw).actions.map(action => ({ ...action }))
  }

  /** 加载中或写盘中时，动作标签禁用交互。 */
  const selectionToolbarActionsDisabled = computed(
    () =>
      settingsState.value !== 'ready' ||
      savingSelectionToolbar.value ||
      savingSelectionToolbarActions.value
  )

  const selectionAutoTitleToggleDisabled = computed(
    () => settingsState.value !== 'ready' || savingSelectionAutoTitle.value
  )

  async function persistSelectionToolbarActions(
    nextActions: SelectionToolbarActionConfig[]
  ): Promise<boolean> {
    savingSelectionToolbarActions.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ selectionToolbarActions: nextActions })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return false
      }
      selectionToolbarActions.value = copySelectionToolbarActionsFromResponse(
        response.settings.selectionToolbarActions
      )
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      return true
    } catch {
      settingsError.value = t('settings_error_update')
      return false
    } finally {
      savingSelectionToolbarActions.value = false
    }
  }

  /** 划选动作可见性；允许全关（= 关闭菜单）。 */
  async function handleSelectionToolbarActionVisibility(
    id: SelectionToolbarActionId,
    visible: boolean
  ): Promise<void> {
    if (selectionToolbarActionsDisabled.value) {
      return
    }
    const resolved = setSelectionToolbarActionVisible(selectionToolbarActions.value, id, visible)
    await persistSelectionToolbarActions(resolved.actions)
  }

  /** 点击标签：切换该动作可见性。 */
  async function handleSelectionToolbarActionToggle(id: SelectionToolbarActionId): Promise<void> {
    const current = selectionToolbarActions.value.find(action => action.id === id)
    const nextVisible = !(current?.visible ?? false)
    await handleSelectionToolbarActionVisibility(id, nextVisible)
  }

  /** 划选动作拖拽落位后按新序写盘。 */
  async function handleSelectionToolbarActionsReorder(
    orderedIds: readonly SelectionToolbarActionId[]
  ): Promise<void> {
    if (selectionToolbarActionsDisabled.value) {
      return
    }
    const next = reorderSelectionToolbarActions(selectionToolbarActions.value, orderedIds)
    await persistSelectionToolbarActions(next)
  }

  async function handleSelectionAutoTitleToggle(nextValue: boolean): Promise<void> {
    if (selectionAutoTitleToggleDisabled.value) {
      return
    }
    savingSelectionAutoTitle.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ selectionAutoTitleEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:selection-auto-title', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      selectionAutoTitleEnabled.value = response.settings.selectionAutoTitleEnabled
      triggerMicroConfirm('settings:switch:selection-auto-title', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_toggle_selection_auto_title')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:selection-auto-title', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingSelectionAutoTitle.value = false
    }
  }

  return {
    copySelectionToolbarActionsFromResponse,
    selectionToolbarActionsDisabled,
    selectionAutoTitleToggleDisabled,
    persistSelectionToolbarActions,
    handleSelectionToolbarActionVisibility,
    handleSelectionToolbarActionToggle,
    handleSelectionToolbarActionsReorder,
    handleSelectionAutoTitleToggle
  }
}
