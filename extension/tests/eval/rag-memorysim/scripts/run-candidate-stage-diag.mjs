/**
 * 开发集候选阶段诊断（规则 parse · 零 hosted LLM）。
 * bun tests/eval/rag-memorysim/scripts/run-candidate-stage-diag.mjs
 */
import { createServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

const server = await createServer({
  configFile: false,
  root,
  resolve: { alias: [{ find: '@', replacement: resolve(root, 'src') }] },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const mod = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/candidate-stage-diag.ts'
  )
  const { summary } = mod.runCandidateStageDiagOnDev()
  console.log(JSON.stringify(summary, null, 2))
} finally {
  await server.close()
}
