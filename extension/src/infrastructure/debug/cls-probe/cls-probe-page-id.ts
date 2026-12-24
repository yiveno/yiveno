/**
 * CLS 探针 page 标识：pathname 文件名 + 白名单查询参数（section / type）。
 */

/** 允许附带的查询键（稳定顺序） */
export const CLS_PROBE_PAGE_QUERY_ALLOWLIST = ['section', 'type'] as const

/**
 * @param pathname location.pathname
 * @param search location.search（可含或不含前导 ?）
 */
export function resolveClsProbePageId(pathname: string, search: string = ''): string {
  const file = pathname.split('/').filter(Boolean).pop() ?? pathname
  const base = file || 'unknown'
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const kept: string[] = []
  for (const key of CLS_PROBE_PAGE_QUERY_ALLOWLIST) {
    const value = params.get(key)
    if (value != null && value !== '') {
      kept.push(`${key}=${value}`)
    }
  }
  return kept.length > 0 ? `${base}?${kept.join('&')}` : base
}
