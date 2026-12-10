#!/usr/bin/env bun
/**
 * ES-1 轻门禁：allowlist ≤10；红绿探针在
 * extension/src/infrastructure/ui/es1-vue-template-redlines.contract.test.ts（规则单测留仓）。
 */
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { ES1_ALLOWLIST } = await import(
  pathToFileURL(join(root, 'eslint/yiveno-vue-template-redlines.mjs')).href
)

if (!Array.isArray(ES1_ALLOWLIST)) {
  throw new Error('ES1_ALLOWLIST 缺失')
}
if (ES1_ALLOWLIST.length > 10) {
  throw new Error(`ES-1 allowlist 超过 10 条（${ES1_ALLOWLIST.length}），须停批裁决`)
}
for (const entry of ES1_ALLOWLIST) {
  if (!entry.file || !entry.reason || !Array.isArray(entry.rules) || entry.rules.length === 0) {
    throw new Error(`ES-1 allowlist 条目不完整：${JSON.stringify(entry)}`)
  }
}

console.log(
  `✅ ES-1 allowlist ok（${ES1_ALLOWLIST.length} 条；红绿见 es1-vue-template-redlines.contract.test.ts）`
)
