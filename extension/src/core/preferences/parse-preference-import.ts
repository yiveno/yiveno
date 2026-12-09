/**
 * 偏好导入粘贴解析：模板键名命中 → 本机确定性；未命中 → 自由文本路（仅标记，不在此调 AI）。
 */

import { z } from 'zod'

import {
  PREFERENCE_IMPORT_SECTION_KEYS_EN,
  PREFERENCE_IMPORT_SECTION_KEYS_ZH,
  isPreferenceImportSensitiveSection
} from '@/core/preferences/preference-export-instruction'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'

/** 单条预览候选。 */
export const PreferenceImportCandidateSchema = z.object({
  /** 预览行临时 id */
  id: z.string().min(1),
  /** 展示/可改文字 */
  text: z.string().min(1).max(4000),
  /** 所属块键（原语言） */
  sectionKey: z.string().min(1).max(80),
  /** 是否敏感块 */
  sensitive: z.boolean(),
  /** 行面带推断标记 */
  inferred: z.boolean(),
  /** 是否命中本机抑制（预览标出；默认不勾） */
  suppressed: z.boolean().optional(),
  /** 默认是否勾选 */
  selected: z.boolean(),
  /** 是否作为芯片候选（短 value 可入画像） */
  chipEligible: z.boolean()
})

export type PreferenceImportCandidate = z.infer<typeof PreferenceImportCandidateSchema>

const HEADING_KEYS = [
  ...PREFERENCE_IMPORT_SECTION_KEYS_ZH,
  ...PREFERENCE_IMPORT_SECTION_KEYS_EN
] as const

/**
 * 多段 statement 空行拼成 canonical 一段（导入确认 / 追加 / 替换共用）。
 */
export function joinPreferenceStatementTexts(texts: readonly string[]): string {
  return texts
    .map(t => t.trim())
    .filter(Boolean)
    .join('\n\n')
}

/**
 * 按候选拼回可保存原文段。
 * 敏感 / 推断 / 已抑制行：仅当用户显式勾选才进原文；其余默认进。
 */
export function buildPreferenceImportStatementTexts(
  candidates: readonly PreferenceImportCandidate[]
): string[] {
  const bySection = new Map<string, string[]>()
  for (const cand of candidates) {
    const gated = cand.sensitive || cand.inferred || cand.suppressed === true
    if (gated && !cand.selected) {
      continue
    }
    const rows = bySection.get(cand.sectionKey) ?? []
    rows.push(cand.text)
    bySection.set(cand.sectionKey, rows)
  }
  const statementTexts: string[] = []
  for (const key of HEADING_KEYS) {
    const rows = bySection.get(key)
    if (rows == null || rows.length === 0) {
      continue
    }
    statementTexts.push(`${key}\n${rows.map(r => `- ${r}`).join('\n')}`)
  }
  // 非闭集 sectionKey（如 AI 自由 section）按出现序追加
  for (const [key, rows] of bySection) {
    if ((HEADING_KEYS as readonly string[]).includes(key)) {
      continue
    }
    if (rows.length === 0) {
      continue
    }
    statementTexts.push(`${key}\n${rows.map(r => `- ${r}`).join('\n')}`)
  }
  return statementTexts
}

/**
 * 用抑制规则标注候选：命中则标 suppressed 且默认不勾（禁止静默复活）。
 */
export function applyPreferenceImportSuppressions(
  candidates: readonly PreferenceImportCandidate[],
  suppressedValues: ReadonlySet<string>
): PreferenceImportCandidate[] {
  if (suppressedValues.size === 0) {
    return candidates.map(c => ({ ...c }))
  }
  return candidates.map(cand => {
    const key = cand.text.trim().toLowerCase()
    if (!suppressedValues.has(key)) {
      return { ...cand }
    }
    return {
      ...cand,
      suppressed: true,
      selected: false
    }
  })
}

/** 确定性解析结果。 */
export type PreferenceTemplateParseResult = {
  kind: 'template'
  candidates: PreferenceImportCandidate[]
  /** 未落入任何键名块的原文段落（禁止静默丢弃） */
  unrecognized: string[]
  /** 按块拼回的原文段（供保存亲写） */
  statementTexts: string[]
}

/** 自由文本路：须用户确认后再走 AI。 */
export type PreferenceFreeTextParseResult = {
  kind: 'free_text'
  rawText: string
}

export type PreferenceImportParseResult =
  PreferenceTemplateParseResult | PreferenceFreeTextParseResult

const INFERRED_MARK_RE = /[（(]\s*(推断|inferred)\s*[）)]\s*$/i
const EMPTY_MARK_RE = /^(无|none|n\/a|—|-|…|\.\.\.)?$/i

function normalizeHeadingLine(line: string): string {
  return line.replace(/[:：]\s*$/, '').trim()
}

function matchHeading(line: string): string | null {
  const normalized = normalizeHeadingLine(line)
  if (!normalized) {
    return null
  }
  for (const key of HEADING_KEYS) {
    if (normalized === key || normalized.toLowerCase() === key.toLowerCase()) {
      return key
    }
  }
  return null
}

function stripBullet(line: string): string {
  return line.replace(/^\s*[-*•–—]\s+/, '').trim()
}

function isEmptyPlaceholder(text: string): boolean {
  return EMPTY_MARK_RE.test(text.trim())
}

/**
 * 粘贴文本是否命中至少一个模板键名标题。
 */
export function detectPreferenceImportTemplate(raw: string): boolean {
  const lines = raw.split(/\r?\n/)
  for (const line of lines) {
    if (matchHeading(line) != null) {
      return true
    }
  }
  return false
}

/**
 * 解析粘贴内容：模板命中 → 确定性候选；否则 → free_text。
 */
export function parsePreferenceImportPaste(raw: string): PreferenceImportParseResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { kind: 'free_text', rawText: '' }
  }
  if (!detectPreferenceImportTemplate(trimmed)) {
    return { kind: 'free_text', rawText: trimmed }
  }

  const lines = trimmed.split(/\r?\n/)
  const candidates: PreferenceImportCandidate[] = []
  const unrecognized: string[] = []
  let currentKey: string | null = null
  let pendingUnrecognized: string[] = []
  let candidateSeq = 0

  const flushUnrecognized = (): void => {
    const block = pendingUnrecognized.join('\n').trim()
    if (block) {
      unrecognized.push(block)
    }
    pendingUnrecognized = []
  }

  for (const rawLine of lines) {
    const heading = matchHeading(rawLine)
    if (heading != null) {
      flushUnrecognized()
      currentKey = heading
      continue
    }

    if (currentKey == null) {
      if (rawLine.trim()) {
        pendingUnrecognized.push(rawLine)
      }
      continue
    }

    // 标题下：列表标记可选（真实 AI 输出常无 bullet）；空行跳过；占位「无」跳过
    const trimmedLine = rawLine.trim()
    if (!trimmedLine) {
      continue
    }
    const hasBullet = /^\s*[-*•–—]\s+/.test(rawLine)
    const body = hasBullet ? stripBullet(rawLine) : trimmedLine
    if (!body || isEmptyPlaceholder(body)) {
      continue
    }

    const inferred = INFERRED_MARK_RE.test(body)
    const text = body.replace(INFERRED_MARK_RE, '').trim()
    if (!text || isEmptyPlaceholder(text)) {
      continue
    }

    flushUnrecognized()
    const sensitive = isPreferenceImportSensitiveSection(currentKey)
    const chipValue = sanitizePreferenceChipValue(text)
    candidateSeq += 1
    candidates.push({
      id: `cand-${candidateSeq}`,
      text,
      sectionKey: currentKey,
      sensitive,
      inferred,
      selected: !(sensitive || inferred),
      chipEligible: chipValue != null
    })
  }
  flushUnrecognized()

  return {
    kind: 'template',
    candidates,
    unrecognized,
    // 默认拼回排除敏感 / 推断（未勾选）；显式勾选后再由 UI 重算
    statementTexts: buildPreferenceImportStatementTexts(candidates)
  }
}

/** Hosted 自由文本解析提案（Zod 门禁）。 */
export const PreferenceAiParseProposalSchema = z.object({
  statements: z.array(z.string().min(1).max(4000)).max(50),
  chips: z
    .array(
      z.object({
        text: z.string().min(1).max(80),
        sensitive: z.boolean().optional(),
        inferred: z.boolean().optional(),
        sectionKey: z.string().min(1).max(80).optional()
      })
    )
    .max(80),
  unrecognized: z.array(z.string().min(1).max(4000)).max(40).optional()
})

export type PreferenceAiParseProposal = z.infer<typeof PreferenceAiParseProposalSchema>

/**
 * 将 AI 提案映射为预览候选（敏感/推断默认不勾）。
 * statementTexts 与模板路同走 gated：敏感/推断仅勾选后进原文。
 * 无候选时保留 statements 原文供预览，但 `statementsKeepDefault=false`（UI 默认不保存）。
 */
export function mapPreferenceAiProposalToPreview(
  proposal: PreferenceAiParseProposal
): PreferenceTemplateParseResult & { statementsKeepDefault: boolean } {
  const candidates: PreferenceImportCandidate[] = []
  let seq = 0
  for (const chip of proposal.chips) {
    const text = sanitizePreferenceChipValue(chip.text)
    if (!text) {
      continue
    }
    const sectionKey = chip.sectionKey?.trim() || 'Other preferences'
    const sensitive = chip.sensitive === true || isPreferenceImportSensitiveSection(sectionKey)
    const inferred = chip.inferred === true
    seq += 1
    candidates.push({
      id: `ai-${seq}`,
      text,
      sectionKey,
      sensitive,
      inferred,
      selected: !(sensitive || inferred),
      chipEligible: true
    })
  }

  if (candidates.length > 0) {
    const statementTexts = buildPreferenceImportStatementTexts(candidates)
    return {
      kind: 'template',
      candidates,
      unrecognized: [...(proposal.unrecognized ?? [])],
      statementTexts,
      statementsKeepDefault: statementTexts.length > 0
    }
  }

  // 无芯片候选：原文可预览，默认不 keep（避免敏感段静默进亲写）
  const statementTexts = proposal.statements.map(s => s.trim()).filter(Boolean)
  return {
    kind: 'template',
    candidates,
    unrecognized: [...(proposal.unrecognized ?? [])],
    statementTexts,
    statementsKeepDefault: false
  }
}
