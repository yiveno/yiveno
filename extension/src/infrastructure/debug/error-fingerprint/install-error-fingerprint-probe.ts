/**
 * DEV-only：登记 logger / 存储失败 hook + 全局捕获。
 * 生产：`import.meta.env.DEV` 为 false → 引用方 DCE；SW 侧禁止对本模块动态 import。
 */

import { buildErrorFingerprintSample } from '@/infrastructure/debug/error-fingerprint/build-sample'
import { emitContentChannelDisconnectSample } from '@/infrastructure/debug/error-fingerprint/emit-content-channel'
import { emitErrorFingerprintSample } from '@/infrastructure/debug/error-fingerprint/emit-sample'
import {
  installErrorFingerprintGlobalHandlers,
  resetErrorFingerprintGlobalHandlersForTests
} from '@/infrastructure/debug/error-fingerprint/install-global-handlers'
import { resolveErrorFingerprintHostScopeFromLocation } from '@/infrastructure/debug/error-fingerprint/resolve-error-fingerprint-host-scope'
import { setContentChannelProbeHook } from '@/infrastructure/dev-hooks/content-channel-probe-hook'
import { setIdbWriteFailureHook } from '@/infrastructure/indexeddb/idb-write-failure-hook'
import { setWarnErrorProbeHook } from '@/infrastructure/logging/warn-error-probe-hook'
import {
  invokeStorageWriteFailureHook,
  setStorageWriteFailureHook
} from '@/infrastructure/storage/storage-write-failure-hook'
import { isMetricProbeInternalScope } from '@/infrastructure/debug/metric-probe/reentrancy'

let installed = false
let storageSetWrapped = false

export type InstallErrorFingerprintOptions = {
  /**
   * 全局捕获用的日志 scope 字面。
   * 扩展页可省略 → 按 pathname 映射 Settings/Vault/SidePanel/…；
   * SW / offscreen 须显式传入（Background / VoiceRecall）。
   */
  hostScope?: string
  /**
   * content script：只挂全局捕获 + sendMessage，不注册 SW 侧 storage/idb hook
   *（storage/idb hook 在各上下文注册无害，但 content 通常无 IDB 管理器）。
   */
  mode?: 'full' | 'content'
}

/**
 * 幂等安装。非 DEV no-op。
 */
export function installErrorFingerprintProbe(options: InstallErrorFingerprintOptions = {}): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  installed = true

  const mode = options.mode ?? 'full'
  const hostScope = options.hostScope ?? resolveErrorFingerprintHostScopeFromLocation()

  setContentChannelProbeHook(input => {
    if (isMetricProbeInternalScope()) {
      return
    }
    void emitContentChannelDisconnectSample(input.cause)
  })

  setWarnErrorProbeHook(input => {
    if (isMetricProbeInternalScope()) {
      return
    }
    // 探针自身 scope：免采集防自激
    if (input.scope === 'DevProbe') {
      return
    }
    const sample = buildErrorFingerprintSample({
      level: input.level,
      scope: input.scope,
      message: input.message,
      data: input.data
    })
    emitErrorFingerprintSample(sample)
  })

  if (mode === 'full') {
    setStorageWriteFailureHook(input => {
      if (isMetricProbeInternalScope()) {
        return
      }
      const sample = buildErrorFingerprintSample({
        level: 'error',
        scope: 'ChromeStorageLocal',
        message: 'storage_set_failed',
        storageOp: input.storageOp,
        errorOverride: Object.assign(new Error('storage_set_failed'), { name: input.errorName })
      })
      emitErrorFingerprintSample(sample)
    })

    setIdbWriteFailureHook(input => {
      if (isMetricProbeInternalScope()) {
        return
      }
      const sample = buildErrorFingerprintSample({
        level: 'error',
        scope: 'Memory',
        message: 'idb_write_failed',
        storageOp: input.storageOp,
        errorOverride: Object.assign(new Error('idb_write_failed'), { name: input.errorName })
      })
      emitErrorFingerprintSample(sample)
    })

    wrapChromeStorageLocalSetOnce()
  }

  installErrorFingerprintGlobalHandlers(hostScope)
}

/**
 * 覆盖直调 `chrome.storage.local.set`（Promise 路径）；失败上报且不带 key/内容。
 * 幂等；内部 scope 免采集。
 */
function wrapChromeStorageLocalSetOnce(): void {
  if (storageSetWrapped) {
    return
  }
  try {
    const area = (globalThis as { chrome?: typeof chrome }).chrome?.storage?.local
    if (!area?.set) {
      return
    }
    const original = area.set.bind(area) as (
      items: Record<string, unknown>,
      callback?: () => void
    ) => void | Promise<void>
    area.set = ((items: Record<string, unknown>, callback?: () => void) => {
      if (typeof callback === 'function') {
        return original(items, callback)
      }
      const result = original(items) as Promise<void>
      return result.catch((error: unknown) => {
        if (!isMetricProbeInternalScope()) {
          const errorName =
            error instanceof Error && error.name.trim() ? error.name.trim() : 'Error'
          invokeStorageWriteFailureHook({ storageOp: 'storage_set', errorName })
        }
        throw error
      })
    }) as typeof area.set
    storageSetWrapped = true
  } catch {
    // 无 storage：跳过
  }
}

/** 测试用：重置安装标记与 hook。 */
export function resetErrorFingerprintProbeForTests(): void {
  installed = false
  setWarnErrorProbeHook(null)
  setStorageWriteFailureHook(null)
  setIdbWriteFailureHook(null)
  setContentChannelProbeHook(null)
  resetErrorFingerprintGlobalHandlersForTests()
}
