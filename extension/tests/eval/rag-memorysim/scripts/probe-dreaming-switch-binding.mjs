/**
 * 探针：Vite SSR 下 eval stub 的 export let 开关，能否被 hybrid 同名 import 读到翻后的值。
 */
import { createServer } from 'vite'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** scripts/ → rag-memorysim → eval → tests → extension */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const stubs = resolve(root, 'tests/eval/rag-memorysim/stubs')

const server = await createServer({
  configFile: false,
  root,
  resolve: {
    alias: [
      {
        find: '@/core/dreaming/dreaming-constants',
        replacement: resolve(stubs, 'eval-dreaming-constants.ts')
      },
      { find: '@', replacement: resolve(root, 'src') }
    ]
  },
  server: { middlewareMode: true },
  appType: 'custom'
})

try {
  const stub = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/stubs/eval-dreaming-constants.ts'
  )
  const reader = await server.ssrLoadModule(
    '/tests/eval/rag-memorysim/scripts/read-dreaming-switches-via-alias.ts'
  )
  const before = reader.readSwitches()
  stub.setEvalDreamingSwitches({ preferReadEnabled: true, semanticNoteMatchEnabled: true })
  const after = reader.readSwitches()
  const ok = after.preferReadEnabled === true && after.semanticNoteMatchEnabled === true
  console.log(
    JSON.stringify(
      {
        before,
        after,
        liveBindingOk: ok
      },
      null,
      2
    )
  )
  if (!ok) process.exitCode = 2
} finally {
  await server.close()
}
