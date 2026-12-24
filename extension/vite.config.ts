/**
 * Vite 配置主入口
 */

import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import { resolve } from 'path'
import { PROJECT_ROOT, SRC_DIR, logBuildConfig } from './vite/constants'
import { createPlugins } from './vite/plugins'
import { createBuildConfig } from './vite/build'
import { createServerConfig } from './vite/server'
import { PROD_DEV_STUBS } from './vite/prod-dev-stubs.manifest'

function resolveProbeBuildId(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      cwd: PROJECT_ROOT,
      encoding: 'utf8'
    }).trim()
  } catch {
    return 'dev-unknown'
  }
}

export default defineConfig(({ mode }) => {
  logBuildConfig()

  const probeBuildId = resolveProbeBuildId()
  const probeConsoleEntry = resolve(SRC_DIR, 'dev/probe-console/index.html')
  const pageEntries = [
    resolve(SRC_DIR, 'pages/sidepanel/index.html'),
    resolve(SRC_DIR, 'pages/settings/index.html'),
    resolve(SRC_DIR, 'pages/detail/index.html'),
    resolve(SRC_DIR, 'pages/vault/index.html'),
    resolve(SRC_DIR, 'pages/review/index.html'),
    resolve(SRC_DIR, 'pages/getting-started/index.html'),
    ...(mode !== 'production' ? [probeConsoleEntry] : [])
  ]

  const prodDevStubs =
    mode === 'production'
      ? Object.fromEntries(
          PROD_DEV_STUBS.map(entry => [entry.alias, resolve(SRC_DIR, entry.stubRel)])
        )
      : {}

  return {
    base: './',
    // 仅由 clean-dist 拷贝白名单资产，避免 public/models 等历史残留进入 dist
    publicDir: false as const,
    envDir: resolve(PROJECT_ROOT, '.env.runtime'),
    plugins: createPlugins(),
    resolve: {
      alias: {
        '@': SRC_DIR,
        '@yiveno/probe/console': resolve(
          PROJECT_ROOT,
          'packages/yiveno-probe/src/console/index.ts'
        ),
        '@yiveno/probe': resolve(PROJECT_ROOT, 'packages/yiveno-probe/src/index.ts'),
        ...prodDevStubs
      }
    },

    build: createBuildConfig(mode),

    optimizeDeps: {
      entries: pageEntries,
      include: ['vue'],
      force: false,
      holdUntilCrawlEnd: true
    },

    define: {
      __VUE_OPTIONS_API__: false,
      __VUE_PROD_DEVTOOLS__: false,
      __YIVENO_PROBE_BUILD_ID__: JSON.stringify(probeBuildId)
    },

    worker: {
      format: 'es' as const
    },

    server: createServerConfig()
  }
})
