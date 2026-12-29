/**
 * 共享微确认（L1）与散花微确认（L2）控制器 + 单例 aria-live 播报 + 散花粒子引擎。
 *
 * 铁律：
 * - 参数严格取自 @/core/feedback/micro-confirm（与 preview.html 定版一致，不重调）；
 * - 动画总开关（interfaceAnimationEnabled）不关微确认；
 * - Reduced Motion（prefers-reduced-motion: reduce）：散花关闭、直接瞬换对勾/红叉；
 * - 连点不叠加：单实例单一 timerId（先 clearTimeout 再重置），散花同源旧批次立即回收；
 * - 失败态一律不散花，仅红叉 1.5s + aria-live 播报。
 */
import { onBeforeUnmount, ref, type Ref } from 'vue'

import {
  MICRO_CONFIRM_CONFETTI_BASE_SIZE_PX,
  MICRO_CONFIRM_CONFETTI_COUNT,
  MICRO_CONFIRM_CONFETTI_DRIFT_MIN_PX,
  MICRO_CONFIRM_CONFETTI_DRIFT_SPAN_PX,
  MICRO_CONFIRM_CONFETTI_DURATION_MS,
  MICRO_CONFIRM_CONFETTI_JITTER_DEG,
  MICRO_CONFIRM_CONFETTI_RADIUS_MIN_PX,
  MICRO_CONFIRM_CONFETTI_RADIUS_SPAN_PX,
  MICRO_CONFIRM_LABEL_EXIT_MS,
  resolveMicroConfirmBehavior,
  type MicroConfirmOutcome,
  type MicroConfirmState
} from '@/core/feedback/micro-confirm'
import type { AppIconName } from '@/ui/icons/icon-paths'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'

export interface MicroConfirmTriggerOptions {
  /** icon 上方浮现的短状态文案（调用方经 i18n t() 传入；组件内禁写死业务字面量） */
  label?: string
  /**
   * 浮文左侧可选 icon（调用方按语义传入，如 success→`check`、clipboard→`content_copy`；
   * 组件内不写死映射）
   */
  labelIcon?: AppIconName
  /** 可选无障碍读屏播报文案（缺省复用 label） */
  announce?: string
  /** 是否触发 L2 散花（仅成功态 + 非 Reduced Motion 生效） */
  confetti?: boolean
  /** 散花原点元素；缺省走已绑定的 icon stage */
  anchorEl?: HTMLElement | null
}

export interface MicroConfirmHandle {
  state: Ref<MicroConfirmState>
  label: Ref<string>
  labelIcon: Ref<AppIconName | null>
  runKey: Ref<number>
  trigger: (outcome: MicroConfirmOutcome, options?: MicroConfirmTriggerOptions) => void
  confirm: (options?: MicroConfirmTriggerOptions) => void
  fail: (options?: Omit<MicroConfirmTriggerOptions, 'confetti'>) => void
  reset: () => void
  bindAnchor: (el: HTMLElement | null) => void
}

const LIVE_REGION_ATTR = 'data-yiveno-mc-live'
const CONFETTI_PORTAL_ATTR = 'data-yiveno-mc-confetti'

const FALLBACK_CONFETTI_PALETTE = [
  '#4c6155',
  '#3d6b52',
  '#6f8f7c',
  '#8faa9a',
  '#b39463',
  '#3a4e44'
] as const

let liveRegionEl: HTMLElement | null = null
let liveToggleBit = false
let liveRafId = 0

function ensureLiveRegion(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) {
    return null
  }
  if (liveRegionEl && liveRegionEl.isConnected) {
    return liveRegionEl
  }
  const existing = document.querySelector<HTMLElement>(`[${LIVE_REGION_ATTR}]`)
  if (existing) {
    liveRegionEl = existing
    return existing
  }
  const el = document.createElement('div')
  el.setAttribute(LIVE_REGION_ATTR, 'true')
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('aria-atomic', 'true')
  el.className = 'ui-visually-hidden'
  document.body.appendChild(el)
  liveRegionEl = el
  return el
}

/** 唯一共享 polite 播报器：交替追加零宽空格，确保连点同文案仍被读屏朗读。 */
export function announceMicroConfirm(message: string): void {
  const trimmed = message.trim()
  if (!trimmed) {
    return
  }
  const region = ensureLiveRegion()
  if (!region) {
    return
  }
  if (liveRafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(liveRafId)
    liveRafId = 0
  }
  region.textContent = ''
  liveToggleBit = !liveToggleBit
  const dedupSafeText = liveToggleBit ? `${trimmed}\u200B` : trimmed

  if (typeof requestAnimationFrame === 'function') {
    liveRafId = requestAnimationFrame(() => {
      if (region.isConnected) {
        region.textContent = dedupSafeText
      }
      liveRafId = 0
    })
  } else {
    region.textContent = dedupSafeText
  }
}

type ConfettiParticle = {
  el: HTMLSpanElement
  w: number
  h: number
  dx: number
  dy: number
  gentleDriftY: number
  rot0: number
  rotDelta: number
}

type ActiveConfettiBatch = {
  rafId: number
  particles: ConfettiParticle[]
}

const activeConfettiBatches = new Map<string, ActiveConfettiBatch>()
let confettiPortalEl: HTMLElement | null = null

function ensureConfettiPortal(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) {
    return null
  }
  if (confettiPortalEl && confettiPortalEl.isConnected) {
    return confettiPortalEl
  }
  const existing = document.querySelector<HTMLElement>(`[${CONFETTI_PORTAL_ATTR}]`)
  if (existing) {
    confettiPortalEl = existing
    return existing
  }
  const el = document.createElement('div')
  el.setAttribute(CONFETTI_PORTAL_ATTR, 'true')
  el.setAttribute('aria-hidden', 'true')
  el.className = 'mc-confetti-portal'
  document.body.appendChild(el)
  confettiPortalEl = el
  return el
}

function readBrandConfettiPalette(): string[] {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return [...FALLBACK_CONFETTI_PALETTE]
  }
  const styles = getComputedStyle(document.documentElement)
  return FALLBACK_CONFETTI_PALETTE.map((fallback, index) => {
    const raw = styles.getPropertyValue(`--mc-confetti-${index + 1}`).trim()
    return raw || fallback
  })
}

export function cleanupMicroConfirmConfetti(sourceId: string): void {
  const existing = activeConfettiBatches.get(sourceId)
  if (!existing) {
    return
  }
  if (existing.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(existing.rafId)
  }
  for (const particle of existing.particles) {
    particle.el.remove()
  }
  activeConfettiBatches.delete(sourceId)
}

/**
 * 自 anchorEl 中心向四周 360° 迸开品牌色小粒子并渐隐消散（600ms）。
 * Reduced Motion 开启时彻底关闭（零粒子）。
 */
export function burstMicroConfirmConfetti(sourceId: string, anchorEl: HTMLElement | null): void {
  if (prefersReducedMotion() || !anchorEl) {
    cleanupMicroConfirmConfetti(sourceId)
    return
  }
  const portal = ensureConfettiPortal()
  if (!portal || typeof requestAnimationFrame !== 'function') {
    return
  }

  // 连点防叠加：先回收同源未播完旧批次
  cleanupMicroConfirmConfetti(sourceId)

  const rect = anchorEl.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) {
    return
  }

  const originX = rect.left + rect.width / 2
  const originY = rect.top + rect.height / 2
  const palette = readBrandConfettiPalette()
  const count = MICRO_CONFIRM_CONFETTI_COUNT
  const baseSize = MICRO_CONFIRM_CONFETTI_BASE_SIZE_PX
  const durationMs = MICRO_CONFIRM_CONFETTI_DURATION_MS

  const particles: ConfettiParticle[] = []
  const fragment = document.createDocumentFragment()
  const baseOffsetAngle = Math.random() * Math.PI * 2

  for (let i = 0; i < count; i += 1) {
    const sector = (Math.PI * 2 * i) / count
    const jitter = ((Math.random() - 0.5) * MICRO_CONFIRM_CONFETTI_JITTER_DEG * Math.PI) / 180
    const angle = baseOffsetAngle + sector + jitter

    const radius =
      MICRO_CONFIRM_CONFETTI_RADIUS_MIN_PX + Math.random() * MICRO_CONFIRM_CONFETTI_RADIUS_SPAN_PX
    const dx = Math.cos(angle) * radius
    const dy = Math.sin(angle) * radius
    const gentleDriftY =
      MICRO_CONFIRM_CONFETTI_DRIFT_MIN_PX + Math.random() * MICRO_CONFIRM_CONFETTI_DRIFT_SPAN_PX

    const scaleRand = 0.8 + Math.random() * 0.42
    const size = baseSize * scaleRand
    const isChip = i % 2 === 1
    const w = isChip ? size * 1.35 : size
    const h = isChip ? size * 0.72 : size

    const el = document.createElement('span')
    el.className = 'mc-particle'
    el.style.width = `${w.toFixed(1)}px`
    el.style.height = `${h.toFixed(1)}px`
    el.style.borderRadius = isChip ? '1.5px' : '9999px'
    el.style.background = palette[i % palette.length] ?? FALLBACK_CONFETTI_PALETTE[0]
    el.style.opacity = '0'

    fragment.appendChild(el)
    particles.push({
      el,
      w,
      h,
      dx,
      dy,
      gentleDriftY,
      rot0: Math.random() * 360,
      rotDelta: (Math.random() - 0.5) * 160
    })
  }

  portal.appendChild(fragment)

  const batch: ActiveConfettiBatch = { rafId: 0, particles }
  activeConfettiBatches.set(sourceId, batch)

  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()

  function step(now: number): void {
    const elapsed = now - startTime
    const progress = Math.min(elapsed / durationMs, 1)
    const spread = 1 - Math.pow(1 - progress, 3)
    const driftCurve = progress * progress

    for (const p of particles) {
      const x = originX + p.dx * spread - p.w / 2
      const y = originY + p.dy * spread + p.gentleDriftY * driftCurve - p.h / 2
      const rot = p.rot0 + p.rotDelta * spread

      let scale = 1
      let opacity = 1
      if (progress < 0.12) {
        const k = progress / 0.12
        scale = 0.35 + 0.65 * k
        opacity = k
      } else if (progress > 0.48) {
        const k = (progress - 0.48) / 0.52
        scale = 1 - 0.55 * k
        opacity = Math.max(0, Math.pow(1 - k, 1.5))
      }

      p.el.style.opacity = opacity.toFixed(3)
      p.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`
    }

    if (progress < 1) {
      batch.rafId = requestAnimationFrame(step)
    } else {
      cleanupMicroConfirmConfetti(sourceId)
    }
  }

  batch.rafId = requestAnimationFrame(step)
}

let nextInstanceSeq = 0

function createCoreController(sourceId: string, defaultConfetti: boolean): MicroConfirmHandle {
  const state: Ref<MicroConfirmState> = ref('idle')
  const label = ref('')
  const labelIcon: Ref<AppIconName | null> = ref(null)
  const runKey = ref(0)
  let timerId: ReturnType<typeof setTimeout> | null = null
  let labelClearTimerId: ReturnType<typeof setTimeout> | null = null
  let anchorEl: HTMLElement | null = null

  function clearTimer(): void {
    if (timerId !== null) {
      clearTimeout(timerId)
      timerId = null
    }
    if (labelClearTimerId !== null) {
      clearTimeout(labelClearTimerId)
      labelClearTimerId = null
    }
  }

  function clearLabelChrome(): void {
    label.value = ''
    labelIcon.value = null
  }

  function reset(): void {
    clearTimer()
    cleanupMicroConfirmConfetti(sourceId)
    state.value = 'idle'
    clearLabelChrome()
  }

  function trigger(outcome: MicroConfirmOutcome, options: MicroConfirmTriggerOptions = {}): void {
    const reducedMotion = prefersReducedMotion()
    const behavior = resolveMicroConfirmBehavior({
      outcome,
      confetti: options.confetti ?? defaultConfetti,
      reducedMotion
    })

    // 连点不叠加：严格清空旧定时器，单实例活跃计时器恒 <= 1
    clearTimer()

    const nextLabel = (options.label ?? '').trim()
    runKey.value += 1
    label.value = nextLabel
    labelIcon.value = nextLabel && options.labelIcon ? options.labelIcon : null
    state.value = outcome

    const targetAnchor = options.anchorEl ?? anchorEl
    if (behavior.shouldBurstConfetti) {
      burstMicroConfirmConfetti(sourceId, targetAnchor)
    } else {
      cleanupMicroConfirmConfetti(sourceId)
    }

    const announceText = options.announce ?? nextLabel
    if (announceText) {
      announceMicroConfirm(announceText)
    }

    timerId = setTimeout(() => {
      timerId = null
      state.value = 'idle'
      if (reducedMotion || !nextLabel) {
        clearLabelChrome()
        return
      }
      // 淡出 150ms 期间保留文本节点，避免文字瞬空闪烁
      labelClearTimerId = setTimeout(() => {
        labelClearTimerId = null
        clearLabelChrome()
      }, MICRO_CONFIRM_LABEL_EXIT_MS)
    }, behavior.holdMs)
  }

  return {
    state,
    label,
    labelIcon,
    runKey,
    trigger,
    confirm: options => trigger('success', options),
    fail: options => trigger('error', options),
    reset,
    bindAnchor: el => {
      anchorEl = el
    }
  }
}

/** 局部组件微确认控制器（组件卸载自动回收定时器与散花批次）。 */
export function useMicroConfirm(options?: { confetti?: boolean; id?: string }): MicroConfirmHandle {
  const sourceId = options?.id ?? `mc-${++nextInstanceSeq}`
  const handle = createCoreController(sourceId, options?.confetti === true)
  onBeforeUnmount(() => {
    handle.reset()
  })
  return handle
}

/* ══════════════════════════════════════════════════════════════════════
   页内具名通道注册表（供纯 TS composable 驱动远端控件图标 / 开关槽位）
══════════════════════════════════════════════════════════════════════ */
const channelRegistry = new Map<string, MicroConfirmHandle>()

export function getMicroConfirmChannel(channel: string): MicroConfirmHandle {
  const existing = channelRegistry.get(channel)
  if (existing) {
    return existing
  }
  const created = createCoreController(`ch:${channel}`, false)
  channelRegistry.set(channel, created)
  return created
}

/** 从任意 handler / composable 按通道名触发成功微确认或失败红叉。 */
export function triggerMicroConfirm(
  channel: string,
  outcome: MicroConfirmOutcome,
  options?: MicroConfirmTriggerOptions
): void {
  const handle = channelRegistry.get(channel)
  if (handle) {
    handle.trigger(outcome, options)
    return
  }
  // 通道未挂载时仍保底播报无障碍文案（如弹窗关闭后回调）
  const fallbackAnnounce = options?.announce ?? options?.label
  if (fallbackAnnounce) {
    announceMicroConfirm(fallbackAnnounce)
  }
}

/** 单测专用：清空所有通道、活跃定时器、粒子层与播报节点。 */
export function resetMicroConfirmForTests(): void {
  for (const handle of channelRegistry.values()) {
    handle.reset()
  }
  channelRegistry.clear()
  for (const batchId of Array.from(activeConfettiBatches.keys())) {
    cleanupMicroConfirmConfetti(batchId)
  }
  if (liveRafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(liveRafId)
    liveRafId = 0
  }
  liveRegionEl?.remove()
  liveRegionEl = null
  confettiPortalEl?.remove()
  confettiPortalEl = null
  liveToggleBit = false
}
