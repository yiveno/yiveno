/**
 * Vite 配置常量
 */

import { resolve } from 'path'

export const ROOT_DIR = resolve(__dirname, '..')
export const PROJECT_ROOT = resolve(ROOT_DIR, '..')
export const SRC_DIR = resolve(ROOT_DIR, 'src')

/**
 * 按 Vite mode / NODE_ENV 选仓库根输出目录。
 * production → dist-prod；development/watch → dist（日常加载路径不变）。
 */
export function resolveOutDir(mode?: string): string {
  const resolvedMode = mode ?? process.env.NODE_ENV ?? 'development'
  const dirName = resolvedMode === 'production' ? 'dist-prod' : 'dist'
  return resolve(PROJECT_ROOT, dirName)
}

/** 生产构建默认丢弃 console；KEEP_CONSOLE=true 可强制保留。 */
export const SHOULD_DROP_CONSOLE =
  process.env.NODE_ENV === 'production' && process.env.KEEP_CONSOLE !== 'true'

export const DEBUG_MODE = !SHOULD_DROP_CONSOLE

/** 构建配置日志走 stderr，避免 knip 等工具把 stdout 当成分析结果污染。 */
export function logBuildConfig() {
  // knip / CI 非交互探测时默认静默；显式 VITE_LOG_BUILD_CONFIG=1 或真实 vite 构建再打
  const forceLog = process.env.VITE_LOG_BUILD_CONFIG === '1'
  const quietProbe =
    process.env.npm_lifecycle_event === 'knip' || process.argv.some(a => a.includes('knip'))
  if (quietProbe && !forceLog) return

  console.error('🔧 构建配置:', {
    DEBUG_MODE,
    SHOULD_DROP_CONSOLE,
    ENABLE_SOURCEMAP: DEBUG_MODE,
    NODE_ENV: process.env.NODE_ENV,
    KEEP_CONSOLE: process.env.KEEP_CONSOLE,
    OUT_DIR: resolveOutDir()
  })
}
