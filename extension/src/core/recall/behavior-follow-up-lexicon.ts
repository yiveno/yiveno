/**
 * 行为偏好会话 Gate A+ 豁免：仅显式「换一批」跟进闭集。
 * 删书签 / 导出 / 写诗等 instruction 不得豁免。
 */

/** 规范化：去首尾空白、小写、压缩空白。 */
function normalizeFollowUpSurface(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * 显式跟进闭集（整句或整句等价）。
 * 中英常见「换一个 / 下一批 / next / more」等；宁缺毋滥。
 */
const EXPLICIT_BEHAVIOR_FOLLOW_UP_SURFACES: readonly string[] = [
  '换一个',
  '换一批',
  '下一个',
  '下一批',
  '再来几个',
  '再来点',
  '再来一些',
  '再来一个',
  '还有吗',
  '还有呢',
  'next',
  'more',
  'another',
  'next one',
  'next batch',
  'show more',
  'one more',
  'another one'
].map(normalizeFollowUpSurface)

const EXPLICIT_FOLLOW_UP_SET = new Set(EXPLICIT_BEHAVIOR_FOLLOW_UP_SURFACES)

/**
 * 用户 clue 是否为显式行为跟进表达（闭集整句匹配）。
 */
export function isExplicitBehaviorFollowUpClue(rawClue: string): boolean {
  const normalized = normalizeFollowUpSurface(rawClue)
  if (!normalized) {
    return false
  }
  return EXPLICIT_FOLLOW_UP_SET.has(normalized)
}
