/**
 * Turnstile captcha token：开官网页 `/auth/turnstile`，经 UI 桥收 `website_turnstile_token`。
 * 一次性凭证：立即消费、不持久化、日志不打 token 内容。
 *
 * 页生命周期：开前清扫 + 页面自关 + SW 启动清扫（AN4），不依赖 SW 活过整个等待。
 * 失败态持久化到 `yiveno:anonymous_captcha_state`；后台路径受 24h 冷却。
 * 本模块是 token 成败记录的唯一责任方：真实失败（超时/开页失败）才 mark；
 * 冷却跳过直接 return null、不写失败态。ensure 不得因 null 再 mark。
 */

import {
  ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS,
  type AnonymousCaptchaFailureReason
} from '@/core/identity/pending-anonymous-session'
import { getWebsiteBaseUrl } from '@/infrastructure/browser/website-page'
import { getUILanguage } from '@/infrastructure/i18n/t'
import {
  clearAnonymousCaptchaState,
  getAnonymousCaptchaState,
  recordAnonymousCaptchaFailure
} from '@/infrastructure/identity/anonymous-captcha-state-service'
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
  /** true：前景打开 tab（绑定发码等知情授权路径） */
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

/** GET_AUTH_STATE / 自愈：是否存在匿名 captcha 失败态（异步，以持久化为准）。 */
export async function isAnonymousCaptchaRetryNeeded(): Promise<boolean> {
  try {
    const state = await getAnonymousCaptchaState()
    captchaRetryNeeded = state != null
    return captchaRetryNeeded
  } catch (error) {
    logger.warn('Auth', '读匿名 captcha 失败态失败（fail-open 用内存镜像）', error)
    return captchaRetryNeeded
  }
}

/** 匿名会话建成（或已登录）后清除重试标记与持久化状态。 */
export async function clearAnonymousCaptchaRetryNeeded(): Promise<void> {
  captchaRetryNeeded = false
  try {
    await clearAnonymousCaptchaState()
  } catch (error) {
    logger.warn('Auth', '清匿名 captcha 失败态失败（fail-open）', error)
  }
}

/**
 * ensure / Turnstile 真实失败时置位，供自愈冷却与次级状态行。
 * @param reason 默认 unreachable（signup/exchange/开页失败）；桥超时传 timeout
 */
export async function markAnonymousCaptchaRetryNeeded(
  reason: AnonymousCaptchaFailureReason = 'unreachable'
): Promise<void> {
  captchaRetryNeeded = true
  try {
    await recordAnonymousCaptchaFailure(reason)
  } catch (error) {
    logger.warn('Auth', '写匿名 captcha 失败态失败（fail-open 保留内存镜像）', error)
  }
}

/** 测试用。 */
export function resetTurnstileTokenProviderForTests(): void {
  if (turnstileWaiter) {
    clearTimeout(turnstileWaiter.timer)
    turnstileWaiter = null
  }
  turnstileTabId = null
  inflight = null
  captchaRetryNeeded = false
}

/** 是否为官网 `/auth/turnstile` 残留候选（解析失败则否）。 */
function isTurnstilePageUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) {
    return false
  }
  try {
    const parsed = new URL(rawUrl)
    return parsed.pathname === '/auth/turnstile' && TURNSTILE_HOSTNAMES.has(parsed.hostname)
  } catch {
    return false
  }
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
    // 用户正在看的页（可能前景交互验证中）
    if (tab.active === true) {
      continue
    }
    // 读值在 remove 前一刻，避免 query↔remove 之间新开的等待 tab 被误关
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
    const state = await getAnonymousCaptchaState()
    if (!state) {
      return false
    }
    captchaRetryNeeded = true
    const failedAtMs = Date.parse(state.lastFailedAt)
    if (!Number.isFinite(failedAtMs)) {
      return false
    }
    const elapsed = Date.now() - failedAtMs
    if (elapsed < ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS) {
      logger.info('Auth', 'Turnstile：跳过后台重试（冷却中）', {
        lastFailedAt: state.lastFailedAt,
        count: state.count,
        cooldownMs: ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS
      })
      return true
    }
    // 冷却已过：允许一次新尝试
    return false
  } catch (error) {
    logger.warn('Auth', '读 captcha 冷却失败（fail-open 继续开 tab）', error)
    return false
  }
}

async function runGetTurnstileToken(options: GetTurnstileTokenOptions): Promise<string | null> {
  const foreground = options.foreground === true

  // 后台：冷却内立刻 fail-open（不记失败、不刷新 lastFailedAt）；前景不受冷却限制
  if (!foreground && (await shouldSkipBackgroundTurnstileForCooldown())) {
    return null
  }

  const url = new URL('/auth/turnstile', `${getWebsiteBaseUrl()}/`)
  url.searchParams.set('extension_id', chrome.runtime.id)
  url.searchParams.set('locale', getUILanguage())

  try {
    // 开前清扫：single-flight 下 turnstileTabId 在上一次 finally 后已为 null
    await closeStaleTurnstileTabs()

    const tab = await chrome.tabs.create({
      url: url.toString(),
      active: foreground
    })
    turnstileTabId = typeof tab.id === 'number' ? tab.id : null

    let timedOut = false
    const token = await new Promise<string | null>(resolve => {
      const finish = (value: string | null): void => {
        if (turnstileWaiter) {
          clearTimeout(turnstileWaiter.timer)
          turnstileWaiter = null
        }
        resolve(value)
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
      // 不在此处清 retry 标记：token 只是 ensure 一步；会话建成才 clear
      logger.info('Auth', 'Turnstile 桥已拿到 captcha token', {
        tokenLength: token.length,
        foreground
      })
      return token
    }

    await markAnonymousCaptchaRetryNeeded(timedOut ? 'timeout' : 'unreachable')
    logger.info('Auth', 'Turnstile 桥未拿到 token', { foreground, timedOut })
    return null
  } catch (error) {
    await markAnonymousCaptchaRetryNeeded('unreachable')
    logger.warn('Auth', '打开 Turnstile 页失败', error)
    return null
  } finally {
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
