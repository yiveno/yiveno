/**
 * 同浏览器官网 → 扩展 Port 桥（ADR-019 子集）。
 * 本批仅保留 Turnstile 试用令牌推送；常驻登录态 / Connect ack 已拆除。
 */

const PORT_NAME = 'yiveno-ui-bridge'
const CHANNEL = 'yiveno_ui_bridge' as const

type BridgeRole = 'website' | 'extension'

type ChromePort = {
  name: string
  postMessage: (message: unknown) => void
  disconnect: () => void
  onMessage: {
    addListener: (cb: (message: unknown) => void) => void
    removeListener: (cb: (message: unknown) => void) => void
  }
  onDisconnect: {
    addListener: (cb: () => void) => void
  }
}

type ChromeRuntimeConnect = {
  connect: (extensionId: string, connectInfo?: { name?: string }) => ChromePort
  lastError?: { message?: string }
}

function getChromeRuntime(): ChromeRuntimeConnect | null {
  const chromeApi = (globalThis as { chrome?: { runtime?: ChromeRuntimeConnect } }).chrome
  return chromeApi?.runtime ?? null
}

function wrap(msg: Record<string, unknown>): unknown {
  return { channel: CHANNEL, v: 1, msg }
}

/**
 * 推送 Turnstile captcha token（一次性凭证，非会话 token；ADR-019 允许）。
 * **立即发送**（后台 tab 也不可见，不得走 dirty 延迟）；须显式 extensionId（URL 传入）。
 */
export function publishWebsiteTurnstileToken(
  token: string,
  options?: { extensionId?: string }
): void {
  const trimmed = token.trim()
  if (!trimmed) {
    return
  }
  const explicitId = options?.extensionId?.trim()
  if (!explicitId) {
    console.warn('[UiBridge] turnstile: missing extensionId，跳过发送')
    return
  }
  void connectAndPost(explicitId, {
    type: 'website_turnstile_token',
    payload: { token: trimmed }
  })
}

/** 用指定 extensionId 建 Port 并立刻 post（不等可见性）。 */
function connectAndPost(extensionId: string, msg: Record<string, unknown>): void {
  const runtime = getChromeRuntime()
  if (!runtime?.connect) {
    console.warn('[UiBridge] turnstile: no chrome.runtime.connect')
    return
  }
  try {
    const next = runtime.connect(extensionId, { name: PORT_NAME })
    void runtime.lastError
    try {
      next.postMessage(
        wrap({
          type: 'bridge_hello',
          payload: { role: 'website' as BridgeRole }
        })
      )
    } catch {
      /* hello 失败仍尝试发 token */
    }
    try {
      next.postMessage(wrap(msg))
    } catch (error) {
      console.warn('[UiBridge] turnstile post failed', error)
    }
  } catch (error) {
    console.warn('[UiBridge] turnstile connect failed', error)
  }
}
