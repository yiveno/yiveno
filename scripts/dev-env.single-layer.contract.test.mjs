/**
 * env 单层：shared 层退役、dev-env 不合并 shared、契约禁止 shared 文件。
 */

import fs from 'node:fs'
import { describe, expect, test } from 'bun:test'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '..')
const devEnvPath = path.join(repoRoot, 'scripts', 'dev-env.mjs')
const migratePath = path.join(repoRoot, 'scripts', 'migrate-env-single-layer.mjs')
const contractPath = path.join(repoRoot, 'scripts', 'check-env-contract.mjs')
const packagePath = path.join(repoRoot, 'package.json')

describe('env-single-layer', () => {
  test('dev-env loadSourceEnv 不读取 .env.shared.local', () => {
    const raw = fs.readFileSync(devEnvPath, 'utf8')
    const fn = raw.slice(
      raw.indexOf('async function loadSourceEnv'),
      raw.indexOf('function pickEnv')
    )
    expect(fn).not.toContain('readEnvFile(envSharedPath)')
    expect(fn).not.toContain('sharedEnv')
  })

  test('迁移脚本与 package 命令存在', () => {
    expect(fs.existsSync(migratePath)).toBe(true)
    const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
    expect(pkg.scripts['env:migrate:single-layer']).toBeDefined()
  })

  test('check-env-contract 禁止残留 .env.shared.local', () => {
    const raw = fs.readFileSync(contractPath, 'utf8')
    expect(raw).toContain('.env.shared.local is retired')
  })

  test('仓内文档与规则不再指引新建 shared 层', () => {
    const offenders = []
    const globs = [
      path.join(repoRoot, 'docs/ENVIRONMENT.md'),
      path.join(repoRoot, 'README.md'),
      path.join(repoRoot, '.cursor/rules/project.mdc'),
      path.join(repoRoot, 'scripts/README.md')
    ]
    for (const file of globs) {
      const text = fs.readFileSync(file, 'utf8')
      if (/只维护以下 3 个源/.test(text)) offenders.push(file)
      if (/放开发\/生产共用的第三方/.test(text)) offenders.push(file)
      if (/第三方共享值放 `.env.shared.local`/.test(text)) offenders.push(file)
      if (/copy to \.env\.shared\.local/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
