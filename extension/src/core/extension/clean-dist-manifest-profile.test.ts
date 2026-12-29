/**
 * clean-dist.cjs production 白名单 ↔ extension-manifest-profile PRODUCTION。
 * 通过 createRequire 加载 CommonJS，并用临时目录隔离副作用。
 */
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { EXTENSION_CWS_HOST_PERMISSIONS_PRODUCTION } from '@/core/extension/extension-manifest-profile'

const require = createRequire(import.meta.url)
const cleanDistPath = resolve(import.meta.dirname, '../../../scripts/clean-dist.cjs')

interface DistManifest {
  host_permissions?: string[]
  externally_connectable?: { matches?: string[] }
}

describe('clean-dist production manifest profile', () => {
  const previousNodeEnv = process.env.NODE_ENV
  let tempDir: string | undefined

  afterEach(() => {
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV
    } else {
      process.env.NODE_ENV = previousNodeEnv
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = undefined
    }
  })

  it('production host_permissions 含 r2 且与 profile PRODUCTION 一致；externally_connectable 仅 yiveno.com', () => {
    process.env.NODE_ENV = 'production'
    const { applyDistManifestHostProfile } = require(cleanDistPath) as {
      applyDistManifestHostProfile: (path: string) => void
    }

    tempDir = mkdtempSync(join(tmpdir(), 'yiveno-clean-dist-'))
    const manifestPath = join(tempDir, 'manifest.json')
    const seed: DistManifest = {
      host_permissions: [
        'http://localhost:8787/*',
        'https://api.yiveno.com/*',
        'https://*.r2.cloudflarestorage.com/*',
        'http://*/*',
        'https://*/*'
      ],
      externally_connectable: {
        matches: [
          'https://yiveno.com/*',
          'https://www.yiveno.com/*',
          'https://yiveno.cn/*',
          'https://www.yiveno.cn/*',
          'http://localhost:3001/*',
          'https://localhost:3001/*',
          'http://localhost:3002/*',
          'https://localhost:3002/*'
        ]
      }
    }
    writeFileSync(manifestPath, `${JSON.stringify(seed, null, 2)}\n`, 'utf8')

    applyDistManifestHostProfile(manifestPath)

    const next = JSON.parse(readFileSync(manifestPath, 'utf8')) as DistManifest
    expect(next.host_permissions).toEqual([...EXTENSION_CWS_HOST_PERMISSIONS_PRODUCTION])
    expect(next.host_permissions).toContain('https://*.r2.cloudflarestorage.com/*')
    expect(next.host_permissions).not.toContain('http://localhost:8787/*')
    expect(next.externally_connectable?.matches).toEqual([
      'https://yiveno.com/*',
      'https://www.yiveno.com/*'
    ])
    const matches = next.externally_connectable?.matches ?? []
    expect(matches.filter(m => m.includes('localhost')).length).toBe(0)
    expect(matches.filter(m => m.includes('yiveno.cn')).length).toBe(0)
  })

  it('非 production 不改写 manifest', () => {
    process.env.NODE_ENV = 'development'
    const { applyDistManifestHostProfile } = require(cleanDistPath) as {
      applyDistManifestHostProfile: (path: string) => void
    }

    tempDir = mkdtempSync(join(tmpdir(), 'yiveno-clean-dist-'))
    const manifestPath = join(tempDir, 'manifest.json')
    const seed: DistManifest = {
      host_permissions: ['http://localhost:8787/*'],
      externally_connectable: {
        matches: ['http://localhost:3001/*', 'https://yiveno.com/*']
      }
    }
    writeFileSync(manifestPath, `${JSON.stringify(seed, null, 2)}\n`, 'utf8')

    applyDistManifestHostProfile(manifestPath)

    const next = JSON.parse(readFileSync(manifestPath, 'utf8')) as DistManifest
    expect(next).toEqual(seed)
  })
})
