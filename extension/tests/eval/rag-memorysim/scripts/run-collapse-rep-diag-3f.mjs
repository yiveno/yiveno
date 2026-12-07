/**
 * AG-OPT-03 Batch 3F 按线索贴合选折叠代表 · 离线诊断入口。
 * bun tests/eval/rag-memorysim/scripts/run-collapse-rep-diag-3f.mjs
 */
import { createServer } from 'vite'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const root = resolve(scriptDir, '../../../..')
const stubs = resolve(root, 'tests/eval/rag-memorysim/stubs')

if (!process.env.NODE_EXTRA_CA_CERTS) {
  const systemCa = '/etc/ssl/cert.pem'
  if (existsSync(systemCa)) process.env.NODE_EXTRA_CA_CERTS = systemCa
}

if (!globalThis.chrome) {
  const mem = new Map()
  globalThis.chrome = {
    storage: {
      local: {
        get: async key => (typeof key === 'string' ? { [key]: mem.get(key) } : {}),
        set: async obj => {
          for (const [k, v] of Object.entries(obj ?? {})) mem.set(k, v)
        },
        remove: async key => {
          for (const k of Array.isArray(key) ? key : [key]) mem.delete(k)
        }
      }
    },
    i18n: {
      getMessage: (k, subs) => (Array.isArray(subs) ? `${k}:${subs.join(',')}` : k)
    },
    runtime: { id: 'rag-memorysim-eval', lastError: undefined }
  }
}

const server = await createServer({
  configFile: false,
  root,
  resolve: {
    alias: [
      {
        find: '@/application/memory/memory-item-service',
        replacement: resolve(stubs, 'eval-memory-item-service.ts')
      },
      {
        find: '@/infrastructure/identity/worker-api-access-token',
        replacement: resolve(stubs, 'eval-auth-token.ts')
      },
      {
        find: '@/infrastructure/ai/embed-api-client',
        replacement: resolve(stubs, 'eval-embed-api.ts')
      },
      {
        find: '@/infrastructure/ai/hosted-quota-api-client',
        replacement: resolve(stubs, 'eval-hosted-quota.ts')
      },
      {
        find: '@/infrastructure/storage/chrome-storage-local',
        replacement: resolve(stubs, 'eval-chrome-storage-local.ts')
      },
      {
        find: '@/infrastructure/browser/browser-online',
        replacement: resolve(stubs, 'eval-browser-online.ts')
      },
      {
        find: '@/application/recall/load-link-status-hints',
        replacement: resolve(stubs, 'eval-link-status.ts')
      },
      {
        find: '@/infrastructure/storage/recall-outcome-pairs-storage',
        replacement: resolve(stubs, 'eval-outcome-pairs.ts')
      },
      {
        find: '@/application/auth/request-anonymous-session-for-cloud',
        replacement: resolve(stubs, 'eval-anonymous-session.ts')
      },
      {
        find: '@/core/recall/understand/complete-recall-framing-nlg',
        replacement: resolve(stubs, 'eval-framing-nlg.ts')
      },
      {
        find: '@/application/recall/create-recall-flow-trace',
        replacement: resolve(stubs, 'eval-recall-flow-trace.ts')
      },
      {
        find: '@/core/dreaming/dreaming-constants',
        replacement: resolve(stubs, 'eval-dreaming-constants.ts')
      },
      {
        find: '@/infrastructure/indexeddb/memory-notes-repository',
        replacement: resolve(stubs, 'eval-memory-notes-repository.ts')
      },
      {
        find: '@/infrastructure/indexeddb/memory-notes-meta-repository',
        replacement: resolve(stubs, 'eval-memory-notes-meta-repository.ts')
      },
      {
        find: '@/infrastructure/indexeddb/memory-note-embedding-repository',
        replacement: resolve(stubs, 'eval-memory-note-embedding-repository.ts')
      },
      {
        find: '@/infrastructure/identity/local-profile-service',
        replacement: resolve(stubs, 'eval-local-profile-service.ts')
      },
      { find: '@', replacement: resolve(root, 'src') }
    ]
  },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const mod = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/collapse-rep-diag-3f.ts'
  )
  const summary = await mod.runCollapseRepDiag3f()
  console.log(JSON.stringify(summary, null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}

if (process.exitCode && process.exitCode !== 0) process.exit(process.exitCode)
