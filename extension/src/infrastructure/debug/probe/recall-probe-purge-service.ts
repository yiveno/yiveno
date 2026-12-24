/**
 * DEV：清除半仿真 / 无关干扰；保留手写精选；移除种库主题文件夹（含历史沙盒夹）。
 * 仅 import.meta.env.DEV。实现委托 cleanupProbeVault。
 */

import {
  cleanupProbeVault,
  type ProbeCleanupExecuteResult
} from '@/infrastructure/debug/probe/recall-probe-cleanup-service'

export type PurgeProbeNoiseResult = ProbeCleanupExecuteResult

/**
 * 清除半仿真 / 无关干扰 Memory；保留手写精选；移除种库 Chrome 主题文件夹。
 */
export async function purgeProbeNoiseFromVault(): Promise<PurgeProbeNoiseResult> {
  const result = await cleanupProbeVault({
    noiseOrDiversity: true,
    curatedProbe: false,
    allMemory: false,
    types: 'all',
    removeProbeFolder: true,
    wipeChromeBookmarkChildren: false
  })
  // 本路径从不传 dryRun；收窄为执行结果供 DEV_PURGE_PROBE_NOISE 响应。
  if (result.dryRun) {
    throw new Error('purgeProbeNoiseFromVault 不应返回 dryRun 预览')
  }
  return result
}
