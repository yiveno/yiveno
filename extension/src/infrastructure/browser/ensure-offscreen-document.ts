/**
 * 确保扩展有一个带 USER_MEDIA 的 offscreen document（语音听写）。
 * 听写结束后应 `closeOffscreenDocumentIfPresent` 收口生命周期，避免叠会话。
 *
 * P1-15③：SW 重启后孤儿 Offscreen 设时长上限；超时自动关闭并清 openedAt 标志，不无限驻留。
 */

import { logger } from '@/infrastructure/logging/logger'

const OFFSCREEN_PATH = 'offscreen.html'

/** session：offscreen 打开时间戳（SW 重启后仍可读）。 */
export const VOICE_OFFSCREEN_OPENED_AT_SESSION_KEY = 'yiveno.voiceOffscreenOpenedAt'

/**
 * 孤儿 / 单次听写 offscreen 最大存活（ms）。
 * 听写主路径远短于此；超时兜底关文档，防 SW 死后文档无限占麦。
 */
export const VOICE_OFFSCREEN_MAX_LIFETIME_MS = 60_000

let creating: Promise<void> | null = null
/** 本 SW 生命周期内的硬上限定时器（重启后靠 session 戳 + 启动清扫）。 */
let lifetimeTimer: ReturnType<typeof setTimeout> | null = null

/** 是否已有 offscreen 文档（Chrome 116+ `getContexts`；不再探测已移除的 `hasDocument`）。 */
async function hasOffscreenDocument(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)]
  })
  return contexts.length > 0
}

function clearLifetimeTimer(): void {
  if (lifetimeTimer !== null) {
    clearTimeout(lifetimeTimer)
    lifetimeTimer = null
  }
}

/** 写入 openedAt 并武装本 SW 内硬上限定时器。 */
async function markOffscreenOpened(now = Date.now()): Promise<void> {
  try {
    await chrome.storage.session.set({ [VOICE_OFFSCREEN_OPENED_AT_SESSION_KEY]: now })
  } catch (error) {
    logger.warn('VoiceRecall', '写 offscreen openedAt 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  armLifetimeTimer(VOICE_OFFSCREEN_MAX_LIFETIME_MS)
}

/** 清 openedAt 标志与定时器。 */
async function clearOffscreenOpenedFlag(): Promise<void> {
  clearLifetimeTimer()
  try {
    await chrome.storage.session.remove(VOICE_OFFSCREEN_OPENED_AT_SESSION_KEY)
  } catch {
    // 忽略
  }
}

/**
 * 武装（或重置）硬上限定时器；到点关文档并清标志。
 * @param delayMs 剩余存活时间
 */
function armLifetimeTimer(delayMs: number): void {
  clearLifetimeTimer()
  const ms = Math.max(0, delayMs)
  lifetimeTimer = setTimeout(() => {
    lifetimeTimer = null
    void (async () => {
      logger.info('VoiceRecall', 'offscreen 时长上限到点，关闭并清标志', {
        maxLifetimeMs: VOICE_OFFSCREEN_MAX_LIFETIME_MS
      })
      await closeOffscreenDocumentIfPresent()
    })()
  }, ms)
}

/**
 * SW 重启 / ensure 前：若文档存在且超时长（或无戳视为孤儿）→ 关闭并清标志。
 * @returns true 已关闭孤儿；false 无文档或未超时
 */
export async function closeOrphanOffscreenDocumentIfStale(now = Date.now()): Promise<boolean> {
  try {
    if (!(await hasOffscreenDocument())) {
      await clearOffscreenOpenedFlag()
      return false
    }
    const bag = await chrome.storage.session.get(VOICE_OFFSCREEN_OPENED_AT_SESSION_KEY)
    const raw = bag[VOICE_OFFSCREEN_OPENED_AT_SESSION_KEY]
    const openedAt = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
    // 无戳 = SW 死后残留 / 旧版未写戳 → 视为孤儿，立即关
    const stale = openedAt === null || now - openedAt >= VOICE_OFFSCREEN_MAX_LIFETIME_MS
    if (!stale) {
      // 未超时：为剩余寿命重新武装本 SW 定时器
      armLifetimeTimer(VOICE_OFFSCREEN_MAX_LIFETIME_MS - (now - (openedAt as number)))
      return false
    }
    logger.info('VoiceRecall', '孤儿 offscreen 超时长或无戳，关闭并清标志', {
      openedAt,
      ageMs: openedAt === null ? null : now - openedAt,
      maxLifetimeMs: VOICE_OFFSCREEN_MAX_LIFETIME_MS
    })
    await chrome.offscreen.closeDocument()
    await clearOffscreenOpenedFlag()
    return true
  } catch (error) {
    logger.warn('VoiceRecall', '清扫孤儿 offscreen 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}

/**
 * 创建（或复用）offscreen document。
 * @returns true 已就绪；false 创建失败（调用方走面板 fallback）
 */
export async function ensureOffscreenDocumentForUserMedia(): Promise<boolean> {
  try {
    // 先清超时孤儿，避免复用已无主文档
    await closeOrphanOffscreenDocumentIfStale()

    if (await hasOffscreenDocument()) {
      return true
    }
    if (creating) {
      await creating
      return hasOffscreenDocument()
    }
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        reasons: ['USER_MEDIA'],
        justification: 'Run browser speech recognition for the voice find-and-open shortcut.'
      })
      .catch(async error => {
        // 竞态：另一路已建好
        if (await hasOffscreenDocument()) {
          return
        }
        throw error
      })
      .finally(() => {
        creating = null
      })
    await creating
    await markOffscreenOpened()
    logger.info('VoiceRecall', 'offscreen document 已就绪', { path: OFFSCREEN_PATH })
    return true
  } catch (error) {
    logger.warn('VoiceRecall', '创建 offscreen document 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}

/**
 * 听写会话结束后关闭 offscreen 文档（生命周期收口）。
 * 无文档 / 关闭失败仅打日志，不抛。
 */
export async function closeOffscreenDocumentIfPresent(): Promise<void> {
  try {
    if (!(await hasOffscreenDocument())) {
      await clearOffscreenOpenedFlag()
      return
    }
    await chrome.offscreen.closeDocument()
    await clearOffscreenOpenedFlag()
    logger.info('VoiceRecall', 'offscreen document 已关闭', { path: OFFSCREEN_PATH })
  } catch (error) {
    logger.warn('VoiceRecall', '关闭 offscreen document 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}
