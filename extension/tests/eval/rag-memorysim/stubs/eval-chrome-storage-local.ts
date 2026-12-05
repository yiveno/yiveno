/** Vite alias：@/infrastructure/storage/chrome-storage-local → 内存 Map（无 chrome）。 */

const store = new Map<string, unknown>()

export async function readChromeStorageLocal<T>(
  key: string,
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }
): Promise<T | null> {
  const raw = store.get(key)
  if (raw === undefined) return null
  const parsed = schema.safeParse(raw)
  return parsed.success ? (parsed.data as T) : null
}

export async function writeChromeStorageLocal<T extends Record<string, unknown>>(
  key: string,
  value: T
): Promise<void> {
  store.set(key, value)
}

export async function removeChromeStorageLocal(key: string | string[]): Promise<void> {
  const keys = Array.isArray(key) ? key : [key]
  for (const k of keys) store.delete(k)
}
