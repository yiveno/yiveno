import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, test } from 'bun:test'

/**
 * dev-env sync 在 omit 钥匙串机密后须立刻 materialize，否则 extension watch 触发的 worker sync
 * 会把 worker/.dev.vars 打回无 DEEPINFRA 状态（运行中 wrangler 不热加载，但重启即 503）。
 */
describe('dev-env worker keychain materialize（契约）', () => {
  /** @type {string | null} */
  let previousWorkerDevVarsPath = null

  afterEach(() => {
    if (previousWorkerDevVarsPath !== null) {
      process.env.YIVENO_WORKER_DEV_VARS_PATH = previousWorkerDevVarsPath
    } else {
      delete process.env.YIVENO_WORKER_DEV_VARS_PATH
    }
  })

  test('sync 后 materialize 可追加 DEEPINFRA_API_KEY 键名', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'yiveno-dev-env-wrangler-'))
    const devVarsPath = path.join(dir, '.dev.vars')
    writeFileSync(
      devVarsPath,
      '# Worker Runtime (development)\nSUPABASE_URL="https://example.supabase.co"\n',
      { mode: 0o600 }
    )

    previousWorkerDevVarsPath = process.env.YIVENO_WORKER_DEV_VARS_PATH
    process.env.YIVENO_WORKER_DEV_VARS_PATH = devVarsPath

    const { materializeWorkerWranglerDevVars } =
      await import('./materialize-worker-wrangler-dev-vars.mjs')

    const result = materializeWorkerWranglerDevVars({
      DEEPINFRA_API_KEY: 'deepinfra-test-secret',
      SUPABASE_SERVICE_ROLE_KEY: 'role-test'
    })
    expect(result.wrote).toBe(true)
    expect(result.addedKeys).toContain('DEEPINFRA_API_KEY')

    const text = readFileSync(devVarsPath, 'utf8')
    expect(text).toContain('DEEPINFRA_API_KEY=')
    chmodSync(devVarsPath, 0o600)
  })
})
