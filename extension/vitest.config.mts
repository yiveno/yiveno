import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import vue from '@vitejs/plugin-vue'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

/**
 * Vitest + @vitejs/plugin-vue 会把 `.css` 变成空副作用模块，连 `?raw` 也被吞成 `""`。
 * 生产 vite build 的 `?raw` 正常；单测用虚拟 id 抢在 vue 插件前读文件。
 */
const CSS_RAW_PREFIX = '\0yiveno-css-raw:'
const designTokensCssDir = resolve(rootDir, '../packages/design-tokens/css')

function cssRawForVitest(): Plugin {
  return {
    name: 'yiveno-vitest-css-raw',
    enforce: 'pre',
    resolveId(source, importer) {
      const isRaw = source.includes('?raw') || /[?&]raw(?:&|$)/.test(source)
      if (!isRaw || !source.includes('.css')) {
        return null
      }
      // @yiveno/design-tokens/css/foo.css?raw → 虚拟 id（勿以 .css 结尾，否则会被 CSS 管道再吞成 ""）
      const pkgMatch = source.match(/@yiveno\/design-tokens\/css\/([a-z0-9-]+\.css)/i)
      if (pkgMatch) {
        return CSS_RAW_PREFIX + resolve(designTokensCssDir, pkgMatch[1]!) + '.txt'
      }
      // 本仓注入面等：@/… / 绝对路径 / 相对路径 的 *.css?raw
      // 勿以 .css 结尾作虚拟 id，否则会被 CSS 管道再吞成 ""
      const bare = source
        .replace(/\0/, '')
        .replace(/[?&]raw(?:&|$)/, '')
        .replace(/\?$/, '')
      let abs: string | null = null
      if (bare.startsWith('@/')) {
        abs = resolve(rootDir, 'src', bare.slice(2))
      } else if (bare.endsWith('.css') && (bare.startsWith('/') || /^[A-Za-z]:[\\/]/.test(bare))) {
        abs = bare
      } else if (bare.endsWith('.css') && importer) {
        abs = resolve(dirname(importer), bare)
      }
      if (!abs) {
        return null
      }
      // 仅拦截本仓 extension/src 下的 css（design-tokens 已在上分支处理）
      const srcRoot = resolve(rootDir, 'src')
      if (!abs.startsWith(srcRoot)) {
        return null
      }
      return CSS_RAW_PREFIX + abs + '.txt'
    },
    load(id) {
      if (!id.startsWith(CSS_RAW_PREFIX)) {
        return null
      }
      const filePath = id.slice(CSS_RAW_PREFIX.length).replace(/\.txt$/, '')
      const source = readFileSync(filePath, 'utf8')
      return `const css = ${JSON.stringify(source)}; export default css;`
    }
  }
}

// test:must = `vitest run tests/eval`：CLI 指向 eval 时不得 exclude，否则 must 被自拦
const runningEvalSuite = process.argv.some((arg) => /(^|[\\/])tests[\\/]eval\b/.test(arg))

export default defineConfig({
  plugins: [cssRawForVitest(), vue()],
  test: {
    // 使用 happy-dom 模拟浏览器环境（比 jsdom 快）
    environment: 'happy-dom',

    // 全局 API（describe, it, expect 等）
    globals: true,

    // 关闭 Vitest CSS 管道，避免把 `*.css?raw` 吞成空字符串（划词 Shadow 依赖 ?raw）
    css: false,

    // 无测试文件时失败，避免空跑被当成通过
    passWithNoTests: false,

    // 本配置跑 src 旁挂单测 + tests/ 集成测试；eval 仅由 test:must 显式跑（避免 test:run 双跑）
    // 扩展 UI 验收走 MCP 真机，不上 Playwright E2E
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      ...(runningEvalSuite ? [] : ['**/tests/eval/**'])
    ],

    // 并行测试
    pool: 'threads',

    /**
     * 保持 isolate:true（默认）：本仓大量测依赖 happy-dom IndexedDB / chrome stub，
     * isolate:false 会出现 `indexedDB is not defined` 跨文件串扰。
     * Vitest 5 的 ESM 配置已用 .mts 接 native configLoader。
     */

    // 测试超时
    testTimeout: 10000
  },

  resolve: {
    alias: {
      '@': resolve(rootDir, './src')
    }
  }
})
