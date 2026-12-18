/**
 * DEV 探针挂钩：logger warn/error → 可选指纹上报（由 error-fingerprint install 注册）。
 * 本模块保持横切纯度：不依赖 `dev/`；生产未注册则为 no-op。
 */

export type WarnErrorProbeHookInput = {
  level: 'warn' | 'error'
  /** LogScope 字面；此处用 string 避免循环 */
  scope: string
  /** 去重后的最终行（可含 detail）；探针侧只做模板匹配，不上报原文 */
  message: string
  data?: unknown
}

export type WarnErrorProbeHook = (input: WarnErrorProbeHookInput) => void

let hook: WarnErrorProbeHook | null = null

/** 由 DEV install 注册；传 null 卸下。 */
export function setWarnErrorProbeHook(next: WarnErrorProbeHook | null): void {
  hook = next
}

/** logger 在写完 console/环形缓冲后调用；失败吞掉。 */
export function invokeWarnErrorProbeHook(input: WarnErrorProbeHookInput): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (!hook) {
    return
  }
  try {
    hook(input)
  } catch {
    // 探针失败不得影响业务日志
  }
}
