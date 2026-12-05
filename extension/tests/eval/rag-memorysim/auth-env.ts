/**
 * 评测鉴权：与 user-sim:real / retrieval-ablation:real 同源。
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const DEFAULT_EVAL_EMAIL = 'retrieval-ablation-local@yiveno.dev'

export function loadLocalEnvFiles(repoRoot: string, extensionRoot: string): void {
  const roots = [repoRoot, extensionRoot]
  const names = ['.env.shared.local', '.env.development.local', '.env.local']
  for (const root of roots) {
    for (const name of names) {
      const path = resolve(root, name)
      if (!existsSync(path)) continue
      for (const line of readFileSync(path, 'utf8').split('\n')) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const eq = trimmed.indexOf('=')
        if (eq <= 0) continue
        const key = trimmed.slice(0, eq).trim()
        let value = trimmed.slice(eq + 1).trim()
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1)
        }
        if (process.env[key] === undefined) process.env[key] = value
      }
    }
  }
}

export function resolveApiBase(): string {
  const raw = (
    process.env.RETRIEVAL_ABLATION_API_BASE?.trim() ||
    process.env.VITE_API_BASE_URL?.trim() ||
    'http://localhost:8787'
  ).replace(/\/$/, '')
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('eval_api_base_invalid:' + raw)
  }
  const host = parsed.hostname
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (!isLocal && process.env.YIVENO_EVAL_ALLOW_REMOTE_API !== '1') {
    throw new Error(
      `eval_remote_api_blocked: hostname=${host}; 设 YIVENO_EVAL_ALLOW_REMOTE_API=1 才可远程`
    )
  }
  return raw
}

async function mintAccessTokenViaSupabaseAdmin(): Promise<string> {
  const url = process.env.SUPABASE_URL?.trim()
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const anon = process.env.SUPABASE_ANON_KEY?.trim()
  if (!url || !service || !anon) {
    throw new Error(
      '缺少鉴权：RETRIEVAL_ABLATION_ACCESS_TOKEN / RETRIEVAL_ABLATION_MINT_TOKEN / SUPABASE_* 均未就绪'
    )
  }
  const email = process.env.RETRIEVAL_ABLATION_USER_EMAIL?.trim() || DEFAULT_EVAL_EMAIL
  const admin = createClient(url, service, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  let link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data?.properties?.hashed_token) {
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { purpose: 'rag_memorysim_e1' }
    })
    if (created.error && !/already|registered|exists/i.test(created.error.message)) {
      throw new Error(`supabase_mint_failed:${created.error.message}`)
    }
    link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  }
  const hashed = link.data?.properties?.hashed_token
  if (link.error || !hashed) {
    throw new Error(`supabase_mint_failed:${link.error?.message ?? 'missing_hashed_token'}`)
  }
  const anonClient = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const otp = await anonClient.auth.verifyOtp({ type: 'email', token_hash: hashed })
  const token = otp.data.session?.access_token
  if (otp.error || !token) {
    throw new Error(`supabase_mint_failed:${otp.error?.message ?? 'missing_access_token'}`)
  }
  return token
}

export async function resolveAccessToken(apiBase: string): Promise<string> {
  const direct = process.env.RETRIEVAL_ABLATION_ACCESS_TOKEN?.trim()
  if (direct) return direct
  const mintToken = process.env.RETRIEVAL_ABLATION_MINT_TOKEN?.trim()
  if (!mintToken) return mintAccessTokenViaSupabaseAdmin()
  const response = await fetch(`${apiBase}/api/eval/mint-session`, {
    method: 'POST',
    headers: { 'x-eval-mint-token': mintToken, 'content-type': 'application/json' },
    body: '{}'
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || typeof body !== 'object' || body === null || !('data' in body)) {
    throw new Error(`mint_session_failed:http_${response.status}`)
  }
  const data = (body as { data: { accessToken?: string } }).data
  if (!data.accessToken) throw new Error('mint_session_missing_token')
  return data.accessToken
}
