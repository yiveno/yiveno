/**
 * G-7：文本输入 Enter 提交须判定 isComposing（设计标准 §6.4 #5）。
 * 扫描 extension + website：绑定 input/textarea/AppInput/AppTextarea 的 keydown 处理器，
 * 若判断 key===Enter 且不要求 meta/ctrl，同函数（或被调 helper）须含 isComposing。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const EXT_SRC = join(import.meta.dirname, '../..')
const REPO_ROOT = join(EXT_SRC, '../..')
const WEBSITE_SRC = join(REPO_ROOT, 'website/src')

/**
 * 非输入 / 已用修饰键路径的显式放行（路径后缀匹配）。
 * 存量盘点后为空：AccentPicker 未绑 input；ManualExcerpt 为 meta/ctrl+Enter 已由扫描器跳过。
 */
const G7_ALLOWLIST: ReadonlyArray<{ file: string; reason: string }> = []

function walkFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
      continue
    }
    if (/\.(vue|ts)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
}

function toRel(abs: string, root: string): string {
  return relative(root, abs).replaceAll('\\', '/')
}

function isAllowlisted(rel: string): boolean {
  return G7_ALLOWLIST.some(e => rel.endsWith(e.file))
}

/** 从脚本块抽出具名函数体（宽松；含 function / const fn =）。 */
function extractFunctionBody(script: string, name: string): string | null {
  const patterns = [
    new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`, 'm'),
    new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`, 'm'),
    new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>\\s*\\{`, 'm'),
    new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*(?:async\\s*)?function\\s*\\([^)]*\\)\\s*\\{`, 'm')
  ]
  for (const re of patterns) {
    const m = re.exec(script)
    if (!m) continue
    const start = m.index + m[0].length - 1
    let depth = 0
    for (let i = start; i < script.length; i++) {
      const ch = script[i]
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) return script.slice(start, i + 1)
      }
    }
  }
  return null
}

/** 条件是否要求 meta/ctrl（整段 Enter 条件窗口）。 */
function enterRequiresMetaOrCtrl(condition: string): boolean {
  return /\b(?:metaKey|ctrlKey)\b/.test(condition)
}

/** 文本是否含 isComposing 守卫（含调用应含 IME 的 helper 名）。 */
function hasIsComposingGuard(text: string): boolean {
  if (/\bisComposing\b/.test(text)) return true
  // GS 等抽到独立 helper
  if (/shouldSubmitGsComposerOnEnter/.test(text)) return true
  return false
}

type Violation = { file: string; handler: string; detail: string }

/**
 * 在单文件内找：模板把 keydown 绑到 input/textarea/AppInput/AppTextarea，
 * 且对应 handler 含裸 Enter 判断却无 isComposing。
 */
export function findImeEnterViolationsInSource(
  source: string,
  fileLabel = '<inline>'
): Violation[] {
  const violations: Violation[] = []
  const tmplMatch = source.match(/<template\b[^>]*>([\s\S]*?)<\/template>/)
  const scriptMatch = source.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)
  const template = tmplMatch?.[1] ?? ''
  // .ts 文件无 template：整文件当脚本；绑定靠同文件内 addEventListener 不在本批范围
  const script = scriptMatch?.[1] ?? (source.includes('<template') ? '' : source)

  if (!template && !source.endsWith('.vue') && fileLabel.endsWith('.ts')) {
    return violations
  }

  const bindingRe =
    /<(input|textarea|AppInput|AppTextarea)\b([\s\S]*?)(?:\/?>|>[\s\S]*?<\/(?:input|textarea|AppInput|AppTextarea)>)/gi
  let bind: RegExpExecArray | null
  const handlers = new Set<string>()
  while ((bind = bindingRe.exec(template)) !== null) {
    const attrs = bind[2] ?? ''
    const kd = attrs.match(
      /@(?:keydown)(?:\.[a-z]+)*\s*=\s*(?:["']([^"']+)["']|([A-Za-z_$][\w$]*))/
    )
    if (!kd) continue
    const expr = (kd[1] ?? kd[2] ?? '').trim()
    // @keydown.enter="fn" 或 @keydown="fn" / @keydown="fn($event)"
    const nameMatch = expr.match(/^([A-Za-z_$][\w$]*)/)
    const handlerName = nameMatch?.[1]
    if (handlerName) handlers.add(handlerName)
  }

  for (const handler of handlers) {
    const body = extractFunctionBody(script, handler)
    if (!body) continue
    // 找 Enter 判断
    const enterRe = /(?:\.key|key)\s*===?\s*['"]Enter['"]/g
    let em: RegExpExecArray | null
    while ((em = enterRe.exec(body)) !== null) {
      const window = body.slice(Math.max(0, em.index - 120), em.index + 160)
      if (enterRequiresMetaOrCtrl(window)) continue
      if (hasIsComposingGuard(body)) continue
      violations.push({
        file: fileLabel,
        handler,
        detail: 'Enter 无 isComposing 守卫'
      })
      break
    }
  }
  return violations
}

function findImeEnterViolations(): Violation[] {
  const files: string[] = []
  walkFiles(EXT_SRC, files)
  walkFiles(WEBSITE_SRC, files)
  const out: Violation[] = []
  for (const abs of files) {
    if (!abs.endsWith('.vue')) continue
    const root = abs.startsWith(WEBSITE_SRC) ? WEBSITE_SRC : EXT_SRC
    const rel = toRel(abs, root)
    if (isAllowlisted(rel)) continue
    const text = readFileSync(abs, 'utf8')
    out.push(...findImeEnterViolationsInSource(text, rel))
  }
  return out
}

const PROBE_BAD = `
<script setup>
function onKey(event) {
  if (event.key === 'Enter') submit()
}
</script>
<template>
  <textarea @keydown="onKey" />
</template>
`

const PROBE_GOOD = `
<script setup>
function onKey(event) {
  if (event.key === 'Enter' && !event.isComposing) submit()
}
</script>
<template>
  <textarea @keydown="onKey" />
</template>
`

describe('G-7 IME Enter isComposing', () => {
  it('红灯：textarea Enter 无 isComposing 被拦', () => {
    expect(findImeEnterViolationsInSource(PROBE_BAD)).toEqual([
      { file: '<inline>', handler: 'onKey', detail: 'Enter 无 isComposing 守卫' }
    ])
  })

  it('绿灯：含 isComposing 守卫', () => {
    expect(findImeEnterViolationsInSource(PROBE_GOOD)).toEqual([])
  })

  it('绿灯：扩展 + 官网输入绑定 Enter 均合规（或在 allowlist）', () => {
    expect(findImeEnterViolations()).toEqual([])
  })

  it('allowlist 条目有理由且 ≤10', () => {
    expect(G7_ALLOWLIST.length).toBeLessThanOrEqual(10)
    for (const entry of G7_ALLOWLIST) {
      expect(entry.reason.length).toBeGreaterThan(8)
    }
  })
})
