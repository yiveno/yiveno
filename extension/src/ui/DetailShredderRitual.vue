<script setup lang="ts">
/**
 * 详情删除 · 底部碎纸机仪式。
 * 顶栏/返回静止；内容纸自上而下喂入；API 失败整纸复原。
 */
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'

import {
  buildDetailSheetTextBands,
  computeDetailChamberStripGeometry,
  pickBandAtProgress,
  spawnDetailPaperStrip,
  type DetailShredSheetInput
} from '@/ui/delete-shredder-detail-play'
import {
  DELETE_SHREDDER_EASE_EMP,
  DELETE_SHREDDER_EASE_STD,
  DETAIL_LONG_TOTAL_CAP_MS
} from '@/ui/delete-shredder-ritual-physics'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import '@/ui/delete-shredder-ritual.css'

defineOptions({ name: 'DetailShredderRitual' })

const props = defineProps<{
  active: boolean
  /** API 已成功：演完进空状态；未决时并行等 settle */
  apiOutcome: 'pending' | 'success' | 'failure'
  sheet: DetailShredSheetInput
  skipLabel: string
  hasNotes: boolean
}>()

const emit = defineEmits<{
  done: []
  restored: []
  skip: []
}>()

const rootRef = useTemplateRef<HTMLElement>('rootRef')
const dockRef = useTemplateRef<HTMLElement>('dockRef')
const chamberRef = useTemplateRef<HTMLElement>('chamberRef')
const paperProxyRef = useTemplateRef<HTMLElement>('paperProxyRef')
const ledRef = useTemplateRef<HTMLElement>('ledRef')

const showSkip = ref(false)
let abort: AbortController | null = null
let capTimer = 0

function clearRuntime(): void {
  if (abort) {
    abort.abort()
    abort = null
  }
  if (capTimer) {
    clearTimeout(capTimer)
    capTimer = 0
  }
  showSkip.value = false
  if (chamberRef.value) chamberRef.value.innerHTML = ''
}

function anim(el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions): Animation {
  return el.animate(keyframes, { fill: 'forwards', ...opts })
}

async function waitAnim(a: Animation, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  await new Promise<void>(resolve => {
    const done = () => resolve()
    a.onfinish = done
    a.oncancel = done
    signal.addEventListener(
      'abort',
      () => {
        try {
          a.cancel()
        } catch {
          // ignore
        }
        resolve()
      },
      { once: true }
    )
  })
}

async function runRitual(): Promise<void> {
  clearRuntime()
  abort = new AbortController()
  const signal = abort.signal
  showSkip.value = true

  if (!interfaceAnimationEnabled()) {
    const outcome = await waitUntilOutcome(signal)
    if (signal.aborted) return
    if (outcome === 'failure') {
      emit('restored')
      return
    }
    emit('done')
    return
  }

  await nextTick()
  const dock = dockRef.value
  const chamber = chamberRef.value
  const paper = paperProxyRef.value
  const led = ledRef.value
  if (!dock || !chamber || !paper || !led) {
    emit('done')
    return
  }

  led.classList.remove('dsr-detail-led--error')
  led.classList.add('dsr-detail-led--active')

  // 碎纸机升起
  const popIn = anim(
    dock,
    [
      { transform: 'translate3d(0, 110%, 0)', opacity: 0 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 }
    ],
    { duration: 215, easing: DELETE_SHREDDER_EASE_EMP }
  )
  await waitAnim(popIn, signal)
  if (signal.aborted) return

  const bands = buildDetailSheetTextBands(props.sheet)
  const chamberW = chamber.clientWidth || 430
  const chamberH = chamber.clientHeight || 114
  const { count, stripW, visualW } = computeDetailChamberStripGeometry(chamberW)
  const isLong = props.sheet.bodyTexts.join('').length > 900
  const feedMs = isLong ? 980 : 1100
  const waveIntervalMs = isLong ? 70 : 92
  const maxPileH = isLong ? 98 : props.hasNotes ? 74 : 64

  // 内容纸下移喂入（代理层；真纸由宿主 visibility 藏）
  const feed = anim(
    paper,
    [
      { transform: 'translate3d(0, 0, 0)' },
      { transform: 'translate3d(0, 12px, 0)', offset: 0.08 },
      { transform: `translate3d(0, ${Math.round(maxPileH + 120)}px, 0)` }
    ],
    { duration: feedMs, easing: DELETE_SHREDDER_EASE_STD }
  )

  const feedStart = performance.now()
  let waveIdx = 0
  let lastWaveAt = 0

  await new Promise<void>(resolve => {
    const step = (now: number) => {
      if (signal.aborted) {
        resolve()
        return
      }
      const apiFailed = props.apiOutcome === 'failure'
      if (apiFailed) {
        resolve()
        return
      }
      const elapsed = now - feedStart
      const progress = Math.min(1, elapsed / feedMs)
      if (elapsed - lastWaveAt >= waveIntervalMs && progress < 0.86) {
        lastWaveAt = elapsed
        const band = pickBandAtProgress(bands, progress)
        const pileTopY = Math.max(18, chamberH - Math.round(maxPileH * progress))
        const phaseSlot = waveIdx % 4
        const col = Math.min(count - 1, Math.floor((waveIdx * 7 + phaseSlot * 3) % count))
        spawnDetailPaperStrip({
          chamberEl: chamber,
          colIndex: col,
          stripW,
          visualW,
          chamberW,
          chamberH,
          band,
          pileTopY,
          waveSeed: waveIdx + 1,
          fallDurationMs: Math.round(235 + (pileTopY / chamberH) * 85),
          signal
        })
        waveIdx += 1
      }
      if (progress < 1) {
        requestAnimationFrame(step)
      } else {
        resolve()
      }
    }
    requestAnimationFrame(step)
    void waitAnim(feed, signal)
  })

  if (signal.aborted) return

  const finalOutcome =
    props.apiOutcome === 'pending' ? await waitUntilOutcome(signal) : props.apiOutcome
  if (finalOutcome === 'failure') {
    led.classList.remove('dsr-detail-led--active')
    led.classList.add('dsr-detail-led--error')
    chamber.innerHTML = ''
    const restore = anim(
      paper,
      [
        { transform: paper.style.transform || 'translate3d(0, 40px, 0)' },
        { transform: 'translate3d(0, 0, 0)' }
      ],
      { duration: 300, easing: DELETE_SHREDDER_EASE_EMP }
    )
    const exit = anim(
      dock,
      [
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        { transform: 'translate3d(0, 110%, 0)', opacity: 0 }
      ],
      { duration: 220, easing: DELETE_SHREDDER_EASE_STD }
    )
    await Promise.all([waitAnim(restore, signal), waitAnim(exit, signal)])
    if (!signal.aborted) emit('restored')
    return
  }

  // 成功：机身退出 → done
  const exitOk = anim(
    dock,
    [
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      { transform: 'translate3d(0, 110%, 0)', opacity: 0 }
    ],
    { duration: 205, easing: DELETE_SHREDDER_EASE_STD }
  )
  await waitAnim(exitOk, signal)
  chamber.innerHTML = ''
  if (!signal.aborted) emit('done')
}

function waitUntilOutcome(signal: AbortSignal): Promise<'success' | 'failure'> {
  if (props.apiOutcome === 'success' || props.apiOutcome === 'failure') {
    return Promise.resolve(props.apiOutcome)
  }
  return new Promise(resolve => {
    const stop = watch(
      () => props.apiOutcome,
      v => {
        if (v === 'success' || v === 'failure') {
          stop()
          resolve(v)
        }
      }
    )
    signal.addEventListener(
      'abort',
      () => {
        stop()
        resolve('failure')
      },
      { once: true }
    )
  })
}

function handleSkip(): void {
  emit('skip')
  clearRuntime()
  if (props.apiOutcome === 'failure') {
    emit('restored')
  } else {
    emit('done')
  }
}

watch(
  () => props.active,
  async active => {
    if (!active) {
      clearRuntime()
      return
    }
    capTimer = window.setTimeout(() => {
      if (props.apiOutcome === 'failure') {
        handleSkip()
      } else if (props.apiOutcome === 'success' || props.apiOutcome === 'pending') {
        // 长内容封顶：若仍 pending 等一小会；已成功则收尾
        if (props.apiOutcome === 'success') {
          clearRuntime()
          emit('done')
        }
      }
    }, DETAIL_LONG_TOTAL_CAP_MS)
    await runRitual()
  }
)

onBeforeUnmount(() => {
  clearRuntime()
})

defineExpose({
  focusSkip(): void {
    rootRef.value?.querySelector<HTMLButtonElement>('.dsr-detail-skip')?.focus()
  }
})
</script>

<template>
  <div v-if="active" ref="rootRef" class="dsr-detail-root" data-testid="detail-shredder-ritual">
    <div ref="paperProxyRef" class="dsr-detail-paper-proxy" aria-hidden="true">
      <p class="dsr-detail-paper-proxy__title">{{ sheet.title }}</p>
      <p class="dsr-detail-paper-proxy__meta">{{ sheet.sourceLabel }}</p>
      <p v-for="(block, idx) in sheet.bodyTexts" :key="idx" class="dsr-detail-paper-proxy__body">
        {{ block }}
      </p>
      <p v-for="(note, idx) in sheet.notes" :key="`n-${idx}`" class="dsr-detail-paper-proxy__note">
        {{ note.time }} {{ note.text }}
      </p>
    </div>

    <div ref="dockRef" class="dsr-detail-dock" aria-hidden="true">
      <div class="dsr-detail-chassis">
        <div class="dsr-detail-head">
          <div ref="ledRef" class="dsr-detail-led" />
          <div class="dsr-detail-slot" />
        </div>
        <div class="dsr-detail-bin">
          <div ref="chamberRef" class="dsr-detail-chamber" />
        </div>
      </div>
    </div>

    <button
      v-if="showSkip"
      type="button"
      class="dsr-detail-skip"
      data-testid="detail-shredder-skip"
      :title="skipLabel"
      :aria-label="skipLabel"
      @click="handleSkip"
    >
      {{ skipLabel }}
    </button>
  </div>
</template>

<style scoped>
.dsr-detail-root {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-sticky) + 4);
  pointer-events: none;
  overflow: hidden;
}

.dsr-detail-paper-proxy {
  position: absolute;
  left: 0;
  right: 0;
  top: var(--space-dsr-paper-proxy-top);
  max-width: 100%;
  margin: 0 auto;
  padding: var(--space-md) var(--space-indent);
  border-radius: var(--radius-lg);
  background: var(--surface-card);
  border: 1px solid var(--border);
  color: var(--on-surface);
  will-change: transform;
  box-sizing: border-box;
}

.dsr-detail-paper-proxy__title {
  margin: 0 0 var(--space-dsr-gap-pill);
  font-size: var(--text-fluid-16);
  font-weight: 600;
}

.dsr-detail-paper-proxy__meta {
  margin: 0 0 var(--space-dsr-print-y);
  font-size: var(--text-caption);
  color: var(--on-surface-muted);
}

.dsr-detail-paper-proxy__body {
  margin: 0 0 var(--space-xs);
  font-size: var(--text-meta);
  line-height: 1.45;
}

.dsr-detail-paper-proxy__note {
  margin: 0 0 var(--space-dsr-gap-pill);
  font-size: var(--text-caption);
  color: var(--dsr-kraft-ink);
  background: color-mix(in srgb, var(--dsr-kraft-strip) 70%, transparent);
  padding: var(--space-dsr-gap-pill) var(--space-xs);
  border-radius: var(--radius-sm);
}

.dsr-detail-dock {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  place-items: end center;
  padding: 0 var(--space-dsr-dock-x) var(--space-dsr-dock-y);
  transform: translate3d(0, 110%, 0);
  opacity: 0;
  will-change: transform, opacity;
}

.dsr-detail-chassis {
  width: min(460px, 100%);
  border-radius: var(--radius-lg) var(--radius-lg) var(--radius) var(--radius);
  overflow: hidden;
  border: 1px solid var(--dsr-shred-head-stroke);
  box-shadow: var(--shadow-ink-md);
}

.dsr-detail-head {
  background: linear-gradient(
    to bottom,
    var(--dsr-shred-head-top),
    var(--dsr-shred-head-mid) 55%,
    var(--dsr-shred-head-bot)
  );
  padding: var(--space-dsr-head-pad-y) var(--space-dsr-head-pad-x) var(--space-dsr-head-pad-y-lo);
  display: grid;
  gap: var(--space-xs);
}

.dsr-detail-led {
  width: var(--space-dsr-led);
  height: var(--space-dsr-led);
  border-radius: var(--radius-full);
  background: var(--dsr-shred-led-idle);
  justify-self: end;
}

.dsr-detail-led--active {
  background: var(--dsr-shred-led-active);
}

.dsr-detail-led--error {
  background: var(--dsr-shred-led-error);
}

.dsr-detail-slot {
  height: var(--space-dsr-slot-h);
  border-radius: var(--radius-xs);
  background: var(--dsr-shred-slot-deep);
  box-shadow: inset 0 1px 0 var(--dsr-shred-slot-lip);
}

.dsr-detail-bin {
  background: var(--dsr-shred-bin-frame);
  border-top: 1px solid var(--dsr-shred-bin-border);
  padding: var(--space-dsr-bin-pad);
}

.dsr-detail-chamber {
  position: relative;
  height: var(--space-dsr-chamber-h);
  border-radius: var(--radius-sm);
  background: var(--dsr-shred-bin-back);
  border: 1px solid var(--dsr-shred-bin-border);
  overflow: hidden;
  box-shadow: inset 0 0 0 1px var(--dsr-shred-bin-glass);
}

.dsr-detail-skip {
  pointer-events: auto;
  position: absolute;
  top: var(--space-sm);
  right: var(--space-sm);
  z-index: calc(var(--z-base) + 2);
  border: 1px solid var(--border);
  background: var(--surface-card);
  color: var(--on-surface);
  border-radius: var(--radius);
  padding: var(--space-dsr-skip-pad-y) var(--space-dsr-skip-pad-x);
  font: inherit;
  font-size: var(--text-dsr-skip);
  cursor: pointer;
}

.dsr-detail-skip:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
