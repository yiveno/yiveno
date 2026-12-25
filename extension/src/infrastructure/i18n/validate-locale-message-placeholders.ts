/**
 * Chrome _locales：message 内 $NAME$ 须在 placeholders 有定义（大小写不敏感对齐键名）。
 * manifest：__MSG_key__ 须在 messages.json 有键。
 */

const NAMED_PLACEHOLDER_RE = /\$([A-Za-z_][A-Za-z0-9_]*)\$/g
const MANIFEST_MSG_KEY_RE = /__MSG_([a-zA-Z0-9_]+)__/g

export type LocalePlaceholderIssue = {
  locale: 'en' | 'zh_CN'
  messageKey: string
  placeholder: string
  messagePreview: string
}

export type ManifestMsgIssue = {
  manifestPath: string
  messageKey: string
  context: string
}

type LocaleEntry = {
  message?: string
  placeholders?: Record<string, unknown>
}

/** message 中出现的命名占位符（不含 $1 这类 positional）。 */
export function collectNamedPlaceholdersInMessage(message: string): string[] {
  const names = new Set<string>()
  for (const match of message.matchAll(NAMED_PLACEHOLDER_RE)) {
    const name = match[1]
    if (name) {
      names.add(name)
    }
  }
  return [...names]
}

function resolvePlaceholderKey(
  name: string,
  placeholders: Record<string, unknown> | undefined
): string | null {
  if (!placeholders || typeof placeholders !== 'object') {
    return null
  }
  if (Object.prototype.hasOwnProperty.call(placeholders, name)) {
    return name
  }
  const target = name.toLowerCase()
  for (const key of Object.keys(placeholders)) {
    if (key.toLowerCase() === target) {
      return key
    }
  }
  return null
}

export function validateLocaleMessagesPlaceholders(
  messages: Record<string, LocaleEntry>,
  locale: 'en' | 'zh_CN'
): LocalePlaceholderIssue[] {
  const issues: LocalePlaceholderIssue[] = []
  for (const [messageKey, entry] of Object.entries(messages)) {
    const text = entry?.message
    if (typeof text !== 'string' || !text.includes('$')) {
      continue
    }
    for (const placeholder of collectNamedPlaceholdersInMessage(text)) {
      if (resolvePlaceholderKey(placeholder, entry?.placeholders) === null) {
        issues.push({
          locale,
          messageKey,
          placeholder,
          messagePreview: text.replace(/\s+/g, ' ').slice(0, 96)
        })
      }
    }
  }
  return issues
}

function collectManifestMsgKeyRefs(
  value: unknown,
  path: string,
  out: Array<{ key: string; context: string }>
): void {
  if (typeof value === 'string') {
    for (const match of value.matchAll(MANIFEST_MSG_KEY_RE)) {
      const key = match[1]
      if (key) {
        out.push({ key, context: path })
      }
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectManifestMsgKeyRefs(item, `${path}[${index}]`, out)
    })
    return
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      collectManifestMsgKeyRefs(v, path ? `${path}.${k}` : k, out)
    }
  }
}

export function validateManifestLocaleMsgKeys(input: {
  manifestJson: unknown
  localeKeys: ReadonlySet<string>
  manifestPath: string
}): ManifestMsgIssue[] {
  const refs: Array<{ key: string; context: string }> = []
  collectManifestMsgKeyRefs(input.manifestJson, '', refs)
  const issues: ManifestMsgIssue[] = []
  for (const ref of refs) {
    if (!input.localeKeys.has(ref.key)) {
      issues.push({
        manifestPath: input.manifestPath,
        messageKey: ref.key,
        context: ref.context
      })
    }
  }
  return issues
}
