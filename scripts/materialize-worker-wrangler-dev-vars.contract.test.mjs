import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, test } from 'bun:test'

const originalEnv = process.env

describe('materializeWorkerWranglerDevVars', () => {
  /** @type {string | null} */
  let previousWorkerDevVarsPath = null

  afterEach(() => {
    process.env = originalEnv
    if (previousWorkerDevVarsPath !== null) {
      process.env.YIVENO_WORKER_DEV_VARS_PATH = previousWorkerDevVarsPath
    } else {
      delete process.env.YIVENO_WORKER_DEV_VARS_PATH
    }
  })

  test('追加缺失 WORKER 闭集键名且不重复已有行', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'yiveno-wrangler-dev-vars-'))
    const devVarsPath = path.join(dir, '.dev.vars')
    writeFileSync(devVarsPath, '# optional\nAI_DREAMING_FREE_DAILY_CAP="1"\n', { mode: 0o600 })

    previousWorkerDevVarsPath = process.env.YIVENO_WORKER_DEV_VARS_PATH
    process.env.YIVENO_WORKER_DEV_VARS_PATH = devVarsPath

    const { materializeWorkerWranglerDevVars } =
      await import('./materialize-worker-wrangler-dev-vars.mjs')

    const result = materializeWorkerWranglerDevVars({
      SUPABASE_SERVICE_ROLE_KEY: 'role-test-value',
      DODO_PAYMENTS_API_KEY: 'dodo-test'
    })
    expect(result.wrote).toBe(true)
    expect(result.addedKeys).toContain('SUPABASE_SERVICE_ROLE_KEY')

    const text = readFileSync(devVarsPath, 'utf8')
    expect(text).toContain('AI_DREAMING_FREE_DAILY_CAP')
    expect(text).toContain('SUPABASE_SERVICE_ROLE_KEY=')
    expect(text).toContain('"role-test-value"')
    expect((text.match(/SUPABASE_SERVICE_ROLE_KEY=/g) || []).length).toBe(1)
    chmodSync(devVarsPath, 0o600)
  })
})
