/**
 * 亲写否定句：否定前缀 + 主题 → 不得提炼为正向芯片。
 * 闭集中英否定词表（产品语言 → 槽位），非开放同义/内容别名表。
 * 否定证据由亲写正文承载；本模块抽出供矛盾检测与消费层只读使用。
 */

import {
  canonicalizePortraitThemeSurface,
  portraitThemeMergeKey,
  portraitThemesDeterministicallySame
} from '@/core/portrait/portrait-theme-normalize'
import { shouldEnterPortrait, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { ConditionSlot } from '@/core/recall/condition-credibility'

/**
 * 亲写否定证据（不建正向芯片；供矛盾检测与消费层）。
 */
export type PortraitDenialEvidence = {
  /** 规范化主题表面 */
  themeSurface: string
  /** 原文否定片段 */
  rawSpan: string
  /** 证据来源：亲写正文 */
  source: 'preference_text'
}

/** 英文否定前缀闭集（后接主题；匹配时大小写不敏感）。 */
export const PORTRAIT_EN_DENIAL_PREFIXES = [
  "don't like ",
  'do not like ',
  "don't care about ",
  'do not care about ',
  "don't want ",
  'do not want ',
  'not interested in ',
  'no interest in ',
  'hate ',
  'dislike ',
  'avoid '
] as const

/** 中文否定前缀闭集（后接主题）。 */
export const PORTRAIT_ZH_DENIAL_PREFIXES = [
  '不喜欢',
  '不关注',
  '不要',
  '避免',
  '讨厌',
  '不想看',
  '别看'
] as const

/** 中文夹心否定：`对$T不感兴趣`。 */
export const PORTRAIT_ZH_DENIAL_WRAPS = [{ prefix: '对', suffix: '不感兴趣' }] as const

/** 英文尾部填充词（剥掉后才是主题）。 */
const EN_TRAILING_NOISE = /\b(anymore|any more|at all|either|please)\.?$/i
/** 中文尾部语气。 */
const ZH_TRAILING_NOISE = /(了|啦|啊|吧|呢|呀)+$/u

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripBullet(line: string): string {
  return line.replace(/^\s*[-*•–—]\s+/, '').trim()
}

function cleanThemeSurface(raw: string): string {
  let theme = raw.trim()
  theme = theme.replace(/^["'`「『]+/, '').replace(/["'`」』]+$/, '')
  theme = theme.replace(/[。．.!,，、；;:：？?]+$/u, '').trim()
  theme = theme.replace(EN_TRAILING_NOISE, '').trim()
  theme = theme.replace(ZH_TRAILING_NOISE, '').trim()
  return canonicalizePortraitThemeSurface(theme)
}

/**
 * 单句/单行是否为「否定前缀 + 主题」；是则抽出主题。
 */
export function parsePreferenceDenialPhrase(raw: string): {
  themeSurface: string
  rawSpan: string
} | null {
  const span = stripBullet(raw).trim()
  if (!span) {
    return null
  }

  const lower = span.toLowerCase()
  for (const prefix of PORTRAIT_EN_DENIAL_PREFIXES) {
    if (lower.startsWith(prefix)) {
      const theme = cleanThemeSurface(span.slice(prefix.length))
      if (!theme) {
        return null
      }
      return { themeSurface: theme, rawSpan: span }
    }
  }

  for (const prefix of PORTRAIT_ZH_DENIAL_PREFIXES) {
    if (span.startsWith(prefix)) {
      const theme = cleanThemeSurface(span.slice(prefix.length))
      if (!theme) {
        return null
      }
      return { themeSurface: theme, rawSpan: span }
    }
  }

  for (const wrap of PORTRAIT_ZH_DENIAL_WRAPS) {
    if (!span.startsWith(wrap.prefix) || !span.endsWith(wrap.suffix)) {
      continue
    }
    const mid = span.slice(wrap.prefix.length, span.length - wrap.suffix.length)
    const theme = cleanThemeSurface(mid)
    if (!theme) {
      return null
    }
    return { themeSurface: theme, rawSpan: span }
  }

  return null
}

/**
 * 从亲写全文抽出否定证据（去重按归并键）。
 * 无已有条目时也不建芯片——消费层可只读本列表做矛盾/展示。
 */
export function extractPortraitDenialEvidence(preferenceText: string): PortraitDenialEvidence[] {
  const trimmed = preferenceText.trim()
  if (!trimmed) {
    return []
  }

  const byKey = new Map<string, PortraitDenialEvidence>()
  const consider = (rawSpan: string): void => {
    const parsed = parsePreferenceDenialPhrase(rawSpan)
    if (!parsed) {
      return
    }
    const key = portraitThemeMergeKey(parsed.themeSurface)
    if (!key || byKey.has(key)) {
      return
    }
    byKey.set(key, {
      themeSurface: parsed.themeSurface,
      rawSpan: parsed.rawSpan,
      source: 'preference_text'
    })
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const body = stripBullet(line).trim()
    if (body) {
      consider(body)
    }
  }

  // 行内扫描英文前缀（如 "I don't like React anymore"）
  const lowerFull = trimmed.toLowerCase()
  for (const prefix of PORTRAIT_EN_DENIAL_PREFIXES) {
    let from = 0
    while (from < lowerFull.length) {
      const idx = lowerFull.indexOf(prefix, from)
      if (idx < 0) {
        break
      }
      const after = trimmed.slice(idx + prefix.length)
      const stop = after.search(/[\n.;!?。；！？]/u)
      const chunk = after.slice(0, stop < 0 ? undefined : stop)
      const theme = cleanThemeSurface(chunk)
      if (theme) {
        const key = portraitThemeMergeKey(theme)
        if (key && !byKey.has(key)) {
          byKey.set(key, {
            themeSurface: theme,
            rawSpan: trimmed.slice(idx, idx + prefix.length + chunk.length).trim(),
            source: 'preference_text'
          })
        }
      }
      from = idx + prefix.length
    }
  }

  // 行内扫描中文前缀
  for (const prefix of PORTRAIT_ZH_DENIAL_PREFIXES) {
    let from = 0
    while (from < trimmed.length) {
      const idx = trimmed.indexOf(prefix, from)
      if (idx < 0) {
        break
      }
      const after = trimmed.slice(idx + prefix.length)
      const stop = after.search(/[\n.;!?。；！？、，,]/u)
      const chunk = after.slice(0, stop < 0 ? undefined : stop)
      const theme = cleanThemeSurface(chunk)
      if (theme) {
        const key = portraitThemeMergeKey(theme)
        if (key && !byKey.has(key)) {
          byKey.set(key, {
            themeSurface: theme,
            rawSpan: trimmed.slice(idx, idx + prefix.length + chunk.length).trim(),
            source: 'preference_text'
          })
        }
      }
      from = idx + prefix.length
    }
  }

  for (const wrap of PORTRAIT_ZH_DENIAL_WRAPS) {
    const re = new RegExp(`${escapeRegExp(wrap.prefix)}(.+?)${escapeRegExp(wrap.suffix)}`, 'gu')
    for (const match of trimmed.matchAll(re)) {
      const mid = match[1] ?? ''
      const theme = cleanThemeSurface(mid)
      const full = match[0] ?? ''
      if (!theme || !full) {
        continue
      }
      const key = portraitThemeMergeKey(theme)
      if (!key || byKey.has(key)) {
        continue
      }
      byKey.set(key, {
        themeSurface: theme,
        rawSpan: full,
        source: 'preference_text'
      })
    }
  }

  return [...byKey.values()]
}

/**
 * 亲写全文是否对主题构成明确否定（闭集前缀/夹心 + 抽出证据）。
 */
export function preferenceTextDeniesTheme(preferenceText: string, themeRaw: string): boolean {
  const themeKey = portraitThemeMergeKey(themeRaw)
  if (!themeKey || !preferenceText.trim()) {
    return false
  }
  for (const denial of extractPortraitDenialEvidence(preferenceText)) {
    if (portraitThemeMergeKey(denial.themeSurface) === themeKey) {
      return true
    }
  }
  // 模板兜底：主题已知时允许「前缀 + 精确主题」跨噪声命中
  const theme = canonicalizePortraitThemeSurface(themeRaw)
  const themeEsc = escapeRegExp(theme)
  const textLower = preferenceText.toLowerCase()
  for (const prefix of PORTRAIT_EN_DENIAL_PREFIXES) {
    const pattern = `${escapeRegExp(prefix)}${themeEsc}\\b`
    if (new RegExp(pattern, 'i').test(textLower)) {
      return true
    }
  }
  for (const prefix of PORTRAIT_ZH_DENIAL_PREFIXES) {
    if (preferenceText.includes(`${prefix}${theme}`)) {
      return true
    }
  }
  for (const wrap of PORTRAIT_ZH_DENIAL_WRAPS) {
    if (preferenceText.includes(`${wrap.prefix}${theme}${wrap.suffix}`)) {
      return true
    }
  }
  return false
}

/**
 * 将与否定主题同键的已有条目标为 contested（不新建正向）。
 */
export function collectContestedUpdatesForDeniedTheme(input: {
  existing: readonly PortraitFactRecord[]
  ownerId: string
  slot: ConditionSlot
  themeRaw: string
  nowIso: string
}): PortraitFactRecord[] {
  const contestedUpdates: PortraitFactRecord[] = []
  for (const row of input.existing) {
    if (row.ownerId !== input.ownerId || row.slot !== input.slot) {
      continue
    }
    if (row.state === 'invalid') {
      continue
    }
    // 已失效行不改标 contested（失效 ≠ 有争议）
    if (row.validTo != null && row.validTo !== '') {
      continue
    }
    if (!portraitThemesDeterministicallySame(row.value, input.themeRaw)) {
      continue
    }
    contestedUpdates.push({
      ...row,
      state: 'contested',
      updatedAt: input.nowIso,
      inPortrait: shouldEnterPortrait({ ...row, state: 'contested' })
    })
  }
  return contestedUpdates
}

/**
 * 亲写全文中全部否定主题 → 已有同主题条目 contested 列表（去重 id）。
 */
export function collectContestedUpdatesFromPreferenceDenials(input: {
  existing: readonly PortraitFactRecord[]
  ownerId: string
  preferenceText: string
  nowIso: string
  /** 默认 contentTerm（偏好芯片槽） */
  slot?: ConditionSlot
}): PortraitFactRecord[] {
  const slot = input.slot ?? 'contentTerm'
  const byId = new Map<string, PortraitFactRecord>()
  for (const denial of extractPortraitDenialEvidence(input.preferenceText)) {
    const rows = collectContestedUpdatesForDeniedTheme({
      existing: input.existing,
      ownerId: input.ownerId,
      slot,
      themeRaw: denial.themeSurface,
      nowIso: input.nowIso
    })
    for (const row of rows) {
      byId.set(row.id, row)
    }
  }
  return [...byId.values()]
}
