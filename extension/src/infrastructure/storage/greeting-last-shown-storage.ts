/**
 * 日历问候上次展示 key（本机；避开连续重复）。
 */

const GREETING_LAST_SHOWN_KEY_LOCAL_KEY = 'yiveno.greetingLastShownKey'

/** 读取上次展示的 message key；失败或缺失 → null。 */
export async function readGreetingLastShownKey(): Promise<string | null> {
  try {
    const result = await chrome.storage.local.get(GREETING_LAST_SHOWN_KEY_LOCAL_KEY)
    const value = result[GREETING_LAST_SHOWN_KEY_LOCAL_KEY]
    if (typeof value !== 'string') {
      return null
    }
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  } catch {
    return null
  }
}

/** 写回本次展示的 message key；失败静默（不挡问候）。 */
export async function writeGreetingLastShownKey(key: string): Promise<void> {
  const trimmed = key.trim()
  if (!trimmed) {
    return
  }
  try {
    await chrome.storage.local.set({ [GREETING_LAST_SHOWN_KEY_LOCAL_KEY]: trimmed })
  } catch {
    // 忽略：存储失败不挡空态问候
  }
}
