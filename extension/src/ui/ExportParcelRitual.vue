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
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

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
import type { ParcelBoxMark, ParcelBoxState } from '@/ui/parcel-box'
import ParcelBox from '@/ui/ParcelBox.vue'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'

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
const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
const idStampInkFilter = `epr-stamp-ink-filter-${uid}`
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
const isEnglishLocale = computed(() => getEffectiveUiLocale() !== 'zh_CN')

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

/** packing/sealing → 封装 hint；核对/起飞 → 核对 hint */
const activeFooterHint = computed(() => {
  if (phase.value === 'packing' || phase.value === 'sealing') {
    return resolvedCopy.value.packingHint
  }
  return resolvedCopy.value.verifyHint
})

const isAwaitingConfirm = computed(() => phase.value === 'awaiting-confirm')
const isDispatching = computed(() => phase.value === 'dispatching')
const isPackingPhase = computed(() => phase.value === 'packing' || phase.value === 'sealing')
/** 确认钮：仅核对态渲染；起飞期保留以便 footer 渐隐不跳布局 */
const showConfirmButton = computed(() => isAwaitingConfirm.value || isDispatching.value)
const themeAttr = computed(() => (props.colorScheme === 'auto' ? undefined : props.colorScheme))

const boxMark = computed<ParcelBoxMark>(() => ({ kind: 'brand' }))
/** 盖/胶带语义态：具体矩阵仍由本组件 WAAPI 写 data-part */
const boxState = computed<ParcelBoxState>(() => {
  switch (phase.value) {
    case 'packing':
      return 'open'
    case 'sealing':
      return 'closing'
    case 'awaiting-confirm':
    case 'dispatching':
      return 'sealed'
    default:
      return 'open'
  }
})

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
  setPartStyle('waybill', '1', 'translate(0px, 0px) scale(1)')
  setPartStyle('waybill-shadow', '1', 'translate(0px, 0px) scale(1)')
  setPartStyle('waybill-body', '1', 'translate(0px, 0px) rotate(0deg) scale(1)')
  setPartStyle('waybill-curl', '0.72', 'scale(1)')
  setPartStyle('seal-stamp', '0.92', 'translate(0px, 0px) rotate(-8deg) scale(1)')
  setPartStyle('seal-ink-bleed', '0.18', 'rotate(-8deg) scale(1.07)')
}

/** 初始开箱待命态（第 0 帧无闪烁；箱体位置固定，面单与印章封装期不存在） */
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
  // 封装期面单与印章完全不存在（面单在墙面外侧正对悬空待盖，零倾斜）
  setPartStyle('waybill', '0', 'translate(0px, 0px) scale(1)')
  setPartStyle('waybill-shadow', '0', 'translate(0px, 18px) scale(1.28)')
  setPartStyle('waybill-body', '0', 'translate(0px, -6px) scale(1.56)')
  setPartStyle('waybill-curl', '0.95', 'scale(1.38)')
  setPartStyle('seal-stamp', '0', 'translate(-10px, -28px) rotate(-14deg) scale(2.05)')
  setPartStyle('seal-ink-bleed', '0', 'rotate(-8deg) scale(0.94)')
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

  if (!interfaceAnimationEnabled()) {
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
 * 装箱封箱贴面单与盖章编排（0 -> 2700ms），播完停留在 awaiting-confirm 等用户核对确认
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

  // Act 3a：物理贴单（1950ms -> 2300ms，总时长 panel 200 + short 150 = 350ms）
  // 弹窗面板视为墙面：面单先蓄势再急加速狠狠盖落（正对零倾斜），
  // 触墙瞬间（2150ms）纸面压扁回弹、阴影瞬收贴实、边角压平，同时触发弹窗墙面与箱体物理微震动
  const tWaybillStart = tTapeStart + MOTION_MS.slow + MOTION_MS.fast // 1950ms
  const tWaybillHit = tWaybillStart + MOTION_MS.panel // 2150ms
  const tWaybillDur = MOTION_MS.panel + MOTION_MS.short // 350ms
  trackAnim(queryPart('waybill'), [{ opacity: 0 }, { opacity: 1 }], {
    delay: tWaybillStart,
    duration: MOTION_MS.fast,
    easing: easeStd
  })
  trackAnim(
    queryPart('waybill-shadow'),
    [
      {
        offset: 0,
        opacity: 0,
        transform: 'translate(0px, 18px) scale(1.28)',
        easing: easeStd
      },
      {
        offset: 80 / 350,
        opacity: 0.18,
        transform: 'translate(0px, 15px) scale(1.23)',
        easing: easeStd
      },
      {
        offset: 150 / 350,
        opacity: 0.44,
        transform: 'translate(0px, 7px) scale(1.12)',
        easing: easeStd
      },
      {
        offset: 200 / 350,
        opacity: 1,
        transform: 'translate(0px, 1px) scale(1.02)',
        easing: easeEmp
      },
      {
        offset: 1,
        opacity: 1,
        transform: 'translate(0px, 0px) scale(1)'
      }
    ],
    { delay: tWaybillStart, duration: tWaybillDur }
  )
  trackAnim(
    queryPart('waybill-body'),
    [
      {
        offset: 0,
        opacity: 0,
        transform: 'translate(0px, -6px) scale(1.56)',
        easing: easeStd
      },
      {
        offset: 80 / 350,
        opacity: 0.94,
        transform: 'translate(0px, -4px) scale(1.46)',
        easing: easeStd
      },
      {
        offset: 150 / 350,
        opacity: 1,
        transform: 'translate(0px, -1px) scale(1.24)',
        easing: easeStd
      },
      {
        offset: 200 / 350,
        opacity: 1,
        transform: 'translate(0px, 2.2px) scaleX(1.036) scaleY(0.942)',
        easing: easeEmp
      },
      {
        offset: 265 / 350,
        opacity: 1,
        transform: 'translate(0px, -0.4px) scaleX(0.996) scaleY(1.006)',
        easing: easeStd
      },
      {
        offset: 1,
        opacity: 1,
        transform: 'translate(0px, 0px) scaleX(1) scaleY(1)'
      }
    ],
    { delay: tWaybillStart, duration: tWaybillDur }
  )
  // 右下角边角在落位后 150ms 内压平服帖
  trackAnim(
    queryPart('waybill-curl'),
    [
      { opacity: 0.95, transform: 'scale(1.38)' },
      { opacity: 0.72, transform: 'scale(1)' }
    ],
    { delay: tWaybillHit, duration: MOTION_MS.short, easing: easeEmp }
  )
  // 狠狠盖落瞬间（2150ms）的物理微震动：弹窗墙面沉振 + 箱体/阴影共振传导
  trackAnim(
    card,
    [
      { transform: 'translate(0px, 0px) scale(1)' },
      { transform: 'translate(0px, 2.2px) scale(1)', offset: 0.22 },
      { transform: 'translate(0px, -0.9px) scale(1)', offset: 0.52 },
      { transform: 'translate(0px, 0.4px) scale(1)', offset: 0.78 },
      { transform: 'translate(0px, 0px) scale(1)' }
    ],
    { delay: tWaybillHit, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    assembly,
    [
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      { transform: 'translate(0.7px, 2px) rotate(0.25deg) scaleY(0.992)', offset: 0.28 },
      { transform: 'translate(-0.5px, -0.5px) rotate(-0.15deg) scaleY(1.002)', offset: 0.62 },
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' }
    ],
    { delay: tWaybillHit, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    shadow,
    [
      { opacity: 0.96, transform: 'scale(1.01)' },
      { opacity: 1, transform: 'scale(1.036)', offset: 0.28 },
      { opacity: 0.98, transform: 'scale(1.01)' }
    ],
    { delay: tWaybillHit, duration: MOTION_MS.short, easing: easeStd }
  )

  // Act 3b：实体「已封箱」印章砸落（2400ms -> 2650ms，medium 250ms）
  // scale 2.05 -> 1、倾角 -8°；砸落瞬间落印墨边微扩（fast 100ms）+ 面单微压 + 箱体轻震（short 150ms）
  const tStampStart = tWaybillStart + tWaybillDur + MOTION_MS.fast // 2400ms
  const tStampHit = tStampStart + MOTION_MS.short // 2550ms
  trackAnim(
    queryPart('seal-stamp'),
    [
      {
        offset: 0,
        opacity: 0,
        transform: 'translate(-10px, -28px) rotate(-14deg) scale(2.05)',
        easing: easeStd
      },
      {
        offset: 0.42,
        opacity: 0.92,
        transform: 'translate(-2px, -6px) rotate(-9.5deg) scale(1.22)',
        easing: easeStd
      },
      {
        offset: 0.64,
        opacity: 1,
        transform: 'translate(0px, 1.5px) rotate(-7.5deg) scale(0.95)',
        easing: easeEmp
      },
      {
        offset: 1,
        opacity: 0.92,
        transform: 'translate(0px, 0px) rotate(-8deg) scale(1)'
      }
    ],
    { delay: tStampStart, duration: MOTION_MS.medium }
  )
  trackAnim(
    queryPart('seal-ink-bleed'),
    [
      { opacity: 0, transform: 'rotate(-8deg) scale(0.94)' },
      { opacity: 0.56, transform: 'rotate(-8deg) scale(1.04)', offset: 0.35 },
      { opacity: 0.18, transform: 'rotate(-8deg) scale(1.07)' }
    ],
    { delay: tStampHit, duration: MOTION_MS.fast, easing: easeEmp }
  )
  trackAnim(
    queryPart('waybill-body'),
    [
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      { transform: 'translate(0px, 1.4px) rotate(0deg) scale(0.996)', offset: 0.45 },
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' }
    ],
    { delay: tStampHit, duration: MOTION_MS.fast, easing: easeStd }
  )
  trackAnim(
    assembly,
    [
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      { transform: 'translate(-0.9px, 2.2px) rotate(-0.4deg) scaleY(0.992)', offset: 0.32 },
      { transform: 'translate(0.7px, -0.5px) rotate(0.25deg) scaleY(1.003)', offset: 0.68 },
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' }
    ],
    { delay: tStampHit, duration: MOTION_MS.short, easing: easeStd }
  )
  trackAnim(
    shadow,
    [
      { opacity: 0.96, transform: 'scale(1.01)' },
      { opacity: 1, transform: 'scale(1.038)', offset: 0.38 },
      { opacity: 0.98, transform: 'scale(1.01)' }
    ],
    { delay: tStampHit, duration: MOTION_MS.short, easing: easeStd }
  )

  // 2700ms 贴单盖章完成：停住等待用户核对面单并点击「确认导出」或「取消」
  scheduleTimeout(() => {
    if (runToken === currentToken && !resolvedCurrentRun) {
      applySealedReadyState()
    }
  }, tStampHit + MOTION_MS.short) // 2700ms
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

  if (!interfaceAnimationEnabled()) {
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

              <!-- 实体印泥滤镜：边缘轻微不匀 + 细微纸纹透出，营造真实印章落墨感 -->
              <filter :id="idStampInkFilter" x="-12%" y="-18%" width="124%" height="136%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.52 0.68"
                  numOctaves="3"
                  seed="19"
                  result="inkNoise"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="inkNoise"
                  scale="1.25"
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="roughInk"
                />
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="1.35"
                  numOctaves="2"
                  seed="7"
                  result="paperGrain"
                />
                <feColorMatrix
                  type="matrix"
                  in="paperGrain"
                  values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -1.6 1.52"
                  result="inkMask"
                />
                <feComposite in="roughInk" in2="inkMask" operator="in" />
              </filter>

              <!-- 白纸热敏面单质感渐变 -->
              <linearGradient id="epr-waybill-paper" x1="0" y1="0" x2="0.3" y2="1">
                <stop offset="0%" stop-color="var(--epr-label-bg-hi)" />
                <stop offset="100%" stop-color="var(--epr-label-bg-lo)" />
              </linearGradient>
            </defs>

            <ParcelBox :mark="boxMark" :state="boxState" size="export" :color-scheme="colorScheme">
              <template #mid>
                <!-- 确认瞬间轻散档案纸屑层（位于包裹周身；叠在阴影之上、箱体之下） -->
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
              </template>
              <template #mouth>
                <!-- 5 张划重点卡片飞入层（静态 clipPath 真实入腔） -->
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
              </template>
            </ParcelBox>

            <!-- Layer 9：独立下置快递面单（封装期完全不存在；贴单时阴影散→实、纸面正对急加速压实回弹、边角服帖 + 印泥印章砸落） -->
            <g data-part="waybill" class="epr-waybill">
              <!-- 收字后微收箱–面单间距（内层定偏移，外层仍供 WAAPI 写 transform） -->
              <g transform="translate(0, -4)">
                <!-- 独立阴影层（随纸面贴近由散变实） -->
                <g data-part="waybill-shadow" class="epr-waybill-shadow">
                  <rect
                    x="36"
                    y="216.5"
                    width="240"
                    height="88"
                    rx="2.5"
                    fill="var(--epr-shadow-strong)"
                  />
                </g>

                <!-- 纸面本体（正对零倾斜落位 + 压扁回弹） -->
                <g data-part="waybill-body" class="epr-waybill-body">
                  <!-- 右下角边角服帖层 -->
                  <g data-part="waybill-curl" class="epr-waybill-curl">
                    <path
                      d="M 238 302 Q 264 305.5 278.5 301 L 275.5 282 Q 276.5 294 273.5 301.5 Z"
                      fill="var(--epr-shadow-curl)"
                    />
                  </g>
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
                    opacity="0.65"
                  />

                  <!-- 顶栏：面单品牌抬头 -->
                  <text x="42" y="226" class="epr-wb-brand">YIVENO</text>
                  <text x="86" y="226" class="epr-wb-sub">PARCEL · LOC-BK</text>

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
                    <path
                      d="M 0 0 H 8 V 8 H 0 Z M 1.5 1.5 V 6.5 H 6.5 V 1.5 Z M 3 3 H 5 V 5 H 3 Z"
                    />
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

                  <!-- 落印墨边微扩层（砸落瞬间向外微渗） -->
                  <g data-part="seal-ink-bleed" class="epr-seal-ink-bleed">
                    <rect
                      x="204"
                      y="217"
                      width="64"
                      height="22"
                      rx="2"
                      fill="none"
                      stroke="var(--epr-stamp-halo)"
                      stroke-width="2.4"
                      stroke-dasharray="18 2 24 1.5 22 2"
                    />
                  </g>

                  <!-- 实体「已封箱」印章（倾角 -8°，印泥边缘不匀 + 微透纸纹） -->
                  <g data-part="seal-stamp" class="epr-seal-stamp">
                    <g class="epr-stamp-surface" :filter="`url(#${idStampInkFilter})`">
                      <!-- 外粗印框（微断墨） -->
                      <rect
                        x="205"
                        y="218"
                        width="62"
                        height="20"
                        rx="1.6"
                        fill="none"
                        stroke="var(--epr-stamp-ink)"
                        stroke-width="1.65"
                        stroke-dasharray="28 0.9 36 0.7 22 0.8 40 0.6"
                      />
                      <!-- 内细框 -->
                      <rect
                        x="207.8"
                        y="220.6"
                        width="56.4"
                        height="14.8"
                        rx="0.8"
                        fill="none"
                        stroke="var(--epr-stamp-ink)"
                        stroke-width="0.65"
                        opacity="0.72"
                      />
                      <!-- 印泥微粒底晕 -->
                      <rect
                        x="208.5"
                        y="221.2"
                        width="55"
                        height="13.6"
                        fill="var(--epr-stamp-ink)"
                        opacity="0.06"
                      />
                      <!-- 印面文案 -->
                      <text
                        x="236"
                        y="232.1"
                        text-anchor="middle"
                        class="epr-stamp-text"
                        :class="{ 'epr-stamp-text--en': isEnglishLocale }"
                      >
                        {{ resolvedCopy.sealedBadge }}
                      </text>
                      <!-- 极细微纸纹缺墨噪点（增强纸面渗透质感） -->
                      <circle
                        cx="215"
                        cy="224"
                        r="0.6"
                        fill="var(--epr-stamp-paper-bite)"
                        opacity="0.55"
                      />
                      <circle
                        cx="249"
                        cy="233"
                        r="0.55"
                        fill="var(--epr-stamp-paper-bite)"
                        opacity="0.5"
                      />
                      <circle
                        cx="232"
                        cy="220"
                        r="0.5"
                        fill="var(--epr-stamp-paper-bite)"
                        opacity="0.45"
                      />
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </svg>
        </div>

        <!-- 固定底部操作栏：全程锁定 48px，零跳变；确认钮仅 awaiting-confirm（+起飞渐隐）渲染 -->
        <footer class="export-parcel-ritual__footer">
          <span class="export-parcel-ritual__hint">{{ activeFooterHint }}</span>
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
              v-if="showConfirmButton"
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
  font-size: var(--text-parcel-meta);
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
  font-size: var(--text-parcel-meta);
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
  height: 26px;
  padding: 0 var(--space-parcel-btn-x);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-parcel-meta);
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
.epr-slip {
  transform-box: view-box;
  transform-origin: 154px 75px;
}

.epr-confetti {
  transform-origin: 0 0;
}

.epr-waybill {
  transform-box: view-box;

  /* 面单内层 translate(0,-4) 后外层原点上移 */
  transform-origin: 154px 254px;
}

.epr-waybill-shadow {
  transform-box: view-box;
  transform-origin: 154px 260px;
}

.epr-waybill-body {
  transform-box: view-box;
  transform-origin: 154px 258px;
}

.epr-waybill-curl {
  transform-box: view-box;
  transform-origin: 273px 301px;
}

.epr-seal-stamp {
  transform-box: view-box;
  transform-origin: 236px 228px;
}

.epr-seal-ink-bleed {
  transform-box: view-box;
  transform-origin: 236px 228px;
}

.epr-stamp-surface {
  mix-blend-mode: multiply;
}

@media (prefers-color-scheme: dark) {
  .export-parcel-ritual__panel:not([data-color-scheme]) .epr-stamp-surface {
    mix-blend-mode: screen;
  }
}

:global(:root[data-color-scheme='dark']) .epr-stamp-surface {
  mix-blend-mode: screen;
}

.export-parcel-ritual__panel[data-color-scheme='light'] .epr-stamp-surface {
  mix-blend-mode: multiply;
}

.export-parcel-ritual__panel[data-color-scheme='dark'] .epr-stamp-surface {
  mix-blend-mode: screen;
}

.export-parcel-ritual__panel--animating {
  will-change: opacity;
}

/* packing 期面板可有入场变换与落单微震；dispatch 只飞箱子，面板本身不再 transform */
.export-parcel-ritual__panel--animating:not(.export-parcel-ritual__panel--dispatching) {
  will-change: transform, opacity;
}

.export-parcel-ritual__panel--animating :deep(.parcel-box__shadow),
.export-parcel-ritual__panel--animating :deep(.parcel-box__assembly),
.export-parcel-ritual__panel--animating :deep(.parcel-box__hinge),
.export-parcel-ritual__panel--animating :deep(.parcel-box__layer),
.export-parcel-ritual__panel--animating .epr-slip,
.export-parcel-ritual__panel--animating .epr-confetti,
.export-parcel-ritual__panel--animating .epr-waybill,
.export-parcel-ritual__panel--animating .epr-waybill-shadow,
.export-parcel-ritual__panel--animating .epr-waybill-body,
.export-parcel-ritual__panel--animating .epr-waybill-curl,
.export-parcel-ritual__panel--animating .epr-seal-ink-bleed,
.export-parcel-ritual__panel--animating .epr-seal-stamp {
  will-change: transform, opacity;
}

.export-parcel-ritual__panel--animating :deep(.parcel-box__layer) {
  will-change: opacity;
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

.epr-stamp-text {
  fill: var(--epr-stamp-ink);
  font-family: var(--font-parcel-stamp);
  font-size: var(--text-parcel-stamp);
  font-weight: 800;
  letter-spacing: 0.16em;
}

.epr-stamp-text--en {
  font-family: var(--font-mono);
  font-size: var(--text-parcel-stamp-en);
  font-weight: 800;
  letter-spacing: 0.12em;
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
