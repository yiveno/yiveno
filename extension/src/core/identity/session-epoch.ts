/**
 * Session Epoch：Service Worker 内存单调代际。
 * 首次绑定 / 换号 / 退出 / device invalid / 删号时递增；
 * 同账号 token 覆盖不递增。
 * apiEnv：无运行时切换入口；Worker / 扩展 API 基址为构建期注入。
 * SW 重启时代际从 0 起（旧在途 Promise 已随 SW 消亡，无需持久化指纹）。
 */

/** 捕获的会话上下文（异步开始时记下，写回前校验）。 */
export type SessionEpochContext = {
  /** 捕获时的代际 */
  epoch: number
  /** 捕获时的账号 id；未登录为 null */
  accountId: string | null
}

let sessionEpoch = 0

const bumpListeners = new Set<(nextEpoch: number, reason: string) => void>()

/** 当前代际（只读）。 */
export function getSessionEpoch(): number {
  return sessionEpoch
}

/**
 * 递增代际。须在新会话写入或旧会话清理**之前**调用，使旧在途结果必然失效。
 * @returns 递增后的代际
 */
export function bumpSessionEpoch(reason: string): number {
  sessionEpoch += 1
  for (const listener of bumpListeners) {
    try {
      listener(sessionEpoch, reason)
    } catch {
      // 监听器失败不阻断递增
    }
  }
  return sessionEpoch
}

/** 注册代际递增监听（如同步生命周期 epoch 镜像）。返回取消函数。 */
export function onSessionEpochBump(
  listener: (nextEpoch: number, reason: string) => void
): () => void {
  bumpListeners.add(listener)
  return () => {
    bumpListeners.delete(listener)
  }
}

/** 同步捕获上下文（调用方自行提供 accountId）。 */
export function captureSessionEpochContext(accountId: string | null): SessionEpochContext {
  return { epoch: sessionEpoch, accountId }
}

/** 仅比 epoch（同步；账号切换路径必先 bump）。 */
export function isSessionEpochCurrent(epochAtStart: number): boolean {
  return epochAtStart === sessionEpoch
}

/**
 * 测试用：仅复位代际计数（勿用于生产路径）。
 * 不清 bump 监听——避免打断 account-sync-handler 等模块加载时挂上的镜像。
 */
export function resetSessionEpochForTests(): void {
  sessionEpoch = 0
}
