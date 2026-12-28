/**
 * 业务调用点：链路成败上报（DEV hook）。
 * 生产剥离：调用点须包在 `import.meta.env.DEV` 内，链路名字面量才能随守卫 DCE；
 * 本函数顶栏早退只防漏网 / 避免 prod 仍跑 classifyCause。
 * 分类只用既有错误类型字段，禁止 message 嗅探用户内容。
 */

import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import {
  invokeLinkFailureRateHook,
  type LinkFailureRateLinkName
} from '@/infrastructure/dev-hooks/link-failure-rate-hook'
import { FetchFailureError, classifyFetchFailureKind } from '@/infrastructure/logging/fetch-failure'

function readApiHost(): string {
  try {
    const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
    const base = fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
    return new URL(base).hostname
  } catch {
    return 'localhost'
  }
}

function readOnline(): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine
    }
  } catch {
    // ignore
  }
  return true
}

function classifyCause(error: unknown): {
  cause: string
  httpStatus?: number
  upstreamStatus?: number
  errorCode?: string
} {
  if (error instanceof HostedCompleteError) {
    // httpStatus = Worker/客户端面；upstreamStatus = 上游 provider（分槽，避免 429 误剔）
    // probeCause=aborted：主动截断走预期族，不把业务 kind=timeout 记进失败率
    return {
      cause: error.probeCause === 'aborted' ? 'aborted' : error.kind,
      ...(error.status != null ? { httpStatus: error.status } : {}),
      ...(error.providerStatus != null ? { upstreamStatus: error.providerStatus } : {}),
      ...(error.vendorCode != null ? { errorCode: error.vendorCode } : {})
    }
  }
  if (error instanceof WorkerApiError) {
    return {
      cause: error.code,
      ...(error.status != null ? { httpStatus: error.status } : {})
    }
  }
  if (error instanceof FetchFailureError) {
    return {
      cause: error.failureKind,
      ...(error.status != null ? { httpStatus: error.status } : {})
    }
  }

  const name =
    error instanceof Error
      ? error.name
      : typeof DOMException !== 'undefined' && error instanceof DOMException
        ? error.name
        : undefined
  if (name === 'TimeoutError') {
    return { cause: 'timeout' }
  }
  if (name === 'AbortError') {
    const kind = classifyFetchFailureKind(error)
    return { cause: kind === 'timeout' ? 'timeout' : 'aborted' }
  }
  if (error instanceof TypeError) {
    return { cause: 'network' }
  }
  if (error instanceof Error && error.message.trim()) {
    const msg = error.message.trim()
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(msg) || /^[a-z][a-z0-9_]{2,63}$/.test(msg)) {
      return { cause: msg.slice(0, 64) }
    }
  }
  return { cause: 'unknown' }
}

/** 报告成功（调用点须 DEV 守卫包住链路名字面量） */
export function reportLinkSuccess(link: LinkFailureRateLinkName): void {
  if (!import.meta.env.DEV) {
    return
  }
  invokeLinkFailureRateHook({
    link,
    ok: true,
    online: readOnline(),
    host: readApiHost()
  })
}

/** 报告失败（调用点须 DEV 守卫包住链路名字面量） */
export function reportLinkFailure(link: LinkFailureRateLinkName, error: unknown): void {
  if (!import.meta.env.DEV) {
    return
  }
  const classified = classifyCause(error)
  invokeLinkFailureRateHook({
    link,
    ok: false,
    cause: classified.cause,
    ...(classified.httpStatus != null ? { httpStatus: classified.httpStatus } : {}),
    ...(classified.upstreamStatus != null ? { upstreamStatus: classified.upstreamStatus } : {}),
    ...(classified.errorCode != null ? { errorCode: classified.errorCode } : {}),
    online: readOnline(),
    host: readApiHost()
  })
}
