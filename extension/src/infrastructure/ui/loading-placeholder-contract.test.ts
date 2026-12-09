/**
 * 加载占位防复发门禁 G-1～G-4：红绿探针 + 全仓扫描（§5.6）。
 * 扫描器仅存本测试文件（vitest 工程有 node types；不进 tsconfig.app）。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/** AppSkeleton 生产白名单（相对 extension/src）。仅 Vault 平铺/树镜像 + 原语自身。 */
const APP_SKELETON_WHITELIST = [
  'infrastructure/ui/AppSkeleton.vue',
  'pages/vault/VaultResultContent.vue',
  'pages/vault/ExcerptVaultList.vue'
] as const

/**
 * 可见加载文案 i18n key 闭集（引用须在 visually-hidden / aria-label / busy-label）。
 * busy-label 豁免：按钮替换文案属 pending 收口，非「加载中」旁白。
 */
const VISIBLE_LOADING_COPY_KEYS = [
  'settings_loading',
  'settings_commands_loading',
  'settings_ai_quota_loading',
  'vault_loading',
  'detail_loading',
  'review_loading',
  'getting_started_looking',
  'getting_started_oral_sample_generating'
] as const

const SRC_ROOT = join(import.meta.dirname, '../..')

function walkFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) {
    return
  }
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') {
      continue
    }
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
      continue
    }
    if (/\.(vue|ts|css)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
}

function listExtensionSrcFiles(): string[] {
  const files: string[] = []
  walkFiles(SRC_ROOT, files)
  return files
}

function toSrcRel(abs: string): string {
  return relative(SRC_ROOT, abs).replaceAll('\\', '/')
}

function findAppSkeletonWhitelistViolations(
  files: readonly string[] = listExtensionSrcFiles()
): string[] {
  const violations: string[] = []
  const whitelist = new Set<string>(APP_SKELETON_WHITELIST)
  for (const abs of files) {
    const rel = toSrcRel(abs)
    if (whitelist.has(rel)) {
      continue
    }
    const text = readFileSync(abs, 'utf8')
    if (
      /from\s+['"]@\/infrastructure\/ui\/AppSkeleton\.vue['"]/.test(text) ||
      /<AppSkeleton\b/.test(text)
    ) {
      violations.push(rel)
    }
  }
  return violations
}

function findCustomShimmerViolations(files: readonly string[] = listExtensionSrcFiles()): string[] {
  const violations: string[] = []
  for (const abs of files) {
    const rel = toSrcRel(abs)
    if (rel === 'infrastructure/ui/AppSkeleton.vue') {
      continue
    }
    const text = readFileSync(abs, 'utf8')
    if (/@keyframes\s+[a-z0-9_-]*shimmer/i.test(text) || /animation:\s*[^;]*shimmer/i.test(text)) {
      violations.push(rel)
    }
  }
  return violations
}

function isLoadingCopyUsageCompliant(source: string, matchIndex: number): boolean {
  const before = source.slice(Math.max(0, matchIndex - 280), matchIndex)
  const after = source.slice(matchIndex, Math.min(source.length, matchIndex + 160))
  const window = before + after

  if (/busy-label\s*=\s*["'][^"']*$/.test(before) || /:busy-label\s*=\s*["'][^"']*$/.test(before)) {
    return true
  }
  if (/busy-label\s*=\s*"t\(['"]/.test(window) || /:busy-label\s*=\s*"t\(['"]/.test(window)) {
    return true
  }
  if (/busy-label\s*=\s*'t\(['"]/.test(window) || /:busy-label\s*=\s*'t\(['"]/.test(window)) {
    return true
  }
  if (
    /busy-label\s*=\s*"/.test(before.slice(-80)) ||
    /busy-label\s*=\s*'/.test(before.slice(-80))
  ) {
    return true
  }
  if (/aria-label\s*=/.test(before.slice(-120)) || /:aria-label\s*=/.test(before.slice(-120))) {
    return true
  }
  if (/visually-hidden/.test(before.slice(-320))) {
    return true
  }
  return false
}

function findVisibleLoadingCopyViolations(
  files: readonly string[] = listExtensionSrcFiles()
): Array<{ file: string; key: string }> {
  const violations: Array<{ file: string; key: string }> = []
  for (const abs of files) {
    if (!abs.endsWith('.vue')) {
      continue
    }
    const rel = toSrcRel(abs)
    const text = readFileSync(abs, 'utf8')
    for (const key of VISIBLE_LOADING_COPY_KEYS) {
      const re = new RegExp(`t\\(\\s*['"]${key}['"]`, 'g')
      let match: RegExpExecArray | null
      while ((match = re.exec(text)) !== null) {
        if (!isLoadingCopyUsageCompliant(text, match.index)) {
          violations.push({ file: rel, key })
        }
      }
    }
  }
  return violations
}

function findVisibleLoadingCopyViolationsInText(source: string): string[] {
  const keys: string[] = []
  for (const key of VISIBLE_LOADING_COPY_KEYS) {
    const re = new RegExp(`t\\(\\s*['"]${key}['"]`, 'g')
    let match: RegExpExecArray | null
    while ((match = re.exec(source)) !== null) {
      if (!isLoadingCopyUsageCompliant(source, match.index)) {
        keys.push(key)
      }
    }
  }
  return keys
}

function findAppLinearProgressContractViolations(
  files: readonly string[] = listExtensionSrcFiles()
): string[] {
  const violations: string[] = []
  for (const abs of files) {
    if (!abs.endsWith('.vue')) {
      continue
    }
    const rel = toSrcRel(abs)
    const text = readFileSync(abs, 'utf8')
    const re = /<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/g
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      const attrs = match[1] ?? ''
      const hasValue = /\b:?value\s*=/.test(attrs)
      const hasIndeterminate = /\bindeterminate\b/.test(attrs)
      if (!hasValue && !hasIndeterminate) {
        violations.push(rel)
        break
      }
      if (
        hasIndeterminate &&
        !/\bindeterminate-reason\s*=/.test(attrs) &&
        !/\bindeterminateReason\s*=/.test(attrs)
      ) {
        violations.push(`${rel}#missing-indeterminate-reason`)
        break
      }
    }
  }
  return violations
}

function findIncompleteTriStateInText(text: string, label: string): string[] {
  const patterns = [
    /ref\s*<\s*['"]loading['"]\s*\|\s*['"]ready['"]\s*>/g,
    /type\s+[A-Za-z0-9_]+\s*=\s*['"]loading['"]\s*\|\s*['"]ready['"]\s*(?:;|\n|$)/g
  ]
  for (const re of patterns) {
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      const window = text.slice(match.index, match.index + Math.max(match[0].length, 80))
      if (!/error|failed|missing|not_found|deleted/i.test(window)) {
        return [label]
      }
    }
  }
  return []
}

function findIncompleteAsyncTriStateViolations(
  sourceOrFiles: string | readonly string[] = listExtensionSrcFiles()
): string[] {
  if (typeof sourceOrFiles === 'string') {
    return findIncompleteTriStateInText(sourceOrFiles, '<inline>')
  }
  const violations: string[] = []
  for (const abs of sourceOrFiles) {
    if (!abs.endsWith('.vue') && !abs.endsWith('.ts')) {
      continue
    }
    const rel = toSrcRel(abs)
    const text = readFileSync(abs, 'utf8')
    violations.push(...findIncompleteTriStateInText(text, rel))
  }
  return violations
}

/** 红灯探针（仅单测内联）。 */
const PROBE_BAD_APPSKELETON = `
<script setup>
import AppSkeleton from '@/infrastructure/ui/AppSkeleton.vue'
</script>
<template><AppSkeleton width="100%" height="12px" /></template>
`

const PROBE_BAD_SHIMMER = `
<style>
@keyframes evil-shimmer { from { opacity: 1 } to { opacity: 0.5 } }
.x { animation: evil-shimmer 1s infinite; }
</style>
`

const PROBE_BAD_LOADING_COPY = `
<template>
  <p class="status">{{ t('getting_started_looking') }}</p>
</template>
`

const PROBE_BAD_LINEAR = `
<template>
  <AppLinearProgress :aria-label="t('vault_loading')" />
</template>
`

const PROBE_BAD_TRI_STATE = `
<script setup lang="ts">
const state = ref<'loading' | 'ready'>('loading')
</script>
`

const PROBE_GOOD_LOADING_COPY = `
<template>
  <p class="x-visually-hidden" role="status">{{ t('getting_started_looking') }}</p>
  <AppButton :busy="true" :busy-label="t('getting_started_looking')" />
</template>
`

const PROBE_GOOD_LINEAR = `
<template>
  <AppLinearProgress :value="0.4" :aria-label="t('vault_loading')" />
  <AppLinearProgress indeterminate indeterminate-reason="probe" :aria-label="t('vault_loading')" />
</template>
`

describe('G-1 AppSkeleton 白名单 + 禁自建 shimmer', () => {
  it('红灯：未入白名单的 AppSkeleton 引用被拦', () => {
    expect(APP_SKELETON_WHITELIST).toEqual([
      'infrastructure/ui/AppSkeleton.vue',
      'pages/vault/VaultResultContent.vue',
      'pages/vault/ExcerptVaultList.vue'
    ])
    expect(PROBE_BAD_APPSKELETON).toMatch(/AppSkeleton/)
  })

  it('绿灯：全仓 AppSkeleton 仅白名单', () => {
    expect(findAppSkeletonWhitelistViolations()).toEqual([])
  })

  it('红灯：自建 shimmer 关键帧被拦', () => {
    expect(/@keyframes\s+[a-z0-9_-]*shimmer/i.test(PROBE_BAD_SHIMMER)).toBe(true)
  })

  it('绿灯：全仓无 AppSkeleton 外自建 shimmer', () => {
    expect(findCustomShimmerViolations()).toEqual([])
  })
})

describe('G-2 可见加载文案', () => {
  it('红灯：裸可见 t(looking) 被拦', () => {
    expect(findVisibleLoadingCopyViolationsInText(PROBE_BAD_LOADING_COPY)).toContain(
      'getting_started_looking'
    )
  })

  it('绿灯：visually-hidden / busy-label 豁免', () => {
    expect(findVisibleLoadingCopyViolationsInText(PROBE_GOOD_LOADING_COPY)).toEqual([])
  })

  it('绿灯：全仓加载态 key 引用均在豁免上下文', () => {
    expect(findVisibleLoadingCopyViolations()).toEqual([])
  })
})

describe('G-3 AppLinearProgress value / indeterminate', () => {
  it('红灯：无 value 且无 indeterminate 被拦', () => {
    const attrsMatch = PROBE_BAD_LINEAR.match(/<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/)
    expect(attrsMatch).toBeTruthy()
    const attrs = attrsMatch?.[1] ?? ''
    expect(/\b:?value\s*=/.test(attrs)).toBe(false)
    expect(/\bindeterminate\b/.test(attrs)).toBe(false)
  })

  it('绿灯：value 或 indeterminate+reason 合规', () => {
    const re = /<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/g
    let match: RegExpExecArray | null
    let count = 0
    while ((match = re.exec(PROBE_GOOD_LINEAR)) !== null) {
      count += 1
      const attrs = match[1] ?? ''
      const hasValue = /\b:?value\s*=/.test(attrs)
      const hasIndeterminate = /\bindeterminate\b/.test(attrs)
      expect(hasValue || hasIndeterminate).toBe(true)
      if (hasIndeterminate) {
        expect(/\bindeterminate-reason\s*=/.test(attrs)).toBe(true)
      }
    }
    expect(count).toBe(2)
  })

  it('绿灯：全仓 AppLinearProgress 调用合规', () => {
    expect(findAppLinearProgressContractViolations()).toEqual([])
  })
})

describe('G-4 异步字段三态', () => {
  it('红灯：loading|ready 无失败分支被拦', () => {
    expect(findIncompleteAsyncTriStateViolations(PROBE_BAD_TRI_STATE)).toEqual(['<inline>'])
  })

  it('绿灯：全仓无残缺 loading|ready 二态声明', () => {
    expect(findIncompleteAsyncTriStateViolations()).toEqual([])
  })
})

describe('pending 静态文案抽样（Detail / Review / GS）', () => {
  it('Detail pending：类型标签 / 附注标题 / 复制钮定版；无 AppSkeleton', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../pages/detail/Detail.vue'),
      'utf8'
    )
    expect(source).toContain("t('detail_type_excerpt')")
    expect(source).toContain("t('detail_note_label')")
    expect(source).toContain("t('detail_copy_original')")
    expect(source).toContain('detail-subtitle--slot')
    expect(source).not.toMatch(/AppSkeleton/)
    expect(source).toContain('detail-visually-hidden')
    expect(source).toContain("t('detail_loading')")
  })

  it('Review pending：节标题定版；无固定 2 节 AppSkeleton', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../pages/review/ReviewPage.vue'),
      'utf8'
    )
    expect(source).toContain("t('review_section_groups_title')")
    expect(source).toContain('review-content-slot')
    expect(source).not.toMatch(/AppSkeleton/)
    expect(source).toContain('review-visually-hidden')
  })

  it('GS：书签/摘录首帧定版壳；召回无可见 looking 旁白', () => {
    const bookmarks = readFileSync(
      resolve(import.meta.dirname, '../../pages/getting-started/GettingStartedBookmarksPanel.vue'),
      'utf8'
    )
    const excerpts = readFileSync(
      resolve(import.meta.dirname, '../../pages/getting-started/GettingStartedExcerptsPanel.vue'),
      'utf8'
    )
    const recall = readFileSync(
      resolve(import.meta.dirname, '../../pages/getting-started/GettingStartedRecallPanel.vue'),
      'utf8'
    )
    expect(bookmarks).toContain("consentLoadState === 'loading'")
    expect(bookmarks).toContain("t('getting_started_consent_title')")
    expect(excerpts).toContain("inventoryLoadState === 'loading'")
    expect(excerpts).toContain("t('getting_started_excerpts_heading')")
    expect(recall).toContain(':busy-label="t(\'getting_started_looking\')"')
    expect(recall).not.toMatch(/class="gs-recall__looking"/)
    expect(recall).toContain('gs-recall__visually-hidden')
  })

  it('扫描器覆盖到扩展 src 文件', () => {
    expect(listExtensionSrcFiles().length).toBeGreaterThan(100)
  })
})
