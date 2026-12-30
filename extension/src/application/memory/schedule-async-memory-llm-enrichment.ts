/**
 * Capture 成功后异步稀疏 LLM enrichment：提议 → merge → 写回 clues。
 * 组装：domainProfile(host) ∪ pageOverlay(LLM/规则) ∪ 既有 clues。
 * 不阻塞 Capture；串行队列；失败降级（保留规则层 + 可选域名基座）。
 */

import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import {
  enrichInputFromMemoryItem,
  enrichMemoryClues,
  mergeEnrichmentIntoMemoryItem
} from '@/core/memory/enrich-memory-clues'
import { getEnrichmentReuseKey } from '@/core/memory/derive-memory-duplicate-key'
import {
  extractDomainEnrichmentProfile,
  getDomainEnrichmentReuseKey,
  hasDomainEnrichmentProfileSignal,
  mergeDomainProfileIntoExisting,
  type DomainEnrichmentProfile
} from '@/core/memory/domain-enrichment-profile'
import {
  canApplyEnrichmentProposalTitle,
  isManualExcerptTitlePending,
  shouldWantEnrichmentTitle
} from '@/core/memory/manual-excerpt-title'
import {
  applyMergedEnrichmentToClues,
  mergeMemoryClueEnrichment,
  type ExistingMemoryClueFields
} from '@/core/memory/merge-memory-clue-enrichment'
import { extractReusableEnrichmentFields } from '@/core/memory/reusable-enrichment-fields'
import { shouldRequestLlmMemoryEnrichment } from '@/core/memory/should-request-llm-memory-enrichment'
import type { MemoryItem } from '@/core/memory/memory-item'
import { buildMergedMemoryEnrichment } from '@/application/memory/build-merged-memory-enrichment'
import {
  findMemoryDomainEnrichmentProfile,
  findMemoryEnrichmentDonor
} from '@/application/memory/find-memory-enrichment-donor'
import {
  clearMemoryDuplicateReuseCaches,
  getCachedDomainEnrichmentProfile,
  getCachedEnrichmentReuse,
  setCachedDomainEnrichmentProfile,
  setCachedEnrichmentReuse
} from '@/application/memory/memory-duplicate-reuse-cache'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import { shouldDiscardStaleEpochWrite } from '@/infrastructure/auth/session-epoch-guard'
import {
  clearColdStartEnrichmentBatchRemainder,
  pauseColdStartEnrichmentBatchForQuota,
  settleColdStartEnrichmentBatchItem
} from '@/application/onboarding/cold-start-enrichment-batch-store'
import {
  memoryItemRepository,
  type MemoryItemRepository
} from '@/infrastructure/indexeddb/memory-item-repository'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { logger } from '@/infrastructure/logging/logger'

/** 任务间距，降低 SW / Worker 尖峰。 */
const ENRICHMENT_JOB_GAP_MS = 400

let queue: Promise<void> = Promise.resolve()
/** 递增后丢弃已入队任务（bulk/reconcile / 配额熔断）。 */
let queueGeneration = 0
/** 日配额耗尽后暂停入队，直至 UTC 跨日或显式恢复。 */
let quotaPaused = false
let quotaPausedUtcDay: string | null = null

function utcDayKey(date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

function sameStringListIgnoreCase(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  const normalize = (list: string[]): string[] =>
    list.map(entry => entry.trim().toLowerCase()).sort()
  const a = normalize(left)
  const b = normalize(right)
  return a.every((value, index) => value === b[index])
}

function baseExistingFromItem(item: MemoryItem): ExistingMemoryClueFields {
  return {
    tags: item.clues.tags,
    keywords: item.clues.keywords,
    entities: item.clues.entities,
    ...(item.clues.summary !== undefined ? { summary: item.clues.summary } : {})
  }
}

/** 解析域名基座：会话 cache → IDB 同 host donor。写缓存前校验 epoch。 */
async function resolveDomainEnrichmentProfile(
  item: MemoryItem,
  repository: MemoryItemRepository,
  epochAtStart: number
): Promise<{ profile: DomainEnrichmentProfile | null; domainKey: string | null }> {
  const domainKey = getDomainEnrichmentReuseKey(item)
  if (!domainKey) {
    return { profile: null, domainKey: null }
  }
  const cached = getCachedDomainEnrichmentProfile(domainKey)
  if (cached && hasDomainEnrichmentProfileSignal(cached)) {
    return { profile: cached, domainKey }
  }
  const fromDonor = await findMemoryDomainEnrichmentProfile(item, repository)
  if (fromDonor) {
    if (!shouldDiscardStaleEpochWrite('enrichment_domain_profile_cache', epochAtStart)) {
      setCachedDomainEnrichmentProfile(domainKey, fromDonor)
    }
    return { profile: fromDonor, domainKey }
  }
  return { profile: null, domainKey }
}

function rememberDomainProfileFromItem(
  item: MemoryItem,
  domainKey: string | null,
  epochAtStart: number
): void {
  if (!domainKey) {
    return
  }
  if (shouldDiscardStaleEpochWrite('enrichment_domain_profile_cache', epochAtStart)) {
    return
  }
  const profile = extractDomainEnrichmentProfile(item)
  if (profile) {
    setCachedDomainEnrichmentProfile(domainKey, profile)
  }
}

async function applyReusedEnrichmentFields(
  item: MemoryItem,
  repository: MemoryItemRepository,
  reusedFields: { tags: string[]; keywords: string[]; entities: string[] },
  reuseKey: string,
  reuseSource: 'cache' | 'donor',
  epochAtStart: number
): Promise<'written' | 'unchanged'> {
  const source = enrichInputFromMemoryItem(item)
  const rule = enrichMemoryClues(source)
  const merged = mergeMemoryClueEnrichment({
    existing: baseExistingFromItem(item),
    rule,
    proposal: {
      tags: reusedFields.tags,
      keywords: reusedFields.keywords,
      entities: reusedFields.entities
    }
  })

  const nextClues = applyMergedEnrichmentToClues(item.clues, merged)
  // R1b：落库前再跑规则 scrub（清无媒体实证的 song 等脏类型 tag）
  const scrubbed = mergeEnrichmentIntoMemoryItem({
    ...item,
    clues: nextClues
  }).item
  const changed =
    !sameStringListIgnoreCase(scrubbed.clues.tags ?? [], item.clues.tags) ||
    !sameStringListIgnoreCase(scrubbed.clues.keywords ?? [], item.clues.keywords) ||
    !sameStringListIgnoreCase(scrubbed.clues.entities ?? [], item.clues.entities)

  if (!changed) {
    logger.info('MemoryEnrichment', '复用 enrichment 无新增字段', {
      itemId: item.id,
      reuseKey,
      reuseSource
    })
    return 'unchanged'
  }

  const nextItem: MemoryItem = scrubbed
  await repository.putEnrichmentClues(nextItem)
  // 使用任务启动时 epoch，禁止写后就地捕获导致守卫恒真
  if (!shouldDiscardStaleEpochWrite('enrichment_reuse_cache', epochAtStart)) {
    setCachedEnrichmentReuse(reuseKey, {
      tags: nextItem.clues.tags,
      keywords: nextItem.clues.keywords,
      entities: nextItem.clues.entities
    })
  }
  rememberDomainProfileFromItem(nextItem, getDomainEnrichmentReuseKey(nextItem), epochAtStart)
  logger.info('MemoryEnrichment', '复用 enrichment 已写回（跳过 LLM）', {
    itemId: item.id,
    reuseKey,
    reuseSource,
    tagCount: nextItem.clues.tags.length,
    keywordCount: nextItem.clues.keywords.length,
    entityCount: nextItem.clues.entities.length
  })
  return 'written'
}

/** 配额熔断是否仍有效（跨 UTC 日后自动解除）。 */
function isEnrichmentQuotaPauseActive(): boolean {
  if (!quotaPaused) {
    return false
  }
  const today = utcDayKey()
  if (quotaPausedUtcDay && quotaPausedUtcDay !== today) {
    quotaPaused = false
    quotaPausedUtcDay = null
    logger.info('MemoryEnrichment', '异步 LLM 配额熔断已因跨日解除')
    return false
  }
  return true
}

function tripEnrichmentQuotaCircuit(epochAtStart: number): void {
  if (shouldDiscardStaleEpochWrite('enrichment_quota_circuit', epochAtStart)) {
    return
  }
  quotaPaused = true
  quotaPausedUtcDay = utcDayKey()
  clearAsyncMemoryLlmEnrichmentQueue('quota_exceeded')
  logger.warn('MemoryEnrichment', '异步 LLM 因日配额耗尽熔断并清空队列', {
    utcDay: quotaPausedUtcDay
  })
}

/**
 * 清空待执行的 enrichment 队列。
 * Chrome sync/reconcile / 配额熔断时调用。
 */
export function clearAsyncMemoryLlmEnrichmentQueue(reason = 'manual'): void {
  queueGeneration += 1
  queue = Promise.resolve()
  clearMemoryDuplicateReuseCaches()
  if (reason === 'quota_exceeded') {
    void pauseColdStartEnrichmentBatchForQuota()
  } else {
    void clearColdStartEnrichmentBatchRemainder()
  }
  logger.info('MemoryEnrichment', '异步 LLM 队列已清空', {
    reason,
    generation: queueGeneration
  })
}

/**
 * 账号会话清理：清空队列并解除配额熔断，避免旧账号熔断污染新账号。
 * 额外 await 冷启动批次收口，纳入注册表清理等待（队列内 void 清不够）。
 */
export async function clearAsyncMemoryLlmEnrichmentAccountState(reason: string): Promise<void> {
  quotaPaused = false
  quotaPausedUtcDay = null
  clearAsyncMemoryLlmEnrichmentQueue(reason)
  await clearColdStartEnrichmentBatchRemainder()
}

/** 手动恢复入队（设置里重新打开 AI、或清 KV 后）；跨日 / 新 Capture 入队也会自动恢复。 */
export function resumeAsyncMemoryLlmEnrichmentAfterQuota(): void {
  if (!quotaPaused) {
    return
  }
  quotaPaused = false
  quotaPausedUtcDay = null
  logger.info('MemoryEnrichment', '异步 LLM 配额熔断已手动解除')
}

/**
 * 对单条 MemoryItem 跑 LLM enrichment 并写回（供测试 / 队列调用）。
 * @returns written 是否真正 put；skipped 原因见日志。
 */
export async function runAsyncMemoryLlmEnrichment(
  itemId: string,
  repository: MemoryItemRepository = memoryItemRepository
): Promise<'written' | 'skipped' | 'unchanged' | 'failed'> {
  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    logger.info('MemoryEnrichment', '异步 LLM 跳过：用户已关闭 AI 功能', { itemId })
    return 'skipped'
  }

  if (isEnrichmentQuotaPauseActive()) {
    logger.info(
      'MemoryEnrichment',
      '异步 LLM 跳过：日配额已熔断（等待新 Capture / 跨日 / 开 AI）',
      {
        itemId
      }
    )
    return 'skipped'
  }

  const item = await repository.getById(itemId)
  if (!item) {
    logger.info('MemoryEnrichment', '异步 LLM 跳过：条目不存在', { itemId })
    return 'skipped'
  }

  if (!shouldRequestLlmMemoryEnrichment(item)) {
    logger.info('MemoryEnrichment', '异步 LLM 跳过：门禁未通过', {
      itemId,
      hasSummary: Boolean(item.clues.summary?.trim())
    })
    return 'skipped'
  }

  logger.info('MemoryEnrichment', '异步 LLM enrichment 开始', {
    itemId,
    type: item.type
  })

  const epochAtStart = getSessionEpoch()
  const reuseKey = getEnrichmentReuseKey(item)
  if (reuseKey) {
    const cached = getCachedEnrichmentReuse(reuseKey)
    if (cached) {
      return applyReusedEnrichmentFields(item, repository, cached, reuseKey, 'cache', epochAtStart)
    }

    const donor = await findMemoryEnrichmentDonor(item, repository)
    const donorFields = donor ? extractReusableEnrichmentFields(donor) : null
    if (donorFields) {
      return applyReusedEnrichmentFields(
        item,
        repository,
        donorFields,
        reuseKey,
        'donor',
        epochAtStart
      )
    }
  }

  const { profile: domainProfile, domainKey } = await resolveDomainEnrichmentProfile(
    item,
    repository,
    epochAtStart
  )
  const existing = mergeDomainProfileIntoExisting(baseExistingFromItem(item), domainProfile)
  if (domainProfile) {
    logger.info('MemoryEnrichment', '已注入域名基座（继续页面 overlay）', {
      itemId,
      domainKey,
      domainTagCount: domainProfile.tags.length,
      domainEntityCount: domainProfile.entities.length
    })
  }

  try {
    const source = enrichInputFromMemoryItem(item)
    const wantTitle = shouldWantEnrichmentTitle(item, {
      selectionAutoTitleEnabled: settings.selectionAutoTitleEnabled
    })
    const result = await buildMergedMemoryEnrichment({
      source,
      existing,
      requestLlmProposal: true,
      ...(wantTitle ? { wantTitle: true } : {})
    })

    if (result.path === 'quota_exceeded') {
      tripEnrichmentQuotaCircuit(epochAtStart)
      return 'failed'
    }

    // LLM 成功，或失败但已有域名基座：仍写回组装结果（域名 ∪ 规则 [∪ 提议]）
    const shouldWrite =
      result.path === 'rule_plus_llm' ||
      (result.path === 'llm_failed_degraded' && Boolean(domainProfile))

    if (!shouldWrite) {
      logger.info('MemoryEnrichment', '异步 LLM 未产生可用提议，不写回', {
        itemId,
        path: result.path
      })
      return 'skipped'
    }

    // 写回前 re-get：防覆盖期间写入的 embedding / 附注投影 / 用户改标题
    const latest = (await repository.getById(itemId)) ?? item
    const nextClues = applyMergedEnrichmentToClues(latest.clues, result.merged)

    // 标题写回：仅手动摘录 + 最新非 user + 提议非空且 ≠ 现有派生原文 → 写 llm；相等则保持 derived
    let titleWritten = false
    const proposalTitle = result.merged.title?.trim()
    if (proposalTitle && canApplyEnrichmentProposalTitle(latest)) {
      const existingTitle = latest.clues.title?.trim() ?? ''
      if (proposalTitle !== existingTitle) {
        nextClues.title = proposalTitle
        nextClues.titleSource = 'llm'
        titleWritten = true
      }
      // 等于派生原文：保持 derived，不写 titleSource=llm
    } else if (proposalTitle && latest.clues.titleSource === 'user') {
      logger.info('MemoryEnrichment', '丢弃提议标题：用户已锁定', { itemId })
    }

    // R1b：落库前 scrub 无媒体实证的 song 等脏类型 tag
    const scrubbed = mergeEnrichmentIntoMemoryItem({
      ...latest,
      clues: nextClues
    }).item

    const changed =
      !sameStringListIgnoreCase(scrubbed.clues.tags ?? [], latest.clues.tags) ||
      !sameStringListIgnoreCase(scrubbed.clues.keywords ?? [], latest.clues.keywords) ||
      !sameStringListIgnoreCase(scrubbed.clues.entities ?? [], latest.clues.entities) ||
      (result.merged.summary !== undefined && scrubbed.clues.summary !== latest.clues.summary) ||
      titleWritten

    if (!changed) {
      logger.info('MemoryEnrichment', '异步 LLM 合并无新增字段', { itemId })
      return 'unchanged'
    }

    const nextItem: MemoryItem = scrubbed
    // 不改 updatedAt：enrichment ≠ 用户内容变更（mergeEnrichmentIntoMemoryItem 已保持）
    await repository.putEnrichmentClues(nextItem)

    if (
      reuseKey &&
      result.path === 'rule_plus_llm' &&
      !shouldDiscardStaleEpochWrite('enrichment_reuse_cache', epochAtStart)
    ) {
      // reuse/donor 路径禁止带标题（标题是条目特异命题）——缓存亦不存 title
      setCachedEnrichmentReuse(reuseKey, {
        tags: nextItem.clues.tags ?? [],
        keywords: nextItem.clues.keywords ?? [],
        entities: nextItem.clues.entities ?? []
      })
    }
    rememberDomainProfileFromItem(nextItem, domainKey, epochAtStart)

    // enrichment 任一字段写回均 force（summary/keywords 进拼接；tags/entities 同批失效口径）
    if (changed) {
      scheduleAsyncMemoryEmbedding(itemId, { force: true })
    }

    logger.info('MemoryEnrichment', '异步 LLM enrichment 已写回', {
      itemId,
      path: result.path,
      usedDomainProfile: Boolean(domainProfile),
      tagCount: nextItem.clues.tags?.length ?? 0,
      keywordCount: nextItem.clues.keywords?.length ?? 0,
      entityCount: nextItem.clues.entities?.length ?? 0,
      hasSummary: Boolean(nextItem.clues.summary),
      titleWritten,
      wantTitle
    })
    return 'written'
  } catch (error) {
    logger.warn('MemoryEnrichment', '异步 LLM enrichment 失败（保留规则层）', {
      itemId,
      error: error instanceof Error ? error.message : String(error)
    })
    return 'failed'
  }
}

/**
 * Fire-and-forget：Capture 返回后入队，不阻塞调用方。
 * 若此前因日配额熔断：允许新 Capture 解除熔断并再试一次；
 * 若仍超限，会再次 trip 并清空队列（不会永久卡死）。
 */
export function scheduleAsyncMemoryLlmEnrichment(
  itemId: string,
  options: { coldStartBatchId?: string } = {}
): void {
  const id = itemId.trim()
  if (!id) {
    return
  }

  // 跨日或「新用户触发的入队」均可恢复，避免熔断后永远不再请求
  if (isEnrichmentQuotaPauseActive()) {
    resumeAsyncMemoryLlmEnrichmentAfterQuota()
    logger.info('MemoryEnrichment', '新任务入队：已解除配额熔断并重试', { itemId: id })
  }

  const batchId = options.coldStartBatchId?.trim() || undefined
  const scheduledGeneration = queueGeneration
  queue = queue
    .then(async () => {
      if (scheduledGeneration !== queueGeneration) {
        // 清队列已处理批次（pause/clear）；丢弃任务不再 settle，避免双计
        return
      }
      try {
        await runAsyncMemoryLlmEnrichment(id)
      } finally {
        if (batchId) {
          try {
            await settleColdStartEnrichmentBatchItem(batchId)
          } catch (error) {
            logger.warn('MemoryEnrichment', '冷启动 enrichment 批次 settle 失败', {
              batchId,
              itemId: id,
              error: error instanceof Error ? error.message : String(error)
            })
          }
        }
      }
      await sleep(ENRICHMENT_JOB_GAP_MS)
    })
    .catch(error => {
      logger.warn('MemoryEnrichment', '异步队列任务异常', {
        itemId: id,
        error: error instanceof Error ? error.message : String(error)
      })
    })
}

/** 维护扫描：单次最多入队的「手动摘录标题待生成」条数。 */
export const PENDING_MANUAL_TITLE_ENRICHMENT_SCAN_LIMIT = 20

/**
 * 扫描手动摘录标题待生成条目并入队 enrichment（上限 20；须 AI 开启）。
 * 挂在无感 embedding 维护同挂点，不另开独立队列。
 */
export async function enqueuePendingManualExcerptTitleEnrichments(
  repository: MemoryItemRepository = memoryItemRepository,
  limit = PENDING_MANUAL_TITLE_ENRICHMENT_SCAN_LIMIT
): Promise<{ enqueued: number; scanned: number }> {
  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    return { enqueued: 0, scanned: 0 }
  }

  const candidates = await repository.listByOwner({
    type: 'text_excerpt',
    limit: Math.max(limit * 5, 100)
  })
  const pending = candidates.filter(
    item => isManualExcerptTitlePending(item) && shouldRequestLlmMemoryEnrichment(item)
  )
  const toEnqueue = pending.slice(0, limit)
  for (const item of toEnqueue) {
    scheduleAsyncMemoryLlmEnrichment(item.id)
  }
  logger.info('MemoryEnrichment', '标题待生成维护入队', {
    scanned: candidates.length,
    pending: pending.length,
    enqueued: toEnqueue.length,
    limit
  })
  return { enqueued: toEnqueue.length, scanned: candidates.length }
}

/** 测试用：重置串行队列与熔断。 */
export function resetAsyncMemoryLlmEnrichmentQueueForTests(): void {
  queueGeneration += 1
  queue = Promise.resolve()
  quotaPaused = false
  quotaPausedUtcDay = null
  clearMemoryDuplicateReuseCaches()
}
