/**
 * 设置页静态文案 key 采集（纯函数）：供 i18n:check 与红探针断言「引用必有双语」。
 * 读盘逻辑留在 scripts/check-i18n-keys.mjs / 单测，避免拖进 app tsconfig 的 node 类型。
 */

/** `t('key')` / `t("key")`；不含动态拼接。 */
const T_LITERAL_RE = /\bt\(\s*['"]([a-zA-Z0-9_]+)['"]/g

/** 从源码文本提取 `t('…')` 字面 key。 */
export function extractTLiteralKeysFromSource(source: string): string[] {
  const keys = new Set<string>()
  for (const match of source.matchAll(T_LITERAL_RE)) {
    const key = match[1]
    if (key) keys.add(key)
  }
  return [...keys].sort()
}

/** 合并多段源码中的字面 key。 */
export function collectTLiteralKeysFromSources(sources: readonly string[]): string[] {
  const keys = new Set<string>()
  for (const source of sources) {
    for (const key of extractTLiteralKeysFromSource(source)) {
      keys.add(key)
    }
  }
  return [...keys].sort()
}

/** 设置页引用的 key 相对 en/zh 双语 messages 的缺失表。 */
export function findMissingSettingsPageLocaleKeys(input: {
  referencedKeys: readonly string[]
  enKeys: ReadonlySet<string>
  zhKeys: ReadonlySet<string>
}): { enMissing: string[]; zhMissing: string[] } {
  const enMissing = input.referencedKeys.filter(key => !input.enKeys.has(key)).sort()
  const zhMissing = input.referencedKeys.filter(key => !input.zhKeys.has(key)).sort()
  return { enMissing, zhMissing }
}
