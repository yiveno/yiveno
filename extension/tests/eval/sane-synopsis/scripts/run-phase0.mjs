/**
 * Vite SSR 加载 Phase 0（@/ 别名 + eval stubs）。
 * bun ./extension/tests/eval/sane-synopsis/scripts/run-phase0.mjs
 */
import { createServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(scriptDir, '..')
const extensionRoot = resolve(probeRoot, '../../..')
const stubs = resolve(extensionRoot, 'tests/eval/behavior-ablation/stubs')

const server = await createServer({
  configFile: false,
  root: extensionRoot,
  resolve: {
    alias: [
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
        find: '@/infrastructure/storage/recall-outcome-pairs-storage',
        replacement: resolve(stubs, 'eval-outcome-pairs.ts')
      },
      { find: '@', replacement: resolve(extensionRoot, 'src') }
    ]
  },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const mod = await server.ssrLoadModule('/tests/eval/sane-synopsis/phase0/run-phase0.ts')
  const result = await mod.run()
  if (result && result.phase0GatePass === false) {
    console.log('[phase0] 天花板不足，跳过 Phase 1（由调用方决定）')
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode)
}
