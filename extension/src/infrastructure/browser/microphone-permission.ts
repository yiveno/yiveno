/**
 * 扩展源麦克风授权：优先在当前页 getUserMedia；失败则打开 Chrome 站点设置。
 * Side Panel 常弹不出系统提示，故需「页内再试一次 + 设置兜底」，避免整页授权。
 * 成功/拒绝会 best-effort 写入 `yiveno.voiceMicGranted`（供 SW 语音命令同步分流）。
 */

import { logger } from '@/infrastructure/logging/logger'
import { writeVoiceMicGranted } from '@/infrastructure/storage/voice-mic-granted-storage'

/**
 * 查询麦克风权限态（避免每次语音快捷键都冷启 getUserMedia 闪橙点）。
 * `prompt` 仅在扩展页再弹；offscreen 遇 prompt/denied 交面板 fallback。
 */
async function queryMicrophonePermissionState(): Promise<PermissionState | null> {
  try {
    if (!navigator.permissions?.query) {
      return null
    }
    const status = await navigator.permissions.query({
      name: 'microphone' as PermissionName
    })
    return status.state
  } catch {
    return null
  }
}

/**
 * 在当前扩展页请求麦克风（已 granted 直接放行；denied 短路；仅 prompt 才 getUserMedia）。
 * @returns granted | denied
 */
export async function requestExtensionMicrophoneAccess(): Promise<'granted' | 'denied'> {
  const queried = await queryMicrophonePermissionState()
  if (queried === 'granted') {
    logger.info('SidePanel', '麦克风授权：permissions.query 已 granted')
    void writeVoiceMicGranted(true)
    return 'granted'
  }
  if (queried === 'denied') {
    logger.info('SidePanel', '麦克风授权：permissions.query 已 denied')
    void writeVoiceMicGranted(false)
    return 'denied'
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    logger.warn('SidePanel', '麦克风授权：无 mediaDevices.getUserMedia')
    void writeVoiceMicGranted(false)
    return 'denied'
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) {
      track.stop()
    }
    logger.info('SidePanel', '麦克风授权：当前页已授予')
    void writeVoiceMicGranted(true)
    return 'granted'
  } catch (error) {
    logger.warn('SidePanel', '麦克风授权：当前页被拒或失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    void writeVoiceMicGranted(false)
    return 'denied'
  }
}

/** 打开本扩展在浏览器里的站点详情（含麦克风开关）。 */
export async function openExtensionMicrophoneSiteSettings(): Promise<void> {
  const site = `chrome-extension://${chrome.runtime.id}/`
  const url = `chrome://settings/content/siteDetails?site=${encodeURIComponent(site)}`
  logger.info('ExtensionTab', '打开扩展麦克风站点设置', { url })
  await chrome.tabs.create({ url })
}
