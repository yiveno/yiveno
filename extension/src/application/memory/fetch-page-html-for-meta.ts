/**
 * SW：拉取页面 HTML 头部（仅 meta 弱信号；失败静默）。
 */

const HTML_BYTE_CAP = 256 * 1024
const FETCH_TIMEOUT_MS = 12_000

export async function fetchPageHtmlSnippetForMeta(
  pageUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetchImpl(pageUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
      }
    })
    if (!response.ok) {
      return null
    }
    const reader = response.body?.getReader()
    if (!reader) {
      const text = await response.text()
      return text.slice(0, HTML_BYTE_CAP)
    }
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done || !value) {
        break
      }
      const next = total + value.byteLength
      if (next > HTML_BYTE_CAP) {
        chunks.push(value.slice(0, HTML_BYTE_CAP - total))
        total = HTML_BYTE_CAP
        break
      }
      chunks.push(value)
      total = next
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(merged)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
