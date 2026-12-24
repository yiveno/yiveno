/**
 * 顶栏账号 / DEV 探针台动作：供各 pages 挂 AppPageHeader 事件。
 */

import { authSignIn } from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'

/** 未登录顶栏点身份 → 官网 Connect。 */
export async function handlePageHeaderSignIn(onError: (message: string) => void): Promise<void> {
  try {
    const response = await authSignIn()
    if (!response.ok) {
      onError(t('settings_error_auth_sign_in'))
    }
  } catch {
    onError(t('settings_error_auth_sign_in'))
  }
}

/** DEV 打开探针台；生产 no-op。 */
export async function handlePageHeaderOpenProbeConsole(
  onError: (message: string) => void
): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  try {
    const { openProbeConsolePage } = await import('@/infrastructure/debug/open-probe-console-page')
    await openProbeConsolePage()
  } catch {
    onError('Could not open the DEV test workbench.')
  }
}
