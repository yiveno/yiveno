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
  /** 默认是否勾选 */
  selected: z.boolean(),
  /** 是否作为芯片候选（短 value 可入画像） */
  chipEligible: z.boolean()
})

export type PreferenceImportCandidate = z.infer<typeof PreferenceImportCandidateSchema>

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

const HEADING_KEYS = [
  ...PREFERENCE_IMPORT_SECTION_KEYS_ZH,
  ...PREFERENCE_IMPORT_SECTION_KEYS_EN
] as const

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
  const statementBySection = new Map<string, string[]>()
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
      if (!statementBySection.has(heading)) {
        statementBySection.set(heading, [])
      }
      continue
    }

    if (currentKey == null) {
      if (rawLine.trim()) {
        pendingUnrecognized.push(rawLine)
      }
      continue
    }

    // 仅认列表行；无 bullet 的杂讯进未识别（禁止静默并进块）
    const hasBullet = /^\s*[-*•–—]\s+/.test(rawLine)
    if (!hasBullet) {
      if (rawLine.trim()) {
        pendingUnrecognized.push(rawLine)
      }
      continue
    }

    const body = stripBullet(rawLine)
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
    statementBySection.get(currentKey)!.push(text)
  }
  flushUnrecognized()

  const statementTexts: string[] = []
  for (const key of HEADING_KEYS) {
    const rows = statementBySection.get(key)
    if (rows == null || rows.length === 0) {
      continue
    }
    statementTexts.push(`${key}\n${rows.map(r => `- ${r}`).join('\n')}`)
  }

  return {
    kind: 'template',
    candidates,
    unrecognized,
    statementTexts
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
 */
export function mapPreferenceAiProposalToPreview(
  proposal: PreferenceAiParseProposal
): PreferenceTemplateParseResult {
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
  return {
    kind: 'template',
    candidates,
    unrecognized: [...(proposal.unrecognized ?? [])],
    statementTexts: [...proposal.statements]
  }
}
