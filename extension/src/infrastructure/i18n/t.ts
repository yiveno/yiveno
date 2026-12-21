import type { TranslateFn } from '@/core/i18n/translate'
import {
  resolveUiLocale,
  toBcp47LangTag,
  type UiLocaleId,
  type UiLocalePreference
} from '@/core/i18n/ui-locale'
import type { UserSettings } from '@/core/settings/user-settings-model'
import { formatChromeI18nMessage } from '@/infrastructure/i18n/format-chrome-i18n-message'
import {
  classifyFetchFailure,
  FetchFailureError,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'

export type { TranslateFn } from '@/core/i18n/translate'

/** Chrome `_locales` 单条文案 shape。 */
interface LocaleMessageEntry {
  message: string
  placeholders?: Record<string, { content: string; example?: string }>
  description?: string
}

type LocaleCatalog = Record<string, LocaleMessageEntry>

/** 目录键数量（日志用）。 */
function catalogKeyCount(next: LocaleCatalog): number {
  return Object.keys(next).length
}

/** 当前生效 UI locale（设置加载前按浏览器粗判）。 */
let effectiveLocale: UiLocaleId = detectSystemLocaleSafe()

/** 已加载的文案目录；null 时回退 `chrome.i18n.getMessage`。 */
let catalog: LocaleCatalog | null = null

/** 目录所属 locale（与 catalog 成对；切换语言时用于丢弃过期加载结果）。 */
let catalogLocale: UiLocaleId | null = null

/**
 * 双语 catalog 常驻缓存（回复语言决策用）。
 * 与 effectiveLocale / catalog 解耦：加载对面语言不改 UI 生效 locale。
 */
const replyLocaleCatalogs: Partial<Record<UiLocaleId, LocaleCatalog>> = {}

/** 按 locale 合并中的 reply catalog 加载。 */
const replyCatalogLoadInFlight = new Map<UiLocaleId, Promise<void>>()

/** 并发 init 合并；在途期间若新请求需要 loadCatalog，结束后补跑。 */
let initInFlight: Promise<UiLocaleId> | null = null
/** 在途 init 是否已承诺加载目录。 */
let initInFlightLoadsCatalog = false
/** 在途期间有人要求 loadCatalog:true，结束后补跑。 */
let initNeedsCatalogRerun = false

/** 并发目录加载合并（按目标 locale）。 */
let catalogLoadInFlight: Promise<void> | null = null
let catalogLoadInFlightLocale: UiLocaleId | null = null

/** 无 chrome 时（单测）安全回落 en。 */
function detectSystemLocaleSafe(): UiLocaleId {
  try {
    const browserLanguage = chrome.i18n.getUILanguage()
    return resolveUiLocale('system', browserLanguage)
  } catch {
    return 'en'
  }
}

/**
 * 是否在「网页内 content script」上下文。
 * 此上下文对 `chrome-extension://…` 的 fetch 走页面源，未声明 WAR 会被 Chrome 拒绝（ERR_FAILED）；
 * 扩展页 / Service Worker 可直接读包内 `_locales`。
 */
function isWebPageContentScriptContext(): boolean {
  try {
    return typeof location !== 'undefined' && location.protocol !== 'chrome-extension:'
  } catch {
    return false
  }
}

/** 读取 `_locales/<id>/messages.json`（扩展包内相对路径）。 */
async function loadLocaleCatalog(locale: UiLocaleId): Promise<LocaleCatalog> {
  const url = chrome.runtime.getURL(`_locales/${locale}/messages.json`)
  let response: Response
  try {
    response = await fetch(url)
  } catch (error) {
    throw classifyFetchFailure(error, url)
  }
  if (!response.ok) {
    throw httpFetchFailure(
      url,
      response.status,
      `加载 locale 目录失败: ${locale} HTTP ${response.status}`
    )
  }
  let json: unknown
  try {
    json = await response.json()
  } catch {
    throw invalidResponseFetchFailure(url, response.status, `locale 目录 JSON 无效: ${locale}`)
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw invalidResponseFetchFailure(url, response.status, `locale 目录 JSON 无效: ${locale}`)
  }
  return json as LocaleCatalog
}

export type InitUiLocaleOptions = {
  /** 已读好的设置；传入则不再 getUserSettings */
  settings?: UserSettings
  /**
   * 是否立刻加载文案目录。
   * bootstrap 必需步传 false，延后步再 {@link loadUiLocaleCatalogIfNeeded}。
   * 默认 true（页面入口 / 语言切换路径保持原语义）。
   */
  loadCatalog?: boolean
}

/**
 * 按用户偏好解析并（可选）加载文案目录。
 * 页面入口 / SW bootstrap / content script 启动时调用。
 */
export async function initUiLocaleFromSettings(
  options: InitUiLocaleOptions = {}
): Promise<UiLocaleId> {
  const shouldLoadCatalog = options.loadCatalog !== false

  if (initInFlight) {
    // 在途 init 未加载目录、本次需要目录 → 标记结束后补跑，避免 false 吞并 true
    if (shouldLoadCatalog && !initInFlightLoadsCatalog) {
      initNeedsCatalogRerun = true
    }
    const locale = await initInFlight
    if (initNeedsCatalogRerun) {
      initNeedsCatalogRerun = false
      await loadUiLocaleCatalogIfNeeded()
    }
    return locale
  }

  initInFlightLoadsCatalog = shouldLoadCatalog
  initNeedsCatalogRerun = false

  initInFlight = (async () => {
    let preference: UiLocalePreference = 'system'
    try {
      if (options.settings) {
        preference = options.settings.uiLocalePreference
      } else {
        // 动态加载：避免 Side Panel 首帧经 t.ts 静态拖入 user-settings Zod
        const { getUserSettings } = await import('@/infrastructure/settings/user-settings-service')
        preference = (await getUserSettings()).uiLocalePreference
      }
    } catch (error) {
      logger.warn('i18n', '读取语言偏好失败，回退 system', {
        error: error instanceof Error ? error.message : String(error)
      })
    }

    const browserLanguage = chrome.i18n.getUILanguage()
    const nextLocale = resolveUiLocale(preference, browserLanguage)
    effectiveLocale = nextLocale

    // 划词 CS：不 fetch、不告警，回退 chrome.i18n（跟浏览器 UI 语言）。
    if (isWebPageContentScriptContext()) {
      catalog = null
      catalogLocale = null
      return effectiveLocale
    }

    if (!shouldLoadCatalog) {
      // 必需步：仅钉死 locale；目录延后加载，期间 t() 回退 chrome.i18n
      return effectiveLocale
    }

    await applyCatalogForLocale(nextLocale)
    return effectiveLocale
  })().finally(() => {
    initInFlight = null
    initInFlightLoadsCatalog = false
  })

  return initInFlight
}

/**
 * 为指定 locale 装载目录。
 * 包内 `chrome-extension://` fetch 即本地映射；模块变量 `catalog` 在单次 SW 生命周期常驻，
 * 不再双写 `chrome.storage.session`（省配额、免先 parse 再丢弃）。
 */
async function applyCatalogForLocale(locale: UiLocaleId): Promise<void> {
  try {
    const next = await loadLocaleCatalog(locale)
    if (effectiveLocale !== locale) {
      logger.info('i18n', '丢弃过期 fetch 目录（locale 已切换）', {
        loaded: locale,
        effectiveLocale
      })
      return
    }
    catalog = next
    catalogLocale = locale
    replyLocaleCatalogs[locale] = next
    logger.info('i18n', '文案目录已装载', { locale, keyCount: catalogKeyCount(next) })
  } catch (error) {
    if (effectiveLocale !== locale) {
      return
    }
    const classified =
      error instanceof FetchFailureError
        ? error
        : classifyFetchFailure(error, chrome.runtime.getURL(`_locales/${locale}/messages.json`))
    logger.warn('i18n', '加载文案目录失败，回退 chrome.i18n', {
      locale,
      failureKind: classified.failureKind,
      url: classified.url,
      detail: classified.detail
    })
    catalog = null
    catalogLocale = null
  }
}

/**
 * 若内存尚无目录则加载（bootstrap 延后步 / 按需）。
 * 已有目录或网页 CS 上下文则 no-op。
 */
export async function loadUiLocaleCatalogIfNeeded(): Promise<void> {
  if (isWebPageContentScriptContext()) {
    return
  }
  if (catalog != null && catalogLocale === effectiveLocale) {
    return
  }
  const target = effectiveLocale
  if (catalogLoadInFlight && catalogLoadInFlightLocale === target) {
    return catalogLoadInFlight
  }
  // 目标 locale 变了：旧飞行继续跑完会被 apply 内 effectiveLocale 校验丢弃；开新飞行
  catalogLoadInFlightLocale = target
  catalogLoadInFlight = applyCatalogForLocale(target).finally(() => {
    if (catalogLoadInFlightLocale === target) {
      catalogLoadInFlight = null
      catalogLoadInFlightLocale = null
    }
  })
  return catalogLoadInFlight
}

/** 当前生效 UI locale（供测试 / 日志）。 */
export function getEffectiveUiLocale(): UiLocaleId {
  return effectiveLocale
}

/**
 * 测试用：注入目录与 locale，跳过 fetch。
 * 生产路径勿调用。
 */
export function setUiLocaleCatalogForTests(
  locale: UiLocaleId,
  nextCatalog: LocaleCatalog | null
): void {
  effectiveLocale = locale
  catalog = nextCatalog
  catalogLocale = nextCatalog == null ? null : locale
  if (nextCatalog == null) {
    delete replyLocaleCatalogs[locale]
  } else {
    replyLocaleCatalogs[locale] = nextCatalog
  }
  initInFlight = null
  initInFlightLoadsCatalog = false
  initNeedsCatalogRerun = false
  catalogLoadInFlight = null
  catalogLoadInFlightLocale = null
  replyCatalogLoadInFlight.clear()
}

/**
 * 测试用：只注入 reply 目录，不改 effectiveLocale。
 * 生产路径勿调用。
 */
export function setReplyLocaleCatalogForTests(
  locale: UiLocaleId,
  nextCatalog: LocaleCatalog | null
): void {
  if (nextCatalog == null) {
    delete replyLocaleCatalogs[locale]
  } else {
    replyLocaleCatalogs[locale] = nextCatalog
  }
}

/**
 * 懒加载指定 locale 文案目录到常驻缓存（不改 UI effectiveLocale）。
 * 网页 CS 上下文跳过（与 UI catalog 同策略）。
 */
export async function ensureReplyLocaleCatalog(locale: UiLocaleId): Promise<void> {
  if (isWebPageContentScriptContext()) {
    return
  }
  if (replyLocaleCatalogs[locale]) {
    return
  }
  // 若 UI 已加载同 locale，直接复用
  if (catalog != null && catalogLocale === locale) {
    replyLocaleCatalogs[locale] = catalog
    return
  }
  const existing = replyCatalogLoadInFlight.get(locale)
  if (existing) {
    await existing
    return
  }
  const flight = (async () => {
    try {
      const next = await loadLocaleCatalog(locale)
      replyLocaleCatalogs[locale] = next
      logger.info('i18n', '回复语言目录已常驻', {
        locale,
        keyCount: catalogKeyCount(next)
      })
    } catch (error) {
      logger.warn('i18n', '回复语言目录加载失败', {
        locale,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })().finally(() => {
    replyCatalogLoadInFlight.delete(locale)
  })
  replyCatalogLoadInFlight.set(locale, flight)
  await flight
}

/** 预热 en + zh_CN 双语常驻目录（不干扰 UI effectiveLocale）。 */
export async function ensureReplyLocaleCatalogs(): Promise<void> {
  await Promise.all([ensureReplyLocaleCatalog('en'), ensureReplyLocaleCatalog('zh_CN')])
}

/**
 * 按指定 locale 取 translate（同步；目录未加载时回退 chrome.i18n 仅当与浏览器语言一致时可用）。
 * 生产路径应先 {@link ensureReplyLocaleCatalog}。
 */
export function getTranslatorForLocale(locale: UiLocaleId): TranslateFn {
  return (key, substitutions) => {
    const entry = replyLocaleCatalogs[locale]?.[key]
    if (entry?.message) {
      return formatChromeI18nMessage(entry.message, substitutions, entry.placeholders)
    }
    // UI 已加载同 locale 时复用
    if (catalog != null && catalogLocale === locale) {
      const uiEntry = catalog[key]
      if (uiEntry?.message) {
        return formatChromeI18nMessage(uiEntry.message, substitutions, uiEntry.placeholders)
      }
    }
    // 仅当目标即当前 UI locale 时才回退 chrome.i18n（否则会串语）
    if (locale === effectiveLocale) {
      const message =
        substitutions === undefined
          ? chrome.i18n.getMessage(key)
          : chrome.i18n.getMessage(key, substitutions)
      if (message) {
        return message
      }
    }
    logger.warn('i18n', `缺少文案 key（reply locale）: ${key}`, { locale })
    return key
  }
}

/**
 * 读取扩展文案。
 * 优先已加载目录；否则 `chrome.i18n.getMessage`（Chrome UI 语言）。
 * 缺 key 时打 warn 并返回 key 本身，禁止自然语言兜底。
 */
export const t: TranslateFn = (key, substitutions) => {
  const entry = catalog?.[key]
  if (entry?.message) {
    return formatChromeI18nMessage(entry.message, substitutions, entry.placeholders)
  }

  const message =
    substitutions === undefined
      ? chrome.i18n.getMessage(key)
      : chrome.i18n.getMessage(key, substitutions)

  if (!message) {
    logger.warn('i18n', `缺少文案 key: ${key}`, { effectiveLocale })
    return key
  }

  return message
}

/**
 * 当前扩展 UI 语言（BCP 47）。
 * 尊重用户偏好解析结果，不仅是 Chrome UI 语言。
 */
export function getUILanguage(): string {
  return toBcp47LangTag(effectiveLocale)
}
