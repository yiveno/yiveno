/**
 * 账号简化批 D · 防回潮契约（a/b/c）。
 * 每条含红灯探针 + 生产扫描绿灯；d 在 worker 矩阵测。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EXTENSION_SRC = join(REPO_ROOT, 'extension/src')
const WEBSITE_SRC = join(REPO_ROOT, 'website/src')

const CODE_EXTS = new Set(['.ts', '.tsx', '.vue', '.astro', '.js', '.mjs', '.cjs'])

/** 分流页本身可含 /account（历史入口）。 */
const ACCOUNT_LINK_EXEMPT_REL = new Set(['website/src/pages/account.astro'])

function walkFiles(root: string): string[] {
  const out: string[] = []
  function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === 'dist' || name === '.astro') continue
      const abs = join(dir, name)
      const st = statSync(abs)
      if (st.isDirectory()) {
        walk(abs)
        continue
      }
      const lower = name.toLowerCase()
      if (lower.includes('.test.') || lower.includes('.spec.') || lower.endsWith('.d.ts')) {
        continue
      }
      const dot = lower.lastIndexOf('.')
      const ext = dot >= 0 ? lower.slice(dot) : ''
      if (!CODE_EXTS.has(ext)) continue
      out.push(abs)
    }
  }
  walk(root)
  return out
}

/** 去掉行注释 / 块注释后的源码（粗切；够拦裸路径字面）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '\n').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** 裸链 / 导航到 `/account` 的生产字面（不含仅注释）。 */
function findBareAccountPathHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  const patterns: RegExp[] = [
    /['"`]\/account(?:\?[^'"`]*)?['"`]/g,
    /href\s*=\s*['"`]\/account(?:\?[^'"`]*)?['"`]/g,
    /new\s+URL\(\s*['"`]\/account/g,
    /location\.(?:href|assign|replace)\s*=\s*['"`]\/account/g,
    /\.replace\(\s*['"`]\/account/g
  ]
  for (const re of patterns) {
    for (const match of code.matchAll(re)) {
      hits.push(match[0])
    }
  }
  return hits
}

/** 扩展凭证输入面 / OAuth 回调处理痕迹。 */
function findCredentialSurfaceHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  const patterns: RegExp[] = [
    /type\s*=\s*['"]password['"]/gi,
    /type\s*=\s*['"]otp['"]/gi,
    /\bexchangeCodeForSession\b/g,
    /\bgetSessionFromUrl\b/g,
    /\bdetectSessionInUrl\b/g,
    /\bAuthCallback\b/g,
    /\bbind-otp-api-client\b/g,
    /\brequestBindOtp\b/g,
    /\bverifyBindOtp\b/g,
    /\bBindOtp\b/g
  ]
  for (const re of patterns) {
    for (const match of code.matchAll(re)) {
      hits.push(match[0])
    }
  }
  return hits
}

/**
 * 批 D 补批 2 契约 c：生产代码不得出现 isAnonymous / deviceIsAnonymous 标识符。
 * 豁免清单已清空；残留匿名用 isAnonymousAtIssue / supabaseAuthAnonymous / is_anonymous（snake）。
 */
const IS_ANONYMOUS_EXEMPT_REL = new Set<string>([])

/** 任意 isAnonymous / deviceIsAnonymous 标识符命中（去注释后）。 */
function findIsAnonymousIdentifierHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  for (const match of code.matchAll(/\b(?:isAnonymous|deviceIsAnonymous)\b/g)) {
    hits.push(match[0])
  }
  return hits
}

describe('批 D 契约 a：无裸链指向 /account', () => {
  it('红灯：探针字面被检出', () => {
    const bad = `
      const next = '/account'
      location.href = '/account?x=1'
      <a href="/account">go</a>
    `
    expect(findBareAccountPathHits(bad).length).toBeGreaterThan(0)
  })

  it('绿灯：注释与分流豁免不误报；login 字面干净', () => {
    const ok = `
      // 历史 /account 已下线
      const next = '/login'
      openWebsite('/pricing')
    `
    expect(findBareAccountPathHits(ok)).toEqual([])
  })

  it('生产：extension + website 无裸 /account（分流页豁免）', () => {
    const roots = [EXTENSION_SRC, WEBSITE_SRC]
    const violations: string[] = []
    for (const root of roots) {
      for (const abs of walkFiles(root)) {
        const rel = relative(REPO_ROOT, abs).replace(/\\/g, '/')
        if (ACCOUNT_LINK_EXEMPT_REL.has(rel)) continue
        const hits = findBareAccountPathHits(readFileSync(abs, 'utf8'))
        for (const hit of hits) {
          violations.push(`${rel}: ${hit}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})

describe('批 D 契约 b：扩展无凭证输入面', () => {
  it('红灯：password / OTP / OAuth 回调探针', () => {
    const bad = `
      <input type="password" />
      exchangeCodeForSession(url)
      import { requestBindOtp } from '@/infrastructure/auth/bind-otp-api-client'
    `
    expect(findCredentialSurfaceHits(bad).length).toBeGreaterThan(0)
  })

  it('绿灯：普通 input / Worker Bearer 不误报', () => {
    const ok = `
      <AppInput type="text" />
      headers: { authorization: \`Bearer \${deviceToken}\` }
    `
    expect(findCredentialSurfaceHits(ok)).toEqual([])
  })

  it('生产：extension/src 无 password/OTP/OAuth 回调面', () => {
    const violations: string[] = []
    for (const abs of walkFiles(EXTENSION_SRC)) {
      const rel = relative(REPO_ROOT, abs).replace(/\\/g, '/')
      const hits = findCredentialSurfaceHits(readFileSync(abs, 'utf8'))
      for (const hit of hits) {
        violations.push(`${rel}: ${hit}`)
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})

describe('批 D 契约 c：生产无 isAnonymous 字段与分支（豁免除外）', () => {
  it('红灯：注入 isAnonymous 字段引用应检出', () => {
    const bad = `
      const isAnonymous = ref(false)
      return { ok: true, signedIn: true, isAnonymous: false }
    `
    expect(findIsAnonymousIdentifierHits(bad).length).toBeGreaterThan(0)
  })

  it('绿灯：允许 isAnonymousAtIssue / supabaseAuthAnonymous / is_anonymous；禁 isAnonymous', () => {
    const bad = `if (device.isAnonymous === true) { await clear() }`
    expect(findIsAnonymousIdentifierHits(bad).length).toBeGreaterThan(0)
    expect(IS_ANONYMOUS_EXEMPT_REL.size).toBe(0)
    const clean = `
      if (record.isAnonymousAtIssue === true) return 403
      const supabaseAuthAnonymous = claims.is_anonymous ?? false
      return { ok: true, signedIn: true }
    `
    expect(findIsAnonymousIdentifierHits(clean)).toEqual([])
  })

  it('AccountIdentityState 闭集无 anonymous；input 无 isAnonymous', () => {
    const abs = join(EXTENSION_SRC, 'core/identity/account-identity-state.ts')
    const text = readFileSync(abs, 'utf8')
    expect(text).toMatch(
      /export type AccountIdentityState = 'trial' \| 'free' \| 'pro' \| 'unknown'/
    )
    expect(text).not.toMatch(/['"]anonymous['"]/)
    expect(text).not.toMatch(/\bisAnonymous\b/)
  })

  it('生产：extension+website+worker 无 isAnonymous（豁免清单除外）', () => {
    const workerSrc = join(REPO_ROOT, 'worker/src')
    const roots = [EXTENSION_SRC, WEBSITE_SRC, workerSrc]
    const violations: string[] = []
    for (const root of roots) {
      for (const abs of walkFiles(root)) {
        const rel = relative(REPO_ROOT, abs).replace(/\\/g, '/')
        if (IS_ANONYMOUS_EXEMPT_REL.has(rel)) continue
        const hits = findIsAnonymousIdentifierHits(readFileSync(abs, 'utf8'))
        for (const hit of hits) {
          violations.push(`${rel}: ${hit}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})
