#!/usr/bin/env bun
/**
 * 媒体 PUT 链路 curl 证伪：presign → curl PUT（不打印签名 URL / secret）。
 * 用法：cd worker && bun scripts/media-put-curl-falsify.mjs
 */

import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const API_BASE = (process.env.MEDIA_FALSIFY_API_BASE ?? 'http://localhost:8787').replace(/\/$/, '')
const DEV_VARS = join(import.meta.dir, '..', '.dev.vars')
const DIRECT_SIGN = process.argv.includes('--direct-sign')
const TEST_OWNER = '11111111-1111-4111-8111-111111111111'

function parseDevVar(name) {
  if (!existsSync(DEV_VARS)) return ''
  const text = readFileSync(DEV_VARS, 'utf8')
  const re = new RegExp(`^${name}="([^"]*)"`, 'm')
  const m = text.match(re)
  return m?.[1] ?? ''
}

function parseS3Xml(body) {
  const code = /<Code>\s*([^<]+?)\s*<\/Code>/i.exec(body)?.[1]?.trim() ?? null
  const message = /<Message>\s*([^<]+?)\s*<\/Message>/is.exec(body)?.[1]?.trim() ?? null
  return { code, message }
}

async function postJson(path, headers, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body)
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = { raw: text.slice(0, 500) }
  }
  return { status: res.status, json }
}

const bytes = randomBytes(32)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const byteSize = bytes.byteLength

let putUrl = ''
let presignHeaders = {}
let userId = TEST_OWNER
let deviceToken = ''

if (DIRECT_SIGN) {
  const { signMediaPutUrl } = await import('../src/services/media/r2-presign.ts')
  const env = {
    AI_GATEWAY_ACCOUNT_ID:
      process.env.AI_GATEWAY_ACCOUNT_ID?.trim() ||
      parseDevVar('AI_GATEWAY_ACCOUNT_ID') ||
      '231a6a08dec7fe0133fbaac8c5e55b2a',
    MEDIA_R2_BUCKET_NAME:
      process.env.MEDIA_R2_BUCKET_NAME?.trim() ||
      parseDevVar('MEDIA_R2_BUCKET_NAME') ||
      'yiveno-media-dev',
    MEDIA_R2_ACCESS_KEY_ID: parseDevVar('MEDIA_R2_ACCESS_KEY_ID'),
    MEDIA_R2_SECRET_ACCESS_KEY: parseDevVar('MEDIA_R2_SECRET_ACCESS_KEY')
  }
  if (!env.MEDIA_R2_ACCESS_KEY_ID || !env.MEDIA_R2_SECRET_ACCESS_KEY) {
    console.error(
      'FAIL missing MEDIA_R2_ACCESS_KEY_ID / MEDIA_R2_SECRET_ACCESS_KEY in worker/.dev.vars'
    )
    process.exit(1)
  }
  console.log('mode', 'direct_sign')
  console.log('bucket', env.MEDIA_R2_BUCKET_NAME)
  console.log('account_id', env.AI_GATEWAY_ACCOUNT_ID)
  try {
    const signed = await signMediaPutUrl(env, {
      ownerId: userId,
      sha256,
      variant: 'web',
      byteSize
    })
    putUrl = signed.url
    presignHeaders = signed.headers ?? {}
    console.log('presign_http_status', 200)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.log('presign_error', msg)
    process.exit(1)
  }
} else {
  const mintToken = process.env.EVAL_MINT_TOKEN?.trim() || parseDevVar('EVAL_MINT_TOKEN')
  if (!mintToken) {
    console.error('FAIL missing EVAL_MINT_TOKEN (worker/.dev.vars 或环境变量)')
    process.exit(1)
  }

  const mintRes = await fetch(`${API_BASE}/api/eval/mint-session`, {
    method: 'POST',
    headers: { 'x-eval-mint-token': mintToken }
  })
  const mintBody = await mintRes.json().catch(() => ({}))
  if (!mintRes.ok) {
    console.log('mint_http_status', mintRes.status)
    console.log('mint_error', mintBody?.error ?? 'unknown')
    process.exit(1)
  }
  deviceToken = mintBody.accessToken
  userId = mintBody.userId
  if (!deviceToken || !userId) {
    console.error('FAIL mint 无 deviceToken/userId')
    process.exit(1)
  }

  const presign = await postJson(
    '/api/media/presign/put',
    { authorization: `Bearer ${deviceToken}` },
    { sha256, variant: 'web', byteSize }
  )
  console.log('presign_http_status', presign.status)
  if (presign.status !== 200 || !presign.json?.data?.url) {
    console.log('presign_error', presign.json?.error ?? presign.json)
    process.exit(1)
  }
  putUrl = presign.json.data.url
  presignHeaders = presign.json.data.headers ?? {}
}

const headerKeys = Object.keys(presignHeaders)
console.log('presign_header_keys', headerKeys.length ? headerKeys.join(',') : '(none)')

const tmpBody = join(tmpdir(), `yiveno-media-put-${sha256.slice(0, 8)}.bin`)
writeFileSync(tmpBody, bytes)
const curlArgs = ['-sS', '-i', '-X', 'PUT', '--data-binary', `@${tmpBody}`]
for (const [k, v] of Object.entries(presignHeaders)) {
  curlArgs.push('-H', `${k}: ${v}`)
}
curlArgs.push(putUrl)

const curl = spawnSync('curl', curlArgs, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
unlinkSync(tmpBody)

if (curl.error) {
  console.error('FAIL curl', curl.error.message)
  process.exit(1)
}
const raw = curl.stdout ?? ''
const statusLine = raw.split('\r\n')[0] ?? raw.split('\n')[0] ?? ''
const httpMatch = /HTTP\/[\d.]+\s+(\d+)/.exec(statusLine)
const putHttpStatus = httpMatch ? Number(httpMatch[1]) : 0
const bodyStart = raw.indexOf('\r\n\r\n')
const putBody = bodyStart >= 0 ? raw.slice(bodyStart + 4) : ''
const { code, message } = parseS3Xml(putBody)

console.log('put_http_status', putHttpStatus)
console.log('put_s3_code', code ?? '(none)')
console.log('put_s3_message', message ? message.slice(0, 200) : '(none)')
console.log('sha256', sha256)
console.log('byte_size', byteSize)
console.log('owner_id', userId)

if (putHttpStatus >= 200 && putHttpStatus < 300) {
  if (DIRECT_SIGN) {
    console.log('RESULT ok PUT (direct_sign; confirm 跳过 — 无账本预占)')
    process.exit(0)
  }
  const confirm = await postJson(
    '/api/media/presign/confirm',
    { authorization: `Bearer ${deviceToken}` },
    { sha256, variant: 'web' }
  )
  console.log('confirm_http_status', confirm.status)
  if (confirm.status !== 200) {
    console.log('confirm_error', confirm.json?.error ?? confirm.json)
    process.exit(1)
  }
  console.log('RESULT ok PUT+confirm')
  process.exit(0)
}

console.log('RESULT fail PUT')
process.exit(1)
