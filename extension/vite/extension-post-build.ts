/**
 * 扩展构建收尾：
 * 1. watch 互斥：上一轮收尾结束前不开始下一轮（防 HTML/CSS 哈希错位）
 * 2. content script IIFE 与平铺 HTML 串行
 * 3. watch 下按需重打 content（仅 content/core/infra 等会使 IIFE 过期的路径；见 paths 契约）
 * 4. content/ 不在主包 module graph：addWatchFile 纳入监听；仅改划词时也能触发重建
 */
import type { Plugin } from 'vite'
import { createRequire } from 'node:module'
import { readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { resolveOutDir, SRC_DIR } from './constants'
import { buildContentScriptIifes, CONTENT_SCRIPT_ENTRIES } from './content-scripts-iife'
import { isContentScriptPath, pathInvalidatesContentScript } from './extension-post-build-paths'
import { formatLocalHms } from './format-local-hms'

const require = createRequire(import.meta.url)
const { finalizeExtensionDist, syncExtensionPublicAssets } =
  require('../scripts/clean-dist.cjs') as {
    finalizeExtensionDist: () => void
    syncExtensionPublicAssets: () => void
  }

const isWatchBuild = process.argv.includes('--watch')
const CONTENT_REBUILD_DEBOUNCE_MS = 150
const PUBLIC_SYNC_DEBOUNCE_MS = 120
const frontendPublicDir = resolve(SRC_DIR, '..', 'public')

/** 上一轮 buildStart→closeBundle 全流程完成前，阻塞下一轮 watch 重建。 */
let buildGate: Promise<void> = Promise.resolve()
let releaseBuildGate: (() => void) | null = null

/**
 * 是否需要重打 content script。
 * 初值 true：首轮 / 非 watch 必打；watch 后续由 watchChange 置脏，buildStart 不再强制。
 */
let contentScriptsDirty = true

/** 仅 content 变更时的防抖重打包定时器。 */
let contentOnlyRebuildTimer: ReturnType<typeof setTimeout> | null = null
let contentOnlyRebuildRunning = false

/** messages.json 等 public 变更：只同步 _locales/manifest，不必等整包 rebuild。 */
let publicSyncTimer: ReturnType<typeof setTimeout> | null = null

function isPublicExtensionAssetPath(id: string): boolean {
  const normalized = id.replace(/\\/g, '/')
  return normalized.includes('/extension/public/') || normalized.includes('/public/_locales/')
}

function schedulePublicAssetSync(reason: string): void {
  if (!isWatchBuild) {
    return
  }
  if (publicSyncTimer !== null) {
    clearTimeout(publicSyncTimer)
  }
  publicSyncTimer = setTimeout(() => {
    publicSyncTimer = null
    console.log(`[extension-post-build] 同步 public 资产（${reason}）`)
    syncExtensionPublicAssets()
    const outDirName = resolveOutDir().split(/[/\\]/).pop() ?? 'dist'
    console.log(`[extension-post-build] dist已更新 ${formatLocalHms()}`)
    console.log(
      `[extension-post-build] _locales 已同步到 ${outDirName}/ → chrome://extensions 刷新本扩展后生效（MV3 无热替换）`
    )
  }, PUBLIC_SYNC_DEBOUNCE_MS)
}

function listSourceFilesRecursive(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of entries) {
    const fullPath = resolve(dir, name)
    let stat
    try {
      stat = statSync(fullPath)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      listSourceFilesRecursive(fullPath, out)
      continue
    }
    if (/\.(ts|tsx|css)$/.test(name)) {
      out.push(fullPath)
    }
  }
  return out
}

async function rebuildContentScriptsNow(reason: string): Promise<void> {
  if (contentOnlyRebuildRunning) {
    contentScriptsDirty = true
    return
  }
  contentOnlyRebuildRunning = true
  try {
    await buildGate
    if (!contentScriptsDirty) {
      return
    }
    const started = Date.now()
    console.log(`[extension-post-build] 重打 content script（${reason}）`)
    await buildContentScriptIifes()
    contentScriptsDirty = false
    console.log(`[extension-post-build] content script 完成 ${Date.now() - started}ms`)
  } finally {
    contentOnlyRebuildRunning = false
    if (contentScriptsDirty && isWatchBuild) {
      scheduleContentOnlyRebuild('dirty-while-running')
    }
  }
}

function scheduleContentOnlyRebuild(reason: string): void {
  if (!isWatchBuild) {
    return
  }
  contentScriptsDirty = true
  if (contentOnlyRebuildTimer !== null) {
    clearTimeout(contentOnlyRebuildTimer)
  }
  contentOnlyRebuildTimer = setTimeout(() => {
    contentOnlyRebuildTimer = null
    void rebuildContentScriptsNow(reason).catch(error => {
      console.error('[extension-post-build] content script 重打失败', error)
    })
  }, CONTENT_REBUILD_DEBOUNCE_MS)
}

/** 主包结束后的扩展收尾（互斥 + 串行 + content 按需）。 */
export function extensionPostBuildPlugin(): Plugin {
  return {
    name: 'yiveno-extension-post-build',
    apply: 'build',
    enforce: 'pre',
    async buildStart() {
      await buildGate
      buildGate = new Promise<void>(resolve => {
        releaseBuildGate = resolve
      })

      // 一次性 build 必打 content；watch 后续轮次靠 watchChange 置脏（首轮模块初值已 dirty）
      if (!isWatchBuild) {
        contentScriptsDirty = true
      }

      if (isWatchBuild) {
        // 划词入口不在主包 graph：显式加入 watch，否则改 content/ 不会触发重建
        for (const script of CONTENT_SCRIPT_ENTRIES) {
          this.addWatchFile(script.entry)
        }
        for (const file of listSourceFilesRecursive(resolve(SRC_DIR, 'content'))) {
          this.addWatchFile(file)
        }
        // i18n / manifest 不在 Vite graph：watch public 白名单，改 messages 即同步输出目录/_locales
        this.addWatchFile(resolve(frontendPublicDir, 'manifest.json'))
        this.addWatchFile(resolve(frontendPublicDir, '_locales/en/messages.json'))
        this.addWatchFile(resolve(frontendPublicDir, '_locales/zh_CN/messages.json'))
      }
    },
    watchChange(id) {
      if (pathInvalidatesContentScript(id)) {
        contentScriptsDirty = true
        if (isContentScriptPath(id)) {
          // 主包未纳入 content 时，仅改划词不会走到完整依赖图；防抖直接重打 IIFE
          scheduleContentOnlyRebuild('watchChange')
        }
      }
      if (isPublicExtensionAssetPath(id)) {
        schedulePublicAssetSync('watchChange')
      }
    },
    buildEnd(error) {
      if (error) {
        releaseBuildGate?.()
        releaseBuildGate = null
      }
    },
    async closeBundle() {
      const closeStarted = Date.now()
      let contentMs = 0
      try {
        if (contentOnlyRebuildTimer !== null) {
          clearTimeout(contentOnlyRebuildTimer)
          contentOnlyRebuildTimer = null
        }
        if (contentScriptsDirty) {
          const contentStarted = Date.now()
          console.log(
            `[extension-post-build] 重打 content script（closeBundle${isWatchBuild ? '/watch' : ''}）`
          )
          await buildContentScriptIifes()
          contentScriptsDirty = false
          contentMs = Date.now() - contentStarted
        } else if (isWatchBuild) {
          console.log('[extension-post-build] 跳过 content script（本轮未触及 content/core/infra）')
        }
        const finalizeStarted = Date.now()
        finalizeExtensionDist()
        const finalizeMs = Date.now() - finalizeStarted
        console.log(
          `[extension-post-build] 收尾耗时 content=${contentMs}ms finalize=${finalizeMs}ms total=${Date.now() - closeStarted}ms`
        )
        // 每次构建都打本地时间，便于对照 watch 日志判断 dist 是否最新
        console.log(`[extension-post-build] dist已更新 ${formatLocalHms()}`)
        // MV3 无真 HMR：watch 重建后需在 chrome://extensions 点刷新（或重新加载 unpacked）
        if (isWatchBuild) {
          const outDirName = resolveOutDir().split(/[/\\]/).pop() ?? 'dist'
          console.log(
            `[extension-post-build] ${outDirName}/ 已更新 → chrome://extensions 刷新本扩展后验证（MV3 无热替换；content 按需重打）`
          )
        }
      } finally {
        releaseBuildGate?.()
        releaseBuildGate = null
      }
    }
  }
}
