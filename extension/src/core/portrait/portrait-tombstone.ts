/**
 * 画像了解墓碑：删除即永久抑制；仅亲写文本「删后新增」主题可复活。
 */

import { z } from 'zod'

import { ConditionSlotSchema, type ConditionSlot } from '@/core/recall/condition-credibility'
import {
  detectPreferenceImportTemplate,
  parsePreferenceImportPaste
} from '@/core/preferences/parse-preference-import'
import { normalizePortraitValue, buildPortraitFactId } from '@/core/portrait/portrait-facts'

/** 旧抑制规则迁入墓碑时的文本版本哨兵。 */
export const PORTRAIT_TOMBSTONE_LEGACY_SUPPRESSION_VERSION = 'legacy-suppression' as const

/** 单条画像墓碑。 */
export const PortraitTombstoneRecordSchema = z.object({
  /** 主键：与 portrait_facts 同形 `${ownerId}\\0${slot}\\0${normalizedValue}` */
  id: z.string().min(1),
  /** 归属 owner */
  ownerId: z.string().uuid(),
  /** 槽位 */
  slot: ConditionSlotSchema,
  /** 规范化条目键（小写 trim） */
  value: z.string().min(1).max(200),
  /** 删除时偏好文本版本标识（hash 或 legacy 哨兵） */
  preferenceTextVersion: z.string().min(1).max(128),
  /** 删除时该主题是否已出现在亲写文本中 */
  themeInTextAtDelete: z.boolean(),
  /**
   * 删除后是否曾观察到亲写文本不再含该主题。
   * 仅当 themeInTextAtDelete=true 时有意义：须先缺席再出现才算「新增」。
   */
  clearedFromText: z.boolean(),
  /** 删除时间 ISO */
  deletedAt: z.string().datetime()
})

export type PortraitTombstoneRecord = z.infer<typeof PortraitTombstoneRecordSchema>

/** 墓碑主键（与 fact id 同形）。 */
export function buildPortraitTombstoneId(
  ownerId: string,
  slot: ConditionSlot,
  value: string
): string {
  return buildPortraitFactId(ownerId, slot, value)
}

/**
 * 偏好正文版本标识：对 trim 后全文做稳定 djb2 hex（非密码学）。
 */
export function hashPreferenceTextVersion(text: string): string {
  const input = text.trim()
  let hash = 5381
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 33) ^ input.charCodeAt(i)
  }
  // >>>0 保证无符号 32 位
  return `t${(hash >>> 0).toString(16)}`
}

/**
 * 从亲写文本抽出规范化主题集合（模板块优先；自由文本则按行/bullet 粗抽）。
 */
export function extractNormalizedThemesFromPreferenceText(text: string): Set<string> {
  const trimmed = text.trim()
  const out = new Set<string>()
  if (!trimmed) {
    return out
  }
  if (detectPreferenceImportTemplate(trimmed)) {
    const parsed = parsePreferenceImportPaste(trimmed)
    if (parsed.kind === 'template') {
      for (const cand of parsed.candidates) {
        const n = normalizePortraitValue(cand.text)
        if (n) {
          out.add(n)
        }
      }
      return out
    }
  }
  // 自由文本：按行剥 bullet，整行作候选（与芯片短 value 对齐）
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*[-*•–—]\s+/, '').trim()
    if (!line || line.length > 200) {
      continue
    }
    const n = normalizePortraitValue(line)
    if (n) {
      out.add(n)
    }
  }
  return out
}

/** 亲写文本是否含该规范化主题。 */
export function preferenceTextContainsTheme(text: string, normalizedValue: string): boolean {
  const key = normalizePortraitValue(normalizedValue)
  if (!key) {
    return false
  }
  return extractNormalizedThemesFromPreferenceText(text).has(key)
}

/**
 * 保存成功时：对全部墓碑做文本在场扫描。
 * 删除时曾在文本中、且当前文本已不含该主题 → 置 clearedFromText（不依赖写芯片候选）。
 * @returns 需要落库的更新行（无变化 → 空数组）
 */
export function scanPortraitTombstonesForClearedFromText(
  tombstones: readonly PortraitTombstoneRecord[],
  currentPreferenceText: string
): PortraitTombstoneRecord[] {
  const themesNow = extractNormalizedThemesFromPreferenceText(currentPreferenceText)
  const updates: PortraitTombstoneRecord[] = []
  for (const row of tombstones) {
    if (!row.themeInTextAtDelete || row.clearedFromText) {
      continue
    }
    if (!themesNow.has(row.value)) {
      updates.push({ ...row, clearedFromText: true })
    }
  }
  return updates
}

/**
 * 解析/自动提炼侧：仍被墓碑门拦截的主题键（规范化）。
 * 已 cleared 且当前文本含该主题 → 不在集合内（允许候选进入写芯片复活）。
 */
export function collectActivelySuppressedPortraitThemeValues(
  tombstones: readonly PortraitTombstoneRecord[],
  currentPreferenceText: string
): Set<string> {
  const out = new Set<string>()
  for (const row of tombstones) {
    const gate = isPortraitThemeSuppressedByTombstone(row, currentPreferenceText)
    if (gate.suppressed) {
      out.add(normalizePortraitValue(row.value))
    }
  }
  return out
}

/**
 * 墓碑是否仍抑制写入。
 * 复活条件：删除后亲写文本 diff 新增该主题——
 * - 删除时不在文本中：当前文本首次出现 → 可复活
 * - 删除时已在文本中：须先 clearedFromText，再重新出现 → 可复活
 *
 * 注意：clearedFromText 主路径由保存成功时的全量扫描更新；本函数仍可顺带返回 nextTombstone（写芯片兜底）。
 */
export function isPortraitThemeSuppressedByTombstone(
  tombstone: PortraitTombstoneRecord | null | undefined,
  currentPreferenceText: string
): { suppressed: boolean; nextTombstone?: PortraitTombstoneRecord } {
  if (tombstone == null) {
    return { suppressed: false }
  }
  const themesNow = extractNormalizedThemesFromPreferenceText(currentPreferenceText)
  const presentNow = themesNow.has(tombstone.value)

  if (!presentNow) {
    if (tombstone.themeInTextAtDelete && !tombstone.clearedFromText) {
      return {
        suppressed: true,
        nextTombstone: { ...tombstone, clearedFromText: true }
      }
    }
    return { suppressed: true }
  }

  // 当前文本含该主题
  if (!tombstone.themeInTextAtDelete) {
    // 删除时不在文本：视为删除后新增 → 可复活
    return { suppressed: false }
  }
  if (tombstone.clearedFromText) {
    // 曾缺席再出现 → 可复活
    return { suppressed: false }
  }
  // 删除后一直在文本中 → 不复活
  return { suppressed: true }
}

/**
 * 编译器侧：墓碑存在即抑制（复活只走亲写提炼路径清墓碑）。
 */
export function isPortraitValueTombstoned(
  tombstones: readonly PortraitTombstoneRecord[],
  ownerId: string,
  value: string,
  slot: ConditionSlot = 'contentTerm'
): boolean {
  const id = buildPortraitTombstoneId(ownerId, slot, value)
  return tombstones.some(row => row.id === id)
}

/**
 * 由旧抑制规则构造等价墓碑。
 * themeInTextAtDelete 须按迁移时亲写文本实际在场传入，禁止默认 false。
 */
export function tombstoneFromLegacySuppression(input: {
  ownerId: string
  value: string
  createdAt: string
  /** 迁移时该主题是否出现在当前亲写文本 */
  themeInTextAtDelete: boolean
  slot?: ConditionSlot
}): PortraitTombstoneRecord {
  const slot = input.slot ?? 'contentTerm'
  const value = normalizePortraitValue(input.value)
  return {
    id: buildPortraitTombstoneId(input.ownerId, slot, value),
    ownerId: input.ownerId,
    slot,
    value,
    preferenceTextVersion: PORTRAIT_TOMBSTONE_LEGACY_SUPPRESSION_VERSION,
    themeInTextAtDelete: input.themeInTextAtDelete,
    // 迁移时已不在文本 → 视为已缺席，避免再要求一次「先删文」
    clearedFromText: !input.themeInTextAtDelete,
    deletedAt: input.createdAt
  }
}
