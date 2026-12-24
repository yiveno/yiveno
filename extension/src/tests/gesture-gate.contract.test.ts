/**
 * 手势门 AST 契约：SW 禁 request、扩展页禁经消息开壳、门控 API 须在首个 await 前。
 * 红绿探针留仓；生产 pages/background 静态扫不得新增违规。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  collectGatedApiAfterAwaitViolations,
  collectPagesSendMessageOpenShell,
  collectPermissionsRequestCalls
} from './gesture-gate-ast'

const SRC_ROOT = join(import.meta.dirname, '..')

const RED_SW = `
export async function badSw() {
  await chrome.permissions.request({ permissions: ['history'] })
}
`

const RED_PAGE_SHELL = `
import { openRecallShell } from '@/infrastructure/messaging/background-client'
export async function badPage() {
  await openRecallShell()
}
`

const RED_AFTER_AWAIT = `
export async function badHandler() {
  await chrome.storage.local.get('x')
  await chrome.permissions.request({ permissions: ['history'] })
  await chrome.sidePanel.open({ windowId: 1 })
}
`

const GREEN_REQUEST_FIRST = `
export async function okHandler() {
  const granted = await chrome.permissions.request({ permissions: ['history'] })
  if (granted) await chrome.storage.local.set({ ok: true })
}
`

const GREEN_OPEN_FIRST = `
export async function okOpen() {
  await chrome.sidePanel.open({ windowId: 1 })
  await chrome.storage.session.set({ opened: true })
}
`

const GREEN_PAGE = `
import { openRecallSidePanelFromExtensionPage } from '@/infrastructure/browser/side-panel'
export async function okPage() {
  const opening = openRecallSidePanelFromExtensionPage()
  await chrome.storage.local.set({ done: true })
  await opening
}
`

function listSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue
      out.push(...listSourceFiles(full))
      continue
    }
    if (!/\.(ts|tsx|vue|js|mjs)$/.test(name)) continue
    if (/\.(test|spec)\.(ts|tsx|js)$/.test(name)) continue
    if (name.endsWith('.d.ts')) continue
    out.push(full)
  }
  return out
}

/** Vue SFC：拼 script 块供 AST；无 script 则空串。 */
function vueScriptSource(text: string): string {
  const blocks: string[] = []
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    blocks.push(m[1] ?? '')
  }
  return blocks.join('\n')
}

function readTsLike(file: string): string {
  const text = readFileSync(file, 'utf8')
  return file.endsWith('.vue') ? vueScriptSource(text) : text
}

describe('手势门 AST 契约', () => {
  it('红灯：SW permissions.request', () => {
    const v = collectPermissionsRequestCalls(RED_SW)
    expect(v.some(x => x.kind === 'sw-permissions-request')).toBe(true)
  })

  it('红灯：扩展页 openRecallShell / OPEN_RECALL_SHELL', () => {
    const v = collectPagesSendMessageOpenShell(RED_PAGE_SHELL)
    expect(v.some(x => x.kind === 'pages-sendmessage-open-shell')).toBe(true)
    expect(
      collectPagesSendMessageOpenShell(`const t = 'OPEN_RECALL_SHELL'`).some(
        x => x.kind === 'pages-sendmessage-open-shell'
      )
    ).toBe(true)
  })

  it('红灯：门控 API 在 await 之后', () => {
    const kinds = collectGatedApiAfterAwaitViolations(RED_AFTER_AWAIT).map(v => v.kind)
    expect(kinds).toContain('gated-api-after-await')
    expect(kinds.filter(k => k === 'gated-api-after-await').length).toBeGreaterThanOrEqual(2)
  })

  it('绿灯：首个 await 即 request / open；扩展页本页直调', () => {
    expect(collectGatedApiAfterAwaitViolations(GREEN_REQUEST_FIRST)).toEqual([])
    expect(collectGatedApiAfterAwaitViolations(GREEN_OPEN_FIRST)).toEqual([])
    expect(collectPagesSendMessageOpenShell(GREEN_PAGE)).toEqual([])
    expect(collectPermissionsRequestCalls(GREEN_PAGE)).toEqual([])
  })

  it('生产：background 无 permissions.request', () => {
    const bgRoot = join(SRC_ROOT, 'background')
    const hits: string[] = []
    for (const file of listSourceFiles(bgRoot)) {
      const src = readTsLike(file)
      if (collectPermissionsRequestCalls(src).length > 0) {
        hits.push(relative(SRC_ROOT, file))
      }
    }
    expect(hits).toEqual([])
  })

  it('生产：pages 无 OPEN_RECALL_SHELL / openRecallShell(', () => {
    const pagesRoot = join(SRC_ROOT, 'pages')
    const hits: string[] = []
    for (const file of listSourceFiles(pagesRoot)) {
      const src = readTsLike(file)
      if (collectPagesSendMessageOpenShell(src).length > 0) {
        hits.push(relative(SRC_ROOT, file))
      }
    }
    expect(hits).toEqual([])
  })

  it('生产：直调 chrome.permissions.request / sidePanel.open 不在 await 后', () => {
    const roots = [
      join(SRC_ROOT, 'background'),
      join(SRC_ROOT, 'pages'),
      join(SRC_ROOT, 'infrastructure', 'browser'),
      join(SRC_ROOT, 'application')
    ]
    const hits: string[] = []
    for (const root of roots) {
      for (const file of listSourceFiles(root)) {
        const src = readTsLike(file)
        if (!src.includes('permissions.request') && !src.includes('sidePanel.open')) continue
        const v = collectGatedApiAfterAwaitViolations(src)
        if (v.length > 0) {
          hits.push(
            `${relative(SRC_ROOT, file)}:${v.map(x => `${x.line ?? '?'}:${x.message}`).join(';')}`
          )
        }
      }
    }
    expect(hits).toEqual([])
  })
})
