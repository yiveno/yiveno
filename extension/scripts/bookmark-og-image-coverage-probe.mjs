/**
 * 覆盖率探针：抽样 URL 列表的 og:image 命中率与疑似 logo 充数率。
 * 用法：bun extension/scripts/bookmark-og-image-coverage-probe.mjs [urls.txt]
 * urls.txt：每行一个 http(s) URL；缺省用内置小样本。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const DEFAULT_URLS = [
  'https://www.nytimes.com/',
  'https://github.com/yiveno/yiveno',
  'https://developer.mozilla.org/en-US/docs/Web/HTML',
  'https://www.wikipedia.org/'
]

const HTML_CAP = 256 * 1024
const TIMEOUT_MS = 12_000

function extractOgImage(html, pageUrl) {
  const re = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
  const m = html.match(re)
  const raw = m?.[1]?.trim()
  if (!raw) {
    return null
  }
  try {
    return new URL(raw, pageUrl).toString()
  } catch {
    return null
  }
}

function looksLikeLogo(url) {
  const lower = url.toLowerCase()
  if (/(^|[/_.-])(logo|site-icon|brand-mark)([/_.-]|$)/i.test(lower)) {
    return true
  }
  if (/favicon|apple-touch-icon/i.test(lower)) {
    return true
  }
  return false
}

async function fetchHtml(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/html' }
    })
    if (!res.ok) {
      return null
    }
    const buf = await res.arrayBuffer()
    const slice = buf.byteLength > HTML_CAP ? buf.slice(0, HTML_CAP) : buf
    return new TextDecoder('utf-8', { fatal: false }).decode(slice)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function loadUrls(argv) {
  const pathArg = argv[2]
  if (!pathArg) {
    return DEFAULT_URLS
  }
  const text = readFileSync(resolve(pathArg), 'utf8')
  return text
    .split(/\n/)
    .map(line => line.trim())
    .filter(line => line.startsWith('http'))
}

const urls = loadUrls(process.argv)
let htmlOk = 0
let ogHit = 0
let logoSurrogate = 0

for (const url of urls) {
  const html = await fetchHtml(url)
  if (!html) {
    console.log(`FAIL_FETCH\t${url}`)
    continue
  }
  htmlOk += 1
  const og = extractOgImage(html, url)
  if (!og) {
    console.log(`NO_OG\t${url}`)
    continue
  }
  ogHit += 1
  const logo = looksLikeLogo(og)
  if (logo) {
    logoSurrogate += 1
  }
  console.log(`${logo ? 'OG_LOGO' : 'OG_OK'}\t${url}\t${og}`)
}

const denom = urls.length
console.log('')
console.log('--- summary ---')
console.log(
  `urls=${denom} html_ok=${htmlOk} og_hit=${ogHit} hit_rate=${denom ? ((ogHit / denom) * 100).toFixed(1) : 0}%`
)
console.log(
  `logo_surrogate_among_hits=${logoSurrogate} logo_rate_among_hits=${ogHit ? ((logoSurrogate / ogHit) * 100).toFixed(1) : 0}%`
)
