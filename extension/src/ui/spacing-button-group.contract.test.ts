/**
 * 间距标准契约：相邻按钮须 AppButtonGroup；原语禁借布局类。
 * 红绿探针 + 全仓扫描；豁免须登记理由。
 * 扫描逻辑留在本测试文件（含 node 类型；勿放 app tsconfig 生产源）。
 */
import { createRequire } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const vueEslintParser = require('vue-eslint-parser') as {
  parse: (
    code: string,
    options: Record<string, unknown>
  ) => { templateBody?: VueTemplateBody | null }
}
const tsParser = require('@typescript-eslint/parser')

const REPO_ROOT = join(import.meta.dirname, '../../..')
const EXTENSION_SRC = join(REPO_ROOT, 'extension/src')

const BUTTON_TAGS = new Set(['AppButton', 'AppIconButton'])
const PRIMITIVE_TAGS = new Set([
  'AppCheckbox',
  'AppRadioGroup',
  'AppInput',
  'AppTextarea',
  'AppSwitch',
  'AppButton'
])

/** 借行 padding / 排布的布局类（命中即 B） */
const LAYOUT_CLASS_RE =
  /\b(settings-field-row|settings-field-row__value|settings-field-row__label|settings-field-row__hint|app-field-row)\b/

type SpacingViolation = {
  pattern: 'A' | 'B'
  file: string
  line: number
  detail: string
}

type VueLoc = { start: { line: number; column: number } }
type VueAttr = {
  directive?: boolean
  key?: {
    name?: string | { name?: string }
    argument?: { type?: string; name?: string }
  }
  value?: { type?: string; value?: string; range?: [number, number] }
  range?: [number, number]
}
type VueElement = {
  type: 'VElement'
  rawName: string
  startTag?: { attributes?: VueAttr[] }
  children?: Array<VueElement | { type: string }>
  loc: VueLoc
}
type VueTemplateBody = {
  children?: Array<VueElement | { type: string }>
}

/**
 * Pattern A/B 豁免清单（每条须写清理由；新增命中优先改原语，勿堆豁免）。
 */
export const SPACING_AB_ALLOWLIST: ReadonlyArray<{
  /** 相对仓根 */
  file: string
  pattern: 'A' | 'B'
  /** 可选：限制行号；缺省则该文件该 pattern 全豁免 */
  line?: number
  reason: string
}> = [
  {
    file: 'extension/src/ui/AppPageHeader.vue',
    pattern: 'A',
    reason:
      '页头导航图标簇（.app-page-header__nav-group）自管 gap:--space-2xs（热区 32；2-101-10）；非文本按钮组，包 AppButtonGroup 会改页头 DOM 壳'
  },
  {
    file: 'extension/src/pages/detail/Detail.vue',
    pattern: 'A',
    line: 1106,
    reason:
      '页头标题行 .detail-title-actions：编辑/删除两枚 AppIconButton；gap 已由该容器 --space-xs 承担，包 AppButtonGroup 无间距收益且会改页头 DOM 壳'
  },
  {
    file: 'extension/src/pages/detail/Detail.vue',
    pattern: 'A',
    line: 1663,
    reason:
      '摘录正文下 .detail-excerpt-copy-row：复制↔回到原文；gap 已由该容器 --space-2xs 承担（2-101-10），包 AppButtonGroup 无间距收益'
  },
  {
    file: 'extension/src/pages/detail/Detail.vue',
    pattern: 'A',
    line: 1674,
    reason:
      '摘录正文下 .detail-excerpt-copy-row：回到原文↔关闭；同簇第三钮，理由同上（2-101-9 增 locate 后相邻对）'
  }
]

function walkVueFiles(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) {
      walkVueFiles(p, out)
    } else if (ent.name.endsWith('.vue')) {
      out.push(p)
    }
  }
  return out
}

function parseVue(source: string) {
  return vueEslintParser.parse(source, {
    sourceType: 'module',
    ecmaVersion: 'latest',
    parser: { ts: tsParser, js: 'espree' }
  })
}

function directiveName(attr: VueAttr): string | null {
  if (!attr.directive) return null
  const name = attr.key?.name
  if (typeof name === 'string') return name
  if (name && typeof name === 'object' && typeof name.name === 'string') return name.name
  return null
}

function hasDirective(node: VueElement, name: string): boolean {
  return (node.startTag?.attributes ?? []).some(attr => directiveName(attr) === name)
}

/** v-if / v-else-if 链上下一项为 else-if/else → 互斥，不算同屏相邻 */
function isMutuallyExclusivePair(a: VueElement, b: VueElement): boolean {
  const aBranch = hasDirective(a, 'if') || hasDirective(a, 'else-if')
  const bCont = hasDirective(b, 'else-if') || hasDirective(b, 'else')
  return aBranch && bCont
}

/** `<template #actions>` / `v-slot:actions`：由 AppModal 宿主 AppButtonGroup 统一 gap */
function isActionsSlotTemplate(node: VueElement): boolean {
  if (node.rawName !== 'template') return false
  for (const attr of node.startTag?.attributes ?? []) {
    if (directiveName(attr) !== 'slot') continue
    const arg = attr.key?.argument
    if (arg && arg.type === 'VIdentifier' && arg.name === 'actions') return true
  }
  return false
}

function classText(node: VueElement, src: string): string {
  let out = ''
  for (const attr of node.startTag?.attributes ?? []) {
    const keyName = attr.key?.name
    if (keyName === 'class' && !attr.directive) {
      if (attr.value?.type === 'VLiteral' && typeof attr.value.value === 'string') {
        out += ` ${attr.value.value}`
      } else if (attr.value?.range) {
        out += ` ${src.slice(attr.value.range[0], attr.value.range[1])}`
      }
    }
    if (directiveName(attr) === 'bind' && attr.key?.argument?.name === 'class' && attr.range) {
      out += ` ${src.slice(attr.range[0], attr.range[1])}`
    }
  }
  return out
}

function elementChildren(node: VueElement): VueElement[] {
  return (node.children ?? []).filter((c): c is VueElement => c.type === 'VElement')
}

function visit(node: VueElement, src: string, file: string, violations: SpacingViolation[]): void {
  if (PRIMITIVE_TAGS.has(node.rawName)) {
    const cls = classText(node, src)
    if (LAYOUT_CLASS_RE.test(cls)) {
      violations.push({
        pattern: 'B',
        file,
        line: node.loc.start.line,
        detail: `${node.rawName} class 含布局类：${cls.trim().slice(0, 80)}`
      })
    }
  }

  const kids = elementChildren(node)
  if (node.rawName !== 'AppButtonGroup' && !isActionsSlotTemplate(node)) {
    for (let i = 0; i < kids.length - 1; i++) {
      const a = kids[i]
      const b = kids[i + 1]
      if (!a || !b) continue
      if (!BUTTON_TAGS.has(a.rawName) || !BUTTON_TAGS.has(b.rawName)) continue
      if (isMutuallyExclusivePair(a, b)) continue
      violations.push({
        pattern: 'A',
        file,
        line: a.loc.start.line,
        detail: `parent=${node.rawName} ${a.rawName}+${b.rawName} @${b.loc.start.line}`
      })
    }
  }

  for (const child of kids) {
    visit(child, src, file, violations)
  }
}

function scanVueSource(source: string, fileRel: string): SpacingViolation[] {
  const violations: SpacingViolation[] = []
  let ast: { templateBody?: VueTemplateBody | null }
  try {
    ast = parseVue(source)
  } catch {
    return violations
  }
  if (!ast.templateBody) return violations

  const top = (ast.templateBody.children ?? []).filter(
    (c): c is VueElement => c.type === 'VElement'
  )
  for (let i = 0; i < top.length - 1; i++) {
    const a = top[i]
    const b = top[i + 1]
    if (!a || !b) continue
    if (!BUTTON_TAGS.has(a.rawName) || !BUTTON_TAGS.has(b.rawName)) continue
    if (isMutuallyExclusivePair(a, b)) continue
    violations.push({
      pattern: 'A',
      file: fileRel,
      line: a.loc.start.line,
      detail: `parent=template ${a.rawName}+${b.rawName} @${b.loc.start.line}`
    })
  }
  for (const el of top) {
    visit(el, source, fileRel, violations)
  }
  return violations
}

function scanExtensionVueFiles(extensionSrcAbs: string, repoRootAbs: string): SpacingViolation[] {
  const all: SpacingViolation[] = []
  for (const abs of walkVueFiles(extensionSrcAbs)) {
    const rel = relative(repoRootAbs, abs).split('\\').join('/')
    const src = readFileSync(abs, 'utf8')
    all.push(...scanVueSource(src, rel))
  }
  return all
}

function isAllowlisted(v: SpacingViolation): boolean {
  return SPACING_AB_ALLOWLIST.some(entry => {
    if (entry.file !== v.file || entry.pattern !== v.pattern) return false
    if (entry.line != null && entry.line !== v.line) return false
    return true
  })
}

const RED_A = `<template>
  <div class="row">
    <AppButton type="button">A</AppButton>
    <AppButton type="button">B</AppButton>
  </div>
</template>
`

const GREEN_A = `<template>
  <AppButtonGroup>
    <AppButton type="button">A</AppButton>
    <AppButton type="button">B</AppButton>
  </AppButtonGroup>
</template>
`

const RED_B = `<template>
  <AppCheckbox v-model="on" class="settings-field-row">label</AppCheckbox>
</template>
<script setup lang="ts">
const on = false
</script>
`

const GREEN_B = `<template>
  <AppFieldRow :label="'x'">
    <template #value>
      <AppCheckbox v-model="on" aria-label="x" />
    </template>
  </AppFieldRow>
</template>
<script setup lang="ts">
const on = false
</script>
`

describe('间距标准 · 按钮组 / 原语布局类', () => {
  it('豁免清单每条有充分理由', () => {
    for (const entry of SPACING_AB_ALLOWLIST) {
      expect(entry.reason.length, entry.file).toBeGreaterThan(12)
      expect(['A', 'B']).toContain(entry.pattern)
    }
  })

  it('红灯 A：同容器相邻 AppButton 无 AppButtonGroup', () => {
    const hits = scanVueSource(RED_A, 'extension/src/pages/probe/SpacingRedA.vue')
    expect(hits.some(v => v.pattern === 'A')).toBe(true)
  })

  it('绿灯 A：经 AppButtonGroup 包裹', () => {
    const hits = scanVueSource(GREEN_A, 'extension/src/pages/probe/SpacingGreenA.vue')
    expect(hits.filter(v => v.pattern === 'A')).toEqual([])
  })

  it('红灯 B：AppCheckbox 借 settings-field-row', () => {
    expect(LAYOUT_CLASS_RE.test('settings-field-row')).toBe(true)
    const hits = scanVueSource(RED_B, 'extension/src/pages/probe/SpacingRedB.vue')
    expect(hits.some(v => v.pattern === 'B')).toBe(true)
  })

  it('绿灯 B：原语不带布局类', () => {
    const hits = scanVueSource(GREEN_B, 'extension/src/pages/probe/SpacingGreenB.vue')
    expect(hits.filter(v => v.pattern === 'B')).toEqual([])
  })

  it('互斥 v-if/v-else-if 不算相邻 A', () => {
    const src = `<template>
  <div>
    <AppButton v-if="a" type="button">A</AppButton>
    <AppButton v-else-if="b" type="button">B</AppButton>
  </div>
</template>`
    const hits = scanVueSource(src, 'extension/src/pages/probe/SpacingExclusive.vue')
    expect(hits.filter(v => v.pattern === 'A')).toEqual([])
  })

  it('AppModal #actions 槽内相邻按钮豁免（宿主 AppButtonGroup）', () => {
    const src = `<template>
  <AppModal :open="true" title="t">
    <template #actions>
      <AppButton type="button">Cancel</AppButton>
      <AppButton type="button">OK</AppButton>
    </template>
  </AppModal>
</template>`
    const hits = scanVueSource(src, 'extension/src/pages/probe/SpacingActions.vue')
    expect(hits.filter(v => v.pattern === 'A')).toEqual([])
  })

  it('全仓扫描：未豁免命中必须为空', () => {
    const all = scanExtensionVueFiles(EXTENSION_SRC, REPO_ROOT)
    const unexcused = all.filter(v => !isAllowlisted(v))
    expect(
      unexcused,
      unexcused.map(v => `${v.pattern} ${v.file}:${v.line} ${v.detail}`).join('\n')
    ).toEqual([])
  })
})
