/** 设置页状态组装（A+B）。 */
import { useSettingsPageStateA } from '@/pages/settings/use-settings-page-state-a'
import { useSettingsPageStateB } from '@/pages/settings/use-settings-page-state-b'

export function useSettingsPageState() {
  return {
    ...useSettingsPageStateA(),
    ...useSettingsPageStateB()
  }
}

export type SettingsPageState = ReturnType<typeof useSettingsPageState>
