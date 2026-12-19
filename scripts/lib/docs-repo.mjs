/**
 * 独立文档仓（yiveno-docs）路径解析：
 * 优先读取环境变量 YIVENO_DOCS_DIR，默认回退代码仓根的兄弟目录 ../yiveno-docs。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

/** 跨仓文档路径前缀（用于 registry.json 等机器清单区分文档仓与代码仓路径）。 */
export const DOCS_REPO_PREFIX = 'docs-repo:'

/**
 * 解析独立文档仓根目录绝对路径。
 * @param {string} codeRepoRoot 代码仓根目录绝对路径
 * @returns {string}
 */
export function resolveDocsRepoRoot(codeRepoRoot) {
  const override = process.env.YIVENO_DOCS_DIR?.trim()
  if (override) {
    return resolve(override)
  }
  return resolve(codeRepoRoot, '../yiveno-docs')
}

/**
 * 判断独立文档仓目录当前是否可访问（单仓 CI / 新机器未 clone 时返回 false）。
 * @param {string} docsRepoRoot 文档仓根目录绝对路径
 * @returns {boolean}
 */
export function hasDocsRepo(docsRepoRoot) {
  return existsSync(docsRepoRoot)
}

/**
 * 判断给定路径是否指向独立文档仓（以 `docs-repo:` 开头）。
 * @param {string} targetPath
 * @returns {boolean}
 */
export function isDocsRepoPath(targetPath) {
  return typeof targetPath === 'string' && targetPath.startsWith(DOCS_REPO_PREFIX)
}

/**
 * 去掉 `docs-repo:` 前缀，返回文档仓内相对路径。
 * @param {string} targetPath
 * @returns {string}
 */
export function stripDocsRepoPrefix(targetPath) {
  return isDocsRepoPath(targetPath) ? targetPath.slice(DOCS_REPO_PREFIX.length) : targetPath
}
