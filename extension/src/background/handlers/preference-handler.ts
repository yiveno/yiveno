/**
 * 偏好与了解 Background handlers。
 */

import { clearAllPortraitUnderstanding } from '@/application/preferences/clear-all-portrait-understanding'
import { deletePortraitUnderstanding } from '@/application/preferences/delete-portrait-understanding'
import { deletePreferenceStatement } from '@/application/preferences/delete-preference-statement'
import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { syncPortraitTombstonesClearedFromPreferenceText } from '@/application/preferences/sync-portrait-tombstones-cleared'
import { syncPortraitContestedFromPreferenceDenials } from '@/application/preferences/sync-portrait-denial-contested'
import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import {
  applyPreferenceImportSuppressions,
  buildPreferenceImportStatementTexts,
  mapPreferenceAiProposalToPreview,
  parsePreferenceImportPaste,
  PreferenceAiParseProposalSchema
} from '@/core/preferences/parse-preference-import'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { applyPortraitTemporalEffectsToList } from '@/core/portrait/portrait-temporal'
import { collectActivelySuppressedPortraitThemeValues } from '@/core/portrait/portrait-tombstone'
import type { DeletePortraitUnderstandingMode } from '@/core/preferences/delete-portrait-understanding-mode'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import type {
  ClearAllPortraitUnderstandingResponse,
  CreateUserPreferenceResponse,
  DeletePortraitUnderstandingResponse,
  DeleteUserPreferenceResponse,
  ExportPersonalizationResponse,
  ListPortraitUnderstandingResponse,
  ListUserPreferencesResponse,
  OptimizePreferenceTextResponse,
  ParsePreferenceImportResponse,
  PreferenceErrorCode,
  UpdateUserPreferenceResponse
} from '@/core/messaging/preference-messages'
import {
  PREFERENCE_OPTIMIZE_TEXT_MAX,
  resolvePreferenceOptimizeMaxTokens
} from '@/core/preferences/preference-optimize-limit'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { requestPreferenceOptimize } from '@/infrastructure/ai/preference-optimize-api-client'
import { requestPreferenceAiParse } from '@/infrastructure/ai/preference-parse-api-client'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

function preferenceFail(
  errorCode: PreferenceErrorCode,
  error?: string
): { ok: false; errorCode: PreferenceErrorCode; error?: string } {
  return error ? { ok: false, errorCode, error } : { ok: false, errorCode }
}

export async function handleListUserPreferences(): Promise<ListUserPreferencesResponse> {
  const startedAt = flowStart('Preferences', 'LIST_USER_PREFERENCES')
  try {
    const ownerId = await getCurrentOwnerId()
    const canonical = await ensureCanonicalUserPreference(ownerId)
    const preferences = canonical ? [canonical] : []
    flowOk('Preferences', 'LIST_USER_PREFERENCES', startedAt, { count: preferences.length })
    return { ok: true, preferences }
  } catch (error) {
    flowFail('Preferences', 'LIST_USER_PREFERENCES', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleCreateUserPreference(payload: {
  text: string
  chips?: string[]
}): Promise<CreateUserPreferenceResponse> {
  const startedAt = flowStart('Preferences', 'CREATE_USER_PREFERENCE')
  try {
    const ownerId = await getCurrentOwnerId()
    // 已有 canonical 则改走更新，避免 COUNT_EXCEEDED（自动保存 / 竞态）
    const existing = await ensureCanonicalUserPreference(ownerId)
    let preference
    if (existing) {
      preference = await userPreferencesRepository.updateText({
        id: existing.id,
        ownerId,
        text: payload.text
      })
    } else {
      preference = await userPreferencesRepository.create({
        id: crypto.randomUUID(),
        ownerId,
        text: payload.text,
        source: 'manual'
      })
    }
    // 保存成功：全量扫描墓碑缺席主题 → clearedFromText（复活门主路径）
    await syncPortraitTombstonesClearedFromPreferenceText({
      ownerId,
      preferenceText: preference.text
    })
    // 亲写否定主题 → 已有同主题条目标 contested（无条目则不建芯片）
    await syncPortraitContestedFromPreferenceDenials({
      ownerId,
      preferenceText: preference.text
    })
    let chipsWritten = 0
    if (payload.chips && payload.chips.length > 0) {
      const result = await writePreferenceChips({
        ownerId,
        preferenceId: preference.id,
        values: payload.chips,
        sourceType: 'manual'
      })
      chipsWritten = result.written
    }
    flowOk('Preferences', 'CREATE_USER_PREFERENCE', startedAt, {
      id: preference.id,
      chipsWritten
    })
    return { ok: true, preference, chipsWritten }
  } catch (error) {
    if (error instanceof UserPreferenceLimitError) {
      flowOk('Preferences', 'CREATE_USER_PREFERENCE', startedAt, {
        ok: false,
        errorCode: error.errorCode
      })
      return preferenceFail(error.errorCode)
    }
    flowFail('Preferences', 'CREATE_USER_PREFERENCE', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleUpdateUserPreference(payload: {
  id: string
  text: string
  chips?: string[]
}): Promise<UpdateUserPreferenceResponse> {
  const startedAt = flowStart('Preferences', 'UPDATE_USER_PREFERENCE')
  try {
    const ownerId = await getCurrentOwnerId()
    await ensureCanonicalUserPreference(ownerId)
    const preference = await userPreferencesRepository.updateText({
      id: payload.id,
      ownerId,
      text: payload.text
    })
    // 保存成功：全量扫描墓碑缺席主题 → clearedFromText（复活门主路径）
    await syncPortraitTombstonesClearedFromPreferenceText({
      ownerId,
      preferenceText: preference.text
    })
    // 亲写否定主题 → 已有同主题条目标 contested（无条目则不建芯片）
    await syncPortraitContestedFromPreferenceDenials({
      ownerId,
      preferenceText: preference.text
    })
    let chipsWritten = 0
    if (payload.chips && payload.chips.length > 0) {
      const result = await writePreferenceChips({
        ownerId,
        preferenceId: preference.id,
        values: payload.chips,
        sourceType: 'manual'
      })
      chipsWritten = result.written
    }
    flowOk('Preferences', 'UPDATE_USER_PREFERENCE', startedAt, {
      id: preference.id,
      chipsWritten
    })
    return { ok: true, preference, chipsWritten }
  } catch (error) {
    if (error instanceof UserPreferenceLimitError) {
      return preferenceFail(error.errorCode)
    }
    flowFail('Preferences', 'UPDATE_USER_PREFERENCE', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleDeleteUserPreference(payload: {
  id: string
  alsoDeleteChips?: boolean
}): Promise<DeleteUserPreferenceResponse> {
  const startedAt = flowStart('Preferences', 'DELETE_USER_PREFERENCE')
  try {
    const ownerId = await getCurrentOwnerId()
    const result = await deletePreferenceStatement({
      ownerId,
      preferenceId: payload.id,
      alsoDeleteChips: payload.alsoDeleteChips === true
    })
    // 正文清空/删段后：剩余亲写文本再扫墓碑（常为空文 → 全部可置 cleared）
    const remaining = await userPreferencesRepository.listByOwner(ownerId)
    const remainingText = [...remaining]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(p => p.text.trim())
      .filter(Boolean)
      .join('\n\n')
    await syncPortraitTombstonesClearedFromPreferenceText({
      ownerId,
      preferenceText: remainingText
    })
    flowOk('Preferences', 'DELETE_USER_PREFERENCE', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Preferences', 'DELETE_USER_PREFERENCE', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleListPortraitUnderstanding(): Promise<ListPortraitUnderstandingResponse> {
  const startedAt = flowStart('Preferences', 'LIST_PORTRAIT_UNDERSTANDING')
  try {
    const ownerId = await getCurrentOwnerId()
    const rawFacts = await portraitFactsRepository.listByOwner(ownerId)
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    // 与编译 tick 同一套衰减/失效；读路径也生效，不依赖开设置页才更新呈现
    const facts = applyPortraitTemporalEffectsToList(rawFacts, nowMs, {
      nowIso,
      applyExclusiveInvalidation: true
    })
    // 存量双时间填充 + 衰减/失效写回（幂等；失败不影响返回）
    const dirty = facts.filter((next, i) => {
      const prev = rawFacts[i]
      if (!prev || prev.id !== next.id) {
        return true
      }
      return (
        prev.validFrom !== next.validFrom ||
        prev.validTo !== next.validTo ||
        prev.learnedAt !== next.learnedAt ||
        prev.lastDecayAt !== next.lastDecayAt ||
        prev.credibility !== next.credibility ||
        prev.state !== next.state ||
        prev.inPortrait !== next.inPortrait
      )
    })
    if (dirty.length > 0) {
      try {
        await portraitFactsRepository.putMany(dirty)
      } catch (persistError) {
        logger.warn('Preferences', '了解清单时序写回失败（仍返回呈现态）', {
          ownerId,
          dirty: dirty.length,
          error: persistError instanceof Error ? persistError.message : String(persistError)
        })
      }
    }
    const noteCount = await memoryNotesRepository.countByOwner(ownerId)
    flowOk('Preferences', 'LIST_PORTRAIT_UNDERSTANDING', startedAt, {
      facts: facts.length,
      dirty: dirty.length,
      noteCount
    })
    return { ok: true, facts, noteCount }
  } catch (error) {
    flowFail('Preferences', 'LIST_PORTRAIT_UNDERSTANDING', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleDeletePortraitUnderstanding(payload: {
  factId: string
  mode: DeletePortraitUnderstandingMode
  restoreFact?: PortraitFactRecord
}): Promise<DeletePortraitUnderstandingResponse> {
  const startedAt = flowStart('Preferences', 'DELETE_PORTRAIT_UNDERSTANDING')
  try {
    const ownerId = await getCurrentOwnerId()
    const result = await deletePortraitUnderstanding({
      ownerId,
      factId: payload.factId,
      mode: payload.mode,
      ...(payload.restoreFact ? { restoreFact: payload.restoreFact } : {})
    })
    if (!result.ok) {
      flowOk('Preferences', 'DELETE_PORTRAIT_UNDERSTANDING', startedAt, result)
      return {
        ok: false,
        errorCode: result.errorCode
      }
    }
    flowOk('Preferences', 'DELETE_PORTRAIT_UNDERSTANDING', startedAt, { mode: result.mode })
    return {
      ok: true,
      mode: result.mode,
      ...(result.restoreFact ? { restoreFact: result.restoreFact } : {})
    }
  } catch (error) {
    flowFail('Preferences', 'DELETE_PORTRAIT_UNDERSTANDING', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function handleClearAllPortraitUnderstanding(): Promise<ClearAllPortraitUnderstandingResponse> {
  const startedAt = flowStart('Preferences', 'CLEAR_ALL_PORTRAIT_UNDERSTANDING')
  try {
    const ownerId = await getCurrentOwnerId()
    const result = await clearAllPortraitUnderstanding(ownerId)
    flowOk('Preferences', 'CLEAR_ALL_PORTRAIT_UNDERSTANDING', startedAt, result)
    return {
      ok: true,
      clearedFacts: result.clearedFacts,
      tombstonesWritten: result.tombstonesWritten
    }
  } catch (error) {
    flowFail('Preferences', 'CLEAR_ALL_PORTRAIT_UNDERSTANDING', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

/**
 * 仍被墓碑门拦截的主题（按当前亲写文本判定）。
 * 禁止：凡有墓碑一律 suppressed——cleared 后写回主题须能进自动提炼候选。
 */
async function loadActivelySuppressedPreferenceValues(
  ownerId: string,
  preferenceText: string
): Promise<Set<string>> {
  await ensurePortraitSuppressionsMigratedToTombstones(ownerId)
  const tombs = await portraitTombstonesRepository.listByOwner(ownerId)
  return collectActivelySuppressedPortraitThemeValues(tombs, preferenceText)
}

export async function handleParsePreferenceImport(payload: {
  text: string
  confirmAi?: boolean
  localOnly?: boolean
  locale?: 'en' | 'zh_CN'
}): Promise<ParsePreferenceImportResponse> {
  const startedAt = flowStart('Preferences', 'PARSE_PREFERENCE_IMPORT')
  try {
    const ownerId = await getCurrentOwnerId()
    const suppressedValues = await loadActivelySuppressedPreferenceValues(ownerId, payload.text)
    const parsed = parsePreferenceImportPaste(payload.text)
    if (parsed.kind === 'template') {
      const candidates = applyPreferenceImportSuppressions(parsed.candidates, suppressedValues)
      flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
        path: 'template',
        candidates: candidates.length
      })
      return {
        ok: true,
        path: 'template',
        candidates,
        unrecognized: parsed.unrecognized,
        statementTexts: parsed.statementTexts
      }
    }

    // A0：自动提炼本机-only — 非模板不调 AI、不扣配额
    if (payload.localOnly === true) {
      flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
        path: 'local_skip',
        quotaCharged: false
      })
      return {
        ok: true,
        path: 'local_skip',
        candidates: [],
        unrecognized: [],
        statementTexts: [],
        quotaCharged: false
      }
    }

    if (payload.confirmAi !== true) {
      flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
        path: 'ai_confirm_required'
      })
      return { ok: true, path: 'ai_confirm_required', rawText: parsed.rawText }
    }

    const aiResult = await requestPreferenceAiParse({
      text: parsed.rawText,
      locale: payload.locale ?? 'en'
    })
    if (!aiResult.ok) {
      // 失败回退：整段存亲写，芯片留给用户手动加；provider/网络失败通常未计配额
      logger.warn('Preferences', 'AI 解析失败，回退整段亲写', {
        errorCode: aiResult.errorCode
      })
      flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
        path: 'ai_fallback',
        errorCode: aiResult.errorCode,
        quotaCharged: false
      })
      return {
        ok: true,
        path: 'ai_fallback',
        candidates: [],
        unrecognized: [],
        statementTexts: parsed.rawText.trim() ? [parsed.rawText.trim()] : [],
        quotaCharged: false
      }
    }

    const gated = PreferenceAiParseProposalSchema.safeParse(aiResult.proposal)
    if (!gated.success) {
      // Worker 成功响应后才 commit 配额；客户端二次 schema 失败仍可能已计
      flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
        path: 'ai_fallback',
        reason: 'schema_fail',
        quotaCharged: true
      })
      return {
        ok: true,
        path: 'ai_fallback',
        candidates: [],
        unrecognized: [],
        statementTexts: parsed.rawText.trim() ? [parsed.rawText.trim()] : [],
        quotaCharged: true
      }
    }
    const preview = mapPreferenceAiProposalToPreview(gated.data)
    const candidates = applyPreferenceImportSuppressions(preview.candidates, suppressedValues)
    const statementTexts =
      candidates.length > 0
        ? buildPreferenceImportStatementTexts(candidates)
        : preview.statementTexts
    flowOk('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, {
      path: 'ai',
      candidates: candidates.length
    })
    return {
      ok: true,
      path: 'ai',
      candidates,
      unrecognized: preview.unrecognized,
      statementTexts,
      quotaCharged: true
    }
  } catch (error) {
    flowFail('Preferences', 'PARSE_PREFERENCE_IMPORT', startedAt, error)
    return preferenceFail(
      'PREFERENCE_AI_PARSE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

/**
 * 偏好正文改写（hosted optimize；须 confirmAi=true）。
 * 失败诚实归因 provider / schema / quota；失败路径通常未计配额。
 */
export async function handleOptimizePreferenceText(payload: {
  text: string
  confirmAi: true
  locale?: 'en' | 'zh_CN'
}): Promise<OptimizePreferenceTextResponse> {
  const startedAt = flowStart('Preferences', 'OPTIMIZE_PREFERENCE_TEXT')
  try {
    if (payload.confirmAi !== true) {
      flowOk('Preferences', 'OPTIMIZE_PREFERENCE_TEXT', startedAt, {
        path: 'ai_confirm_required'
      })
      return preferenceFail('PREFERENCE_AI_CONFIRM_REQUIRED')
    }
    const trimmed = payload.text.trim()
    if (!trimmed) {
      return preferenceFail('PREFERENCE_FAILED', 'empty_text')
    }
    // 触发前诚实门禁：超可优化上限不调 hosted，避免截断后 schema 失败
    if (trimmed.length > PREFERENCE_OPTIMIZE_TEXT_MAX) {
      flowOk('Preferences', 'OPTIMIZE_PREFERENCE_TEXT', startedAt, {
        ok: false,
        errorCode: 'PREFERENCE_OPTIMIZE_INPUT_TOO_LONG',
        length: trimmed.length,
        max: PREFERENCE_OPTIMIZE_TEXT_MAX
      })
      return preferenceFail(
        'PREFERENCE_OPTIMIZE_INPUT_TOO_LONG',
        `optimize_input_max_${PREFERENCE_OPTIMIZE_TEXT_MAX}`
      )
    }
    const aiResult = await requestPreferenceOptimize({
      text: trimmed,
      locale: payload.locale ?? 'en',
      maxTokens: resolvePreferenceOptimizeMaxTokens(trimmed.length)
    })
    if (!aiResult.ok) {
      const code = aiResult.errorCode
      let errorCode: PreferenceErrorCode = 'PREFERENCE_OPTIMIZE_FAILED'
      if (code === 'provider_failed' || code === 'network_error' || code === 'no_token') {
        errorCode = 'PREFERENCE_OPTIMIZE_PROVIDER'
      } else if (code === 'schema_failed') {
        errorCode = 'PREFERENCE_OPTIMIZE_SCHEMA'
      } else if (code === 'input_too_long') {
        errorCode = 'PREFERENCE_OPTIMIZE_INPUT_TOO_LONG'
      } else if (code === 'quota_exceeded' || code.includes('quota') || code.includes('limit')) {
        errorCode = 'PREFERENCE_OPTIMIZE_QUOTA'
      }
      logger.warn('Preferences', '偏好改写失败', { errorCode: code })
      flowOk('Preferences', 'OPTIMIZE_PREFERENCE_TEXT', startedAt, {
        ok: false,
        errorCode,
        upstream: code
      })
      return preferenceFail(errorCode, code)
    }
    flowOk('Preferences', 'OPTIMIZE_PREFERENCE_TEXT', startedAt, {
      ok: true,
      length: aiResult.optimizedText.length
    })
    return { ok: true, optimizedText: aiResult.optimizedText, quotaCharged: true }
  } catch (error) {
    flowFail('Preferences', 'OPTIMIZE_PREFERENCE_TEXT', startedAt, error)
    return preferenceFail(
      'PREFERENCE_OPTIMIZE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}

/** 过滤可导出的画像行。 */
function filterPortraitFactsForExport<T extends { inPortrait: boolean; state: string }>(
  facts: readonly T[]
): T[] {
  return facts.filter(f => f.inPortrait || f.state !== 'invalid')
}

export async function handleExportPersonalization(payload?: {
  includeBehaviorSummaries?: boolean
}): Promise<ExportPersonalizationResponse> {
  const startedAt = flowStart('Preferences', 'EXPORT_PERSONALIZATION')
  try {
    const ownerId = await getCurrentOwnerId()
    const canonical = await ensureCanonicalUserPreference(ownerId)
    const preferences = canonical ? [canonical] : []
    const facts = await portraitFactsRepository.listByOwner(ownerId)
    const portraitFacts = filterPortraitFactsForExport(facts)
    let behaviorDomainSummaries:
      { domain: string; visitCount: number; lastVisitTime: number }[] | undefined
    if (payload?.includeBehaviorSummaries === true) {
      const rows = await behaviorStatsRepository.listByOwner(ownerId)
      const byDomain = new Map<
        string,
        { domain: string; visitCount: number; lastVisitTime: number }
      >()
      for (const row of rows) {
        const prev = byDomain.get(row.domain)
        if (!prev) {
          byDomain.set(row.domain, {
            domain: row.domain,
            visitCount: row.visitCount,
            lastVisitTime: row.lastVisitTime
          })
        } else {
          byDomain.set(row.domain, {
            domain: row.domain,
            visitCount: Math.max(prev.visitCount, row.visitCount),
            lastVisitTime: Math.max(prev.lastVisitTime, row.lastVisitTime)
          })
        }
      }
      behaviorDomainSummaries = [...byDomain.values()].sort((a, b) =>
        a.domain.localeCompare(b.domain)
      )
    }

    const portraitTombstones = await portraitTombstonesRepository.listByOwner(ownerId)
    const envelope = buildLocalMemoryBackupEnvelope({
      ownerId,
      items: [],
      memoryNotes: [],
      memoryNotesMeta: null,
      preferences,
      portraitFacts,
      portraitTombstones,
      ...(behaviorDomainSummaries ? { behaviorDomainSummaries } : {})
    })

    const mdLines: string[] = ['# Yiveno personalization export', '']
    mdLines.push('## My preferences', '')
    if (!canonical) {
      mdLines.push('_None_', '')
    } else {
      const sourceBits = [
        canonical.sourceLabel || canonical.source,
        canonical.updatedAt.slice(0, 10)
      ]
      mdLines.push(`_Source: ${sourceBits.join(' · ')}_`, '', canonical.text, '')
    }
    mdLines.push('## Confirmed understanding', '')
    if (portraitFacts.length === 0) {
      mdLines.push('_None_', '')
    } else {
      for (const fact of portraitFacts) {
        const sourceLine = fact.sources
          .map(s => `${s.type}@${s.observedAt.slice(0, 10)}`)
          .join(', ')
        mdLines.push(`- **${fact.value}** (${fact.state}) — ${sourceLine}`)
      }
      mdLines.push('')
    }
    if (behaviorDomainSummaries && behaviorDomainSummaries.length > 0) {
      mdLines.push('## Browsing habit domains', '')
      for (const row of behaviorDomainSummaries) {
        mdLines.push(
          `- **${row.domain}** — visits ${row.visitCount} · last ${new Date(row.lastVisitTime).toISOString().slice(0, 10)}`
        )
      }
      mdLines.push('')
    }

    flowOk('Preferences', 'EXPORT_PERSONALIZATION', startedAt, {
      preferences: preferences.length,
      portraitFacts: portraitFacts.length,
      behaviorDomains: behaviorDomainSummaries?.length ?? 0
    })
    return {
      ok: true,
      ownerId,
      markdown: mdLines.join('\n'),
      envelope
    }
  } catch (error) {
    flowFail('Preferences', 'EXPORT_PERSONALIZATION', startedAt, error)
    return preferenceFail(
      'PREFERENCE_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}
