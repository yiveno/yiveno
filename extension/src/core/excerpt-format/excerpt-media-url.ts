/**
 * 摘录媒体 URL 纯函数：签名判定、协议入队分类、私网主机拒绝。
 * 零平台依赖（可在 core 单测）。
 */

/** query 参数名（大小写不敏感）命中则视为看起来像签名 URL。 */
const SIGNED_QUERY_NAME_RE =
  /^(sig|signature|x-amz-|token|se|expires|x-goog-|x-oss-|Policy|Key-Pair-Id|X-Amz-Algorithm|X-Amz-Credential|X-Amz-Date|X-Amz-Expires|X-Amz-SignedHeaders|X-Amz-Signature)/i

/**
 * 规范化地址的 query 是否含常见签名参数名。
 * 解析失败时回退：在 `?` 后扫描 `name=` 片段。
 */
export function urlLooksSigned(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) {
    return false
  }
  try {
    const parsed = new URL(trimmed)
    for (const key of parsed.searchParams.keys()) {
      if (SIGNED_QUERY_NAME_RE.test(key) || /^x-amz-/i.test(key)) {
        return true
      }
    }
    return false
  } catch {
    const q = trimmed.indexOf('?')
    if (q < 0) {
      return false
    }
    const query = trimmed.slice(q + 1).split('#')[0] ?? ''
    for (const part of query.split('&')) {
      const name = (part.split('=')[0] ?? '').trim()
      if (!name) {
        continue
      }
      if (SIGNED_QUERY_NAME_RE.test(name) || /^x-amz-/i.test(name)) {
        return true
      }
    }
    return false
  }
}

/** 入队协议分类。 */
export type ExcerptMediaUrlEnqueueClass =
  { kind: 'https'; href: string } | { kind: 'http'; href: string } | { kind: 'other'; href: string }

/** https → pending；http → blocked；其它 → blocked。 */
export function classifyExcerptMediaUrlForEnqueue(rawUrl: string): ExcerptMediaUrlEnqueueClass {
  const trimmed = rawUrl.trim()
  try {
    const parsed = new URL(trimmed)
    const href = parsed.href
    if (parsed.protocol === 'https:') {
      return { kind: 'https', href }
    }
    if (parsed.protocol === 'http:') {
      return { kind: 'http', href }
    }
    return { kind: 'other', href: trimmed }
  } catch {
    return { kind: 'other', href: trimmed }
  }
}

/** IPv4 点分是否落在私网 / loopback / link-local。 */
export function isPrivateOrLocalIpv4(hostname: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)
  if (!m) {
    return false
  }
  const a = Number(m[1])
  const b = Number(m[2])
  const c = Number(m[3])
  const d = Number(m[4])
  if ([a, b, c, d].some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false
  }
  // 127.0.0.0/8 loopback
  if (a === 127) {
    return true
  }
  // 10.0.0.0/8
  if (a === 10) {
    return true
  }
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) {
    return true
  }
  // 192.168.0.0/16
  if (a === 192 && b === 168) {
    return true
  }
  // 169.254.0.0/16 link-local
  if (a === 169 && b === 254) {
    return true
  }
  // 0.0.0.0
  if (a === 0 && b === 0 && c === 0 && d === 0) {
    return true
  }
  return false
}

/** 主机名是否禁止抓取（loopback / 私网 / link-local / localhost / *.local）。 */
export function isForbiddenMediaFetchHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host) {
    return true
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true
  }
  if (host === 'local' || host.endsWith('.local')) {
    return true
  }
  if (host === '::1' || host === '[::1]' || host === '0:0:0:0:0:0:0:1') {
    return true
  }
  // IPv6 字面量粗判：去掉方括号后含 fe80 / fc / fd / ::1
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (bare.includes(':')) {
    if (
      bare === '::1' ||
      bare.startsWith('fe80:') ||
      bare.startsWith('fc') ||
      bare.startsWith('fd')
    ) {
      return true
    }
  }
  return isPrivateOrLocalIpv4(host)
}

/**
 * 抓取目标 URL 是否允许（默认仅 https；主机非私网）。
 * `allowHttp: true` 时放行 http（仅用户手动保存路径；自动入队仍不写 pending）。
 * 返回 null 表示允许；否则为 failureCode。
 */
export function mediaFetchUrlBlockReason(
  url: string,
  options?: { allowHttp?: boolean }
): 'unsupported_protocol' | 'private_host' | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'unsupported_protocol'
  }
  const allowHttp = options?.allowHttp === true
  if (parsed.protocol === 'https:') {
    // ok
  } else if (allowHttp && parsed.protocol === 'http:') {
    // 用户点按手动保存
  } else {
    return 'unsupported_protocol'
  }
  if (isForbiddenMediaFetchHost(parsed.hostname)) {
    return 'private_host'
  }
  return null
}
