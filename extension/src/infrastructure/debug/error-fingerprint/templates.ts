/**
 * 结构化错误模板白名单：命中只报 templateId + 允许槽值，不上报动态 message 原文。
 * 环境族须绑前置条件（如 host=localhost）并注明复核日期——禁止裸 cause 永久静默。
 */

import type { ProbeSeverity } from '@/infrastructure/debug/metric-probe/types'

/** 模板允许的槽位键（闭集） */
export type ErrorTemplateSlotKey = 'httpStatus' | 'errorCode' | 'storageOp' | 'reasonKind'

export type ErrorTemplateMatchContext = {
  level: 'warn' | 'error'
  scope: string
  /** 仅本地匹配用，永不写入样本 */
  message: string
  data?: unknown
  host: string
  errorName: string
  storageOp?: string
  /** unhandledrejection 原因形态 */
  reasonKind?: string
}

export type ErrorTemplateDefinition = {
  id: string
  /** 期望 scope；`*` = 任意 */
  scope: string | '*'
  /**
   * 匹配器：只看固定骨架 / 枚举，不得依赖用户内容词面。
   */
  match: (ctx: ErrorTemplateMatchContext) => boolean
  /** 从上下文抽取槽值（仅闭集键） */
  extractSlots?: (
    ctx: ErrorTemplateMatchContext
  ) => Partial<Record<ErrorTemplateSlotKey, string | number>>
  /** 覆盖探针默认 severity（环境族用 P2） */
  severity?: ProbeSeverity
  /**
   * 前置条件：未满足则本模板不命中（落到未知指纹，而非静默）。
   * 例：host=localhost
   */
  precondition?: { host: 'localhost' }
  /** 环境族复核日期（ISO 日）；有前置条件时必填 */
  reviewedAt?: string
}

function readReason(data: unknown): string {
  if (!data || typeof data !== 'object') {
    return ''
  }
  const bag = data as Record<string, unknown>
  if (typeof bag.reason === 'string') {
    return bag.reason.trim()
  }
  const nested = bag.error
  if (nested instanceof Error) {
    return nested.message.trim()
  }
  if (
    nested &&
    typeof nested === 'object' &&
    typeof (nested as { message?: unknown }).message === 'string'
  ) {
    return String((nested as { message: string }).message).trim()
  }
  return ''
}

function readHttpStatus(data: unknown): number | undefined {
  if (!data || typeof data !== 'object') {
    return undefined
  }
  const bag = data as Record<string, unknown>
  if (typeof bag.status === 'number' && Number.isFinite(bag.status)) {
    return bag.status
  }
  if (typeof bag.httpStatus === 'number' && Number.isFinite(bag.httpStatus)) {
    return bag.httpStatus
  }
  const m = typeof bag.message === 'string' ? bag.message.match(/\bHTTP\s+(\d{3})\b/i) : null
  if (m?.[1]) {
    return Number(m[1])
  }
  return undefined
}

function readErrorCode(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') {
    return undefined
  }
  const bag = data as Record<string, unknown>
  if (typeof bag.errorCode === 'string' && bag.errorCode.trim()) {
    return bag.errorCode.trim().slice(0, 64)
  }
  if (typeof bag.code === 'string' && bag.code.trim()) {
    return bag.code.trim().slice(0, 64)
  }
  return undefined
}

/**
 * 闭集模板表。新增形态：先加模板再指望区分——禁止靠动态原文区分。
 */
export const ERROR_FINGERPRINT_TEMPLATES: readonly ErrorTemplateDefinition[] = [
  {
    id: 'auth.device_probe_timeout.localhost',
    scope: 'Auth',
    // 环境族：仅 localhost Worker；复核 2026-12-19
    precondition: { host: 'localhost' },
    reviewedAt: '2026-12-19',
    severity: 'P2',
    match: ctx => {
      const reason = readReason(ctx.data)
      return (
        reason === 'device_probe_timeout' ||
        ctx.message.includes('device_probe_timeout') ||
        (ctx.data instanceof Error && ctx.data.message === 'device_probe_timeout')
      )
    }
  },
  {
    id: 'storage.local_set_failed',
    scope: '*',
    match: ctx => ctx.storageOp === 'storage_set',
    extractSlots: ctx => ({
      storageOp: 'storage_set',
      ...(ctx.errorName ? { errorCode: ctx.errorName } : {})
    })
  },
  {
    id: 'idb.write_failed',
    scope: '*',
    match: ctx =>
      ctx.storageOp === 'idb_tx' || ctx.storageOp === 'idb_request' || ctx.storageOp === 'idb_open',
    extractSlots: ctx => ({
      storageOp: ctx.storageOp ?? 'idb_tx',
      ...(ctx.errorName ? { errorCode: ctx.errorName } : {})
    })
  },
  {
    id: 'fetch.error_code_status',
    scope: '*',
    match: ctx => {
      const code = readErrorCode(ctx.data)
      const status = readHttpStatus(ctx.data)
      return Boolean(code && status != null)
    },
    extractSlots: ctx => {
      const errorCode = readErrorCode(ctx.data)
      const httpStatus = readHttpStatus(ctx.data)
      return {
        ...(errorCode ? { errorCode } : {}),
        ...(httpStatus != null ? { httpStatus } : {})
      }
    }
  },
  {
    id: 'fetch.http_status',
    scope: '*',
    match: ctx => {
      const status = readHttpStatus(ctx.data)
      if (status != null) {
        return true
      }
      return /\bHTTP\s+\d{3}\b/i.test(ctx.message)
    },
    extractSlots: ctx => {
      const fromData = readHttpStatus(ctx.data)
      if (fromData != null) {
        return { httpStatus: fromData }
      }
      const m = ctx.message.match(/\bHTTP\s+(\d{3})\b/i)
      return m?.[1] ? { httpStatus: Number(m[1]) } : {}
    }
  },
  {
    id: 'content.receiving_end',
    scope: 'content-channel',
    severity: 'P2',
    match: ctx => {
      const code = readErrorCode(ctx.data)
      return (
        code === 'receiving_end' ||
        ctx.message.includes('Receiving end does not exist') ||
        ctx.errorName === 'ReceivingEndError'
      )
    },
    extractSlots: () => ({ errorCode: 'receiving_end' })
  },
  {
    id: 'content.context_invalidated',
    scope: 'content-channel',
    severity: 'P2',
    match: ctx => {
      const code = readErrorCode(ctx.data)
      return (
        code === 'context_invalidated' ||
        ctx.message.includes('Extension context invalidated') ||
        ctx.errorName === 'ContextInvalidatedError'
      )
    },
    extractSlots: () => ({ errorCode: 'context_invalidated' })
  },
  {
    id: 'content.global_error',
    scope: 'Capture',
    match: ctx => {
      if (ctx.message !== 'content.global_error' && ctx.message !== 'global_error') {
        return false
      }
      const kind =
        ctx.reasonKind ??
        (ctx.data &&
        typeof ctx.data === 'object' &&
        typeof (ctx.data as { reasonKind?: unknown }).reasonKind === 'string'
          ? String((ctx.data as { reasonKind: string }).reasonKind)
          : '')
      return (
        kind === 'error' ||
        kind === 'dom_exception' ||
        kind === 'string' ||
        kind === 'object' ||
        kind === 'other'
      )
    },
    extractSlots: ctx => {
      const kind =
        ctx.reasonKind ??
        (ctx.data &&
        typeof ctx.data === 'object' &&
        typeof (ctx.data as { reasonKind?: unknown }).reasonKind === 'string'
          ? String((ctx.data as { reasonKind: string }).reasonKind)
          : 'other')
      const fromData = readErrorCode(ctx.data)
      const errorCode =
        fromData ??
        (kind === 'error' || kind === 'dom_exception' ? 'ext_script_error' : 'non_error_throw')
      return { reasonKind: kind, errorCode }
    }
  },
  {
    id: 'global.unhandledrejection',
    scope: '*',
    match: ctx => {
      if (ctx.message !== 'unhandledrejection') {
        return false
      }
      const kind =
        ctx.reasonKind ??
        (ctx.data &&
        typeof ctx.data === 'object' &&
        typeof (ctx.data as { reasonKind?: unknown }).reasonKind === 'string'
          ? String((ctx.data as { reasonKind: string }).reasonKind)
          : '')
      return (
        kind === 'error' ||
        kind === 'dom_exception' ||
        kind === 'string' ||
        kind === 'object' ||
        kind === 'other'
      )
    },
    extractSlots: ctx => {
      const kind =
        ctx.reasonKind ??
        (ctx.data &&
        typeof ctx.data === 'object' &&
        typeof (ctx.data as { reasonKind?: unknown }).reasonKind === 'string'
          ? String((ctx.data as { reasonKind: string }).reasonKind)
          : 'other')
      const fromData = readErrorCode(ctx.data)
      return {
        reasonKind: kind,
        ...(fromData ? { errorCode: fromData } : {})
      }
    }
  }
]

export type ErrorTemplateHit = {
  templateId: string
  slots: Partial<Record<ErrorTemplateSlotKey, string | number>>
  severity?: ProbeSeverity
}

/**
 * 按登记表匹配；前置条件不满足则跳过该模板（不静默整条错误）。
 */
export function matchErrorTemplate(ctx: ErrorTemplateMatchContext): ErrorTemplateHit | null {
  for (const tpl of ERROR_FINGERPRINT_TEMPLATES) {
    if (tpl.scope !== '*' && tpl.scope !== ctx.scope) {
      continue
    }
    if (tpl.precondition?.host === 'localhost' && ctx.host !== 'localhost') {
      continue
    }
    if (!tpl.match(ctx)) {
      continue
    }
    const slots = tpl.extractSlots?.(ctx) ?? {}
    return {
      templateId: tpl.id,
      slots,
      ...(tpl.severity ? { severity: tpl.severity } : {})
    }
  }
  return null
}
