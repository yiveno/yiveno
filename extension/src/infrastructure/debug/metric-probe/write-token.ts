/**
 * 写令牌：仅 SW 读写 chrome.storage.local；绝不打日志、不进构建产物。
 */

import { PROBE_WRITE_TOKEN_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'

/** 读取写令牌（仅 SW 调用）。无则 null。 */
export async function readProbeWriteToken(): Promise<string | null> {
  const bag = await chrome.storage.local.get(PROBE_WRITE_TOKEN_STORAGE_KEY)
  const raw = bag[PROBE_WRITE_TOKEN_STORAGE_KEY]
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const token = (raw as { writeToken?: unknown }).writeToken
  return typeof token === 'string' && token.length > 0 ? token : null
}

/** 是否已配置写令牌（不回显）。 */
export async function hasProbeWriteToken(): Promise<boolean> {
  const token = await readProbeWriteToken()
  return token != null
}

/** 写入令牌。 */
export async function setProbeWriteToken(token: string): Promise<void> {
  const trimmed = token.trim()
  if (trimmed.length === 0) {
    await clearProbeWriteToken()
    return
  }
  await chrome.storage.local.set({
    [PROBE_WRITE_TOKEN_STORAGE_KEY]: { writeToken: trimmed }
  })
}

/** 清除令牌。 */
export async function clearProbeWriteToken(): Promise<void> {
  await chrome.storage.local.remove(PROBE_WRITE_TOKEN_STORAGE_KEY)
}
