import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// 直接复用 TS 契约扫描逻辑（经 vitest/tsx 不便；此处内联拷贝精简版）
import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const distRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist')

function normalizeSource(source) {
  const srcIdx = source.lastIndexOf('/src/')
  if (srcIdx >= 0) return `src/${source.slice(srcIdx + '/src/'.length)}`
  const nmIdx = source.lastIndexOf('/node_modules/')
  if (nmIdx >= 0) return `node_modules/${source.slice(nmIdx + '/node_modules/'.length)}`
  return source
}

function collectStaticAssetImports(jsText) {
  const out = new Set()
  for (const match of jsText.matchAll(/from\s*["'](\.\/assets\/[^"']+)["']/g)) {
    out.add(match[1].replace(/^\.\//, ''))
  }
  return [...out]
}

const queue = ['sidepanel.js']
const seen = new Set()
const files = []
while (queue.length) {
  const relativePath = queue.shift()
  if (seen.has(relativePath)) continue
  seen.add(relativePath)
  const absPath = resolve(distRoot, relativePath)
  if (!existsSync(absPath)) continue
  const bytes = readFileSync(absPath)
  const text = bytes.toString('utf8')
  const mapPath = `${absPath}.map`
  const sources = existsSync(mapPath)
    ? (JSON.parse(readFileSync(mapPath, 'utf8')).sources ?? []).map(normalizeSource)
    : []
  files.push({
    relativePath,
    gzipBytes: gzipSync(bytes).length,
    hasZod: text.includes('$Zod') || sources.some(s => /node_modules\/zod\//.test(s)),
    hasIdb: /\bindexedDB\.open\b/.test(text) || text.includes('indexedDBManager'),
    applicationSources: sources.filter(s => s.includes('src/application/')),
    indexeddbSources: sources.filter(s => s.includes('src/infrastructure/indexeddb/'))
  })
  for (const asset of collectStaticAssetImports(text)) {
    if (!seen.has(asset)) queue.push(asset)
  }
}

const total = files.reduce((s, f) => s + f.gzipBytes, 0)
console.log(JSON.stringify({
  totalGzipBytes: total,
  appCount: files.flatMap(f => f.applicationSources).length,
  idbCount: files.flatMap(f => f.indexeddbSources).length,
  zodFiles: files.filter(f => f.hasZod).map(f => f.relativePath),
  idbOpenFiles: files.filter(f => f.hasIdb).map(f => f.relativePath),
  appSample: files.flatMap(f => f.applicationSources.map(s => `${f.relativePath} ← ${s}`)).slice(0, 20),
  top: files.sort((a, b) => b.gzipBytes - a.gzipBytes).slice(0, 15).map(f => [f.relativePath, f.gzipBytes])
}, null, 2))
