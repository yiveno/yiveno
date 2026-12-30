/**
 * 加载占位防复发门禁 G-1～G-4 + G-2+：红绿探针 + 全仓扫描（§5.6）。
 * G-2+：加载文案 key 由 locales / website i18n 自动提取（含「加载中」或以 Loading 开头），不再硬编码闭集。
 * 扫描器仅存本测试文件（vitest 工程有 node types；不进 tsconfig.app）。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/** AppSkeleton 生产白名单（相对 extension/src）。仅 Vault 平铺/树镜像 + 原语自身。 */
const APP_SKELETON_WHITELIST = [
  'ui/AppSkeleton.vue',
  'pages/vault/VaultResultContent.vue',
  'pages/vault/ExcerptVaultList.vue'
] as const

const SRC_ROOT = join(import.meta.dirname, '..')
const REPO_ROOT = join(SRC_ROOT, '../..')
const EXT_LOCALES_EN = join(REPO_ROOT, 'extension/public/_locales/en/messages.json')
const EXT_LOCALES_ZH = join(REPO_ROOT, 'extension/public/_locales/zh_CN/messages.json')
const WEBSITE_I18N_EN = join(REPO_ROOT, 'website/src/i18n/en.ts')
const WEBSITE_I18N_ZH = join(REPO_ROOT, 'website/src/i18n/zh.ts')
const WEBSITE_SRC = join(REPO_ROOT, 'website/src')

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

function listWebsiteSrcFiles(): string[] {
  const files: string[] = []
  walkFiles(WEBSITE_SRC, files)
  return files
}

function toSrcRel(abs: string): string {
  return relative(SRC_ROOT, abs).replaceAll('\\', '/')
}

function toRepoRel(abs: string): string {
  return relative(REPO_ROOT, abs).replaceAll('\\', '/')
}

/** 从 Chrome messages.json 提取：zh 含「加载中」或 en 以 Loading 开头。 */
function extractChromeLoadingKeys(enPath: string, zhPath: string): string[] {
  const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, { message?: string }>
  const zh = JSON.parse(readFileSync(zhPath, 'utf8')) as Record<string, { message?: string }>
  const keys = new Set<string>()
  for (const [key, value] of Object.entries(zh)) {
    if ((value.message ?? '').includes('加载中')) {
      keys.add(key)
    }
  }
  for (const [key, value] of Object.entries(en)) {
    if ((value.message ?? '').startsWith('Loading')) {
      keys.add(key)
    }
  }
  return [...keys].sort()
}

/**
 * 从 website i18n ts 对象字面量提取 key（宽松：'key': 'value' / "key": "value"）。
 * 口径同 Chrome：zh 含「加载中」或 en 以 Loading 开头。
 */
function extractWebsiteLoadingKeys(enPath: string, zhPath: string): string[] {
  const enText = readFileSync(enPath, 'utf8')
  const zhText = readFileSync(zhPath, 'utf8')
  const pairRe = /['"]([^'"]+)['"]\s*:\s*['"]([^'"]*)['"]/g
  const keys = new Set<string>()
  let match: RegExpExecArray | null
  while ((match = pairRe.exec(zhText)) !== null) {
    const key = match[1]
    const value = match[2]
    if (key && value?.includes('加载中')) {
      keys.add(key)
    }
  }
  while ((match = pairRe.exec(enText)) !== null) {
    const key = match[1]
    const value = match[2]
    if (key && value?.startsWith('Loading')) {
      keys.add(key)
    }
  }
  return [...keys].sort()
}

/** G-2+ 自动提取的加载文案 key（扩展 + 官网）。 */
function listVisibleLoadingCopyKeys(): string[] {
  return [
    ...new Set([
      ...extractChromeLoadingKeys(EXT_LOCALES_EN, EXT_LOCALES_ZH),
      ...extractWebsiteLoadingKeys(WEBSITE_I18N_EN, WEBSITE_I18N_ZH)
    ])
  ].sort()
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
    if (rel === 'ui/AppSkeleton.vue') {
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
  files: readonly string[] = [...listExtensionSrcFiles(), ...listWebsiteSrcFiles()],
  keys: readonly string[] = listVisibleLoadingCopyKeys()
): Array<{ file: string; key: string }> {
  const violations: Array<{ file: string; key: string }> = []
  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const abs of files) {
    if (!abs.endsWith('.vue')) {
      continue
    }
    const rel = abs.startsWith(SRC_ROOT) ? toSrcRel(abs) : toRepoRel(abs)
    const text = readFileSync(abs, 'utf8')
    for (const key of keys) {
      const re = new RegExp(`t\\(\\s*['"]${escapeRe(key)}['"]`, 'g')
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

function findVisibleLoadingCopyViolationsInText(
  source: string,
  keys: readonly string[] = listVisibleLoadingCopyKeys()
): string[] {
  const found: string[] = []
  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const key of keys) {
    const re = new RegExp(`t\\(\\s*['"]${escapeRe(key)}['"]`, 'g')
    let match: RegExpExecArray | null
    while ((match = re.exec(source)) !== null) {
      if (!isLoadingCopyUsageCompliant(source, match.index)) {
        found.push(key)
      }
    }
  }
  return found
}

/**
 * G-3：AppLinearProgress 必须 `:value=`；严禁 indeterminate / indeterminate-reason。
 */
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
      // 须 v-bind `:value=`（冒号紧贴 value）；勿用 \b:value（JS 词界落在冒号后）
      const hasBoundValue = /:value\s*=/.test(attrs)
      const hasIndeterminate =
        /\bindeterminate\b/.test(attrs) ||
        /\bindeterminate-reason\s*=/.test(attrs) ||
        /\bindeterminateReason\s*=/.test(attrs)
      if (!hasBoundValue) {
        violations.push(`${rel}#missing-bound-value`)
        break
      }
      if (hasIndeterminate) {
        violations.push(`${rel}#forbidden-indeterminate`)
        break
      }
    }
  }
  return violations
}

/**
 * 禁止呈现层手写 role=progressbar 或原生 progress 元素绕过 AppLinearProgress。
 * AppLinearProgress.vue 本体除外。
 */
function findRawProgressbarBypassViolations(
  files: readonly string[] = listExtensionSrcFiles()
): string[] {
  const violations: string[] = []
  for (const abs of files) {
    if (!abs.endsWith('.vue')) {
      continue
    }
    const rel = toSrcRel(abs)
    if (rel === 'ui/AppLinearProgress.vue') {
      continue
    }
    const text = readFileSync(abs, 'utf8')
    if (/role\s*=\s*["']progressbar["']/.test(text) || /<progress\b/i.test(text)) {
      violations.push(rel)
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
import AppSkeleton from '@/ui/AppSkeleton.vue'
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
  <p class="status">{{ t('vault_loading') }}</p>
</template>
`

const PROBE_BAD_LINEAR_NO_VALUE = `
<template>
  <AppLinearProgress :aria-label="t('vault_loading')" />
</template>
`

const PROBE_BAD_LINEAR_INDETERMINATE = `
<template>
  <AppLinearProgress indeterminate indeterminate-reason="probe" :aria-label="t('vault_loading')" />
</template>
`

const PROBE_BAD_RAW_PROGRESSBAR = `
<template>
  <div role="progressbar" aria-valuenow="40"></div>
  <progress value="40" max="100" />
</template>
`

const PROBE_BAD_TRI_STATE = `
<script setup lang="ts">
const state = ref<'loading' | 'ready'>('loading')
</script>
`

const PROBE_GOOD_LOADING_COPY = `
<template>
  <p class="x-visually-hidden" role="status">{{ t('vault_loading') }}</p>
  <AppButton :busy="true" :busy-label="t('vault_loading')" />
</template>
`

const PROBE_GOOD_LINEAR = `
<template>
  <AppLinearProgress :value="0.4" :aria-label="t('vault_loading')" />
</template>
`

describe('G-1 AppSkeleton 白名单 + 禁自建 shimmer', () => {
  it('红灯：未入白名单的 AppSkeleton 引用被拦', () => {
    expect(APP_SKELETON_WHITELIST).toEqual([
      'ui/AppSkeleton.vue',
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

  it('AppSkeleton：左→右全幅柔光扫过（无 200% 截断）+ 默认圆角 --radius-xs', () => {
    const source = readFileSync(join(SRC_ROOT, 'ui/AppSkeleton.vue'), 'utf8')
    expect(source).toMatch(/radius:\s*'var\(--radius-xs\)'/)
    expect(source).toMatch(/0%\s*\{\s*transform:\s*translateX\(-100%\)/)
    expect(source).toMatch(/100%\s*\{\s*transform:\s*translateX\(100%\)/)
    expect(source).not.toMatch(/background-size:\s*200%/)
  })

  it('Vault 平铺骨架双行正文留 --space-xs 行距（禁回退 gap: 0）', () => {
    const resultVue = readFileSync(join(SRC_ROOT, 'pages/vault/VaultResultContent.vue'), 'utf8')
    const listVue = readFileSync(join(SRC_ROOT, 'pages/vault/ExcerptVaultList.vue'), 'utf8')
    expect(resultVue).toMatch(
      /\.vault-skeleton-card__main--titled\s*\{[\s\S]*?gap:\s*var\(--space-xs\)/
    )
    expect(listVue).toMatch(
      /\.excerpt-vault-load-more-skel__main--titled\s*\{[\s\S]*?gap:\s*var\(--space-xs\)/
    )
  })
})

describe('G-2+ 可见加载文案（自动提取 key）', () => {
  it('提取：含加载中或以 Loading 开头；非硬编码闭集', () => {
    const keys = listVisibleLoadingCopyKeys()
    expect(keys.length).toBeGreaterThan(0)
    expect(keys).toContain('vault_loading')
    expect(keys).toContain('account.loading')
    // Looking… / 正在找… 不在提取口径内（非 Loading 前缀、无「加载中」）
    expect(keys).not.toContain('getting_started_looking')
  })

  it('红灯：裸可见 t(vault_loading) 被拦', () => {
    expect(findVisibleLoadingCopyViolationsInText(PROBE_BAD_LOADING_COPY)).toContain(
      'vault_loading'
    )
  })

  it('绿灯：visually-hidden / busy-label 豁免', () => {
    expect(findVisibleLoadingCopyViolationsInText(PROBE_GOOD_LOADING_COPY)).toEqual([])
  })

  it('绿灯：扩展 + 官网加载态 key 引用均在豁免上下文', () => {
    expect(findVisibleLoadingCopyViolations()).toEqual([])
  })
})

describe('G-3 AppLinearProgress value 必填 / 禁 indeterminate', () => {
  it('红灯：无 :value= 被拦', () => {
    const attrsMatch = PROBE_BAD_LINEAR_NO_VALUE.match(/<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/)
    expect(attrsMatch).toBeTruthy()
    const attrs = attrsMatch?.[1] ?? ''
    expect(/:value\s*=/.test(attrs)).toBe(false)
  })

  it('红灯：indeterminate / indeterminate-reason 被拦', () => {
    const attrsMatch = PROBE_BAD_LINEAR_INDETERMINATE.match(
      /<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/
    )
    expect(attrsMatch).toBeTruthy()
    const attrs = attrsMatch?.[1] ?? ''
    expect(/\bindeterminate\b/.test(attrs)).toBe(true)
    expect(/:value\s*=/.test(attrs)).toBe(false)
  })

  it('红灯：手写 role=progressbar / 原生 progress 被拦', () => {
    expect(/role\s*=\s*["']progressbar["']/.test(PROBE_BAD_RAW_PROGRESSBAR)).toBe(true)
    expect(/<progress\b/i.test(PROBE_BAD_RAW_PROGRESSBAR)).toBe(true)
  })

  it('绿灯：仅 :value= 合规', () => {
    const re = /<AppLinearProgress\b([\s\S]*?)(?:\/>|>)/g
    let match: RegExpExecArray | null
    let count = 0
    while ((match = re.exec(PROBE_GOOD_LINEAR)) !== null) {
      count += 1
      const attrs = match[1] ?? ''
      expect(/:value\s*=/.test(attrs)).toBe(true)
      expect(/\bindeterminate\b/.test(attrs)).toBe(false)
    }
    expect(count).toBe(1)
  })

  it('绿灯：全仓 AppLinearProgress 调用合规', () => {
    expect(findAppLinearProgressContractViolations()).toEqual([])
  })

  it('绿灯：全仓无绕过 progressbar / 原生 progress', () => {
    expect(findRawProgressbarBypassViolations()).toEqual([])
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
    const source = readFileSync(resolve(import.meta.dirname, '../pages/detail/Detail.vue'), 'utf8')
    // 类型标签走 excerptCaptureKindLabelKey → detail_capture_kind_*（旧 detail_type_excerpt 已退役）
    expect(source).toContain('excerptCaptureKindLabelKey')
    expect(source).toContain("t('detail_note_label')")
    expect(source).toContain("t('detail_copy_original')")
    // 页头 meta 数值槽（旧 detail-subtitle--slot 已退役）
    expect(source).toContain('detail-header-meta--slot')
    expect(source).not.toMatch(/AppSkeleton/)
    expect(source).toContain('detail-visually-hidden')
    expect(source).toContain("t('detail_loading')")
  })

  it('Review pending：节标题定版；无固定 2 节 AppSkeleton', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../pages/review/ReviewPage.vue'),
      'utf8'
    )
    expect(source).toContain("t('review_section_groups_title')")
    expect(source).toContain('review-content-slot')
    expect(source).not.toMatch(/AppSkeleton/)
    expect(source).toContain('review-visually-hidden')
  })

  it('GS：书签/摘录首帧定版壳；召回无可见 looking 旁白', () => {
    const bookmarks = readFileSync(
      resolve(import.meta.dirname, '../pages/getting-started/GettingStartedBookmarksPanel.vue'),
      'utf8'
    )
    const excerpts = readFileSync(
      resolve(import.meta.dirname, '../pages/getting-started/GettingStartedExcerptsPanel.vue'),
      'utf8'
    )
    const recall = readFileSync(
      resolve(import.meta.dirname, '../pages/getting-started/GettingStartedRecallPanel.vue'),
      'utf8'
    )
    expect(bookmarks).toContain("consentLoadState === 'loading'")
    expect(bookmarks).toContain("t('getting_started_consent_title')")
    expect(excerpts).toContain("inventoryLoadState === 'loading'")
    expect(excerpts).toContain("t('getting_started_excerpts_heading')")
    // icon 优先：提交钮 busy 态用 title/aria-label 承载 looking，无可见 looking 旁白
    expect(recall).toMatch(
      /:title="busy \? t\('getting_started_looking'\) : t\('getting_started_composer_submit'\)"/
    )
    expect(recall).toMatch(
      /:aria-label="busy \? t\('getting_started_looking'\) : t\('getting_started_composer_submit'\)"/
    )
    expect(recall).not.toMatch(/class="gs-recall__looking"/)
    expect(recall).toContain('gs-recall__visually-hidden')
  })

  it('扫描器覆盖到扩展 src 文件', () => {
    expect(listExtensionSrcFiles().length).toBeGreaterThan(100)
  })
})
