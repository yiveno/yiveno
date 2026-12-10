/**
 * EDGEADDONS.md ↔ manifest 合规契约（对齐 chromewebstore-manifest-contract）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  EXTENSION_CWS_CONTENT_SCRIPT_JS,
  EXTENSION_CWS_SHORT_DESCRIPTION
} from '@/core/extension/extension-cws-contract'

interface ExtensionManifest {
  version?: string
  description?: string
  content_scripts?: Array<{ js?: string[] }>
}

const manifestPath = resolve(import.meta.dirname, '../../../public/manifest.json')
const localesPath = resolve(import.meta.dirname, '../../../public/_locales/en/messages.json')
const edgeDocPath = resolve(import.meta.dirname, '../../../../EDGEADDONS.md')

function readManifest(): ExtensionManifest {
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifest
}

function readEdgeDoc(): string {
  return readFileSync(edgeDocPath, 'utf8')
}

function readEnAppDescription(): string {
  const messages = JSON.parse(readFileSync(localesPath, 'utf8')) as {
    app_description?: { message?: string }
  }
  return messages.app_description?.message ?? ''
}

describe('EDGEADDONS ↔ manifest 契约', () => {
  it('EDGE 短描述与 en app_description / 权威短描述一致', () => {
    expect(readEnAppDescription()).toBe(EXTENSION_CWS_SHORT_DESCRIPTION)
    expect(readEdgeDoc()).toContain(EXTENSION_CWS_SHORT_DESCRIPTION)
  })

  it('EDGE 版本表与 manifest.version 一致', () => {
    const manifest = readManifest()
    const content = readEdgeDoc()
    expect(manifest.version).toBeTruthy()
    expect(content).toMatch(new RegExp(`\\|\\s*${manifest.version}\\s+\\|`))
  })

  it('content_scripts 产物在 manifest 与 EDGEADDONS 中披露', () => {
    const manifest = readManifest()
    const scripts = (manifest.content_scripts ?? []).flatMap(entry => entry.js ?? [])
    expect(scripts).toContain(EXTENSION_CWS_CONTENT_SCRIPT_JS)
    expect(readEdgeDoc()).toContain(EXTENSION_CWS_CONTENT_SCRIPT_JS)
  })
})
