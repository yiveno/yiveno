/**
 * 冻结 validation-2026-12-07-v2（零 LLM；仅重生负例短式）。
 * bun tests/eval/rag-memorysim/scripts/build-validation-2026-12-07-v2.mjs
 */
import { createServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const repoRoot = resolve(root, '..')

const server = await createServer({
  configFile: false,
  root,
  resolve: { alias: [{ find: '@', replacement: resolve(root, 'src') }] },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const mod = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/validation-2026-12-07-v2.ts'
  )
  const { clues, manifest } = mod.buildValidation20261207V2Dataset({ repoRoot })
  const integrity = mod.assertValidation20261207V2Integrity()
  console.log(
    JSON.stringify(
      {
        clueCount: clues.length,
        stratumCounts: manifest.stratumCounts,
        cluesSha256: manifest.cluesSha256,
        negativeQuality: manifest.negativeQuality,
        integrity,
        holdoutExcluded: manifest.holdoutExcluded,
        generationMethod: manifest.generationMethod,
        sourcePack: manifest.sourcePack
      },
      null,
      2
    )
  )
} finally {
  await server.close()
}
