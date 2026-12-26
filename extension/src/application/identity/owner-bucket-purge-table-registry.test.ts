/**
 * 登记表 ↔ purgeOwnerLocalData 步骤集合一致性（源码扫描）。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  OWNER_BUCKET_CORE_ASSET_TABLE_IDS,
  OWNER_BUCKET_PURGE_TABLE_REGISTRY,
  listOwnerBucketPurgeStepIds,
  listOwnerBucketPurgeTableIds
} from '@/application/identity/owner-bucket-purge-table-registry'

const root = resolve(import.meta.dirname, '../../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(root, 'src', rel), 'utf8')
}

/** 扫 purgeOwnerLocalData 中常驻（非 clearGlobalPrivacyCaches 块）的 runPurgeStep id。 */
function scanOwnerBucketPurgeStepIds(purgeSrc: string): string[] {
  const stepIds: string[] = []
  const re = /runPurgeStep\(\s*'([^']+)'/g
  let match: RegExpExecArray | null
  while ((match = re.exec(purgeSrc)) != null) {
    stepIds.push(match[1]!)
  }
  // 全局隐私缓存步骤与 cancel_behavior_import 不进 18 表登记
  const exclude = new Set([
    'cancel_behavior_import',
    'recall_outcome_pairs',
    'recall_telemetry',
    'portrait_cluster_cache',
    'portrait_narrative_cache',
    'behavior_import_state',
    'list_memory_items'
  ])
  return stepIds.filter(id => !exclude.has(id))
}

describe('owner-bucket-purge-table-registry', () => {
  it('登记表 18 项且 tableId / purgeStepId 无重复', () => {
    expect(OWNER_BUCKET_PURGE_TABLE_REGISTRY).toHaveLength(18)
    expect(new Set(listOwnerBucketPurgeTableIds()).size).toBe(18)
    expect(new Set(listOwnerBucketPurgeStepIds()).size).toBe(18)
  })

  it('核心资产闭集与提示词对齐', () => {
    expect([...OWNER_BUCKET_CORE_ASSET_TABLE_IDS].sort()).toEqual(
      [
        'bookmark_note_annotations',
        'memory_items',
        'memory_media',
        'memory_notes',
        'note_entries',
        'portrait_facts',
        'user_preferences'
      ].sort()
    )
  })

  it('登记 purgeStepId 集合与 purgeOwnerLocalData 源码步骤一致', () => {
    const purgeSrc = readSrc('application/identity/purge-owner-local-data.ts')
    const scanned = scanOwnerBucketPurgeStepIds(purgeSrc).sort()
    const registered = listOwnerBucketPurgeStepIds().sort()
    expect(scanned).toEqual(registered)
  })
})
