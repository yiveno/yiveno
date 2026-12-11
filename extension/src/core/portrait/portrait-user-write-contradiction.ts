/**
 * 亲写矛盾检测：亲写文本对主题明确否定时，不生成对立断言；展示层亲写赢。
 * 闭集否定模板（产品语言 → 槽位），非开放同义/内容别名表。
 */

import { canonicalizePortraitThemeSurface } from '@/core/portrait/portrait-theme-normalize'

/** 英文否定模板（`$T` = 主题）。 */
const EN_DENIAL_TEMPLATES = [
  "don't like $T",
  'do not like $T',
  "don't care about $T",
  'do not care about $T',
  'hate $T',
  'dislike $T',
  'not interested in $T',
  'no interest in $T',
  'avoid $T'
] as const

/** 中文否定模板。 */
const ZH_DENIAL_TEMPLATES = ['不喜欢$T', '讨厌$T', '不关注$T', '对$T不感兴趣', '不想看$T'] as const

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 亲写全文是否对主题构成明确否定（闭集模板）。
 */
export function preferenceTextDeniesTheme(preferenceText: string, themeRaw: string): boolean {
  const theme = canonicalizePortraitThemeSurface(themeRaw)
  if (!theme || !preferenceText.trim()) {
    return false
  }
  const text = preferenceText.toLowerCase()
  const themeEsc = escapeRegExp(theme)
  for (const tpl of EN_DENIAL_TEMPLATES) {
    const pattern = tpl.replace('$T', themeEsc)
    if (new RegExp(pattern, 'i').test(text)) {
      return true
    }
  }
  // 中文不强制 lower；主题仍用规范化表面
  const zhText = preferenceText
  for (const tpl of ZH_DENIAL_TEMPLATES) {
    const needle = tpl.replace('$T', theme)
    if (zhText.includes(needle)) {
      return true
    }
  }
  return false
}
