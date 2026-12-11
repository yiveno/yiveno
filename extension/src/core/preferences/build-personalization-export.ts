/**
 * 偏好与了解导出（MD + JSON 信封载荷）。
 * Markdown：亲写原文、了解四档与来源日期、已失效分区。
 * JSON：双时间、tombstone、否定证据；行为默认不含，勾选仅域名汇总。
 */

import type { BehaviorDomainSummaryExport } from '@/core/memory/build-local-memory-envelope'
import { partitionPortraitUnderstandingFacts } from '@/core/portrait/partition-portrait-understanding'
import { hydratePortraitFactTemporal } from '@/core/portrait/portrait-temporal'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import {
  resolvePortraitTrustTier,
  type PortraitTrustTier
} from '@/core/portrait/portrait-trust-tier'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import {
  extractPortraitDenialEvidence,
  type PortraitDenialEvidence
} from '@/core/portrait/portrait-user-write-contradiction'
import { parsePreferenceImportPaste } from '@/core/preferences/parse-preference-import'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'

/** Markdown 分区标题（导出文件固定英文，不跟 UI locale）。 */
export const PERSONALIZATION_EXPORT_MD = {
  root: '# Yiveno personalization export',
  preferences: '## My preferences',
  confirmed: '## Confirmed',
  corroborated: '## Corroborated',
  contested: '## Contested',
  unconfirmed: '## Unconfirmed',
  expired: '## Expired',
  behavior: '## Browsing habit domains'
} as const

const TIER_HEADING: Record<
  Exclude<PortraitTrustTier, 'unconfirmed'>,
  | typeof PERSONALIZATION_EXPORT_MD.confirmed
  | typeof PERSONALIZATION_EXPORT_MD.corroborated
  | typeof PERSONALIZATION_EXPORT_MD.contested
> = {
  confirmed: PERSONALIZATION_EXPORT_MD.confirmed,
  corroborated: PERSONALIZATION_EXPORT_MD.corroborated,
  contested: PERSONALIZATION_EXPORT_MD.contested
}

/** 行为行入参（可带完整 URL；导出必须丢掉）。 */
export type BehaviorStatsExportRow = {
  domain: string
  visitCount: number
  lastVisitTime: number
  url?: string
}

/** 组装导出所需的全部输入。 */
export type BuildPersonalizationExportInput = {
  preference: UserPreferenceRecord | null
  facts: readonly PortraitFactRecord[]
  tombstones: readonly PortraitTombstoneRecord[]
  /** 勾选后才传入；缺省 = 行为不含 */
  behaviorRows?: readonly BehaviorStatsExportRow[]
  nowMs?: number
}

/** 导出结果（handler 再封信封）。 */
export type PersonalizationExportPayload = {
  markdown: string
  portraitFacts: PortraitFactRecord[]
  portraitTombstones: PortraitTombstoneRecord[]
  portraitDenialEvidence: PortraitDenialEvidence[]
  behaviorDomainSummaries: BehaviorDomainSummaryExport[] | undefined
  /** 敏感块条目；非空则 UI 下载前明示 */
  sensitiveItems: string[]
}

function day(iso: string): string {
  return iso.slice(0, 10)
}

/** 来源日期行：type@YYYY-MM-DD。 */
function formatPortraitFactExportSources(fact: PortraitFactRecord): string {
  return fact.sources.map(source => `${source.type}@${day(source.observedAt)}`).join(', ')
}

function formatFactMarkdownLine(fact: PortraitFactRecord): string {
  const sources = formatPortraitFactExportSources(fact)
  const dual = `validFrom ${day(fact.validFrom)} · learnedAt ${day(fact.learnedAt)}`
  const bits = [sources, dual].filter(part => part.length > 0).join(' — ')
  return `- **${fact.value}** — ${bits}`
}

function pushSection(lines: string[], heading: string, facts: readonly PortraitFactRecord[]): void {
  lines.push(heading, '')
  if (facts.length === 0) {
    lines.push('_None_', '')
    return
  }
  for (const fact of facts) {
    lines.push(formatFactMarkdownLine(fact))
  }
  lines.push('')
}

/**
 * 域名级汇总：按 domain 合并次数与最近访问；**永不**带 url。
 */
export function summarizeBehaviorDomainsForExport(
  rows: readonly BehaviorStatsExportRow[]
): BehaviorDomainSummaryExport[] {
  const byDomain = new Map<string, BehaviorDomainSummaryExport>()
  for (const row of rows) {
    const domain = row.domain.trim()
    if (!domain) {
      continue
    }
    const prev = byDomain.get(domain)
    if (!prev) {
      byDomain.set(domain, {
        domain,
        visitCount: row.visitCount,
        lastVisitTime: row.lastVisitTime
      })
      continue
    }
    byDomain.set(domain, {
      domain,
      visitCount: Math.max(prev.visitCount, row.visitCount),
      lastVisitTime: Math.max(prev.lastVisitTime, row.lastVisitTime)
    })
  }
  return [...byDomain.values()].sort((a, b) => a.domain.localeCompare(b.domain))
}

/**
 * 模板「敏感信息」块中的条目（占位「无」已在解析时跳过）。
 * 自由文本路无闭合敏感块 → 空列表。
 */
export function collectSensitivePersonalizationExportItems(preferenceText: string): string[] {
  const parsed = parsePreferenceImportPaste(preferenceText)
  if (parsed.kind !== 'template') {
    return []
  }
  return parsed.candidates.filter(cand => cand.sensitive).map(cand => cand.text)
}

/** 构建 Markdown 与信封字段（无 I/O）。 */
export function buildPersonalizationExport(
  input: BuildPersonalizationExportInput
): PersonalizationExportPayload {
  const nowMs = input.nowMs ?? Date.now()
  const preferenceText = input.preference?.text ?? ''
  const portraitFacts = input.facts.map(fact => hydratePortraitFactTemporal(fact))
  const partition = partitionPortraitUnderstandingFacts(portraitFacts, nowMs)

  const byTier: Record<Exclude<PortraitTrustTier, 'unconfirmed'>, PortraitFactRecord[]> = {
    confirmed: [],
    corroborated: [],
    contested: []
  }
  for (const fact of partition.confirmed) {
    const tier = resolvePortraitTrustTier(fact)
    if (tier === 'confirmed' || tier === 'corroborated' || tier === 'contested') {
      byTier[tier].push(fact)
    }
  }

  const mdLines: string[] = [PERSONALIZATION_EXPORT_MD.root, '']
  mdLines.push(PERSONALIZATION_EXPORT_MD.preferences, '')
  if (!input.preference) {
    mdLines.push('_None_', '')
  } else {
    const sourceBits = [
      input.preference.sourceLabel || input.preference.source,
      day(input.preference.updatedAt)
    ]
    mdLines.push(`_Source: ${sourceBits.join(' · ')}_`, '', input.preference.text, '')
  }

  pushSection(mdLines, TIER_HEADING.confirmed, byTier.confirmed)
  pushSection(mdLines, TIER_HEADING.corroborated, byTier.corroborated)
  pushSection(mdLines, TIER_HEADING.contested, byTier.contested)
  pushSection(mdLines, PERSONALIZATION_EXPORT_MD.unconfirmed, partition.unconfirmedInferred)
  pushSection(mdLines, PERSONALIZATION_EXPORT_MD.expired, partition.expired)

  const behaviorDomainSummaries =
    input.behaviorRows == null ? undefined : summarizeBehaviorDomainsForExport(input.behaviorRows)
  if (behaviorDomainSummaries && behaviorDomainSummaries.length > 0) {
    mdLines.push(PERSONALIZATION_EXPORT_MD.behavior, '')
    for (const row of behaviorDomainSummaries) {
      mdLines.push(
        `- **${row.domain}** — visits ${row.visitCount} · last ${new Date(row.lastVisitTime).toISOString().slice(0, 10)}`
      )
    }
    mdLines.push('')
  }

  return {
    markdown: mdLines.join('\n'),
    portraitFacts,
    portraitTombstones: [...input.tombstones],
    portraitDenialEvidence: extractPortraitDenialEvidence(preferenceText),
    behaviorDomainSummaries,
    sensitiveItems: collectSensitivePersonalizationExportItems(preferenceText)
  }
}
