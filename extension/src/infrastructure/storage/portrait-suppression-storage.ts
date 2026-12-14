/**
 * 画像推断抑制规则（chrome.storage.local；按 owner 分桶过滤）。
 */

import {
  PortraitSuppressionRuleSchema,
  buildPortraitSuppressionKey,
  type PortraitSuppressionRule
} from '@/core/portrait/portrait-suppression'
import { logger } from '@/infrastructure/logging/logger'

const STORAGE_KEY = 'yiveno.portraitInferenceSuppressions' as const

async function readAll(): Promise<PortraitSuppressionRule[]> {
  const bag = await chrome.storage.local.get(STORAGE_KEY)
  const raw = bag[STORAGE_KEY]
  if (!Array.isArray(raw)) {
    return []
  }
  const out: PortraitSuppressionRule[] = []
  for (const row of raw) {
    const parsed = PortraitSuppressionRuleSchema.safeParse(row)
    if (parsed.success) {
      out.push(parsed.data)
    }
  }
  return out
}

async function writeAll(rules: readonly PortraitSuppressionRule[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: [...rules] })
}

/** 读某 owner 的抑制规则。 */
export async function listPortraitSuppressions(
  ownerId: string
): Promise<PortraitSuppressionRule[]> {
  const all = await readAll()
  return all.filter(rule => rule.ownerId === ownerId)
}

/** 追加抑制（同键幂等）。 */
export async function addPortraitSuppression(
  rule: PortraitSuppressionRule
): Promise<PortraitSuppressionRule> {
  const parsed = PortraitSuppressionRuleSchema.parse(rule)
  const all = await readAll()
  const key = buildPortraitSuppressionKey(parsed.ownerId, parsed.value, parsed.sourceType)
  const next = all.filter(
    row => buildPortraitSuppressionKey(row.ownerId, row.value, row.sourceType) !== key
  )
  next.push(parsed)
  await writeAll(next)
  logger.info('Portrait', '已记录推断抑制', {
    ownerId: parsed.ownerId,
    sourceType: parsed.sourceType,
    valuePreview: parsed.value.slice(0, 40)
  })
  return parsed
}

/** 清某 owner 全部抑制（清全部了解 / purge）。 */
export async function clearPortraitSuppressionsForOwner(ownerId: string): Promise<number> {
  const all = await readAll()
  const kept = all.filter(rule => rule.ownerId !== ownerId)
  const deleted = all.length - kept.length
  if (deleted > 0) {
    await writeAll(kept)
  }
  return deleted
}

/** 枚举抑制表出现过的 ownerId（孤儿盘点）。 */
export async function listPortraitSuppressionOwnerIds(): Promise<string[]> {
  const all = await readAll()
  const owners = new Set<string>()
  for (const rule of all) {
    if (rule.ownerId.length > 0) {
      owners.add(rule.ownerId)
    }
  }
  return [...owners]
}
