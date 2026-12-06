/**
 * 冻结 validation-2026-12-07（零 LLM）。
 * bun tests/eval/rag-memorysim/scripts/build-validation-2026-12-07.mjs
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
    '/tests/eval/rag-memorysim/validation-2026-12-07.ts'
  )
  const { clues, manifest } = mod.buildValidation20261207Dataset({ repoRoot })
  const integrity = mod.assertValidation20261207Integrity()
  console.log(
    JSON.stringify(
      {
        clueCount: clues.length,
        stratumCounts: manifest.stratumCounts,
        cluesSha256: manifest.cluesSha256,
        integrity,
        holdoutExcluded: manifest.holdoutExcluded,
        generationMethod: manifest.generationMethod
      },
      null,
      2
    )
  )
} finally {
  await server.close()
}
