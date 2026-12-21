/** Chrome 扩展 Vite 构建选项。 */
import type { BuildOptions } from 'vite'
import { resolveOutDir, DEBUG_MODE } from './constants'
import { createBuildOptions } from './build-options'

/** `vite build --watch`：本地迭代；一次性 `vite build`：干净产物。 */
const isWatchBuild = process.argv.includes('--watch')

/**
 * Watch 防抖（ms）：连续保存时合并为一次重建。
 * Rolldown 默认 0（几乎每改即编）；扩展整包 + content IIFE 偏重，400ms 更合适。
 */
export const WATCH_BUILD_DELAY_MS = 400

/** 创建扩展打包构建配置（sidepanel / settings / background / offscreen 占位等）。 */
export function createBuildConfig(mode: string): BuildOptions {
  const includeProbeConsole = mode !== 'production'
  const outDir = resolveOutDir(mode)
  return {
    outDir,
    // watch 不清空输出目录，避免与收尾竞态删掉仍被 HTML 引用的 CSS
    emptyOutDir: !isWatchBuild,
    // SW 无 document：必须关 polyfill，否则动态 import 预加载会抛 window/document is not defined
    modulePreload: false,
    // watch 不 minify：重建更快、扩展调试更易读；正式 build 走 Vite 8 默认 oxc
    minify: isWatchBuild ? false : 'oxc',
    target: ['chrome148', 'es2025'],
    cssTarget: 'chrome148',
    cssCodeSplit: true,
    cssMinify: isWatchBuild ? false : 'lightningcss',
    reportCompressedSize: false,
    sourcemap: DEBUG_MODE,
    assetsInlineLimit: 4096,
    rolldownOptions: createBuildOptions({ includeProbeConsole }),
    ...(isWatchBuild
      ? {
          watch: {
            buildDelay: WATCH_BUILD_DELAY_MS,
            // concurrently 多路日志时，清屏会冲掉 be/web 输出
            clearScreen: false,
            exclude: ['**/node_modules/**', '**/dist/**', '**/dist-prod/**', '**/.git/**']
          }
        }
      : {})
  }
}
