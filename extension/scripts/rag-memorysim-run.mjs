/**
 * Vite SSR 加载 rag-memorysim；alias 掉 IDB / chrome / framing polish / 鉴权配额。
 * TLS：与 user-sim:real 同源，注入系统 CA。
 * E3：`--phase run-holdout` 加载 clues-holdout（默认 `run-dev` 行为不变）。
 */
import { createServer } from 'vite'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const root = resolve(scriptDir, '..')
const stubs = resolve(root, 'tests/eval/rag-memorysim/stubs')

if (!process.env.NODE_EXTRA_CA_CERTS) {
  const systemCa = '/etc/ssl/cert.pem'
  if (existsSync(systemCa)) {
    process.env.NODE_EXTRA_CA_CERTS = systemCa
  }
}

/** Node 无 chrome：最小 storage polyfill（部分未 alias 的路径兜底）。 */
if (!globalThis.chrome) {
  const mem = new Map()
  globalThis.chrome = {
    storage: {
      local: {
        get: async key => {
          if (typeof key === 'string') return { [key]: mem.get(key) }
          return {}
        },
        set: async obj => {
          for (const [k, v] of Object.entries(obj ?? {})) mem.set(k, v)
        },
        remove: async key => {
          const keys = Array.isArray(key) ? key : [key]
          for (const k of keys) mem.delete(k)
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
  const mod = await server.ssrLoadModule('/tests/eval/rag-memorysim/run.ts')
  await mod.runRagMemorysimCli()
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode)
}
