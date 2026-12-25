/**
 * Turnstile captcha token：开官网页 `/auth/turnstile`，经 UI 桥收 `website_turnstile_token`。
 * 一次性凭证：立即消费、不持久化、日志不打 token 内容。
 *
 * 页生命周期：开前清扫 + 页面自关 + SW 启动清扫（AN4），不依赖 SW 活过整个等待。
 * 失败态持久化到 `yiveno:turnstile_captcha_state`；后台路径受 24h 冷却。
 * 本模块是 token 成败记录的唯一责任方：真实失败（超时/开页失败）才 mark；
 * 冷却跳过直接 return null、不写失败态。ensure 不得因 null 再 mark。
 */

import {
  TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS,
  type TurnstileCaptchaFailureReason
} from '@/core/identity/turnstile-captcha-state'
import { getWebsiteBaseUrl } from '@/infrastructure/browser/website-page'
import { getUILanguage } from '@/infrastructure/i18n/t'
import {
  clearTurnstileCaptchaState,
  getTurnstileCaptchaState,
  recordTurnstileCaptchaFailure
} from '@/infrastructure/identity/turnstile-captcha-state-service'
import { logger } from '@/infrastructure/logging/logger'

/** 等待桥消息超时（后台交互挑战用户看不到 → fail-open）。 */
const TURNSTILE_TIMEOUT_MS = 30_000

/**
 * 官网 Turnstile 页 hostname（与 manifest `externally_connectable` 一致）。
 * 只比 hostname，不比 port（localhost 各开发端口均命中）。
 */
const TURNSTILE_HOSTNAMES = new Set([
  'yiveno.com',
  'www.yiveno.com',
  'yiveno.cn',
  'www.yiveno.cn',
  'localhost'
])

export type GetTurnstileTokenOptions = {
  /** true：前景打开 tab（知情授权路径） */
  foreground?: boolean
}

type TurnstileWaiter = {
  resolve: (token: string | null) => void
  timer: ReturnType<typeof setTimeout>
}

let turnstileWaiter: TurnstileWaiter | null = null
let turnstileTabId: number | null = null
let inflight: Promise<string | null> | null = null
/** 同 SW 内镜像；以持久化状态为准，storage 失败时 fail-open 保留本值。 */
let captchaRetryNeeded = false
/** 当前等待中的关页监听；关页须立刻收口，禁干等 30s。 */
let turnstileTabRemovedListener: ((tabId: number) => void) | null = null
/** 关页收口标记（非超时）；供前景明示 unreachable。 */
let turnstileClosedByUser = false

function detachTurnstileTabRemovedListener(): void {
  if (!turnstileTabRemovedListener) {
    return
  }
  try {
    chrome.tabs.onRemoved.removeListener(turnstileTabRemovedListener)
  } catch {
    // SW 卸载等
  }
  turnstileTabRemovedListener = null
}

/** GET_AUTH_STATE / 自愈：是否存在 Turnstile captcha 失败态。 */
export async function isTurnstileCaptchaRetryNeeded(): Promise<boolean> {
  try {
    const state = await getTurnstileCaptchaState()
    captchaRetryNeeded = state != null
    return captchaRetryNeeded
  } catch (error) {
    logger.warn('Auth', '读 Turnstile captcha 失败态失败（fail-open 用内存镜像）', error)
    return captchaRetryNeeded
  }
}

/** 试用令牌建成（或已登录）后清除重试标记与持久化状态。 */
export async function clearTurnstileCaptchaRetryNeeded(): Promise<void> {
  captchaRetryNeeded = false
  try {
    await clearTurnstileCaptchaState()
  } catch (error) {
    logger.warn('Auth', '清 Turnstile captcha 失败态失败（fail-open）', error)
  }
}

/**
 * ensure / Turnstile 真实失败时置位，供自愈冷却与次级状态行。
 * @param reason 默认 unreachable（开页失败）；桥超时传 timeout
 */
export async function markTurnstileCaptchaRetryNeeded(
  reason: TurnstileCaptchaFailureReason = 'unreachable'
): Promise<void> {
  captchaRetryNeeded = true
  try {
    await recordTurnstileCaptchaFailure(reason)
  } catch (error) {
    logger.warn('Auth', '写 Turnstile captcha 失败态失败（fail-open 保留内存镜像）', error)
  }
}

/** 测试用。 */
export function resetTurnstileTokenProviderForTests(): void {
  if (turnstileWaiter) {
    clearTimeout(turnstileWaiter.timer)
    turnstileWaiter = null
  }
  detachTurnstileTabRemovedListener()
  turnstileTabId = null
  inflight = null
  captchaRetryNeeded = false
  turnstileClosedByUser = false
}

/** 是否为官网 `/auth/turnstile` 残留候选（解析失败则否）。 */
function isTurnstilePageUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) {
    return false
  }
  const parsed = URL.parse(rawUrl)
  if (!parsed) {
    return false
  }
  return parsed.pathname === '/auth/turnstile' && TURNSTILE_HOSTNAMES.has(parsed.hostname)
}

/**
 * 清扫残留 Turnstile 页（AN4 层 1 / 层 3）。
 * 跳过 active 页与当前等待中的 `turnstileTabId`；不持久化 tab id；失败 fail-open。
 */
export async function closeStaleTurnstileTabs(): Promise<void> {
  let tabs: chrome.tabs.Tab[]
  try {
    tabs = await chrome.tabs.query({})
  } catch {
    return
  }

  let closed = 0
  for (const tab of tabs) {
    if (typeof tab.id !== 'number' || !isTurnstilePageUrl(tab.url)) {
      continue
    }
    if (tab.active === true) {
      continue
    }
    if (tab.id === turnstileTabId) {
      continue
    }
    try {
      await chrome.tabs.remove(tab.id)
      closed += 1
    } catch {
      // tab 可能已关
    }
  }

  if (closed > 0) {
    logger.info('Auth', 'Turnstile：清扫残留页', { closed })
  }
}

/** UI 桥收到 `website_turnstile_token` 时调用；返回是否消费。 */
export function resolveTurnstileTokenFromUiBridge(token: unknown): boolean {
  if (typeof token !== 'string' || !token.trim() || !turnstileWaiter) {
    return false
  }
  const waiter = turnstileWaiter
  turnstileWaiter = null
  clearTimeout(waiter.timer)
  waiter.resolve(token.trim())
  return true
}

async function closeTurnstileTab(): Promise<void> {
  const id = turnstileTabId
  turnstileTabId = null
  if (id == null) {
    return
  }
  try {
    await chrome.tabs.remove(id)
  } catch {
    // tab 可能已关
  }
}

/** 后台路径：冷却内不开 tab；读 storage 失败 fail-open 继续。 */
async function shouldSkipBackgroundTurnstileForCooldown(): Promise<boolean> {
  try {
    const state = await getTurnstileCaptchaState()
    if (!state) {
      return false
    }
    captchaRetryNeeded = true
    const failedAtMs = Date.parse(state.lastFailedAt)
    if (!Number.isFinite(failedAtMs)) {
      return false
    }
    const elapsed = Date.now() - failedAtMs
    if (elapsed < TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS) {
      logger.info('Auth', 'Turnstile：跳过后台重试（冷却中）', {
        lastFailedAt: state.lastFailedAt,
        count: state.count,
        cooldownMs: TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS
      })
      return true
    }
    return false
  } catch (error) {
    logger.warn('Auth', '读 captcha 冷却失败（fail-open 继续开 tab）', error)
    return false
  }
}

async function runGetTurnstileToken(options: GetTurnstileTokenOptions): Promise<string | null> {
  const foreground = options.foreground === true

  if (!foreground && (await shouldSkipBackgroundTurnstileForCooldown())) {
    return null
  }

  const url = new URL('/auth/turnstile', `${getWebsiteBaseUrl()}/`)
  url.searchParams.set('extension_id', chrome.runtime.id)
  url.searchParams.set('locale', getUILanguage())

  try {
    await closeStaleTurnstileTabs()

    const tab = await chrome.tabs.create({
      url: url.toString(),
      active: foreground
    })
    turnstileTabId = typeof tab.id === 'number' ? tab.id : null
    turnstileClosedByUser = false

    let timedOut = false
    const token = await new Promise<string | null>(resolve => {
      const finish = (value: string | null): void => {
        detachTurnstileTabRemovedListener()
        if (turnstileWaiter) {
          clearTimeout(turnstileWaiter.timer)
          turnstileWaiter = null
        }
        resolve(value)
      }

      // P1-07：用户关页 → 立刻 fail，禁干等 30s
      if (turnstileTabId != null) {
        const watchingTabId = turnstileTabId
        turnstileTabRemovedListener = (removedTabId: number) => {
          if (removedTabId !== watchingTabId) {
            return
          }
          turnstileClosedByUser = true
          turnstileTabId = null
          logger.info('Auth', 'Turnstile 页已关闭，快速失败', { foreground })
          finish(null)
        }
        chrome.tabs.onRemoved.addListener(turnstileTabRemovedListener)
      }

      turnstileWaiter = {
        resolve: finish,
        timer: setTimeout(() => {
          timedOut = true
          logger.warn('Auth', 'Turnstile 桥超时，fail-open', {
            foreground,
            timeoutMs: TURNSTILE_TIMEOUT_MS
          })
          finish(null)
        }, TURNSTILE_TIMEOUT_MS)
      }
    })

    if (token) {
      logger.info('Auth', 'Turnstile 桥已拿到 captcha token', {
        tokenLength: token.length,
        foreground
      })
      return token
    }

    // 前景：关页 / 失败一律明示 unreachable（Settings 次级行 + 可重试）
    const reason = timedOut && !turnstileClosedByUser ? 'timeout' : ('unreachable' as const)
    await markTurnstileCaptchaRetryNeeded(reason)
    logger.info('Auth', 'Turnstile 桥未拿到 token', {
      foreground,
      timedOut,
      closedByUser: turnstileClosedByUser,
      reason
    })
    return null
  } catch (error) {
    await markTurnstileCaptchaRetryNeeded('unreachable')
    logger.warn('Auth', '打开 Turnstile 页失败', error)
    return null
  } finally {
    detachTurnstileTabRemovedListener()
    await closeTurnstileTab()
  }
}

/**
 * 取得 Turnstile captcha token。
 * @returns token；不可用时 null（调用方 fail-open，不弹错）
 */
export async function getTurnstileToken(
  options: GetTurnstileTokenOptions = {}
): Promise<string | null> {
  if (inflight) {
    return inflight
  }
  inflight = runGetTurnstileToken(options).finally(() => {
    inflight = null
  })
  return inflight
}
