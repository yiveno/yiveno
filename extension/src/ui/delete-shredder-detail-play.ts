/**
 * 详情页删除 · 底部碎纸机纸条落仓播放。
 * 条宽/旋转/横漂/opacity 共用 physics；入堆后销毁 DOM。
 */

import {
  DETAIL_STRIP_MAX_DRIFT_PX,
  DETAIL_STRIP_MAX_ROT_DEG,
  deterministicUnit,
  resolveDetailStripVisualWidth,
  resolveStripLayout,
  STRIP_OPACITY_LOCKED,
  STRIP_TARGET_WIDTH_PX
} from '@/ui/delete-shredder-ritual-physics'

const EASE_FLOAT = 'cubic-bezier(0.24, 0.44, 0.44, 0.94)'

/** 文字分段（批注先入 → 正文末→首 → 来源 → 标题压轴） */
export type DetailShredTextBand = {
  kind: 'note' | 'body' | 'meta' | 'title'
  isKraft: boolean
  text: string
  start: number
  end: number
}

export type DetailShredSheetInput = {
  title: string
  sourceLabel: string
  bodyTexts: readonly string[]
  notes: readonly { time: string; text: string }[]
}

/** 从真实标题/正文/批注建加权分段；禁止重复拼接模拟文本 */
export function buildDetailSheetTextBands(sample: DetailShredSheetInput): DetailShredTextBand[] {
  const raw: {
    kind: DetailShredTextBand['kind']
    isKraft: boolean
    text: string
    weight: number
  }[] = []
  if (sample.notes.length > 0) {
    const joinedNotes = sample.notes.map(n => `${n.time} ${n.text}`).join('  ')
    raw.push({
      kind: 'note',
      isKraft: true,
      text: joinedNotes,
      weight: Math.max(85, joinedNotes.length * 1.1)
    })
  }
  for (let i = sample.bodyTexts.length - 1; i >= 0; i--) {
    const text = sample.bodyTexts[i]!
    raw.push({ kind: 'body', isKraft: false, text, weight: Math.max(60, text.length) })
  }
  raw.push({
    kind: 'meta',
    isKraft: false,
    text: sample.sourceLabel,
    weight: 26
  })
  raw.push({
    kind: 'title',
    isKraft: false,
    text: sample.title,
    weight: 44
  })

  const totalWeight = raw.reduce((sum, item) => sum + item.weight, 0) || 1
  let cursor = 0
  return raw.map(item => {
    const start = cursor / totalWeight
    cursor += item.weight
    const end = cursor / totalWeight
    return { kind: item.kind, isKraft: item.isKraft, text: item.text, start, end }
  })
}

export function pickBandAtProgress(
  bands: readonly DetailShredTextBand[],
  progress: number
): DetailShredTextBand {
  const clamped = Math.max(0, Math.min(0.9999, progress))
  return bands.find(b => clamped >= b.start && clamped < b.end) ?? bands[bands.length - 1]!
}

export type SpawnDetailStripInput = {
  chamberEl: HTMLElement
  colIndex: number
  stripW: number
  visualW: number
  chamberW: number
  chamberH: number
  band: DetailShredTextBand
  pileTopY: number
  waveSeed: number
  fallDurationMs: number
  signal?: AbortSignal
  onRecycled?: () => void
}

/** 生成一根细丝并竖直慢飘入堆；入堆销毁 */
export function spawnDetailPaperStrip(input: SpawnDetailStripInput): Animation | null {
  const {
    chamberEl,
    colIndex,
    stripW,
    visualW,
    chamberW,
    chamberH,
    band,
    pileTopY,
    waveSeed,
    fallDurationMs,
    signal,
    onRecycled
  } = input

  if (signal?.aborted) return null

  const u1 = deterministicUnit(waveSeed * 73 + colIndex * 19 + 3)
  const u2 = deterministicUnit(waveSeed * 41 + colIndex * 31 + 7)
  const u3 = deterministicUnit(waveSeed * 29 + colIndex * 11 + 13)

  const rotDeg = Number(((u1 * 2 - 1) * DETAIL_STRIP_MAX_ROT_DEG).toFixed(2))
  const driftX = Number(((u2 * 2 - 1) * DETAIL_STRIP_MAX_DRIFT_PX).toFixed(2))
  const stripH = Math.round(44 + u3 * 18)

  const el = document.createElement('div')
  el.className = 'dsr-shred-strip'
  if (band.isKraft) el.classList.add('dsr-shred-strip--kraft')
  else if (colIndex % 2 === 1) el.classList.add('dsr-shred-strip--alt')

  el.style.width = `${visualW.toFixed(2)}px`
  el.style.height = `${stripH}px`
  el.style.left = `${(colIndex * stripW + 0.17).toFixed(2)}px`
  el.style.opacity = String(STRIP_OPACITY_LOCKED)

  const ink = document.createElement('div')
  ink.className = 'dsr-shred-strip__ink'
  if (band.kind === 'title') ink.classList.add('dsr-shred-strip__ink--title')
  else if (band.kind === 'meta') ink.classList.add('dsr-shred-strip__ink--meta')
  else if (band.kind === 'note') ink.classList.add('dsr-shred-strip__ink--note')
  else ink.classList.add('dsr-shred-strip__ink--body')

  ink.style.width = `${Math.round(chamberW)}px`
  // 真实文本按列对齐；禁止重复拼接
  const vertOffset = Math.round((waveSeed % 3) * 14)
  ink.style.transform = `translate3d(${(-colIndex * stripW).toFixed(1)}px, ${-vertOffset}px, 0)`
  ink.textContent = band.text
  el.appendChild(ink)

  const startY = -Math.round(stripH * 0.52)
  const targetY = Math.max(startY + 26, Math.round(pileTopY - stripH * 0.12 + 14))
  const midY = Math.round(startY + (targetY - startY) * 0.52)
  void chamberH

  chamberEl.appendChild(el)

  const a = el.animate(
    [
      {
        opacity: STRIP_OPACITY_LOCKED,
        transform: `translate3d(0px, ${startY}px, 0) rotate(0deg)`
      },
      {
        opacity: STRIP_OPACITY_LOCKED,
        transform: `translate3d(${(driftX * 0.55).toFixed(2)}px, ${midY}px, 0) rotate(${(rotDeg * 0.55).toFixed(2)}deg)`,
        offset: 0.52
      },
      {
        opacity: STRIP_OPACITY_LOCKED,
        transform: `translate3d(${driftX.toFixed(2)}px, ${targetY}px, 0) rotate(${rotDeg.toFixed(2)}deg)`
      }
    ],
    {
      duration: fallDurationMs,
      easing: EASE_FLOAT,
      fill: 'forwards'
    }
  )

  const recycle = () => {
    el.remove()
    onRecycled?.()
  }
  a.onfinish = recycle
  a.oncancel = recycle
  signal?.addEventListener(
    'abort',
    () => {
      try {
        a.cancel()
      } catch {
        // ignore
      }
      el.remove()
    },
    { once: true }
  )
  return a
}

export function computeDetailChamberStripGeometry(chamberWidth: number): {
  count: number
  stripW: number
  visualW: number
} {
  const { count, stripW } = resolveStripLayout(chamberWidth, STRIP_TARGET_WIDTH_PX)
  const visualW = resolveDetailStripVisualWidth(stripW)
  return { count, stripW, visualW }
}
