/**
 * ES-1 红绿探针 + allowlist（规则单测留仓；vue-eslint-parser AST，不依赖 tsconfig）。
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const vueEslintParser = require('vue-eslint-parser')
const tsParser = require('@typescript-eslint/parser')

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const pluginMod = await import(
  pathToFileURL(join(REPO_ROOT, 'eslint/yiveno-vue-template-redlines.mjs')).href
)
const { ES1_ALLOWLIST, collectEs1Violations } = pluginMod

function parseVue(source: string) {
  return vueEslintParser.parse(source, {
    sourceType: 'module',
    ecmaVersion: 'latest',
    parser: { ts: tsParser, js: 'espree' }
  })
}

function violationKeys(source: string, filename: string): string[] {
  const ast = parseVue(source)
  if (!ast.templateBody) return []
  return collectEs1Violations(ast.templateBody, filename).map((v: { ruleKey: string }) => v.ruleKey)
}

const BAD = `<template>
  <div @click="noop">
    <input type="text" />
    <!-- HTML5 会把 div 从 p  hoist；用 ul 验证 p 内块级 -->
    <p><ul><li>x</li></ul></p>
  </div>
  <div role="dialog">d</div>
  <button type="button"><button type="button">x</button></button>
</template>
<script setup lang="ts">
function noop(): void {}
</script>
`

const GOOD = `<template>
  <div @click.self="noop">
    <span>ok</span>
  </div>
</template>
<script setup lang="ts">
function noop(): void {}
</script>
`

describe('ES-1 Vue 模板红线', () => {
  it('allowlist ≤10 且每条有理由', () => {
    expect(ES1_ALLOWLIST.length).toBeLessThanOrEqual(10)
    expect(ES1_ALLOWLIST.length).toBe(3)
    for (const entry of ES1_ALLOWLIST) {
      expect(entry.reason.length).toBeGreaterThan(8)
      expect(entry.rules.length).toBeGreaterThan(0)
    }
  })

  it('红灯：裸 input / 容器 click / role=dialog / 嵌套 button / p 内块级', () => {
    const keys = violationKeys(BAD, 'extension/src/pages/probe/Es1Red.vue')
    expect(keys).toContain('no-bare-input')
    expect(keys).toContain('no-container-click')
    expect(keys).toContain('no-role-dialog')
    expect(keys).toContain('no-nested-button')
    expect(keys).toContain('no-p-block-child')
  })

  it('绿灯：@click.self 容器合规', () => {
    expect(violationKeys(GOOD, 'extension/src/pages/probe/Es1Green.vue')).toEqual([])
  })

  it('allowlist：隐藏 file input 不报', () => {
    const src = `<template><input type="file" class="settings-file-input" /></template>`
    const keys = violationKeys(
      src,
      'extension/src/pages/settings/SettingsThirdPartySourceGroup.vue'
    )
    expect(keys).not.toContain('no-bare-input')
  })
})
