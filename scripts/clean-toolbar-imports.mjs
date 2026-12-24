/**
 * 按 body 用量重写 selection-toolbar 切片文件的 import。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../extension/src/content/selection-toolbar'
)
const files = [
  'selection-toolbar-actions.ts',
  'selection-toolbar-actions-region.ts',
  'selection-toolbar-render.ts',
  'selection-toolbar-render-panels.ts',
  'selection-toolbar-render-note.ts',
  'selection-toolbar-events.ts',
  'selection-toolbar-events-lifecycle.ts'
]

function scrub(body) {
  return body.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ')
}

function isUsed(name, body) {
  const re = new RegExp(`\\b${name}\\b`, 'g')
  let m
  while ((m = re.exec(body))) {
    if (body[m.index - 1] === '.') continue
    if (/^\s*:/.test(body.slice(m.index + name.length))) continue
    return true
  }
  return false
}

function filterImports(importBlock, body) {
  const scan = scrub(body)
  const kept = []
  for (const chunk of importBlock.split(/(?=^import )/m).filter(Boolean)) {
    if (!chunk.trim()) continue
    if (/^import\s+['"]/.test(chunk.trim())) {
      kept.push(chunk.endsWith('\n') ? chunk : chunk + '\n')
      continue
    }
    const m2 = chunk.match(
      /^import\s+(type\s+)?(?:(\w+)(?:\s*,\s*)?)?(?:\{([\s\S]*?)\})?\s*from\s*['"]([^'"]+)['"];?\s*$/
    )
    if (!m2) continue
    const isType = Boolean(m2[1])
    const defaultName = m2[2]
    const names = (m2[3] || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => {
        const mm = s.match(/^(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?$/)
        if (!mm) return null
        return { raw: s, local: mm[2] || mm[1], isType: /^\s*type\s+/.test(s) || isType }
      })
      .filter(Boolean)
    const used = names.filter(n => isUsed(n.local, scan))
    const usedDefault = defaultName && isUsed(defaultName, scan)
    if (!used.length && !usedDefault) continue
    const typeOnly = isType || (used.every(n => n.isType) && !usedDefault)
    const head = typeOnly ? 'import type ' : 'import '
    const def = usedDefault ? `${defaultName}${used.length ? ', ' : ''}` : ''
    const named = used.length
      ? `{\n  ${used
          .map(n => (typeOnly ? n.raw.replace(/^\s*type\s+/, '') : n.raw).trim())
          .join(',\n  ')}\n}`
      : ''
    kept.push(`${head}${def}${named} from '${m2[4]}'\n`)
  }
  return kept.join('')
}

for (const f of files) {
  const path = join(DIR, f)
  const text = readFileSync(path, 'utf8')
  const docMatch = text.match(/^(\/\*\*[\s\S]*?\*\/\n)/)
  const doc = docMatch ? docMatch[1] : ''
  const rest = text.slice(doc.length)

  // 收集连续 import 块（含多行）
  const lines = rest.split('\n')
  let i = 0
  const importLines = []
  while (i < lines.length) {
    const l = lines[i]
    if (l.startsWith('import ')) {
      importLines.push(l)
      i++
      // 多行 import：直到 from '...' 或 ;
      if (!/;\s*$/.test(l) && !/from\s+['"]/.test(l)) {
        while (i < lines.length) {
          importLines.push(lines[i])
          if (/from\s+['"][^'"]+['"];?\s*$/.test(lines[i])) {
            i++
            break
          }
          i++
        }
      }
      continue
    }
    if (l === '' && importLines.length) {
      importLines.push(l)
      i++
      continue
    }
    break
  }
  // 去掉尾部空行
  while (importLines.length && importLines[importLines.length - 1] === '') importLines.pop()
  const importBlock = importLines.join('\n') + '\n'
  const body = lines.slice(i).join('\n')
  const filtered = filterImports(importBlock, body)
  writeFileSync(path, `${doc}${filtered}\n${body.startsWith('\n') ? body.slice(1) : body}`)
  console.log(f, readFileSync(path, 'utf8').split('\n').length)
}
