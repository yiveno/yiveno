/**
 * 构建期：HCT 色调阶梯生成 Accent + surface 染色 token 对（设计标准 §3.3.2）。
 *
 * 用法（仓根）：
 *   bun run tokens:generate-accent
 *
 * 读 accent-seeds.json → 写 accent.css（非 sage：强调三元 + surface/card/border 染色）
 * + dark.css sage 强调三元（表面冻结）+ accent-preference.ts + 色点 swatch。
 * 禁止扩展运行时算色；对比度门禁由 accent-contrast / semantic-role-contrast 断言。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities'

const here = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(here, '..')
const repoRoot = resolve(pkgRoot, '../..')

const seedsPath = resolve(pkgRoot, 'accent-seeds.json')
const accentCssPath = resolve(pkgRoot, 'css/accent.css')
const darkCssPath = resolve(pkgRoot, 'css/dark.css')
const preferencePath = resolve(repoRoot, 'extension/src/core/settings/accent-preference.ts')
const panelCssPath = resolve(repoRoot, 'extension/src/pages/settings/settings-panel.css')

const MIN_TEXT = 4.5

function lin(channel) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex) {
  const h = hex.replace('#', '')
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(a, b) {
  const L1 = luminance(a)
  const L2 = luminance(b)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

function mixHex(fg, bg, p) {
  const parse = hex => {
    const h = hex.replace('#', '')
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16)
    ]
  }
  const f = parse(fg)
  const b = parse(bg)
  const out = f.map((v, i) => Math.round(v * p + b[i] * (1 - p)))
  return `#${out.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function toHex(hue, chroma, tone) {
  return hexFromArgb(Hct.from(hue, chroma, tone).toInt()).toLowerCase()
}

/** accent 对 surface/card ≥4.5；68% 焦点环对 surface/card/raised ≥3；soft 焦点 ≥3。 */
function accentPassesGates(accentHex, surfaces) {
  const { surface, card, raised } = surfaces
  if (contrastRatio(accentHex, surface) < MIN_TEXT) return false
  if (contrastRatio(accentHex, card) < MIN_TEXT) return false
  for (const bg of [surface, card, raised]) {
    const ring = mixHex(accentHex, bg, 0.68)
    if (contrastRatio(ring, bg) < 3) return false
  }
  const soft = mixHex(accentHex, surface, 0.14)
  if (contrastRatio(accentHex, soft) < 3) return false
  return true
}

/**
 * 自 startTone 向极端 tone 步进，直到过 accent 门禁。
 * preferDark=true → 降 tone（浅底上的深强调色）。
 */
function findAccentTone(hue, chroma, surfaces, preferDark, startTone) {
  const step = preferDark ? -0.5 : 0.5
  const limit = preferDark ? 4 : 96
  let tone = startTone
  for (let i = 0; i < 240; i += 1) {
    const hex = toHex(hue, chroma, tone)
    if (accentPassesGates(hex, surfaces)) {
      return { tone, hex }
    }
    tone += step
    if ((preferDark && tone < limit) || (!preferDark && tone > limit)) {
      break
    }
  }
  throw new Error(
    `找不到达标 accent tone（preferDark=${preferDark}, start=${startTone}, hue=${hue}）`
  )
}

/** on-accent：自高/低 tone 向中靠，直至对 accent ≥ MIN_TEXT。 */
function findOnAccent(hue, chroma, accentHex, preferLight) {
  const step = preferLight ? -0.5 : 0.5
  const limit = 50
  let tone = preferLight ? 95 : 10
  for (let i = 0; i < 240; i += 1) {
    const hex = toHex(hue, chroma, tone)
    if (contrastRatio(hex, accentHex) >= MIN_TEXT) {
      return { tone, hex }
    }
    tone += step
    if ((preferLight && tone < limit) || (!preferLight && tone > limit)) {
      break
    }
  }
  throw new Error(`找不到达标 on-accent（accent=${accentHex}）`)
}

/**
 * 同色相低 chroma 表面三档（背景/卡面/边框）+ raised。
 * sage：冻结字面；其余：按 surfaceTint tone/chroma 目标生成，并断言正文 ≥4.5。
 */
function buildSurfacePair(hue, scheme, surfaceTint, freeze) {
  const targets = surfaceTint[scheme]
  const onSurface = targets.onSurface.toLowerCase()
  const onSurfaceMuted = targets.onSurfaceMuted.toLowerCase()

  let surface
  let card
  let border
  let raised
  if (freeze) {
    const frozen = surfaceTint.sageFrozen[scheme]
    surface = frozen.surface.toLowerCase()
    card = frozen.card.toLowerCase()
    border = frozen.border.toLowerCase()
    raised = frozen.raised.toLowerCase()
  } else {
    surface = toHex(hue, targets.surface.chroma, targets.surface.tone)
    card = toHex(hue, targets.card.chroma, targets.card.tone)
    border = toHex(hue, targets.border.chroma, targets.border.tone)
    raised = toHex(hue, targets.raised.chroma, targets.raised.tone)
  }

  for (const [name, bg] of [
    ['surface', surface],
    ['card', card],
    ['raised', raised]
  ]) {
    const ratio = contrastRatio(onSurface, bg)
    if (ratio < MIN_TEXT) {
      throw new Error(
        `染色底正文对比不足：${scheme}/${name} on=${onSurface} bg=${bg} ratio=${ratio.toFixed(3)}`
      )
    }
  }

  return { surface, card, border, raised, onSurface, onSurfaceMuted }
}

function buildPresetTokens(preset, toneTargets, surfaceTint) {
  const seedHct = Hct.fromInt(argbFromHex(preset.seed))
  const { hue, chroma } = seedHct
  const freeze = Boolean(preset.freezeSurfaces)

  const lightSurfaces = buildSurfacePair(hue, 'light', surfaceTint, freeze)
  const darkSurfaces = buildSurfacePair(hue, 'dark', surfaceTint, freeze)

  const lightAccent = findAccentTone(hue, chroma, lightSurfaces, true, toneTargets.lightAccent)
  const darkAccent = findAccentTone(hue, chroma, darkSurfaces, false, toneTargets.darkAccent)

  let lightHover = findAccentTone(
    hue,
    chroma,
    lightSurfaces,
    true,
    Math.max(4, lightAccent.tone + toneTargets.lightHoverDelta)
  )
  if (lightHover.hex === lightAccent.hex) {
    lightHover = findAccentTone(
      hue,
      chroma,
      lightSurfaces,
      true,
      Math.max(4, lightAccent.tone - 10)
    )
  }

  let darkHover = findAccentTone(
    hue,
    chroma,
    darkSurfaces,
    false,
    Math.min(96, darkAccent.tone + toneTargets.darkHoverDelta)
  )
  if (darkHover.hex === darkAccent.hex) {
    darkHover = findAccentTone(hue, chroma, darkSurfaces, false, Math.min(96, darkAccent.tone + 12))
  }

  const lightOn = findOnAccent(hue, chroma, lightAccent.hex, true)
  const darkOn = findOnAccent(hue, chroma, darkAccent.hex, false)

  return {
    id: preset.id,
    label: preset.label,
    seed: preset.seed.toLowerCase(),
    hue: Number(hue.toFixed(3)),
    chroma: Number(chroma.toFixed(3)),
    writeAccentCss: preset.writeAccentCss,
    writeDarkCss: preset.writeDarkCss,
    freezeSurfaces: freeze,
    light: {
      accent: lightAccent.hex,
      accentHover: lightHover.hex,
      onAccent: lightOn.hex,
      surface: lightSurfaces.surface,
      surfaceCard: lightSurfaces.card,
      border: lightSurfaces.border,
      surfaceRaised: lightSurfaces.raised,
      onSurface: lightSurfaces.onSurface
    },
    dark: {
      accent: darkAccent.hex,
      accentHover: darkHover.hex,
      onAccent: darkOn.hex,
      surface: darkSurfaces.surface,
      surfaceCard: darkSurfaces.card,
      border: darkSurfaces.border,
      surfaceRaised: darkSurfaces.raised,
      onSurface: darkSurfaces.onSurface
    }
  }
}

function renderAccentCss(presets) {
  const header = `/**
 * 扩展专属 Accent 强调色 + surface 染色覆盖（由 DOM \`data-accent\` 驱动）。
 *
 * - 仅由 extension-ui.css / 划词·语音 Shadow 注入；官网不 import 本文件。
 * - Sage 为默认：不写选择器，吃 dark.css 的 light-dark 原值（表面+强调零差异锚点）。
 * - 覆写：\`--accent\` / \`--accent-hover\` / \`--on-accent\`；
 *   以及同色相低 chroma 三档 \`--surface\` / \`--surface-card\` / \`--border\`
 *   （+ \`--surface-raised\`；\`--surface-white\` / \`--surface-2\` / \`--surface-chrome\` 派生）。
 *   派生项（focus-ring / surface-accent-soft / voice-meter / primary-alpha）
 *   经 \`var(--accent)\` / \`var(--surface)\` 自动跟随；\`semantic-info\` 不随 Accent。
 *   Pro 渐变不在此文件、不随 Accent。
 * - 每预设浅/深一对同色相字面，经 \`light-dark()\` 随 \`:root\` color-scheme 切换
 *  （由 \`data-color-scheme\` 驱动）；禁再写 \`data-color-scheme=dark\` 分块。
 * - 生成口径（设计标准 §3.3.2）：HCT；\`bun run tokens:generate-accent\` 构建期写入；
 *   种子 \`accent-seeds.json\`。对比度 ≥4.5（含染色底正文）契约断言不变。
 * - 请勿手改本文件色值；改种子后重跑生成脚本。
 */

`

  const blocks = presets
    .filter(p => p.writeAccentCss)
    .map(p => {
      const title = p.id.charAt(0).toUpperCase() + p.id.slice(1)
      return `/* ── ${title} · seed ${p.seed} · hue ${p.hue} ── */
:root[data-accent='${p.id}'] {
  --surface: light-dark(${p.light.surface}, ${p.dark.surface});
  --surface-card: light-dark(${p.light.surfaceCard}, ${p.dark.surfaceCard});
  --surface-raised: light-dark(${p.light.surfaceRaised}, ${p.dark.surfaceRaised});
  --surface-white: var(--surface-card);
  --surface-2: color-mix(in srgb, var(--surface) 82%, var(--border));
  --surface-chrome: color-mix(in srgb, var(--surface) 55%, var(--surface-2));
  --border: light-dark(${p.light.border}, ${p.dark.border});
  --accent: light-dark(${p.light.accent}, ${p.dark.accent});
  --accent-hover: light-dark(${p.light.accentHover}, ${p.dark.accentHover});
  --on-accent: light-dark(${p.light.onAccent}, ${p.dark.onAccent});
}
`
    })
    .join('\n')

  return header + blocks
}

function patchDarkCssSage(darkCss, sage) {
  // 仅替换强调三元；表面段保持 sageFrozen 锚点，禁止本脚本改写。
  const marker = '/* ── 边框 / 强调 ── */'
  const markerAt = darkCss.indexOf(marker)
  if (markerAt < 0) {
    throw new Error('dark.css 未找到「边框 / 强调」段')
  }
  const head = darkCss.slice(0, markerAt)
  let tail = darkCss.slice(markerAt)
  const replacements = [
    ['--accent', sage.light.accent, sage.dark.accent],
    ['--accent-hover', sage.light.accentHover, sage.dark.accentHover],
    ['--on-accent', sage.light.onAccent, sage.dark.onAccent]
  ]
  for (const [name, light, dark] of replacements) {
    const re = new RegExp(`${name}:\\s*light-dark\\([^)]+\\);`)
    if (!re.test(tail)) {
      throw new Error(`dark.css 未找到 ${name} light-dark 声明`)
    }
    tail = tail.replace(re, `${name}: light-dark(${light}, ${dark});`)
  }
  return head + tail
}

function renderPreferenceTokens(presets) {
  const lines = presets.map(p => {
    return `  ${p.id}: {
    light: {
      accent: '${p.light.accent}',
      accentHover: '${p.light.accentHover}',
      onAccent: '${p.light.onAccent}',
      surface: '${p.light.surface}',
      surfaceCard: '${p.light.surfaceCard}',
      border: '${p.light.border}',
      surfaceRaised: '${p.light.surfaceRaised}'
    },
    dark: {
      accent: '${p.dark.accent}',
      accentHover: '${p.dark.accentHover}',
      onAccent: '${p.dark.onAccent}',
      surface: '${p.dark.surface}',
      surfaceCard: '${p.dark.surfaceCard}',
      border: '${p.dark.border}',
      surfaceRaised: '${p.dark.surfaceRaised}'
    }
  }`
  })
  return `/** 各预设浅/深强调三元 + surface 染色三档（HCT 构建期；与 accent.css / dark.css 同源）。 */
export const ACCENT_TOKEN_VALUES = {
${lines.join(',\n')}
} as const satisfies Record<
  AccentPreference,
  Record<
    'light' | 'dark',
    {
      accent: string
      accentHover: string
      onAccent: string
      surface: string
      surfaceCard: string
      border: string
      surfaceRaised: string
    }
  >
>`
}

function patchPreferenceTs(source, block) {
  const startMark = '/** 各预设浅/深'
  const endMark = '} as const satisfies Record<'
  const start = source.indexOf(startMark)
  if (start < 0) {
    throw new Error('accent-preference.ts 未找到 ACCENT_TOKEN_VALUES 注释头')
  }
  const end = source.indexOf(endMark, start)
  if (end < 0) {
    throw new Error('accent-preference.ts 未找到 ACCENT_TOKEN_VALUES satisfies 尾')
  }
  // 新 satisfies 可能多行嵌套；找到块末 `>`（satisfies 泛参闭合）
  let depth = 0
  let closeAt = -1
  for (let i = end; i < source.length; i += 1) {
    const ch = source[i]
    if (ch === '<') depth += 1
    if (ch === '>') {
      depth -= 1
      if (depth === 0) {
        closeAt = i + 1
        break
      }
    }
  }
  if (closeAt < 0) {
    throw new Error('accent-preference.ts ACCENT_TOKEN_VALUES 尾 `>` 缺失')
  }
  return `${source.slice(0, start)}${block}${source.slice(closeAt)}`
}

function renderSwatchCss(presets) {
  const rules = presets
    .map(
      p => `.settings-accent-picker__swatch[data-accent='${p.id}'] {
  background: linear-gradient(to right, ${p.light.accent} 50%, ${p.dark.accent} 50%);
}`
    )
    .join('\n\n')
  return `/* stylelint-disable color-no-hex -- Accent 色点与 accent-preference 同源字面量 */
${rules}
/* stylelint-enable color-no-hex */`
}

function patchPanelCss(source, swatchBlock) {
  const startMark = '/* stylelint-disable color-no-hex -- Accent 色点'
  const endMark = '/* stylelint-enable color-no-hex */'
  const start = source.indexOf(startMark)
  if (start < 0) {
    throw new Error('settings-panel.css 未找到色点 stylelint-disable 标记')
  }
  const end = source.indexOf(endMark, start)
  if (end < 0) {
    throw new Error('settings-panel.css 未找到色点 stylelint-enable 标记')
  }
  return `${source.slice(0, start)}${swatchBlock}${source.slice(end + endMark.length)}`
}

function main() {
  const config = JSON.parse(readFileSync(seedsPath, 'utf8'))
  if (!config.surfaceTint) {
    throw new Error('accent-seeds.json 缺 surfaceTint')
  }
  const built = config.presets.map(p =>
    buildPresetTokens(p, config.toneTargets, config.surfaceTint)
  )

  writeFileSync(accentCssPath, renderAccentCss(built), 'utf8')

  const sage = built.find(p => p.id === 'sage')
  if (!sage?.writeDarkCss || !sage.freezeSurfaces) {
    throw new Error('sage 须 writeDarkCss=true 且 freezeSurfaces=true')
  }
  const darkCss = readFileSync(darkCssPath, 'utf8')
  writeFileSync(darkCssPath, patchDarkCssSage(darkCss, sage), 'utf8')

  const pref = readFileSync(preferencePath, 'utf8')
  writeFileSync(preferencePath, patchPreferenceTs(pref, renderPreferenceTokens(built)), 'utf8')

  const panel = readFileSync(panelCssPath, 'utf8')
  writeFileSync(panelCssPath, patchPanelCss(panel, renderSwatchCss(built)), 'utf8')

  console.log('Accent HCT + surface 染色生成完成（构建期 · 非运行时）')
  for (const p of built) {
    console.log(
      `${p.id}\taccent L ${p.light.accent}/${p.light.accentHover}/${p.light.onAccent}\tD ${p.dark.accent}/${p.dark.accentHover}/${p.dark.onAccent}`
    )
    console.log(
      `${p.id}\tsurface L ${p.light.surface}/${p.light.surfaceCard}/${p.light.border}\tD ${p.dark.surface}/${p.dark.surfaceCard}/${p.dark.border}${p.freezeSurfaces ? '\t[frozen]' : ''}`
    )
  }
}

main()
