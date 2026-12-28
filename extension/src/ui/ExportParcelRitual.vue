<script setup lang="ts">
/**
 * Yiveno「导出包裹」确认中间态仪式动画组件（零第三方依赖 · Vue 3 + TypeScript）
 *
 * 流程：
 * 1. 点导出后打开，固定编排：5 张划重点卡片入盒 → 折盖压实 → 半透明印刷胶带封口 → 下方贴出真实快递面单
 * 2. 包裹与面单上下分置，包裹本体与箱面 YIVENO 印刷字标完整露出；停留完成态供核对，提供「确认导出」+「取消」
 * 3. 点击「确认导出」：起飞瞬间散花；面单/按钮/标题/遮罩 panel 时长渐隐；只剩箱子 ~800ms 上扬弧飞向下载图标水平位并越出视口上缘 → confirm 真下载
 * 4. 点击「取消」或按 Esc：整弹窗收尾、不下载；遮罩点击不取消（防误触丢 pending）
 * 5. prefers-reduced-motion：直达完成态等确认；点击确认后直接消失不飞，立即触发 confirm
 *
 * 约束：
 * - 全局居中 `<dialog showModal>` + 轻遮罩；焦点进确认钮
 * - 运动严格仅使用 transform / opacity，不触发 layout；固定尺寸零跳变，窄面等比缩放
 * - 时长与缓动严格限定在闭集 token：fast 100ms / short 150ms / panel 200ms / medium 250ms / slow 300ms / breathe 2.4s；
 *   缓动 standard cubic-bezier(0.2,0,0,1)、emphasized cubic-bezier(0.16,1,0.3,1)
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { getEffectiveUiLocale } from '@/infrastructure/i18n/t'
import {
  DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX,
  resolveDispatchFlightEndDelta
} from '@/ui/export-parcel-ritual-flight'
import {
  formatExportParcelByteSize,
  formatExportParcelDate,
  type ExportParcelRitualLabels
} from '@/ui/export-parcel-ritual-meta'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'

defineOptions({ name: 'ExportParcelRitual' })

const props = withDefaults(
  defineProps<{
    /** 是否打开导出确认仪式（外部控制；失败态不传 true） */
    visible: boolean
    /** 真实导出条数 */
    itemCount: number
    /** 真实文件大小（已格式化字符串或原始字节数） */
    fileSize: string | number
    /** 真实导出日期 */
    exportedAt: string | Date
    /** 真实校验码（自动截取前 8 位展示） */
    checksum: string
    /** 主题模式：auto 跟随宿主 data-color-scheme 或系统深浅色 */
    colorScheme?: 'auto' | 'light' | 'dark'
    /** 闭集文案（Host 经 i18n 传入） */
    labels: ExportParcelRitualLabels
  }>(),
  {
    colorScheme: 'auto'
  }
)

/**
 * Vue 3 中声明 confirm / cancel 事件会自动同时支持：
 * - 模板事件监听：`@confirm` / `@cancel` / `@done`
 * - 回调属性传参：`:on-confirm` / `:on-cancel`（或 JSX `onConfirm` / `onCancel`）
 */
const emit = defineEmits<{
  /** 用户确认且包裹飞走后触发（由外部执行真实下载） */
  confirm: []
  /** 用户取消时触发（不下载） */
  cancel: []
  /** 统一收尾回调 */
  done: [reason: ExportParcelFinishReason]
}>()

type ExportParcelFinishReason = 'confirmed' | 'cancelled'

/** 闭集动效 token（禁止新造档位） */
const MOTION_MS = {
  fast: 100,
  short: 150,
  panel: 200,
  medium: 250,
  slow: 300,
  breathe: 2400
} as const

const MOTION_EASING_FALLBACK = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasized: 'cubic-bezier(0.16, 1, 0.3, 1)',
  linear: 'linear'
} as const

/**
 * confirm 飞出节奏（真机）：总 ~800ms；顶点 40% 时横向 37%、纵向约 55%；
 * Y 全程单调上升（无过冲回落）；关键帧只起/顶/终；easing 只挂整条；opacity 末 15% 淡出。
 */
const DISPATCH_FLIGHT_MS = MOTION_MS.slow * 2 + MOTION_MS.panel // 800
const DISPATCH_APEX_AT = 0.4
const DISPATCH_APEX_X_FRAC = 0.37
/** 顶点纵向进度（相对 endTy）；须 ∈ (0,1)，保证起→顶→终 Y 单调 */
const DISPATCH_APEX_Y_FRAC = 0.55
const DISPATCH_FADE_START = 0.85
const DISPATCH_END_ROTATE_DEG = 8
const DISPATCH_APEX_ROTATE_DEG = 3.2
const DISPATCH_APEX_SCALE = 0.72
const DISPATCH_END_SCALE = 0.35

/** 固定 5 张划重点卡片飞入轨道 */
interface SlipCue {
  id: number
  fromX: number
  fromY: number
  fromRotate: number
  midX: number
  midY: number
  midRotate: number
  endX: number
  endY: number
  endRotate: number
  line1Width: number
  line2Width: number
  delayMs: number
}

const SLIP_CUES: readonly SlipCue[] = [
  {
    id: 0,
    fromX: -60,
    fromY: -56,
    fromRotate: -16,
    midX: -15,
    midY: -18,
    midRotate: -5,
    endX: -6,
    endY: 46,
    endRotate: -1,
    line1Width: 21,
    line2Width: 14,
    delayMs: MOTION_MS.short // 150ms
  },
  {
    id: 1,
    fromX: 58,
    fromY: -60,
    fromRotate: 15,
    midX: 16,
    midY: -20,
    midRotate: 6,
    endX: 8,
    endY: 48,
    endRotate: 2,
    line1Width: 19,
    line2Width: 12,
    delayMs: MOTION_MS.slow // 300ms
  },
  {
    id: 2,
    fromX: -8,
    fromY: -66,
    fromRotate: -6,
    midX: -2,
    midY: -22,
    midRotate: -2,
    endX: 0,
    endY: 50,
    endRotate: 0,
    line1Width: 23,
    line2Width: 16,
    delayMs: MOTION_MS.slow + MOTION_MS.short // 450ms
  },
  {
    id: 3,
    fromX: -48,
    fromY: -50,
    fromRotate: -12,
    midX: -12,
    midY: -15,
    midRotate: -4,
    endX: -4,
    endY: 48,
    endRotate: -1,
    line1Width: 18,
    line2Width: 13,
    delayMs: MOTION_MS.slow * 2 // 600ms
  },
  {
    id: 4,
    fromX: 44,
    fromY: -52,
    fromRotate: 11,
    midX: 10,
    midY: -16,
    midRotate: 3,
    endX: 4,
    endY: 50,
    endRotate: 1,
    line1Width: 22,
    line2Width: 15,
    delayMs: MOTION_MS.slow * 2 + MOTION_MS.short // 750ms
  }
] as const

/** 确认点击瞬间的克制档案散花（低饱和纸片/鼠尾草/牛皮色，纯 transform + opacity） */
interface ConfettiSpec {
  id: number
  w: number
  h: number
  dx: number
  dy: number
  rot: number
  tone: 'accent' | 'kraft' | 'paper' | 'ink'
  durationMs: number
}

const CONFETTI_SPECS: readonly ConfettiSpec[] = [
  { id: 0, w: 6, h: 3, dx: -74, dy: -46, rot: -58, tone: 'accent', durationMs: MOTION_MS.slow },
  { id: 1, w: 5, h: 3, dx: -52, dy: -68, rot: -34, tone: 'kraft', durationMs: MOTION_MS.medium },
  { id: 2, w: 4, h: 4, dx: -20, dy: -76, rot: 42, tone: 'paper', durationMs: MOTION_MS.slow },
  { id: 3, w: 6, h: 2.5, dx: 16, dy: -78, rot: 28, tone: 'accent', durationMs: MOTION_MS.medium },
  { id: 4, w: 5, h: 3, dx: 48, dy: -70, rot: 64, tone: 'kraft', durationMs: MOTION_MS.slow },
  { id: 5, w: 6, h: 3, dx: 78, dy: -52, rot: 82, tone: 'accent', durationMs: MOTION_MS.slow },
  { id: 6, w: 4.5, h: 2.5, dx: 86, dy: -18, rot: 46, tone: 'paper', durationMs: MOTION_MS.medium },
  { id: 7, w: 5, h: 2.5, dx: -82, dy: -12, rot: -72, tone: 'ink', durationMs: MOTION_MS.medium },
  { id: 8, w: 4, h: 3, dx: -62, dy: 20, rot: -40, tone: 'kraft', durationMs: MOTION_MS.medium },
  { id: 9, w: 5, h: 2.5, dx: 64, dy: 16, rot: 52, tone: 'ink', durationMs: MOTION_MS.medium },
  { id: 10, w: 4, h: 4, dx: 34, dy: -46, rot: 95, tone: 'paper', durationMs: MOTION_MS.slow },
  {
    id: 11,
    w: 4.5,
    h: 2.5,
    dx: -30,
    dy: -42,
    rot: -84,
    tone: 'accent',
    durationMs: MOTION_MS.medium
  }
] as const

/**
 * W=74, D=37, H=74 等轴测正定铰链矩阵（全帧 det > 0）：
 * - 防尘翼先合拢：BL（左后）+ FR（右前）
 * - 主箱盖后扣合：BR（右后）+ FL（左前），横向接缝 M_BL(117,67.5) → M_FR(191,104.5)
 * - 胶带垂边落于右前壁，左前壁 Yiveno Logo 区 100% 无遮挡
 */
const FLAP_MATRICES = {
  // Dust BL（左后防尘翼：内面 118° → 44°；外面 41° → 0°）
  blInner: [
    'matrix(1, 0, 0, 1, 0, 0)',
    'matrix(0.7857, -0.0664, -0.4285, 0.8671, 0, 0)',
    'matrix(0.5815, -0.2806, -0.837, 0.4387, 0, 0)'
  ],
  blOuter: [
    'matrix(0.8774, -0.4146, -0.2453, 0.1708, 0, 0)',
    'matrix(0.9698, -0.1992, -0.0603, 0.6015, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  // Dust FR（右前防尘翼：外面 116° → 0°）
  frOuter: [
    'matrix(0.2808, 0.1244, -1.4384, 1.2487, 0, 0)',
    'matrix(0.6378, 0.3365, -0.7244, 1.673, 0, 0)',
    'matrix(0.9415, 0.2235, -0.1171, 1.4471, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  // Main BR（右后主箱盖：内面 122° → 44°；外面 41° → 0°）
  brInner: [
    'matrix(1, 0, 0, 1, 0, 0)',
    'matrix(0.8048, 0.0411, 0.3904, 0.9179, 0, 0)',
    'matrix(0.6441, 0.1713, 0.7119, 0.6575, 0, 0)',
    'matrix(0.5682, 0.2732, 0.8635, 0.4536, 0, 0)'
  ],
  brOuter: [
    'matrix(0.8774, 0.4159, 0.2453, 0.1681, 0, 0)',
    'matrix(0.9494, 0.2623, 0.1012, 0.4755, 0, 0)',
    'matrix(0.9924, 0.0977, 0.0152, 0.8047, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ],
  // Main FL（左前主箱盖：外面 122° → 0°）
  flOuter: [
    'matrix(0.235, -0.0759, 1.5299, 1.1518, 0, 0)',
    'matrix(0.5174, -0.2989, 0.9651, 1.5979, 0, 0)',
    'matrix(0.8078, -0.3299, 0.3843, 1.6597, 0, 0)',
    'matrix(0.9698, -0.1698, 0.0603, 1.3396, 0, 0)',
    'matrix(1, 0, 0, 1, 0, 0)'
  ]
} as const

/** 面单条形码装饰条（Code-128 节奏感宽窄排布，适配 240px 宽独立面单） */
const BARCODE_BARS: readonly { x: number; w: number }[] = [
  { x: 42, w: 2 },
  { x: 45.5, w: 1 },
  { x: 48, w: 2.5 },
  { x: 52, w: 1 },
  { x: 54.5, w: 1.5 },
  { x: 57.5, w: 3 },
  { x: 62, w: 1 },
  { x: 64.5, w: 2 },
  { x: 68, w: 1 },
  { x: 70.5, w: 1.5 },
  { x: 73.5, w: 2.5 },
  { x: 77.5, w: 1 },
  { x: 80, w: 2 },
  { x: 83.5, w: 1.5 },
  { x: 86.5, w: 1 },
  { x: 89, w: 3 },
  { x: 93.5, w: 1 },
  { x: 96, w: 2 },
  { x: 99.5, w: 1.5 },
  { x: 102.5, w: 2.5 },
  { x: 106.5, w: 1 },
  { x: 109, w: 2 }
] as const

type RitualPhase = 'idle' | 'packing' | 'sealing' | 'awaiting-confirm' | 'dispatching'

const dialogRef = ref<HTMLDialogElement | null>(null)
const cardRef = ref<HTMLElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)
const confirmBtnRef = ref<HTMLButtonElement | null>(null)
const phase = ref<RitualPhase>('idle')
const isAnimating = computed(
  () => phase.value === 'packing' || phase.value === 'sealing' || phase.value === 'dispatching'
)

let activeAnimations: Animation[] = []
let activeTimers: ReturnType<typeof setTimeout>[] = []
let resolvedCurrentRun = false
let runToken = 0
/** 程序 close() 触发的原生 close，勿再当作用户取消 */
let closingFromProp = false

function readEasing(
  token: '--motion-easing-standard' | '--motion-easing-emphasized' | '--motion-easing-linear',
  fallback: string
): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return fallback
  }
  const el = cardRef.value ?? document.documentElement
  const raw = getComputedStyle(el).getPropertyValue(token).trim()
  return raw || fallback
}

function formatByteSize(input: string | number): string {
  if (typeof input === 'string') {
    const trimmed = input.trim()
    return trimmed || '0 B'
  }
  return formatExportParcelByteSize(input)
}

function formatDate(input: string | Date): string {
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  }
  return formatExportParcelDate(input)
}

function formatChecksum(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^sha-?\d*:/i, '')
    .replace(/^#/, '')
  const shortHex = cleaned.slice(0, 8).toUpperCase()
  return shortHex ? `#${shortHex}` : '#--------'
}

const resolvedCopy = computed(() => props.labels)

const displayCount = computed(() => {
  const safe = Number.isFinite(props.itemCount) ? Math.max(0, Math.floor(props.itemCount)) : 0
  const localeTag = getEffectiveUiLocale() === 'zh_CN' ? 'zh-CN' : 'en-US'
  const numStr = safe.toLocaleString(localeTag)
  return resolvedCopy.value.formatItems(numStr)
})

const displaySize = computed(() => formatByteSize(props.fileSize))
const displayDate = computed(() => formatDate(props.exportedAt))
const displayChecksum = computed(() => formatChecksum(props.checksum))

const activeTitle = computed(() => {
  if (phase.value === 'dispatching') return resolvedCopy.value.titleDispatching
  if (phase.value === 'awaiting-confirm') return resolvedCopy.value.titleReady
  return resolvedCopy.value.titlePacking
})

const isAwaitingConfirm = computed(() => phase.value === 'awaiting-confirm')
const isDispatching = computed(() => phase.value === 'dispatching')
const isPackingPhase = computed(() => phase.value === 'packing' || phase.value === 'sealing')
const themeAttr = computed(() => (props.colorScheme === 'auto' ? undefined : props.colorScheme))

/**
 * 扩展包内真实品牌标资产（照 AppPageHeader 双 img 模式，不内联 SVG 避免 defs id 冲突）
 */
function resolveExtensionAssetUrl(assetPath: string, fallbackUrl: string): string {
  const runtime = (globalThis as { chrome?: { runtime?: { getURL?: (path: string) => string } } })
    .chrome?.runtime
  if (runtime && typeof runtime.getURL === 'function') {
    return runtime.getURL(assetPath)
  }
  return fallbackUrl
}

const brandLogoLightUrl = resolveExtensionAssetUrl('images/logo-mark.svg', '/images/logo-mark.svg')
const brandLogoDarkUrl = resolveExtensionAssetUrl(
  'images/logo-mark-mono-dark.svg',
  '/images/logo-mark-mono-dark.svg'
)

function scheduleTimeout(fn: () => void, ms: number): void {
  const id = setTimeout(fn, ms)
  activeTimers.push(id)
}

function clearRuntime(): void {
  for (const id of activeTimers) {
    clearTimeout(id)
  }
  activeTimers = []
  for (const anim of activeAnimations) {
    try {
      anim.cancel()
    } catch {
      /* 忽略已释放动画 */
    }
  }
  activeAnimations = []
}

function queryPart(part: string): SVGElement | null {
  return svgRef.value?.querySelector<SVGElement>(`[data-part="${part}"]`) ?? null
}

function setPartStyle(part: string, opacity: string, transform: string): void {
  const el = queryPart(part)
  if (!el) return
  el.style.opacity = opacity
  el.style.transform = transform
}

function resetConfetti(): void {
  svgRef.value?.querySelectorAll<SVGElement>('[data-part="confetti"]').forEach(el => {
    el.style.opacity = '0'
    el.style.transform = 'translate(0px, 0px) rotate(0deg) scale(0.4)'
  })
}

function focusConfirmButton(): void {
  void nextTick(() => {
    confirmBtnRef.value?.focus({ preventScroll: true })
  })
}

/** 落位到封箱完成态并停留等待用户确认 */
function applySealedReadyState(): void {
  phase.value = 'awaiting-confirm'
  const card = cardRef.value
  if (card) {
    card.style.opacity = '1'
    card.style.transform = 'translate(0px, 0px) scale(1)'
  }
  focusConfirmButton()
  const svg = svgRef.value
  if (!svg) return

  svg.querySelectorAll<SVGElement>('[data-part="slip"]').forEach(el => {
    el.style.opacity = '0'
    el.style.transform = 'translate(0px, 50px) scale(0.84)'
  })
  resetConfetti()

  setPartStyle('parcel-assembly', '1', 'translate(0px, 0px) rotate(0deg) scale(1)')
  setPartStyle('ground-shadow', '1', 'scale(1.01)')
  setPartStyle('cavity', '0', 'translate(0px, 0px)')
  setPartStyle('flap-bl-in', '0', FLAP_MATRICES.blInner[2])
  setPartStyle('flap-bl-out', '1', FLAP_MATRICES.blOuter[2])
  setPartStyle('flap-fr-out', '1', FLAP_MATRICES.frOuter[3])
  setPartStyle('flap-br-in', '0', FLAP_MATRICES.brInner[3])
  setPartStyle('flap-br-out', '1', FLAP_MATRICES.brOuter[3])
  setPartStyle('flap-fl-out', '1', FLAP_MATRICES.flOuter[4])
  setPartStyle('seam-crease', '1', 'scaleX(1)')
  setPartStyle('tape-top', '1', 'scaleX(1)')
  setPartStyle('tape-tongue', '1', 'scaleY(1)')
  setPartStyle('waybill', '1', 'translate(0px, 0px) rotate(0deg) scale(1)')
  setPartStyle('seal-stamp', '1', 'scale(1)')
}

/** 初始开箱待命态（第 0 帧无闪烁） */
function applyOpenState(): void {
  const card = cardRef.value
  if (card) {
    card.style.opacity = '0'
    card.style.transform = 'translate(0px, 8px) scale(1)'
  }
  const svg = svgRef.value
  if (!svg) return

  svg.querySelectorAll<SVGElement>('[data-part="slip"]').forEach((el, idx) => {
    const cue = SLIP_CUES[idx]
    el.style.opacity = '0'
    el.style.transform = cue
      ? `translate(${cue.fromX}px, ${cue.fromY}px) rotate(${cue.fromRotate}deg) scale(0.94)`
      : 'translate(0px, -60px) scale(0.94)'
  })
  resetConfetti()

  setPartStyle('parcel-assembly', '1', 'translate(0px, 0px) rotate(0deg) scale(1)')
  setPartStyle('ground-shadow', '0.82', 'scale(0.96)')
  setPartStyle('cavity', '1', 'translate(0px, 0px)')
  setPartStyle('flap-br-in', '1', FLAP_MATRICES.brInner[0])
  setPartStyle('flap-br-out', '0', FLAP_MATRICES.brOuter[0])
  setPartStyle('flap-fl-out', '1', FLAP_MATRICES.flOuter[0])
  setPartStyle('flap-bl-in', '1', FLAP_MATRICES.blInner[0])
  setPartStyle('flap-bl-out', '0', FLAP_MATRICES.blOuter[0])
  setPartStyle('flap-fr-out', '1', FLAP_MATRICES.frOuter[0])
  setPartStyle('seam-crease', '0', 'scaleX(0)')
  setPartStyle('tape-top', '0', 'scaleX(0)')
  setPartStyle('tape-tongue', '0', 'scaleY(0)')
  setPartStyle('waybill', '0', 'translate(6px, -14px) rotate(-1.6deg) scale(1.04)')
  setPartStyle('seal-stamp', '0', 'scale(1.18)')
}

function trackAnim(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): void {
  if (!el || typeof el.animate !== 'function') return
  const anim = el.animate(keyframes, { fill: 'forwards', ...options })
  activeAnimations.push(anim)
}

function finishOnce(reason: ExportParcelFinishReason): void {
  if (resolvedCurrentRun) return
  resolvedCurrentRun = true
  clearRuntime()
  phase.value = 'idle'
  if (reason === 'confirmed') {
    emit('confirm')
  } else {
    emit('cancel')
  }
  emit('done', reason)
}

/** 打包中点「跳过动画」：直接定格在完整面单确认态（不触发取消或下载） */
function handleSkipIntro(): void {
  if (!props.visible || !isPackingPhase.value) return
  clearRuntime()
  applySealedReadyState()
}

/** 点击「取消」或按 Esc：直接收尾不下载 */
function handleCancel(): void {
  if (!props.visible || resolvedCurrentRun || isDispatching.value) return
  finishOnce('cancelled')
}

/**
 * 自箱子中心 → 下载图标水平意向（窗右内偏）× 工具栏中心 Y；
 * endCx：侧栏关 ≤inner−200；开 ≤inner+20（可略越右缘），从顶边飞出。
 */
function resolveDispatchFlightDelta(flyer: Element): { endTx: number; endTy: number } {
  const rect = flyer.getBoundingClientRect()
  const startCx = rect.left + rect.width / 2
  const startCy = rect.top + rect.height / 2
  const { endTx, endTy } = resolveDispatchFlightEndDelta({
    startCx,
    startCy,
    flyerWidth: rect.width,
    flyerHeight: rect.height,
    innerWidth: window.innerWidth,
    outerWidth: window.outerWidth,
    endScale: DISPATCH_END_SCALE,
    insetFromWindowRightPx: DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX
  })
  return { endTx, endTy }
}

/**
 * 点击「确认导出」：
 * - RM：直接消失不飞，立即触发 confirm
 * - 正常动效：
 *   1. 起飞瞬间散花 + 落地阴影收缩
 *   2. 面单 / 标题 / 按钮 / 面板壳 / 遮罩 panel 时长渐隐
 *   3. 箱子本体：起/顶/终三点连续曲线（~800ms）；easing 只挂整条；末 15% 淡出
 */
function handleConfirm(): void {
  if (!props.visible || resolvedCurrentRun || !isAwaitingConfirm.value) return

  if (prefersReducedMotion()) {
    finishOnce('confirmed')
    return
  }

  const svg = svgRef.value
  const assembly = queryPart('parcel-assembly')
  if (!svg || !assembly || typeof assembly.animate !== 'function') {
    finishOnce('confirmed')
    return
  }

  clearRuntime()
  const currentToken = runToken
  phase.value = 'dispatching'

  const easeStd = readEasing('--motion-easing-standard', MOTION_EASING_FALLBACK.standard)
  const easeEmp = readEasing('--motion-easing-emphasized', MOTION_EASING_FALLBACK.emphasized)
  const easeLinear = readEasing('--motion-easing-linear', MOTION_EASING_FALLBACK.linear)

  const { endTx, endTy } = resolveDispatchFlightDelta(assembly)
  const apexTx = endTx * DISPATCH_APEX_X_FRAC
  const apexTy = endTy * DISPATCH_APEX_Y_FRAC

  // 1. 起飞瞬间轻散档案纸屑
  svg.querySelectorAll<SVGElement>('[data-part="confetti"]').forEach((node, idx) => {
    const spec = CONFETTI_SPECS[idx]
    if (!spec) return
    trackAnim(
      node,
      [
        { opacity: 0, transform: 'translate(0px, 0px) rotate(0deg) scale(0.4)' },
        {
          opacity: 0.92,
          transform: `translate(${spec.dx * 0.45}px, ${spec.dy * 0.45}px) rotate(${spec.rot * 0.5}deg) scale(1)`,
          offset: 0.24
        },
        {
          opacity: 0,
          transform: `translate(${spec.dx}px, ${spec.dy}px) rotate(${spec.rot}deg) scale(0.75)`
        }
      ],
      { delay: 0, duration: spec.durationMs, easing: easeEmp }
    )
  })

  // 2. 落地阴影随起飞收缩消散
  trackAnim(
    queryPart('ground-shadow'),
    [
      { opacity: 1, transform: 'scale(1.01)' },
      { opacity: 0, transform: 'scale(0.5)' }
    ],
    { delay: 0, duration: MOTION_MS.panel, easing: easeStd }
  )

  // 3. 面单 / 标题 / 按钮 panel 时长渐隐（遮罩与面板壳靠 --dispatching class）
  trackAnim(
    queryPart('waybill'),
    [
      { opacity: 1, transform: 'translate(0px, 0px) scale(1)' },
      { opacity: 0, transform: 'translate(0px, 6px) scale(0.98)' }
    ],
    { delay: 0, duration: MOTION_MS.panel, easing: easeStd }
  )
  const header = cardRef.value?.querySelector<HTMLElement>('.export-parcel-ritual__header')
  const footer = cardRef.value?.querySelector<HTMLElement>('.export-parcel-ritual__footer')
  for (const chrome of [header, footer]) {
    trackAnim(chrome ?? null, [{ opacity: 1 }, { opacity: 0 }], {
      delay: 0,
      duration: MOTION_MS.panel,
      easing: easeStd
    })
  }

  // 4. 箱子本体：上扬弧直达右上角（Y 单调上升、无过冲回落）；整条 linear；rotate 0→8°
  trackAnim(
    assembly,
    [
      {
        offset: 0,
        transform: 'translate(0px, 0px) rotate(0deg) scale(1)'
      },
      {
        offset: DISPATCH_APEX_AT,
        transform: `translate(${apexTx}px, ${apexTy}px) rotate(${DISPATCH_APEX_ROTATE_DEG}deg) scale(${DISPATCH_APEX_SCALE})`
      },
      {
        offset: 1,
        transform: `translate(${endTx}px, ${endTy}px) rotate(${DISPATCH_END_ROTATE_DEG}deg) scale(${DISPATCH_END_SCALE})`
      }
    ],
    { delay: 0, duration: DISPATCH_FLIGHT_MS, easing: easeLinear }
  )

  // 5. opacity 最后 30% 线性淡出（独立轨，关键帧无 easing）
  trackAnim(
    assembly,
    [
      { offset: 0, opacity: 1 },
      { offset: DISPATCH_FADE_START, opacity: 1 },
      { offset: 1, opacity: 0 }
    ],
    { delay: 0, duration: DISPATCH_FLIGHT_MS, easing: easeLinear }
  )

  scheduleTimeout(() => {
    if (runToken === currentToken) {
      finishOnce('confirmed')
    }
  }, DISPATCH_FLIGHT_MS)
}

/** Esc → 取消；起飞中拦截。遮罩点击由 closedby=closerequest 禁止。 */
function onDialogCancel(event: Event): void {
  event.preventDefault()
  handleCancel()
}

function onDialogClose(): void {
  if (closingFromProp) {
    closingFromProp = false
    return
  }
  if (props.visible) {
    handleCancel()
  }
}

async function syncDialogOpen(open: boolean): Promise<void> {
  await nextTick()
  const dialog = dialogRef.value
  if (!dialog) return
  if (open) {
    if (!dialog.open && typeof dialog.showModal === 'function') {
      dialog.showModal()
    }
    return
  }
  if (dialog.open) {
    closingFromProp = true
    dialog.close()
  }
}

/**
 * 装箱封箱贴面单编排（0 -> 2400ms），播完停留在 awaiting-confirm 等用户核对确认
 */
function runPackingChoreography(currentToken: number): void {
  const card = cardRef.value
  const svg = svgRef.value
  if (!card || !svg || typeof svg.animate !== 'function') {
    applySealedReadyState()
    return
  }

  const easeStd = readEasing('--motion-easing-standard', MOTION_EASING_FALLBACK.standard)
  const easeEmp = readEasing('--motion-easing-emphasized', MOTION_EASING_FALLBACK.emphasized)

  phase.value = 'packing'

  // Act 0：卡片温和入场（0 -> 200ms）
  trackAnim(
    card,
    [
      { opacity: 0, transform: 'translate(0px, 8px) scale(1)' },
      { opacity: 1, transform: 'translate(0px, 0px) scale(1)' }
    ],
    { delay: 0, duration: MOTION_MS.panel, easing: easeEmp }
  )

  // Act 1：5 张划重点弧线飞入盒腔（150ms -> 1050ms）
  svg.querySelectorAll<SVGElement>('[data-part="slip"]').forEach((node, idx) => {
    const cue = SLIP_CUES[idx]
    if (!cue) return
    trackAnim(
      node,
      [
        {
          opacity: 0,
          transform: `translate(${cue.fromX}px, ${cue.fromY}px) rotate(${cue.fromRotate}deg) scale(0.94)`
        },
        {
          opacity: 1,
          transform: `translate(${cue.midX}px, ${cue.midY}px) rotate(${cue.midRotate}deg) scale(1)`,
          offset: 0.42
        },
        {
          opacity: 1,
          transform: `translate(${cue.endX}px, 16px) rotate(${cue.endRotate}deg) scale(0.95)`,
          offset: 0.78
        },
        {
          opacity: 0,
          transform: `translate(${cue.endX}px, ${cue.endY}px) rotate(${cue.endRotate}deg) scale(0.86)`
        }
      ],
      { delay: cue.delayMs, duration: MOTION_MS.slow, easing: easeEmp }
    )
  })

  // 末条入盒时的轻承重反馈（900ms -> 1050ms）
  const assembly = queryPart('parcel-assembly')
  const shadow = queryPart('ground-shadow')
  trackAnim(
    assembly,
    [
      { transform: 'translateY(0px) scaleY(1)' },
      { transform: 'translateY(1.8px) scaleY(0.99)', offset: 0.45 },
      { transform: 'translateY(0px) scaleY(1)' }
    ],
    { delay: MOTION_MS.slow * 3, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    shadow,
    [
      { opacity: 0.82, transform: 'scale(0.96)' },
      { opacity: 0.9, transform: 'scale(1)', offset: 0.45 },
      { opacity: 0.86, transform: 'scale(0.98)' }
    ],
    { delay: MOTION_MS.slow * 3, duration: MOTION_MS.short, easing: easeStd }
  )

  // Act 2：折盖封箱（1050ms -> 1850ms）
  const tDustStart = MOTION_MS.slow * 3 + MOTION_MS.short // 1050ms
  scheduleTimeout(() => {
    if (runToken === currentToken && !resolvedCurrentRun && isPackingPhase.value) {
      phase.value = 'sealing'
    }
  }, tDustStart)

  // 2a. 防尘翼先折入：左后（BL 两段）+ 右前（FR 单段）
  trackAnim(
    queryPart('flap-bl-in'),
    [
      { opacity: 1, transform: FLAP_MATRICES.blInner[0] },
      { opacity: 1, transform: FLAP_MATRICES.blInner[1], offset: 0.55 },
      { opacity: 1, transform: FLAP_MATRICES.blInner[2], offset: 0.96 },
      { opacity: 0, transform: FLAP_MATRICES.blInner[2] }
    ],
    { delay: tDustStart, duration: MOTION_MS.fast, easing: easeStd }
  )
  trackAnim(
    queryPart('flap-bl-out'),
    [
      { opacity: 0, transform: FLAP_MATRICES.blOuter[0] },
      { opacity: 1, transform: FLAP_MATRICES.blOuter[0], offset: 0.04 },
      { opacity: 1, transform: FLAP_MATRICES.blOuter[1], offset: 0.52 },
      { opacity: 1, transform: FLAP_MATRICES.blOuter[2] }
    ],
    { delay: tDustStart + MOTION_MS.fast, duration: MOTION_MS.fast, easing: easeStd }
  )
  trackAnim(
    queryPart('flap-fr-out'),
    [
      { opacity: 1, transform: FLAP_MATRICES.frOuter[0] },
      { opacity: 1, transform: FLAP_MATRICES.frOuter[1], offset: 0.38 },
      { opacity: 1, transform: FLAP_MATRICES.frOuter[2], offset: 0.74 },
      { opacity: 1, transform: FLAP_MATRICES.frOuter[3] }
    ],
    { delay: tDustStart, duration: MOTION_MS.panel, easing: easeStd }
  )

  // 2b. 主箱盖后扣合：右后（BR 两段）+ 左前（FL 单段），中缝横向 M_BL -> M_FR
  const tMainStart = tDustStart + MOTION_MS.short // 1200ms
  trackAnim(
    queryPart('flap-br-in'),
    [
      { opacity: 1, transform: FLAP_MATRICES.brInner[0] },
      { opacity: 1, transform: FLAP_MATRICES.brInner[1], offset: 0.4 },
      { opacity: 1, transform: FLAP_MATRICES.brInner[2], offset: 0.76 },
      { opacity: 1, transform: FLAP_MATRICES.brInner[3], offset: 0.97 },
      { opacity: 0, transform: FLAP_MATRICES.brInner[3] }
    ],
    { delay: tMainStart, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    queryPart('flap-br-out'),
    [
      { opacity: 0, transform: FLAP_MATRICES.brOuter[0] },
      { opacity: 1, transform: FLAP_MATRICES.brOuter[0], offset: 0.04 },
      { opacity: 1, transform: FLAP_MATRICES.brOuter[1], offset: 0.42 },
      { opacity: 1, transform: FLAP_MATRICES.brOuter[2], offset: 0.78 },
      { opacity: 1, transform: FLAP_MATRICES.brOuter[3] }
    ],
    { delay: tMainStart + MOTION_MS.short, duration: MOTION_MS.fast, easing: easeStd }
  )

  const tFlStart = tMainStart + MOTION_MS.fast // 1300ms
  trackAnim(
    queryPart('flap-fl-out'),
    [
      { opacity: 1, transform: FLAP_MATRICES.flOuter[0] },
      { opacity: 1, transform: FLAP_MATRICES.flOuter[1], offset: 0.28 },
      { opacity: 1, transform: FLAP_MATRICES.flOuter[2], offset: 0.58 },
      { opacity: 1, transform: FLAP_MATRICES.flOuter[3], offset: 0.84 },
      { opacity: 1, transform: FLAP_MATRICES.flOuter[4] }
    ],
    { delay: tFlStart, duration: MOTION_MS.medium, easing: easeStd }
  )
  trackAnim(queryPart('cavity'), [{ opacity: 1 }, { opacity: 0 }], {
    delay: tMainStart + MOTION_MS.short,
    duration: MOTION_MS.short,
    easing: easeStd
  })
  trackAnim(
    queryPart('seam-crease'),
    [
      { opacity: 0, transform: 'scaleX(0)' },
      { opacity: 1, transform: 'scaleX(1)' }
    ],
    { delay: tFlStart + MOTION_MS.panel, duration: MOTION_MS.fast, easing: easeStd }
  )

  // 盒盖扣合重量感压实 + 落地阴影同步铺开加深（1500ms -> 1650ms）
  const tCloseThud = tFlStart + MOTION_MS.panel // 1500ms
  trackAnim(
    assembly,
    [
      { transform: 'translateY(0px) scaleY(1)' },
      { transform: 'translateY(3.2px) scaleY(0.984)', offset: 0.42 },
      { transform: 'translateY(0px) scaleY(1)' }
    ],
    { delay: tCloseThud, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    shadow,
    [
      { opacity: 0.86, transform: 'scale(0.98)' },
      { opacity: 1, transform: 'scale(1.05)', offset: 0.42 },
      { opacity: 0.96, transform: 'scale(1.01)' }
    ],
    { delay: tCloseThud, duration: MOTION_MS.short, easing: easeStd }
  )

  // 半透明印刷封箱胶带沿横向中缝拉过并折下右前壁压边（1550ms -> 1850ms）
  const tTapeStart = tFlStart + MOTION_MS.medium // 1550ms
  trackAnim(
    queryPart('tape-top'),
    [
      { opacity: 0, transform: 'scaleX(0)' },
      { opacity: 1, transform: 'scaleX(0.08)', offset: 0.08 },
      { opacity: 1, transform: 'scaleX(1)' }
    ],
    { delay: tTapeStart, duration: MOTION_MS.medium, easing: easeEmp }
  )
  trackAnim(
    queryPart('tape-tongue'),
    [
      { opacity: 0, transform: 'scaleY(0)' },
      { opacity: 1, transform: 'scaleY(0.15)', offset: 0.12 },
      { opacity: 1, transform: 'scaleY(1)' }
    ],
    { delay: tTapeStart + MOTION_MS.panel, duration: MOTION_MS.fast, easing: easeStd }
  )

  // Act 3：下方面单压贴落位 + 封箱校验印章锁定（1950ms -> 2400ms）
  const tLabelStart = tTapeStart + MOTION_MS.slow + MOTION_MS.fast // 1950ms
  trackAnim(
    queryPart('waybill'),
    [
      { opacity: 0, transform: 'translate(6px, -14px) rotate(-1.6deg) scale(1.04)' },
      { opacity: 1, transform: 'translate(1px, -2px) rotate(-0.3deg) scale(1.008)', offset: 0.62 },
      { opacity: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' }
    ],
    { delay: tLabelStart, duration: MOTION_MS.slow, easing: easeEmp }
  )

  const tLabelPress = tLabelStart + MOTION_MS.panel // 2150ms
  trackAnim(
    assembly,
    [
      { transform: 'translateY(0px) scaleY(1)' },
      { transform: 'translateY(1.8px) scaleY(0.993)', offset: 0.5 },
      { transform: 'translateY(0px) scaleY(1)' }
    ],
    { delay: tLabelPress, duration: MOTION_MS.fast, easing: easeStd }
  )
  trackAnim(
    shadow,
    [
      { opacity: 0.96, transform: 'scale(1.01)' },
      { opacity: 1, transform: 'scale(1.035)', offset: 0.5 },
      { opacity: 1, transform: 'scale(1.01)' }
    ],
    { delay: tLabelPress, duration: MOTION_MS.fast, easing: easeStd }
  )

  const tStampStart = tLabelStart + MOTION_MS.medium // 2200ms
  trackAnim(
    queryPart('seal-stamp'),
    [
      { opacity: 0, transform: 'scale(1.18)' },
      { opacity: 1, transform: 'scale(1)' }
    ],
    { delay: tStampStart, duration: MOTION_MS.panel, easing: easeEmp }
  )

  // 2400ms 封箱完成：停住等待用户核对面单并点击「确认导出」或「取消」
  scheduleTimeout(() => {
    if (runToken === currentToken && !resolvedCurrentRun) {
      applySealedReadyState()
    }
  }, tStampStart + MOTION_MS.panel) // 2400ms
}

async function startSequence(): Promise<void> {
  clearRuntime()
  runToken += 1
  const currentToken = runToken

  if (!props.visible) {
    resolvedCurrentRun = false
    phase.value = 'idle'
    return
  }

  resolvedCurrentRun = false
  await nextTick()
  if (runToken !== currentToken || !props.visible) return

  if (prefersReducedMotion()) {
    applySealedReadyState()
    return
  }

  applyOpenState()
  runPackingChoreography(currentToken)
}

watch(
  () => props.visible,
  open => {
    void syncDialogOpen(open)
  },
  { immediate: true }
)

watch(
  () => [props.visible, props.checksum, props.itemCount, props.fileSize, props.exportedAt] as const,
  () => {
    void startSequence()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  runToken += 1
  clearRuntime()
  const dialog = dialogRef.value
  if (dialog?.open) {
    closingFromProp = true
    dialog.close()
  }
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="export-parcel-ritual"
      :class="{ 'export-parcel-ritual--dispatching': isDispatching }"
      closedby="closerequest"
      data-testid="export-parcel-ritual"
      aria-modal="true"
      :aria-label="activeTitle"
      @cancel="onDialogCancel"
      @close="onDialogClose"
    >
      <div
        ref="cardRef"
        class="export-parcel-ritual__panel"
        :class="{
          'export-parcel-ritual__panel--animating': isAnimating,
          'export-parcel-ritual__panel--dispatching': isDispatching
        }"
        :data-color-scheme="themeAttr"
        :data-phase="phase"
      >
        <header class="export-parcel-ritual__header">
          <span class="export-parcel-ritual__title-group">
            <span
              class="export-parcel-ritual__dot"
              :class="{ 'export-parcel-ritual__dot--ready': isAwaitingConfirm || isDispatching }"
              aria-hidden="true"
            />
            <span class="export-parcel-ritual__title">{{ activeTitle }}</span>
          </span>
          <button
            v-if="isPackingPhase"
            type="button"
            class="export-parcel-ritual__skip"
            data-testid="export-parcel-ritual-skip"
            @click="handleSkipIntro"
          >
            {{ resolvedCopy.skipIntro }}
          </button>
          <span v-else class="export-parcel-ritual__ready-tag">
            {{ resolvedCopy.readyTag }}
          </span>
        </header>

        <!-- 舞台 viewBox 308×312；面板 1× 几何 + zoom 整体等比（满幅 2× / 窄面钳制），零跳变 -->
        <div class="export-parcel-ritual__stage" data-testid="export-parcel-ritual-stage">
          <svg
            ref="svgRef"
            class="export-parcel-ritual__svg"
            viewBox="0 0 308 312"
            width="308"
            height="312"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <!-- 静态盒口裁切域：高于盒口全部可见，低于前缘 V 线自然被前箱壁遮挡 -->
              <clipPath id="epr-mouth-clip">
                <path d="M 0 0 L 308 0 L 308 86 L 228 86 L 154 123 L 80 86 L 0 86 Z" />
              </clipPath>

              <!-- 瓦楞纸微噪点滤镜（仅静态用于纸面叠层，低开销） -->
              <filter id="epr-kraft-noise" x="0%" y="0%" width="100%" height="100%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.82"
                  numOctaves="2"
                  seed="11"
                  result="grain"
                />
                <feColorMatrix type="saturate" values="0" in="grain" result="mono" />
                <feComponentTransfer in="mono">
                  <feFuncA type="linear" slope="0.09" />
                </feComponentTransfer>
              </filter>

              <!-- 瓦楞纸细腻楞纹 + 纸浆斑点图案 -->
              <pattern id="epr-kraft-flute" width="14" height="14" patternUnits="userSpaceOnUse">
                <path
                  d="M 0 3.5 L 14 3.5 M 0 10.5 L 14 10.5"
                  stroke="var(--epr-kraft-fiber)"
                  stroke-width="0.6"
                  opacity="0.22"
                />
                <circle cx="3" cy="2" r="0.55" fill="var(--epr-kraft-speck)" opacity="0.24" />
                <circle cx="10.5" cy="6.5" r="0.45" fill="var(--epr-kraft-speck)" opacity="0.18" />
                <circle cx="6.5" cy="12" r="0.5" fill="var(--epr-kraft-fiber)" opacity="0.2" />
                <path
                  d="M 9 1.5 L 11.5 2.1 M 1.5 8.8 L 3.8 9.2"
                  stroke="var(--epr-kraft-speck)"
                  stroke-width="0.45"
                  opacity="0.2"
                />
              </pattern>

              <!-- 各面方向性光照渐变（塑造真实瓦楞纸箱明暗差） -->
              <linearGradient id="epr-grad-left" x1="0" y1="0" x2="0.85" y2="1">
                <stop offset="0%" stop-color="var(--epr-kraft-left-hi)" />
                <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
              </linearGradient>
              <linearGradient id="epr-grad-right" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="var(--epr-kraft-right-hi)" />
                <stop offset="100%" stop-color="var(--epr-kraft-right-lo)" />
              </linearGradient>
              <linearGradient id="epr-grad-top" x1="0" y1="0" x2="1" y2="0.9">
                <stop offset="0%" stop-color="var(--epr-kraft-top-hi)" />
                <stop offset="100%" stop-color="var(--epr-kraft-top-lo)" />
              </linearGradient>
              <linearGradient id="epr-grad-top-shade" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="var(--epr-kraft-top-lo)" />
                <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
              </linearGradient>
              <linearGradient id="epr-grad-cavity" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--epr-cavity-top)" />
                <stop offset="100%" stop-color="var(--epr-cavity-deep)" />
              </linearGradient>

              <!-- 胶带半透明光泽 + 斜向高光带 -->
              <linearGradient id="epr-tape-sheen" x1="0" y1="0" x2="1" y2="0.4">
                <stop offset="0%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
                <stop offset="34%" stop-color="var(--epr-tape-glint)" stop-opacity="0.34" />
                <stop offset="46%" stop-color="var(--epr-tape-glint)" stop-opacity="0.06" />
                <stop offset="72%" stop-color="var(--epr-tape-glint)" stop-opacity="0.22" />
                <stop offset="100%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
              </linearGradient>

              <!-- 白纸热敏面单质感渐变 -->
              <linearGradient id="epr-waybill-paper" x1="0" y1="0" x2="0.3" y2="1">
                <stop offset="0%" stop-color="var(--epr-label-bg-hi)" />
                <stop offset="100%" stop-color="var(--epr-label-bg-lo)" />
              </linearGradient>

              <!-- 落地接触阴影柔化渐变 -->
              <radialGradient id="epr-ground-grad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="var(--epr-shadow-core)" stop-opacity="0.92" />
                <stop offset="68%" stop-color="var(--epr-shadow-soft)" stop-opacity="0.45" />
                <stop offset="100%" stop-color="var(--epr-shadow-soft)" stop-opacity="0" />
              </radialGradient>
            </defs>

            <!-- Layer 1：随包裹状态呼吸变化的落地阴影（重量感） -->
            <g data-part="ground-shadow" class="epr-shadow-group">
              <ellipse cx="154" cy="186" rx="82" ry="19" fill="url(#epr-ground-grad)" />
              <path
                d="M 154 166 L 228 164 L 154 201 L 80 164 Z"
                fill="var(--epr-shadow-core)"
                opacity="0.55"
              />
            </g>

            <!-- 确认瞬间轻散档案纸屑层（位于包裹周身） -->
            <g class="epr-confetti-layer" transform="translate(154, 114)">
              <rect
                v-for="piece in CONFETTI_SPECS"
                :key="piece.id"
                data-part="confetti"
                class="epr-confetti"
                :x="-piece.w / 2"
                :y="-piece.h / 2"
                :width="piece.w"
                :height="piece.h"
                rx="0.8"
                :fill="`var(--epr-confetti-${piece.tone})`"
              />
            </g>

            <!-- 整体包裹组装层：承重微沉、封箱压实与确认后飞向右上角作用在此层 -->
            <g data-part="parcel-assembly" class="epr-assembly">
              <!-- Layer 2：后侧开盖内面（左后防尘翼 BL + 右后主箱盖 BR） -->
              <g transform="translate(154, 49)">
                <g data-part="flap-bl-in" class="epr-hinge">
                  <path
                    d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
                    fill="var(--epr-kraft-inner-shade)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
                    fill="url(#epr-kraft-flute)"
                  />
                </g>
                <g data-part="flap-br-in" class="epr-hinge">
                  <path
                    d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
                    fill="var(--epr-kraft-inner)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
                    fill="url(#epr-kraft-flute)"
                  />
                </g>
              </g>

              <!-- Layer 3：箱内暗腔 -->
              <g data-part="cavity" class="epr-layer">
                <path d="M 154 49 L 80 86 L 154 123 L 228 86 Z" fill="url(#epr-grad-cavity)" />
                <path d="M 154 49 L 80 86 L 80 100 L 154 81 Z" fill="var(--epr-cavity-left)" />
                <path d="M 154 49 L 228 86 L 228 100 L 154 81 Z" fill="var(--epr-cavity-right)" />
                <path
                  d="M 154 49 L 154 81"
                  fill="none"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1"
                  opacity="0.55"
                />
              </g>

              <!-- Layer 4：5 张划重点卡片飞入层（静态 clipPath 真实入腔） -->
              <g clip-path="url(#epr-mouth-clip)">
                <g v-for="slip in SLIP_CUES" :key="slip.id" data-part="slip" class="epr-slip">
                  <rect
                    x="134"
                    y="64"
                    width="40"
                    height="23"
                    rx="2.5"
                    fill="var(--epr-slip-bg)"
                    stroke="var(--epr-slip-stroke)"
                    stroke-width="1"
                  />
                  <rect x="138" y="68" width="3" height="15" rx="1.5" fill="var(--epr-accent)" />
                  <rect
                    x="144"
                    y="70.5"
                    :width="slip.line1Width"
                    height="2.5"
                    rx="1.25"
                    fill="var(--epr-slip-line-strong)"
                  />
                  <rect
                    x="144"
                    y="76"
                    :width="slip.line2Width"
                    height="2"
                    rx="1"
                    fill="var(--epr-slip-line)"
                  />
                </g>
              </g>

              <!-- Layer 5：箱体前侧左右外壁 + 瓦楞纹理 + 单色油墨箱面印刷 -->
              <g class="epr-body">
                <!-- 左前外壁（受光面） -->
                <path
                  d="M 80 86 L 154 123 L 154 197 L 80 160 Z"
                  fill="url(#epr-grad-left)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 80 86 L 154 123 L 154 197 L 80 160 Z" fill="url(#epr-kraft-flute)" />

                <!-- 右前外壁（阴影面） -->
                <path
                  d="M 154 123 L 228 86 L 228 160 L 154 197 Z"
                  fill="url(#epr-grad-right)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 154 123 L 228 86 L 228 160 L 154 197 Z" fill="url(#epr-kraft-flute)" />

                <!-- 静态纸质微噪点叠层（仅覆于箱面） -->
                <path
                  d="M 80 86 L 154 123 L 228 86 L 228 160 L 154 197 L 80 160 Z"
                  fill="var(--epr-kraft-speck)"
                  filter="url(#epr-kraft-noise)"
                  opacity="0.55"
                />

                <!-- 边缘压痕高光与底部环境暗边 -->
                <path
                  d="M 154 124 L 154 195.5"
                  fill="none"
                  stroke="var(--epr-kraft-highlight)"
                  stroke-width="1.1"
                  opacity="0.55"
                />
                <path
                  d="M 81.5 159.5 L 154 196 L 226.5 159.5"
                  fill="none"
                  stroke="var(--epr-kraft-edge-shadow)"
                  stroke-width="1.5"
                  opacity="0.35"
                />
                <!-- 上缘瓦楞纸板折痕细线 -->
                <path
                  d="M 81 88.5 L 154 125 L 227 88.5"
                  fill="none"
                  stroke="var(--epr-kraft-edge-shadow)"
                  stroke-width="0.9"
                  opacity="0.28"
                />

                <!-- 正面品牌面：真 logo 居正面中上（双 img + data-color-scheme 显隐），YIVENO 字标在下，整面无胶带遮挡 -->
                <g transform="matrix(0.8944, 0.4472, 0, 1, 80, 86)" class="epr-box-print">
                  <foreignObject x="22" y="14" width="30" height="30" class="epr-box-logo-fo">
                    <span
                      xmlns="http://www.w3.org/1999/xhtml"
                      class="epr-box-logo"
                      aria-hidden="true"
                    >
                      <img
                        class="epr-box-logo__img epr-box-logo__img--light"
                        :src="brandLogoLightUrl"
                        alt=""
                        width="30"
                        height="30"
                        decoding="async"
                      />
                      <img
                        class="epr-box-logo__img epr-box-logo__img--dark"
                        :src="brandLogoDarkUrl"
                        alt=""
                        width="30"
                        height="30"
                        decoding="async"
                      />
                    </span>
                  </foreignObject>
                  <text x="37" y="54.5" text-anchor="middle" class="epr-print-wordmark">
                    YIVENO
                  </text>
                </g>

                <!-- 右壁单色油墨印刷：向上双箭头 + 易碎酒杯（下移至胶带垂边下方，零遮挡） -->
                <g transform="matrix(0.8944, -0.4472, 0, 1, 154, 123)" class="epr-box-print">
                  <g
                    stroke="var(--epr-ink-print)"
                    stroke-width="1.25"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    fill="none"
                    opacity="0.5"
                  >
                    <path d="M 31 39 L 31 28 M 28 31.2 L 31 28 L 34 31.2" />
                    <path d="M 38 39 L 38 28 M 35 31.2 L 38 28 L 41 31.2" />
                    <path d="M 27.5 42 L 41.5 42" stroke-dasharray="6 0.8 7" />
                  </g>
                  <g
                    stroke="var(--epr-ink-print)"
                    stroke-width="1.15"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    fill="none"
                    opacity="0.48"
                  >
                    <path
                      d="M 49.5 28 L 57.5 28 L 56.6 33.5 C 56.2 36 54.8 37.2 53.5 37.2 C 52.2 37.2 50.8 36 50.4 33.5 Z"
                    />
                    <path d="M 53.5 37.2 L 53.5 42 M 50.5 42 L 56.5 42" />
                    <path d="M 54.2 28.4 L 52.8 31.2 L 54.4 32.6" stroke-width="0.9" />
                  </g>
                  <rect
                    x="26"
                    y="52"
                    width="33"
                    height="9.5"
                    fill="none"
                    stroke="var(--epr-ink-print)"
                    stroke-width="0.8"
                    stroke-dasharray="11 1 15 0.8"
                    opacity="0.34"
                  />
                  <text x="29.5" y="59" class="epr-print-code">LOT 26-B</text>
                </g>
              </g>

              <!-- Layer 6：防尘翼外侧面（左后 BL + 右前 FR 先折入） -->
              <g transform="translate(154, 49)">
                <g data-part="flap-bl-out" class="epr-hinge">
                  <path
                    d="M 0 0 L -74 37 L -48 50 L 26 13 Z"
                    fill="var(--epr-kraft-dust)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path d="M 0 0 L -74 37 L -48 50 L 26 13 Z" fill="url(#epr-kraft-flute)" />
                </g>
              </g>
              <g transform="translate(228, 86)">
                <g data-part="flap-fr-out" class="epr-hinge">
                  <path
                    d="M 0 0 L -74 37 L -100 24 L -26 -13 Z"
                    fill="var(--epr-kraft-dust)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path d="M 0 0 L -74 37 L -100 24 L -26 -13 Z" fill="url(#epr-kraft-flute)" />
                </g>
              </g>

              <!-- Layer 7：主箱盖外侧面（右后 BR + 左前 FL 后扣合，形成横向中缝 M_BL → M_FR） -->
              <g transform="translate(154, 49)">
                <g data-part="flap-br-out" class="epr-hinge">
                  <path
                    d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z"
                    fill="url(#epr-grad-top)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z" fill="url(#epr-kraft-flute)" />
                  <path
                    d="M 2 2.4 L 71 36.9"
                    stroke="var(--epr-kraft-highlight)"
                    stroke-width="0.9"
                    opacity="0.5"
                  />
                </g>
              </g>
              <g transform="translate(80, 86)">
                <g data-part="flap-fl-out" class="epr-hinge">
                  <path
                    d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z"
                    fill="url(#epr-grad-top-shade)"
                    stroke="var(--epr-kraft-stroke)"
                    stroke-width="1.2"
                    stroke-linejoin="round"
                  />
                  <path d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z" fill="url(#epr-kraft-flute)" />
                  <path
                    d="M 2.5 2.4 L 72 37.2"
                    stroke="var(--epr-kraft-edge-shadow)"
                    stroke-width="0.9"
                    opacity="0.3"
                  />
                </g>
              </g>

              <!-- 横向闭合中缝暗线：M_BL(117, 67.5) → M_FR(191, 104.5) -->
              <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
                <g data-part="seam-crease" class="epr-hinge">
                  <rect
                    x="0"
                    y="-0.8"
                    width="82.73"
                    height="1.6"
                    fill="var(--epr-kraft-stroke)"
                    opacity="0.65"
                  />
                </g>
              </g>

              <!-- Layer 8：半透明封箱胶带横向沿中缝贴（M_BL → M_FR）+ 垂边落右前壁（避开左壁 Logo 区） -->
              <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
                <g data-part="tape-top" class="epr-hinge">
                  <path
                    d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
                    fill="var(--epr-tape)"
                    fill-opacity="0.76"
                    stroke="var(--epr-tape-border)"
                    stroke-width="0.6"
                  />
                  <path
                    d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
                    fill="url(#epr-tape-sheen)"
                  />
                  <line
                    x1="1.6"
                    y1="-6.6"
                    x2="82.2"
                    y2="-6.6"
                    stroke="var(--epr-tape-glint)"
                    stroke-width="0.85"
                    opacity="0.45"
                  />
                  <!-- det > 0 正向等轴测，直接左→右清晰阅读 -->
                  <text x="42" y="1.9" text-anchor="middle" class="epr-tape-print">
                    YIVENO · YIVENO · YIVENO
                  </text>
                </g>
              </g>
              <!-- 胶带垂边落于右前壁 M_FR(191, 104.5)，完全避开左壁主 Logo -->
              <g transform="matrix(0.8944, -0.4472, 0, 1, 191, 104.5)">
                <g data-part="tape-tongue" class="epr-hinge">
                  <path
                    d="M -7.6 0 L 7.6 0 L 7.6 15.6 L 5.1 17.4 L 2.7 15.5 L 0.3 17.2 L -2.1 15.7 L -4.7 17.5 L -7.6 15.8 Z"
                    fill="var(--epr-tape-dark)"
                    fill-opacity="0.8"
                    stroke="var(--epr-tape-border)"
                    stroke-width="0.55"
                  />
                  <rect
                    x="-7"
                    y="0.5"
                    width="14"
                    height="2.2"
                    fill="var(--epr-tape-glint)"
                    opacity="0.24"
                  />
                  <text x="0" y="10.2" text-anchor="middle" class="epr-tape-print-sm">YIVENO</text>
                </g>
              </g>
            </g>

            <!-- Layer 9：独立下置快递面单（与上方包裹完全分离，不遮盖箱体与 YIVENO 印刷） -->
            <g data-part="waybill" class="epr-waybill">
              <!-- 整体柔和投影 -->
              <rect
                x="36"
                y="216.5"
                width="240"
                height="88"
                rx="2.5"
                fill="var(--epr-shadow-strong)"
              />
              <!-- 右下角轻微翘边剥离阴影 -->
              <path
                d="M 238 302 Q 264 305.5 278.5 301 L 275.5 282 Q 276.5 294 273.5 301.5 Z"
                fill="var(--epr-shadow-curl)"
              />
              <!-- 白纸热敏面单本体 -->
              <rect
                x="34"
                y="214"
                width="240"
                height="88"
                rx="2.5"
                fill="url(#epr-waybill-paper)"
                stroke="var(--epr-label-border)"
                stroke-width="1.15"
              />
              <!-- 右下角极微翘边高光折痕 -->
              <path
                d="M 266.5 301.5 L 273.5 294.5 L 273.5 301.5 Z"
                fill="var(--epr-label-curl-hi)"
                opacity="0.7"
              />

              <!-- 顶栏：面单品牌抬头 + 已封箱印章 -->
              <text x="42" y="226" class="epr-wb-brand">YIVENO</text>
              <text x="86" y="226" class="epr-wb-sub">PARCEL · LOC-BK</text>

              <g data-part="seal-stamp" class="epr-seal-stamp">
                <rect
                  x="212"
                  y="217.5"
                  width="55"
                  height="12.5"
                  rx="2"
                  fill="var(--epr-badge-bg)"
                  stroke="var(--epr-accent)"
                  stroke-width="0.9"
                />
                <path
                  d="M 217.5 223.8 L 219.7 226 L 223.6 221.7"
                  fill="none"
                  stroke="var(--epr-accent)"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <text x="227.5" y="226.2" class="epr-wb-badge">{{ resolvedCopy.sealedBadge }}</text>
              </g>

              <!-- 面单网格线（真实字段格结构） -->
              <g stroke="var(--epr-label-grid)" stroke-width="0.85">
                <line x1="34" y1="232.5" x2="274" y2="232.5" />
                <line x1="34" y1="253" x2="274" y2="253" />
                <line x1="122" y1="232.5" x2="122" y2="253" />
                <line x1="34" y1="277.5" x2="234" y2="277.5" />
                <line x1="108" y1="253" x2="108" y2="277.5" />
                <line x1="168" y1="253" x2="168" y2="277.5" />
                <line x1="234" y1="253" x2="234" y2="302" />
              </g>

              <!-- Row 1：寄件人 Yiveno / 收件人 Your highlights -->
              <text x="42" y="240.2" class="epr-wb-key">{{ resolvedCopy.fromLabel }}</text>
              <text x="42" y="249.5" class="epr-wb-party">{{ resolvedCopy.fromValue }}</text>
              <text x="129" y="240.2" class="epr-wb-key">{{ resolvedCopy.toLabel }}</text>
              <text x="129" y="249.5" class="epr-wb-party">{{ resolvedCopy.toValue }}</text>

              <!-- Row 2：真实条数 / 真实文件大小 / 真实导出日期 -->
              <text x="42" y="260.8" class="epr-wb-key">{{ resolvedCopy.itemsLabel }}</text>
              <text x="42" y="272.2" class="epr-wb-val-strong">{{ displayCount }}</text>

              <text x="114.5" y="260.8" class="epr-wb-key">{{ resolvedCopy.sizeLabel }}</text>
              <text x="114.5" y="272.2" class="epr-wb-val">{{ displaySize }}</text>

              <text x="174.5" y="260.8" class="epr-wb-key">{{ resolvedCopy.dateLabel }}</text>
              <text x="174.5" y="272.2" class="epr-wb-mono">{{ displayDate }}</text>

              <!-- Row 3：真实感条形码 + 真实校验码 -->
              <g fill="var(--epr-label-ink)" opacity="0.82">
                <rect
                  v-for="bar in BARCODE_BARS"
                  :key="bar.x"
                  :x="bar.x"
                  y="282"
                  :width="bar.w"
                  height="13.5"
                />
              </g>
              <text x="227" y="286.5" text-anchor="end" class="epr-wb-key">
                {{ resolvedCopy.checksumLabel }}
              </text>
              <text x="227" y="296.2" text-anchor="end" class="epr-wb-mono-strong">
                {{ displayChecksum }}
              </text>

              <!-- 右侧二维码装饰块（三定位框 + 数据点阵） -->
              <g transform="translate(240.5, 261.5)" fill="var(--epr-label-ink)" opacity="0.84">
                <path d="M 0 0 H 8 V 8 H 0 Z M 1.5 1.5 V 6.5 H 6.5 V 1.5 Z M 3 3 H 5 V 5 H 3 Z" />
                <path
                  d="M 19 0 H 27 V 8 H 19 Z M 20.5 1.5 V 6.5 H 25.5 V 1.5 Z M 22 3 H 24 V 5 H 22 Z"
                />
                <path
                  d="M 0 19 H 8 V 27 H 0 Z M 1.5 20.5 V 25.5 H 6.5 V 20.5 Z M 3 22 H 5 V 24 H 3 Z"
                />
                <rect x="10" y="0.5" width="2" height="2" />
                <rect x="14" y="0.5" width="2.5" height="2" />
                <rect x="10" y="4.5" width="4" height="2" />
                <rect x="15.5" y="4.5" width="2" height="2" />
                <rect x="0.5" y="10" width="2.5" height="2" />
                <rect x="5" y="10" width="2" height="4" />
                <rect x="9.5" y="9.5" width="2.5" height="2.5" />
                <rect x="13.5" y="10" width="3.5" height="2" />
                <rect x="19" y="10" width="2" height="2.5" />
                <rect x="23" y="10" width="3.5" height="2" />
                <rect x="1.5" y="14" width="2" height="3" />
                <rect x="9.5" y="14" width="4" height="2" />
                <rect x="15.5" y="14" width="2" height="3.5" />
                <rect x="19.5" y="14.5" width="3" height="2" />
                <rect x="24.5" y="14" width="2" height="3.5" />
                <rect x="10" y="18.5" width="2.5" height="2" />
                <rect x="14" y="19.5" width="2" height="3" />
                <rect x="18" y="19" width="4" height="2" />
                <rect x="23.5" y="19.5" width="3" height="2.5" />
                <rect x="10" y="23" width="2" height="3.5" />
                <rect x="14" y="24.5" width="3.5" height="2" />
                <rect x="19.5" y="23" width="2" height="3.5" />
                <rect x="23.5" y="24" width="3" height="2.5" />
              </g>
            </g>
          </svg>
        </div>

        <!-- 固定底部操作栏：全程锁定 48px，零跳变 -->
        <footer class="export-parcel-ritual__footer">
          <span class="export-parcel-ritual__hint">{{ resolvedCopy.verifyHint }}</span>
          <div class="export-parcel-ritual__actions">
            <button
              type="button"
              class="export-parcel-ritual__btn export-parcel-ritual__btn--cancel"
              data-testid="export-parcel-ritual-cancel"
              :disabled="isDispatching"
              @click="handleCancel"
            >
              {{ resolvedCopy.cancel }}
            </button>
            <button
              ref="confirmBtnRef"
              type="button"
              class="export-parcel-ritual__btn export-parcel-ritual__btn--confirm"
              data-testid="export-parcel-ritual-confirm"
              :disabled="!isAwaitingConfirm"
              @click="handleConfirm"
            >
              {{ resolvedCopy.confirm }}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
/*
 * 原生 dialog + showModal：Top Layer 全局居中；::backdrop 轻遮罩。
 * closedby=closerequest：Esc 可关，遮罩点击不关（防误触丢 pending）。
 * 未打开禁写基座 display；仅 [open] 设 flex 居中。
 */
.export-parcel-ritual {
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  margin: 0;
  padding: var(--space-md);
  overflow: visible;
  border: none;
  background: transparent;
  color: inherit;
  outline: none;
}

.export-parcel-ritual[open] {
  display: flex;
  justify-content: center;
  align-items: center;
}

.export-parcel-ritual::backdrop {
  /* 轻遮罩：弱化背景，弱于 AppModal 满幅 scrim */
  background: color-mix(in srgb, var(--overlay-scrim) 48%, transparent);
  transition: opacity var(--motion-duration-panel) var(--motion-easing-standard);
}

/* confirm 起飞：遮罩随 panel 时长渐隐；cancel 整窗收尾不走此态 */
.export-parcel-ritual--dispatching::backdrop {
  opacity: 0;
}

.export-parcel-ritual__panel {
  /*
   * 1× 设计几何（328×404 / 舞台 viewBox 308×312）+ Chromium zoom 整体等比。
   * 满幅 zoom=2 → 视觉约 656；窄面 min(2, vw/328, dvh/404) 钳制；容器/箱体/面单/字号同一比例，零叠字。
   */
  box-sizing: border-box;
  display: grid;
  grid-template-rows: 28px auto 48px;
  gap: 0;
  width: 328px;
  max-width: none;
  padding: var(--space-xs) var(--space-parcel-pad-x);
  overflow: visible;
  border: 1px solid var(--epr-border);
  border-radius: var(--radius-lg);
  background: var(--epr-bg);
  color: var(--epr-fg);
  box-shadow: var(--epr-panel-shadow);
  font-family: var(--font-sans);
  user-select: none;
  zoom: min(2, calc((100vw - 32px) / 328px), calc((100dvh - 32px) / 404px));
}

.export-parcel-ritual__panel[data-color-scheme='light'] {
  color-scheme: light;
}

.export-parcel-ritual__panel[data-color-scheme='dark'] {
  color-scheme: dark;
}

@media (prefers-color-scheme: dark) {
  .export-parcel-ritual__panel:not([data-color-scheme]) {
    color-scheme: dark;
  }
}

:global(:root[data-color-scheme='light']) .export-parcel-ritual__panel:not([data-color-scheme]) {
  color-scheme: light;
}

:global(:root[data-color-scheme='dark']) .export-parcel-ritual__panel:not([data-color-scheme]) {
  color-scheme: dark;
}

.export-parcel-ritual__panel:focus-visible {
  outline: 2px solid var(--focus-ring, var(--epr-accent));
  outline-offset: 2px;
}

/* confirm 起飞：面板壳透明，只留舞台内箱子飞走 */
.export-parcel-ritual__panel--dispatching {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  transition:
    background-color var(--motion-duration-panel) var(--motion-easing-standard),
    border-color var(--motion-duration-panel) var(--motion-easing-standard),
    box-shadow var(--motion-duration-panel) var(--motion-easing-standard);
}

.export-parcel-ritual__panel--dispatching .export-parcel-ritual__header,
.export-parcel-ritual__panel--dispatching .export-parcel-ritual__footer {
  pointer-events: none;
}

.export-parcel-ritual__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 28px;
  padding: 0 var(--space-3xs);
}

.export-parcel-ritual__title-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  min-width: 0;
}

.export-parcel-ritual__dot {
  flex: none;
  width: var(--space-parcel-gap);
  height: var(--space-parcel-gap);
  border-radius: var(--radius-full);
  background: var(--epr-muted);
  opacity: 0.72;
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

.export-parcel-ritual__dot--ready {
  background: var(--epr-accent);
  opacity: 1;
}

.export-parcel-ritual__title {
  overflow: hidden;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-parcel-ritual__skip {
  flex: none;
  padding: var(--space-3xs) var(--space-parcel-gap);
  border: none;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--epr-muted);
  font: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  cursor: pointer;
  transition: color var(--motion-duration-fast) var(--motion-easing-standard);
}

.export-parcel-ritual__skip:hover {
  color: var(--epr-fg);
}

.export-parcel-ritual__ready-tag {
  flex: none;
  padding: var(--space-3xs) var(--space-parcel-gap);
  color: var(--epr-accent);
  font-family: var(--font-mono);
  font-size: var(--text-parcel-meta);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  letter-spacing: 0.04em;
}

/* 固定纵横比舞台（1× 308×312；随面板 zoom 整体等比） */
.export-parcel-ritual__stage {
  width: 100%;
  aspect-ratio: 308 / 312;
  overflow: visible;
}

.export-parcel-ritual__svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.export-parcel-ritual__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  height: 48px;
  padding: var(--space-parcel-gap) var(--space-3xs) var(--space-3xs);
  border-top: 1px solid var(--epr-border);
}

.export-parcel-ritual__hint {
  min-width: 0;
  overflow: hidden;
  color: var(--epr-muted);
  font-size: var(--text-parcel-meta);
  line-height: var(--leading-snug);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-parcel-ritual__actions {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--space-parcel-gap);
}

.export-parcel-ritual__btn {
  height: 30px;
  padding: 0 var(--space-parcel-btn-x);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: 1;
  cursor: pointer;
  transition:
    opacity var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.export-parcel-ritual__btn--cancel {
  border: 1px solid var(--epr-border);
  background: transparent;
  color: var(--epr-muted);
}

.export-parcel-ritual__btn--cancel:hover:not(:disabled) {
  color: var(--epr-fg);
}

.export-parcel-ritual__btn--confirm {
  border: 1px solid var(--epr-accent);
  background: var(--epr-accent);
  color: var(--epr-on-accent);
  font-weight: var(--font-weight-semibold);
}

.export-parcel-ritual__btn--confirm:hover:not(:disabled) {
  opacity: 0.9;
}

.export-parcel-ritual__btn:disabled {
  cursor: not-allowed;
  filter: var(--disabled-filter);
}

.export-parcel-ritual__btn:focus-visible,
.export-parcel-ritual__skip:focus-visible {
  outline: 2px solid var(--focus-ring, var(--epr-accent));
  outline-offset: 1px;
}

/* ── SVG 合成层变换原点（严格仅 transform / opacity）；will-change 仅动画期 ── */
.epr-shadow-group {
  transform-box: view-box;
  transform-origin: 154px 184px;
}

.epr-assembly {
  transform-box: view-box;
  transform-origin: 154px 197px;
}

.epr-hinge {
  transform-origin: 0 0;
}

.epr-slip {
  transform-box: view-box;
  transform-origin: 154px 75px;
}

.epr-confetti {
  transform-origin: 0 0;
}

.epr-waybill {
  transform-box: view-box;
  transform-origin: 154px 258px;
}

.epr-seal-stamp {
  transform-box: view-box;
  transform-origin: 239px 224px;
}

.export-parcel-ritual__panel--animating {
  will-change: opacity;
}

/* packing 期面板可有入场变换；dispatch 只飞箱子，面板本身不再 transform */
.export-parcel-ritual__panel--animating:not(.export-parcel-ritual__panel--dispatching) {
  will-change: transform, opacity;
}

.export-parcel-ritual__panel--animating .epr-shadow-group,
.export-parcel-ritual__panel--animating .epr-assembly,
.export-parcel-ritual__panel--animating .epr-hinge,
.export-parcel-ritual__panel--animating .epr-slip,
.export-parcel-ritual__panel--animating .epr-confetti,
.export-parcel-ritual__panel--animating .epr-waybill,
.export-parcel-ritual__panel--animating .epr-seal-stamp {
  will-change: transform, opacity;
}

.export-parcel-ritual__panel--animating .epr-layer {
  will-change: opacity;
}

/* ── 箱面单色油墨印刷、真实双 img 品牌标与胶带字样 ── */
.epr-box-logo-fo {
  overflow: visible;
  pointer-events: none;
}

.epr-box-logo {
  display: block;
  width: 30px;
  height: 30px;
  line-height: 0;
}

.epr-box-logo__img {
  display: block;
  width: 30px;
  height: 30px;
  object-fit: contain;

  /* 降饱和融入瓦楞纸面，模拟单色柔印油墨感 */
  filter: saturate(0.32) contrast(0.95);
  opacity: 0.72;
  mix-blend-mode: multiply;
}

/* 双 img 显隐：跟 :root data-color-scheme（同 AppPageHeader）；props 显式覆写 */
.epr-box-logo__img--dark {
  display: none;
}

:global(:root[data-color-scheme='dark']) .epr-box-logo__img--light {
  display: none;
}

:global(:root[data-color-scheme='dark']) .epr-box-logo__img--dark {
  display: block;
  filter: saturate(0.28) brightness(0.92);
  opacity: 0.66;
  mix-blend-mode: screen;
}

.export-parcel-ritual__panel[data-color-scheme='dark'] .epr-box-logo__img--light {
  display: none;
}

.export-parcel-ritual__panel[data-color-scheme='dark'] .epr-box-logo__img--dark {
  display: block;
  filter: saturate(0.28) brightness(0.92);
  opacity: 0.66;
  mix-blend-mode: screen;
}

.export-parcel-ritual__panel[data-color-scheme='light'] .epr-box-logo__img--dark {
  display: none;
}

.export-parcel-ritual__panel[data-color-scheme='light'] .epr-box-logo__img--light {
  display: block;
  filter: saturate(0.32) contrast(0.95);
  opacity: 0.72;
  mix-blend-mode: multiply;
}

/* ── 箱面 / 胶带印刷字（1× token；随面板 zoom 整体等比，禁另开 cqw 字号） ── */
.epr-print-wordmark {
  fill: var(--epr-ink-print);
  opacity: 0.6;
  font-size: var(--text-parcel-print-lg);
  font-weight: 700;
  letter-spacing: 0.2em;
}

.epr-print-code {
  fill: var(--epr-ink-print);
  opacity: 0.36;
  font-family: var(--font-mono);
  font-size: var(--text-parcel-print-sm);
  letter-spacing: 0.06em;
}

.epr-tape-print {
  fill: var(--epr-tape-ink);
  opacity: 0.52;
  font-size: var(--text-parcel-tape);
  font-weight: 700;
  letter-spacing: 0.14em;
}

.epr-tape-print-sm {
  fill: var(--epr-tape-ink);
  opacity: 0.44;
  font-size: var(--text-parcel-tape-sm);
  font-weight: 700;
  letter-spacing: 0.06em;
}

/* ── 快递面单排版（寄件/收件/条数/大小/日期/校验随 zoom 同比，网格不重排字号） ── */
.epr-wb-brand {
  fill: var(--epr-label-ink);
  font-size: var(--text-parcel-wb-brand);
  font-weight: 700;
  letter-spacing: 0.08em;
}

.epr-wb-sub {
  fill: var(--epr-label-muted);
  font-family: var(--font-mono);
  font-size: var(--text-parcel-wb-sub);
  letter-spacing: 0.05em;
}

.epr-wb-badge {
  fill: var(--epr-accent);
  font-size: var(--text-parcel-wb-badge);
  font-weight: 600;
  letter-spacing: 0.03em;
}

.epr-wb-key {
  fill: var(--epr-label-muted);
  font-size: var(--text-parcel-wb-key);
  font-weight: 600;
  letter-spacing: 0.06em;
}

.epr-wb-party {
  fill: var(--epr-label-ink);
  font-size: var(--text-parcel-wb-party);
  font-weight: 600;
}

.epr-wb-val-strong {
  fill: var(--epr-label-ink);
  font-size: var(--text-parcel-wb-val-strong);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.epr-wb-val {
  fill: var(--epr-label-ink);
  font-size: var(--text-parcel-wb-val);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.epr-wb-mono {
  fill: var(--epr-label-ink);
  font-family: var(--font-mono);
  font-size: var(--text-parcel-wb-mono);
  font-variant-numeric: tabular-nums;
}

.epr-wb-mono-strong {
  fill: var(--epr-label-ink);
  font-family: var(--font-mono);
  font-size: var(--text-parcel-wb-mono-strong);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;
}

@media (prefers-reduced-motion: reduce) {
  .export-parcel-ritual__panel,
  .export-parcel-ritual__dot,
  .export-parcel-ritual__skip,
  .export-parcel-ritual__btn {
    transition: none;
  }
}
</style>
