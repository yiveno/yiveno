/**
 * 登录页：sessionStorage 有意图但 URL 缺参时，用 replaceState 拼回。
 * 有 error / extension_connected 时不覆盖。
 */

export type LoginUrlIntentRestoreInput = {
  search: string
  next: string | null
  intent: string | null
  connectExtensionId: string | null
}

export type LoginUrlIntentRestoreResult = { action: 'noop' } | { action: 'replace'; search: string }

/**
 * 规划是否/如何把 session 意图写回 URL query。
 * `search` 可为 `?a=1` 或 `a=1` 或空。
 */
export function planLoginUrlIntentRestore(
  input: LoginUrlIntentRestoreInput
): LoginUrlIntentRestoreResult {
  const raw = input.search.startsWith('?') ? input.search.slice(1) : input.search
  const params = new URLSearchParams(raw)

  if (params.has('error') || params.has('extension_connected')) {
    return { action: 'noop' }
  }

  let dirty = false

  if (input.next && !params.get('next')) {
    params.set('next', input.next)
    dirty = true
  }
  if (input.intent && !params.get('intent')) {
    params.set('intent', input.intent)
    dirty = true
  }
  if (input.connectExtensionId) {
    if (params.get('connect_extension') !== '1') {
      params.set('connect_extension', '1')
      dirty = true
    }
    if ((params.get('extension_id') || '').trim() !== input.connectExtensionId) {
      params.set('extension_id', input.connectExtensionId)
      dirty = true
    }
  }

  if (!dirty) return { action: 'noop' }
  const q = params.toString()
  return { action: 'replace', search: q ? `?${q}` : '' }
}

/**
 * Connect 参数残缺：`connect_extension=1` 无 extension_id，或仅有 extension_id 无旗标。
 */
export function isIncompleteConnectQuery(search: string): boolean {
  const raw = search.startsWith('?') ? search.slice(1) : search
  const params = new URLSearchParams(raw)
  const connect = params.get('connect_extension')
  const extensionId = (params.get('extension_id') || '').trim()
  if (connect === '1' && !extensionId) return true
  if (extensionId && connect !== '1') return true
  return false
}

/** 清掉残缺 connect 相关 query（保留其它参数）。 */
export function stripIncompleteConnectQuery(search: string): string {
  const raw = search.startsWith('?') ? search.slice(1) : search
  const params = new URLSearchParams(raw)
  params.delete('connect_extension')
  params.delete('extension_id')
  const q = params.toString()
  return q ? `?${q}` : ''
}
