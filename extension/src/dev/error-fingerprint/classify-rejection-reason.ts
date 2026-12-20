/**
 * unhandledrejection reason 分类：保留真实类型，禁止合成 Error 冒充栈帧。
 */

/** 闭集 reason 形态（进样本 reasonKind，不上报原文）。 */
export type RejectionReasonKind =
  | 'error' // Error（非 DOMException）
  | 'dom_exception' // DOMException
  | 'string' // 字符串
  | 'object' // 普通对象
  | 'other' // null/undefined/number/bigint/symbol/function 等

export type ClassifiedRejectionReason = {
  reasonKind: RejectionReasonKind
  /** 展示用错误名槽；非 Error 用形态名，不带动态原文 */
  errorName: string
  /** 仅 Error / DOMException 传出，供取真实 stackTopFrame */
  errorForStack: Error | undefined
}

/**
 * 分类 rejection.reason；永不 new Error 冒充。
 * DOMException 优先于 Error（现代引擎 DOMException instanceof Error 仍为 true）。
 */
export function classifyRejectionReason(reason: unknown): ClassifiedRejectionReason {
  if (typeof DOMException !== 'undefined' && reason instanceof DOMException) {
    const name = reason.name.trim() || 'DOMException'
    return {
      reasonKind: 'dom_exception',
      errorName: name.slice(0, 80),
      errorForStack: reason
    }
  }
  if (reason instanceof Error) {
    const name = reason.name.trim() || 'Error'
    return {
      reasonKind: 'error',
      errorName: name.slice(0, 80),
      errorForStack: reason
    }
  }
  if (typeof reason === 'string') {
    return {
      reasonKind: 'string',
      errorName: 'String',
      errorForStack: undefined
    }
  }
  if (reason !== null && typeof reason === 'object') {
    const nameRaw = (reason as { name?: unknown }).name
    const name =
      typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim().slice(0, 80) : 'Object'
    return {
      reasonKind: 'object',
      errorName: name,
      errorForStack: undefined
    }
  }
  return {
    reasonKind: 'other',
    errorName: reason === null ? 'Null' : typeof reason === 'undefined' ? 'Undefined' : 'Other',
    errorForStack: undefined
  }
}
