/**
 * 契约：破坏性确认钮必含 icon+文案+danger；取消纯文案。
 * 扫全仓 AppConfirmModal 危险调用 + 共享组件实现。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const extensionSrc = resolve(import.meta.dirname, '..')
const confirmModalSource = readFileSync(resolve(import.meta.dirname, 'AppConfirmModal.vue'), 'utf8')

function walkVueFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkVueFiles(full, out)
      continue
    }
    if (name.endsWith('.vue')) {
      out.push(full)
    }
  }
  return out
}

/** 从 open 标签起截到配对 `/>` 或 `>`（自关闭 / 开标签）。 */
function extractAppConfirmModalTags(source: string): string[] {
  const tags: string[] = []
  const re = /<AppConfirmModal\b/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source))) {
    const start = match.index
    let i = start + '<AppConfirmModal'.length
    let quote: '"' | "'" | null = null
    while (i < source.length) {
      const ch = source[i]
      if (quote) {
        if (ch === quote) {
          quote = null
        }
        i += 1
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        i += 1
        continue
      }
      if (ch === '>') {
        tags.push(source.slice(start, i + 1))
        break
      }
      i += 1
    }
  }
  return tags
}

function isDangerConfirmTag(tag: string): boolean {
  return (
    /\bconfirm-tone\s*=\s*["']danger["']/.test(tag) ||
    /:confirm-tone\s*=\s*["']confirmDialogTone["']/.test(tag) ||
    /:confirm-tone\s*=\s*["'][^"']*danger[^"']*["']/.test(tag)
  )
}

function hasConfirmIconBinding(tag: string): boolean {
  return /\bconfirm-icon\s*=/.test(tag) || /:confirm-icon\s*=/.test(tag)
}

describe('AppConfirmModal 危险确认 chrome 契约', () => {
  it('共享组件：danger 确认渲染 AppIcon + 文案；取消槽无 AppIcon', () => {
    expect(confirmModalSource).toMatch(/confirmTone === 'danger'/)
    expect(confirmModalSource).toMatch(/resolvedConfirmIcon/)
    expect(confirmModalSource).toMatch(/<AppIcon[\s\S]*v-if="resolvedConfirmIcon"/)
    expect(confirmModalSource).toMatch(/data-testid="app-confirm-modal-confirm"/)
    // 取消钮模板段不得夹 AppIcon
    const actions = confirmModalSource.match(/<template #actions>[\s\S]*?<\/template>/)
    expect(actions?.[0]).toBeTruthy()
    const cancelChunk = actions?.[0]?.split('data-testid="app-confirm-modal-confirm"')[0] ?? ''
    expect(cancelChunk).not.toMatch(/<AppIcon\b/)
    expect(cancelChunk).toMatch(/\{\{\s*cancelLabel\s*\}\}/)
  })

  it('全仓危险 AppConfirmModal 调用须显式 confirm-icon（含动态绑定）', () => {
    const vueFiles = walkVueFiles(extensionSrc).filter(
      path => !path.endsWith('/ui/AppConfirmModal.vue')
    )
    const missing: string[] = []
    for (const file of vueFiles) {
      const source = readFileSync(file, 'utf8')
      if (!source.includes('AppConfirmModal')) {
        continue
      }
      for (const tag of extractAppConfirmModalTags(source)) {
        if (!isDangerConfirmTag(tag)) {
          continue
        }
        if (!hasConfirmIconBinding(tag)) {
          missing.push(
            `${relative(extensionSrc, file)} :: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`
          )
        }
      }
    }
    expect(missing, `危险确认缺 confirm-icon:\n${missing.join('\n')}`).toEqual([])
  })
})
