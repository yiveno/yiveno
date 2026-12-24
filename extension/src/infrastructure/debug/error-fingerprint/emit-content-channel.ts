/**
 * content-channel 断开 → error-fingerprint 模板样本（P2；60s 宽限内 context_invalidated 不报）。
 */

import { emitErrorFingerprintSample } from '@/infrastructure/debug/error-fingerprint/emit-sample'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import { PROBE_EXTENSION_BOOT_AT_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'
import type { ProbeRawSample } from '@/infrastructure/debug/metric-probe/types'
import type { ContentChannelCause } from '@/infrastructure/dev-hooks/content-channel-probe-hook'

const RELOAD_GRACE_MS = 60_000

async function isWithinReloadGrace(): Promise<boolean> {
  try {
    const bag = await chrome.storage.local.get(PROBE_EXTENSION_BOOT_AT_KEY)
    const bootAt = bag[PROBE_EXTENSION_BOOT_AT_KEY]
    if (typeof bootAt !== 'number' || !Number.isFinite(bootAt)) {
      return false
    }
    return Date.now() - bootAt < RELOAD_GRACE_MS
  } catch {
    return false
  }
}

/**
 * 发出 content-channel 指纹样本；context_invalidated 在扩展 reload 后 60s 内跳过。
 */
export async function emitContentChannelDisconnectSample(
  cause: ContentChannelCause
): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  if (isMetricProbeInternalScope()) {
    return
  }

  if (cause === 'context_invalidated' && (await isWithinReloadGrace())) {
    return
  }

  const templateId =
    cause === 'receiving_end' ? 'content.receiving_end' : 'content.context_invalidated'

  const sample: ProbeRawSample = {
    probeId: 'warn-fingerprint',
    value: 1,
    level: 'warn',
    scope: 'content-channel',
    templateId,
    errorCode: cause,
    errorName: cause === 'receiving_end' ? 'ReceivingEndError' : 'ContextInvalidatedError',
    severity: 'P2',
    recordedAt: Date.now()
  }
  emitErrorFingerprintSample(sample)
}
