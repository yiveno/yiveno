/** 扩展多入口（sidepanel / settings / background / offscreen）。
 * content script 由 content-scripts-iife 插件单独打成 IIFE，不放在此列表。
 * Probe Console 仅 development 打入，不进 CWS production 产物。
 */
import { resolve } from 'path'
import { SRC_DIR } from './constants'

export function createBuildInput(options: { includeProbeConsole?: boolean } = {}) {
  const input: Record<string, string> = {
    sidepanel: resolve(SRC_DIR, 'pages/sidepanel/index.html'),
    settings: resolve(SRC_DIR, 'pages/settings/index.html'),
    detail: resolve(SRC_DIR, 'pages/detail/index.html'),
    vault: resolve(SRC_DIR, 'pages/vault/index.html'),
    review: resolve(SRC_DIR, 'pages/review/index.html'),
    getting_started: resolve(SRC_DIR, 'pages/getting-started/index.html'),
    background: resolve(SRC_DIR, 'background/main.ts'),
    offscreen: resolve(SRC_DIR, 'offscreen/main.ts')
  }

  if (options.includeProbeConsole) {
    // DEV-only；物理隔离在 src/dev/，勿迁入 pages/
    input.probe_console = resolve(SRC_DIR, 'dev/probe-console/index.html')
  }

  return input
}

export function createBuildOptions(options: { includeProbeConsole?: boolean } = {}) {
  return {
    input: createBuildInput(options),
    output: {
      entryFileNames: '[name].js',
      chunkFileNames: 'assets/[name]-[hash].js',
      assetFileNames: 'assets/[name]-[hash][extname]',
      /**
       * Side Panel 首帧分包（Batch E2）：
       * - i18n 轻量图必须与 Zod 分 chunk（防 schemas-* 误并）
       * - application 单独成块，禁与 sync-status-view 等首帧共享块合并
       *   （多入口共享时 Rolldown 会把 vault/settings 的 application 并进首帧依赖块）
       */
      manualChunks(id: string): string | undefined {
        const norm = id.replaceAll('\\', '/')
        if (norm.includes('node_modules/zod')) {
          return 'zod'
        }
        if (norm.includes('/src/application/')) {
          return 'extension-application'
        }
        const i18nLiteMarkers = [
          '/infrastructure/i18n/t.ts',
          '/infrastructure/i18n/format-chrome-i18n-message.ts',
          '/core/i18n/ui-locale.ts',
          '/infrastructure/settings/read-ui-locale-preference.ts',
          '/core/settings/user-settings-model.ts',
          '/core/settings/selection-toolbar-actions.ts'
        ] as const
        if (i18nLiteMarkers.some(marker => norm.includes(marker))) {
          return 'extension-i18n-lite'
        }
        return undefined
      }
    },
    treeshake: {
      propertyReadSideEffects: false as const
    }
  }
}
