/**
 * bun tests/eval/rag-memorysim/scripts/run-posting-miss-classify-3b.mjs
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
  const mod = await server.ssrLoadModule('/tests/eval/rag-memorysim/posting-miss-classify-3b.ts')
  mod.runPostingMissClassify3b()
} finally {
  await server.close()
}
