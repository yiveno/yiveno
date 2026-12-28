/**
 * DEV 探针挂钩：链路请求成败（由 link-failure-rate install 注册）。
 * 生产剥离：调用点须 `if (import.meta.env.DEV) reportLink*(…)`（字面量随守卫 DCE）；
 * 本函数内早退只防漏网，不能单独剥掉调用点链路名字面量。禁止上报 clue/标题/URL/note/账号。
 */

/** 闭集链路名 */
export type LinkFailureRateLinkName =
  | 'hosted-understand' // 托管/代理线索理解
  | 'embed' // Worker embedding
  | 'sync-push' // 云同步 push
  | 'sync-pull' // 云同步 pull
  | 'local-save' // 摘录/书签本机保存

/** 钩子输入：只含枚举与状态码 */
export type LinkFailureRateHookInput = {
  link: LinkFailureRateLinkName
  /** true=成功；false=失败（含预期族，由探针侧剔除） */
  ok: boolean
  /** 现有 cause 枚举字面（闭集映射用）；成功时可省略 */
  cause?: string
  /**
   * Worker / 客户端 HTTP 状态（扩展↔Worker 面）。
   * 预期族剔除只认此字段的 429/401/403；勿塞上游 provider 状态。
   */
  httpStatus?: number
  /** 上游 provider HTTP 状态（仅观测；不参与预期族剔除） */
  upstreamStatus?: number
  /** 厂商 / Worker 稳定错误码（无用户正文） */
  errorCode?: string
  /** 环境前置：hostname（localhost_down） */
  host?: string
  /** 浏览器在线态（offline 族） */
  online?: boolean
}

export type LinkFailureRateHook = (input: LinkFailureRateHookInput) => void

let hook: LinkFailureRateHook | null = null

export function setLinkFailureRateHook(next: LinkFailureRateHook | null): void {
  hook = next
}

/** DEV-only 触发；非 DEV / 无 hook 静默 */
export function invokeLinkFailureRateHook(input: LinkFailureRateHookInput): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (!hook) {
    return
  }
  try {
    hook(input)
  } catch {
    // 吞掉，防探针拖垮业务
  }
}
