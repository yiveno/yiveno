/**
 * 注册 dreaming 定时闹钟监听。
 * Phase 3：读游标 → 编译分片 → 孤儿扫；失败只记日志。
 * Phase 4.1：编译后回填既有命题向量（fail-open，不阻断孤儿扫）。
 * C2：挂画像夜间编译（fail-open，不另起调度）。
 */

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  compileMemoryNotesTick,
  maybeCatchUpCompileOnStartup
} from '@/application/dreaming/compile-memory-notes'
import { backfillPropositionEmbeddingsTick } from '@/application/dreaming/schedule-proposition-embeddings'
import { sweepOrphanMemoryMedia } from '@/application/dreaming/sweep-orphan-memory-media'
import { sweepOrphanMemoryNotes } from '@/application/dreaming/sweep-orphan-memory-notes'
import { compilePortraitFactsTick } from '@/application/portrait/compile-portrait-facts'
import { DREAMING_ALARM_NAME, ensureDreamingAlarm } from '@/infrastructure/sync/dreaming-alarm'
import { logger } from '@/infrastructure/logging/logger'

let registered = false

async function ensureBootstrapReady(): Promise<void> {
  await ensureBackgroundBootstrapped()
}

async function handleDreamingAlarmTick(): Promise<void> {
  const compile = await compileMemoryNotesTick()
  logger.info('Dreaming', '定时 tick · 编译', compile)
  // 回填挂每日 alarm（非编译 tick 末尾）：与编译 pacing 解耦，失败不阻断孤儿扫。
  try {
    const backfill = await backfillPropositionEmbeddingsTick()
    logger.info('Dreaming', '定时 tick · 命题向量回填', backfill)
  } catch (error) {
    logger.warn('Dreaming', '定时 tick · 命题向量回填失败（fail-open）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  // 画像编译：同闹钟节奏；失败不挡孤儿扫。
  try {
    const portrait = await compilePortraitFactsTick()
    logger.info('Dreaming', '定时 tick · 画像编译', portrait)
  } catch (error) {
    logger.warn('Dreaming', '定时 tick · 画像编译失败（fail-open）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  const orphans = await sweepOrphanMemoryNotes()
  logger.info('Dreaming', '定时 tick · 孤儿扫', orphans)
  // 媒体孤儿扫：软删/缺失 refs、零引用 blobs、孤儿 owner 桶；fail-open 不阻断
  try {
    const mediaOrphans = await sweepOrphanMemoryMedia()
    logger.info('Dreaming', '定时 tick · 媒体孤儿扫', mediaOrphans)
  } catch (error) {
    logger.warn('Dreaming', '定时 tick · 媒体孤儿扫失败（fail-open）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/** 注册 alarms.onAlarm；启动时挂上每日周期闹钟。 */
export function registerDreamingAlarmListener(): void {
  if (registered) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.alarms) {
    logger.warn('Dreaming', '无法注册 dreaming 闹钟：chrome.alarms 不可用')
    return
  }

  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== DREAMING_ALARM_NAME) {
      return
    }
    void ensureBootstrapReady()
      .then(() => handleDreamingAlarmTick())
      .catch(error => {
        logger.error('Dreaming', '定时 dreaming tick 异常', error)
      })
  })

  registered = true
  logger.info('Dreaming', 'dreaming 定时闹钟监听已注册')

  void ensureDreamingAlarm(true)
    .then(() => ensureBootstrapReady())
    .then(() => maybeCatchUpCompileOnStartup())
    .catch(error => {
      logger.warn('Dreaming', '启动时挂载 dreaming 闹钟或补跑失败', error)
    })
}

/** 当前是否已挂上闹钟监听（测试 / 诊断用）。 */
export function isDreamingAlarmListenerRegistered(): boolean {
  return registered
}

/** 测试用：重置监听器注册状态。 */
export function resetDreamingAlarmListenerForTests(): void {
  registered = false
}
