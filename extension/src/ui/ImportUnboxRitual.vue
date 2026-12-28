<script setup lang="ts">
/**
 * Vault 导入完成态：拆箱上架仪式（弹窗内原地变舞台，不出新表面）。
 * 结果先行：计数 / 失败入口 / 撤销从 t=0 可点；撤销倒放与落库并行；失败中止不假装退回。
 * RM 上架/撤销均直达终态；运动仅 transform / opacity。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { ImportFailureEntry } from '@/application/import/import-types'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import {
  formatImportUnboxFailureLine,
  formatImportUnboxOwnerPrintLabel,
  resolveImportUnboxOwnerInitial,
  resolveImportUnboxOwnerLabel,
  resolveImportUnboxSampling,
  type ImportUnboxFailureItem,
  type ImportUnboxRitualLabels
} from '@/ui/import-unbox-ritual-meta'
import {
  applyImportUnboxPreviewSealed,
  applyImportUnboxSettledVisual,
  applyImportUnboxUndoneBox,
  buildImportUnboxBookshelfCubbies,
  playImportUnboxSequence,
  playImportUnboxUndoRetract,
  setImportUnboxFailedStack,
  setImportUnboxShelfCards,
  type ImportUnboxPlayHost,
  type ImportUnboxRitualVisualState
} from '@/ui/import-unbox-ritual-play'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'

defineOptions({ name: 'ImportUnboxRitual' })

const props = withDefaults(
  defineProps<{
    /** 预览封箱 / 结果拆箱（同容器零跳变） */
    act?: ImportUnboxRitualAct
    /** 结果态：已上架条数 */
    importedCount: number
    failedCount: number
    failures: readonly ImportFailureEntry[]
    labels: ImportUnboxRitualLabels
    /** 宿主撤销落库成功后 true（动画可已在途或已封箱） */
    undone?: boolean
    /** 宿主撤销失败：停倒放、回完成态，不假装退回 */
    undoFailed?: boolean
    /** Settings 恢复无整批撤销语义时 false */
    showUndo?: boolean
    /** 预览：新增 / 重复 / 无法识别 */
    newCount?: number
    existingCount?: number
    unrecognizedCount?: number
    /** Settings：小结条数（>0 时底栏明示） */
    notesCount?: number
  }>(),
  {
    act: 'result',
    undone: false,
    undoFailed: false,
    showUndo: true,
    newCount: 0,
    existingCount: 0,
    unrecognizedCount: 0,
    notesCount: 0
  }
)

const emit = defineEmits<{
  undo: []
  toggleFailures: [open: boolean]
}>()

type ImportUnboxRitualAct = 'preview' | 'result'

const svgRef = ref<SVGSVGElement | null>(null)
const cubbiesLayerRef = ref<SVGGElement | null>(null)
const flyingLayerRef = ref<SVGGElement | null>(null)
const failedZoneRef = ref<SVGGElement | null>(null)
const failedLabelRef = ref<SVGTextElement | null>(null)
const shelfCounterRef = ref<SVGTextElement | null>(null)

const visualState = ref<ImportUnboxRitualVisualState>('idle')
const failDrawerOpen = ref(false)
const cubbiesReady = ref(false)

let activeTimers: ReturnType<typeof setTimeout>[] = []
let activeAnimations: Animation[] = []
let runToken = 0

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

/** 箱体正面用户标识（头像或首字 + 用户名）；货架顶另挂 Yiveno logo。 */
const ownerLabel = ref('')
const ownerPrintLabel = ref('')
const ownerInitial = ref('?')
const ownerAvatarUrl = ref('')
const ownerAvatarBroken = ref(false)

const showOwnerAvatar = computed(() => Boolean(ownerAvatarUrl.value) && !ownerAvatarBroken.value)

async function hydrateOwnerMark(): Promise<void> {
  const device = await getDeviceSession()
  const label = resolveImportUnboxOwnerLabel({
    displayName: device?.displayName ?? null,
    email: device?.email ?? null
  })
  ownerLabel.value = label
  ownerPrintLabel.value = formatImportUnboxOwnerPrintLabel(label)
  ownerInitial.value = resolveImportUnboxOwnerInitial(label)
  ownerAvatarUrl.value = device?.avatarUrl?.trim() ?? ''
  ownerAvatarBroken.value = false
}

function onOwnerAvatarError(): void {
  ownerAvatarBroken.value = true
}

onMounted(() => {
  void hydrateOwnerMark()
})

watch(
  () => props.act,
  () => {
    void hydrateOwnerMark()
  }
)

const isPreview = computed(() => props.act === 'preview')
const resultCount = computed(() => (isPreview.value ? props.newCount : props.importedCount))
const previewFailCount = computed(() =>
  isPreview.value ? props.unrecognizedCount : props.failedCount
)

const sampling = computed(() => resolveImportUnboxSampling(resultCount.value))

const failureItems = computed<ImportUnboxFailureItem[]>(() => {
  return props.failures.map((f, i) => ({
    line: formatImportUnboxFailureLine(f.path, i),
    reason: f.reason
  }))
})

const isUndoing = computed(() => visualState.value === 'undoing')
const isUndone = computed(() => visualState.value === 'undone')
const hasFailures = computed(
  () => previewFailCount.value > 0 && !isUndone.value && !isUndoing.value
)
const isAnimating = computed(() => visualState.value === 'animating')
/** 上架或倒放进行中均可跳过 */
const showSkip = computed(() => isAnimating.value || isUndoing.value)
/** 封箱幕：无可新增时底栏明示原因（无「导入 N 条」确认钮） */
const showSealedBlockedHint = computed(() => isPreview.value && props.newCount <= 0)

const activeTitle = computed(() => {
  if (isPreview.value) return props.labels.titlePreview
  if (isUndone.value || isUndoing.value) return props.labels.titleUndone
  if (isAnimating.value) {
    return props.failedCount > 0
      ? props.labels.titleAnimatingWithFails
      : props.labels.titleAnimating
  }
  // 完成态标题只留「已上架至重点本」；失败明细走底栏/失败摞，不改标题
  return props.labels.titleSettled
})

const countLabel = computed(() => {
  const n = String(props.importedCount)
  return isUndone.value || isUndoing.value
    ? props.labels.undoneCount(n)
    : props.labels.shelvedCount(n)
})

const failBtnLabel = computed(() => props.labels.failedCount(String(previewFailCount.value)))
const notesBtnLabel = computed(() => {
  const fn = props.labels.notesCount
  if (!fn || props.notesCount <= 0) return ''
  return fn(String(props.notesCount))
})
const showNotesCount = computed(() => props.notesCount > 0 && !!props.labels.notesCount)

const waybillLines = computed(() => {
  const lines: Array<{ key: string; text: string; tone: 'new' | 'existing' | 'fail' }> = []
  if (props.newCount > 0) {
    lines.push({
      key: 'new',
      text: props.labels.waybillNew(String(props.newCount)),
      tone: 'new'
    })
  }
  if (props.existingCount > 0) {
    lines.push({
      key: 'existing',
      text: props.labels.waybillExisting(String(props.existingCount)),
      tone: 'existing'
    })
  }
  if (props.unrecognizedCount > 0) {
    lines.push({
      key: 'fail',
      text: props.labels.waybillUnrecognized(String(props.unrecognizedCount)),
      tone: 'fail'
    })
  }
  return lines
})

const canOpenFailDrawer = computed(
  () => hasFailures.value && props.failures.length > 0 && !isPreview.value
)

function clearRuntime(): void {
  for (const id of activeTimers) clearTimeout(id)
  activeTimers = []
  for (const anim of activeAnimations) {
    try {
      anim.cancel()
    } catch {
      /* ignore */
    }
  }
  activeAnimations = []
}

function scheduleTimeout(fn: () => void, ms: number): void {
  const id = setTimeout(fn, ms)
  activeTimers.push(id)
}

function queryPart(part: string): SVGElement | null {
  return svgRef.value?.querySelector<SVGElement>(`[data-part="${part}"]`) ?? null
}

function setPartStyle(part: string, opacity: string, transform?: string): void {
  const el = queryPart(part)
  if (!el) return
  el.style.opacity = opacity
  if (transform !== undefined) el.style.transform = transform
}

function trackAnim(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): Animation | null {
  if (!el) return null
  const instance = el.animate(keyframes, { fill: 'forwards', ...options })
  activeAnimations.push(instance)
  return instance
}

function buildHost(): ImportUnboxPlayHost {
  return {
    queryPart,
    setPartStyle,
    cubbiesLayer: cubbiesLayerRef.value,
    flyingLayer: flyingLayerRef.value,
    trackAnim,
    scheduleTimeout
  }
}

function syncChrome(): void {
  const shelf = shelfCounterRef.value
  const shelfN =
    isUndone.value || isUndoing.value
      ? 0
      : isPreview.value
        ? props.existingCount
        : props.importedCount
  if (shelf) {
    shelf.textContent = props.labels.shelfCount(String(shelfN))
  }
  const failLabel = failedLabelRef.value
  if (failLabel) {
    failLabel.textContent = props.labels.failedCount(String(previewFailCount.value))
  }
  const zone = failedZoneRef.value
  if (zone) {
    zone.style.display = previewFailCount.value > 0 ? '' : 'none'
  }
  if (!hasFailures.value) {
    failDrawerOpen.value = false
  }
}

function ensureCubbies(): void {
  const layer = cubbiesLayerRef.value
  if (!layer || cubbiesReady.value) return
  buildImportUnboxBookshelfCubbies(layer)
  cubbiesReady.value = true
}

function applySettled(): void {
  visualState.value = 'settled'
  applyImportUnboxSettledVisual(buildHost(), sampling.value, props.failedCount)
  syncChrome()
}

function applyPreviewStage(): void {
  visualState.value = 'idle'
  applyImportUnboxPreviewSealed(
    buildHost(),
    props.existingCount,
    props.unrecognizedCount,
    props.newCount
  )
  syncChrome()
}

function startPlay(): void {
  clearRuntime()
  runToken += 1
  const tok = runToken
  ensureCubbies()
  syncChrome()

  if (isPreview.value) {
    applyPreviewStage()
    return
  }

  if (props.undone) {
    visualState.value = 'undone'
    applyImportUnboxUndoneBox(buildHost())
    setImportUnboxShelfCards(cubbiesLayerRef.value, false, 0, 0)
    setImportUnboxFailedStack(buildHost(), false, props.failedCount)
    syncChrome()
    return
  }

  if (prefersReducedMotion()) {
    applySettled()
    return
  }

  visualState.value = 'animating'
  syncChrome()
  playImportUnboxSequence(buildHost(), sampling.value, props.failedCount, () => {
    if (tok !== runToken) return
    clearRuntime()
    applySettled()
  })
}

function applyUndoneSealed(): void {
  visualState.value = 'undone'
  applyImportUnboxUndoneBox(buildHost())
  failDrawerOpen.value = false
  syncChrome()
}

function handleSkip(): void {
  if (visualState.value === 'animating') {
    clearRuntime()
    runToken += 1
    applySettled()
    return
  }
  if (visualState.value === 'undoing') {
    clearRuntime()
    runToken += 1
    applyUndoneSealed()
  }
}

function onStageClick(event: MouseEvent): void {
  if (!showSkip.value) return
  const target = event.target as HTMLElement | null
  if (target?.closest?.('button, a, [role="button"]')) return
  handleSkip()
}

function toggleFailDrawer(): void {
  if (!canOpenFailDrawer.value) return
  failDrawerOpen.value = !failDrawerOpen.value
  emit('toggleFailures', failDrawerOpen.value)
}

function onFailTagKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    toggleFailDrawer()
  }
}

function handleUndoClick(): void {
  if (visualState.value === 'undone' || visualState.value === 'undoing') return
  // 倒放与落库并行：点即开倒放，不等宿主 await
  startUndoPlay()
  emit('undo')
}

function startUndoPlay(): void {
  clearRuntime()
  runToken += 1
  const tok = runToken
  failDrawerOpen.value = false

  if (prefersReducedMotion()) {
    applyUndoneSealed()
    return
  }

  visualState.value = 'undoing'
  syncChrome()
  const undoSampling = resolveImportUnboxSampling(props.importedCount)
  playImportUnboxUndoRetract(buildHost(), undoSampling, props.failedCount, () => {
    if (tok !== runToken) return
    clearRuntime()
    applyUndoneSealed()
  })
}

/** 撤销落库失败：停半途回完成态货架，不假装封箱退回 */
function abortUndoOnFailure(): void {
  if (visualState.value !== 'undoing' && visualState.value !== 'undone') return
  clearRuntime()
  runToken += 1
  failDrawerOpen.value = false
  applySettled()
}

watch(
  () => props.undone,
  undone => {
    if (!undone) return
    // 已在倒放 / 已封箱：不重开；宿主成功仅确认态
    if (visualState.value === 'undoing' || visualState.value === 'undone') return
    startUndoPlay()
  }
)

watch(
  () => props.undoFailed,
  failed => {
    if (failed) {
      abortUndoOnFailure()
    }
  }
)

watch(
  () =>
    [
      props.act,
      props.importedCount,
      props.failedCount,
      props.failures,
      props.newCount,
      props.existingCount,
      props.unrecognizedCount
    ] as const,
  async () => {
    if (props.undone || visualState.value === 'undone' || visualState.value === 'undoing') {
      return
    }
    await nextTick()
    startPlay()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearRuntime()
  runToken += 1
})
</script>

<template>
  <aside
    class="import-unbox-ritual"
    :class="{ 'import-unbox-ritual--animating': showSkip }"
    role="region"
    :aria-label="labels.regionAria"
    data-testid="import-unbox-ritual"
  >
    <header class="import-unbox-ritual__header">
      <span class="import-unbox-ritual__title-group">
        <span
          class="import-unbox-ritual__dot"
          :class="{
            'import-unbox-ritual__dot--done': visualState === 'settled',
            'import-unbox-ritual__dot--undone': isUndone || isUndoing
          }"
          aria-hidden="true"
        />
        <span class="import-unbox-ritual__title">{{ activeTitle }}</span>
      </span>
      <span class="import-unbox-ritual__header-right">
        <button
          v-if="showSkip"
          type="button"
          class="import-unbox-ritual__skip"
          data-testid="import-unbox-ritual-skip"
          @click="handleSkip"
        >
          {{ labels.skip }}
        </button>
        <span
          v-else-if="isUndone"
          class="import-unbox-ritual__status-pill import-unbox-ritual__status-pill--muted"
        >
          {{ labels.statusUndone }}
        </span>
      </span>
    </header>

    <div
      class="import-unbox-ritual__stage"
      data-testid="import-unbox-ritual-stage"
      @click="onStageClick"
    >
      <svg
        ref="svgRef"
        class="import-unbox-ritual__svg"
        viewBox="0 0 480 256"
        width="480"
        height="256"
        role="img"
        :aria-label="labels.stageAria"
      >
        <defs>
          <!-- 仅遮住纸箱前侧箱壁，箱口以上与右侧书架/桌面全放行 -->
          <clipPath id="iur-emerge-clip">
            <path
              d="M 0 0 L 480 0 L 480 256 L 185.2 256 L 185.2 106.4 L 126 136 L 66.8 106.4 L 0 106.4 Z"
            />
          </clipPath>

          <!-- 牛皮纸纤维噪点（与导出仪式同源） -->
          <filter id="iur-kraft-noise" x="0%" y="0%" width="100%" height="100%">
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

          <pattern id="iur-kraft-flute" width="14" height="14" patternUnits="userSpaceOnUse">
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

          <!-- 箱体与箱盖渐变 -->
          <linearGradient id="iur-grad-left" x1="0" y1="0" x2="0.85" y2="1">
            <stop offset="0%" stop-color="var(--epr-kraft-left-hi)" />
            <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
          </linearGradient>
          <linearGradient id="iur-grad-right" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="var(--epr-kraft-right-hi)" />
            <stop offset="100%" stop-color="var(--epr-kraft-right-lo)" />
          </linearGradient>
          <linearGradient id="iur-grad-top" x1="0" y1="0" x2="1" y2="0.9">
            <stop offset="0%" stop-color="var(--epr-kraft-top-hi)" />
            <stop offset="100%" stop-color="var(--epr-kraft-top-lo)" />
          </linearGradient>
          <linearGradient id="iur-grad-top-shade" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="var(--epr-kraft-top-lo)" />
            <stop offset="100%" stop-color="var(--epr-kraft-left-lo)" />
          </linearGradient>
          <linearGradient id="iur-grad-cavity" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--epr-cavity-top)" />
            <stop offset="100%" stop-color="var(--epr-cavity-deep)" />
          </linearGradient>

          <!-- 胶带半透明反光 -->
          <linearGradient id="iur-tape-sheen" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
            <stop offset="34%" stop-color="var(--epr-tape-glint)" stop-opacity="0.34" />
            <stop offset="46%" stop-color="var(--epr-tape-glint)" stop-opacity="0.06" />
            <stop offset="72%" stop-color="var(--epr-tape-glint)" stop-opacity="0.22" />
            <stop offset="100%" stop-color="var(--epr-tape-glint)" stop-opacity="0" />
          </linearGradient>

          <!-- 书架纸木渐变 -->
          <linearGradient id="iur-shelf-grad" x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0%" stop-color="var(--epr-shelf-frame-hi)" />
            <stop offset="100%" stop-color="var(--epr-shelf-frame-lo)" />
          </linearGradient>

          <radialGradient id="iur-ground-grad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--epr-shadow-core)" stop-opacity="0.92" />
            <stop offset="68%" stop-color="var(--epr-shadow-soft)" stop-opacity="0.45" />
            <stop offset="100%" stop-color="var(--epr-shadow-soft)" stop-opacity="0" />
          </radialGradient>
        </defs>

        <!-- ═══════ 右侧：「重点本」书架 ═══════ -->
        <g data-part="bookshelf" class="iur-anim iur-shelf-settle">
          <!-- 书架落地投影 -->
          <ellipse cx="382" cy="197" rx="78" ry="6.5" fill="url(#iur-ground-grad)" opacity="0.82" />

          <!-- 书架主柜体 -->
          <rect
            x="306"
            y="24"
            width="152"
            height="172"
            rx="6"
            fill="url(#iur-shelf-grad)"
            stroke="var(--epr-shelf-stroke)"
            stroke-width="1.15"
          />
          <rect
            x="306"
            y="24"
            width="152"
            height="172"
            rx="6"
            fill="var(--epr-kraft-speck)"
            filter="url(#iur-kraft-noise)"
            opacity="0.28"
          />

          <!-- 顶部「重点本」名牌栏 -->
          <path
            d="M 307 30 Q 307 25 312 25 L 452 25 Q 457 25 457 30 L 457 47 L 307 47 Z"
            fill="var(--epr-shelf-header-bg)"
          />
          <line
            x1="306.5"
            y1="47.5"
            x2="457.5"
            y2="47.5"
            stroke="var(--epr-shelf-stroke)"
            stroke-width="0.9"
            opacity="0.75"
          />

          <!-- 货架顶：Yiveno logo 图 + 字标完整可辨；导出包裹箱面品牌不变 -->
          <g data-testid="import-unbox-shelf-brand" class="iur-shelf-brand-mark">
            <foreignObject x="311" y="27" width="18" height="18" class="iur-shelf-brand-fo">
              <span xmlns="http://www.w3.org/1999/xhtml" class="iur-shelf-brand" aria-hidden="true">
                <img
                  class="iur-shelf-brand__img iur-shelf-brand__img--light"
                  :src="brandLogoLightUrl"
                  alt=""
                  width="18"
                  height="18"
                  decoding="async"
                />
                <img
                  class="iur-shelf-brand__img iur-shelf-brand__img--dark"
                  :src="brandLogoDarkUrl"
                  alt=""
                  width="18"
                  height="18"
                  decoding="async"
                />
              </span>
            </foreignObject>
            <text x="332" y="40.5" class="iur-shelf-brand-wordmark">Yiveno</text>
          </g>
          <text x="382" y="40" class="iur-shelf-title">{{ labels.shelfTitle }}</text>
          <text ref="shelfCounterRef" x="449" y="39.5" text-anchor="end" class="iur-shelf-meta">
            128 条
          </text>

          <!-- 3 层 × 4 格书架格口（由脚本注入 12 个格位与卡脊层） -->
          <g id="shelf-cubbies-layer" ref="cubbiesLayerRef"></g>

          <!-- 水平层板与底部踢脚 -->
          <rect
            x="311"
            y="92"
            width="142"
            height="4.5"
            rx="1"
            fill="var(--epr-shelf-plank)"
            stroke="var(--epr-shelf-stroke)"
            stroke-width="0.65"
          />
          <line
            x1="312"
            y1="92.8"
            x2="452"
            y2="92.8"
            stroke="var(--epr-shelf-plank-top)"
            stroke-width="0.9"
            opacity="0.8"
          />

          <rect
            x="311"
            y="138"
            width="142"
            height="4.5"
            rx="1"
            fill="var(--epr-shelf-plank)"
            stroke="var(--epr-shelf-stroke)"
            stroke-width="0.65"
          />
          <line
            x1="312"
            y1="138.8"
            x2="452"
            y2="138.8"
            stroke="var(--epr-shelf-plank-top)"
            stroke-width="0.9"
            opacity="0.8"
          />

          <rect
            x="311"
            y="184"
            width="142"
            height="7"
            rx="1.5"
            fill="var(--epr-shelf-plank)"
            stroke="var(--epr-shelf-stroke)"
            stroke-width="0.65"
          />
          <line
            x1="312"
            y1="184.8"
            x2="452"
            y2="184.8"
            stroke="var(--epr-shelf-plank-top)"
            stroke-width="0.9"
            opacity="0.8"
          />

          <!-- 上架完成轻柔光泽提示层（只动 opacity） -->
          <rect
            data-part="shelf-settled-glow"
            class="iur-anim"
            x="307"
            y="25"
            width="150"
            height="170"
            rx="5.5"
            fill="none"
            stroke="var(--epr-accent)"
            stroke-width="1.6"
            opacity="0"
          />
        </g>

        <!-- ═══════ 左侧中央：搬家牛皮纸箱（与导出包裹同构等距投影） ═══════ -->
        <!-- 纸箱地面阴影 -->
        <g data-part="ground-shadow" class="iur-anim iur-shadow">
          <ellipse cx="126" cy="191" rx="68" ry="15" fill="url(#iur-ground-grad)" />
          <path
            d="M 126 174 L 185 172 L 126 202 L 67 172 Z"
            fill="var(--epr-shadow-core)"
            opacity="0.46"
          />
        </g>

        <!-- 纸箱整体：从原始 154,123 坐标系等比缩放 0.80 落位至 (126, 136) -->
        <g data-part="parcel-assembly" class="iur-anim iur-box-root">
          <g transform="translate(126, 136) scale(0.8) translate(-154, -123)">
            <!-- 后两片翻开内面 -->
            <g transform="translate(154, 49)">
              <g data-part="flap-bl-in" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
                  fill="var(--epr-kraft-inner-shade)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path
                  d="M 0 0 L -74 37 L -86.21 6.17 L -12.21 -30.83 Z"
                  fill="url(#iur-kraft-flute)"
                />
              </g>
              <g data-part="flap-br-in" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
                  fill="var(--epr-kraft-inner)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path
                  d="M 0 0 L 74 37 L 93.61 -6.73 L 19.61 -43.73 Z"
                  fill="url(#iur-kraft-flute)"
                />
              </g>
            </g>

            <!-- 箱内腔与待飞出的余纸叠层 -->
            <g data-part="cavity" class="iur-anim">
              <path d="M 154 49 L 80 86 L 154 123 L 228 86 Z" fill="url(#iur-grad-cavity)" />
              <path d="M 154 49 L 80 86 L 80 100 L 154 81 Z" fill="var(--epr-cavity-left)" />
              <path d="M 154 49 L 228 86 L 228 100 L 154 81 Z" fill="var(--epr-cavity-right)" />
              <path
                d="M 154 49 L 154 81"
                fill="none"
                stroke="var(--epr-kraft-stroke)"
                stroke-width="1"
                opacity="0.55"
              />

              <!-- 拆箱初始可见的箱内纸叠，随卡片飞出逐步降低并淡出 -->
              <g data-part="inner-stack" class="iur-anim">
                <path
                  d="M 154 64 L 104 89 L 154 114 L 204 89 Z"
                  fill="var(--epr-slip-bg-back)"
                  stroke="var(--epr-slip-stroke)"
                  stroke-width="0.9"
                />
                <path
                  d="M 154 58 L 106 82 L 154 106 L 202 82 Z"
                  fill="var(--epr-slip-bg)"
                  stroke="var(--epr-slip-stroke)"
                  stroke-width="0.9"
                />
                <path
                  d="M 122 80 L 146 68 M 132 86 L 166 69 M 142 91 L 174 75"
                  stroke="var(--epr-accent)"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  opacity="0.62"
                />
              </g>
            </g>

            <!-- 箱体前两面 -->
            <g class="iur-body">
              <path
                d="M 80 86 L 154 123 L 154 197 L 80 160 Z"
                fill="url(#iur-grad-left)"
                stroke="var(--epr-kraft-stroke)"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
              <path d="M 80 86 L 154 123 L 154 197 L 80 160 Z" fill="url(#iur-kraft-flute)" />
              <path
                d="M 154 123 L 228 86 L 228 160 L 154 197 Z"
                fill="url(#iur-grad-right)"
                stroke="var(--epr-kraft-stroke)"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
              <path d="M 154 123 L 228 86 L 228 160 L 154 197 Z" fill="url(#iur-kraft-flute)" />
              <path
                d="M 80 86 L 154 123 L 228 86 L 228 160 L 154 197 L 80 160 Z"
                fill="var(--epr-kraft-speck)"
                filter="url(#iur-kraft-noise)"
                opacity="0.55"
              />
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
              <path
                d="M 81 88.5 L 154 125 L 227 88.5"
                fill="none"
                stroke="var(--epr-kraft-edge-shadow)"
                stroke-width="0.9"
                opacity="0.28"
              />

              <!-- 左侧箱面：头像/首字 + 用户名完整可见（状态标签已落箱下，不遮挡） -->
              <g
                transform="matrix(0.8944, 0.4472, 0, 1, 80, 86)"
                class="iur-box-print"
                data-testid="import-unbox-owner-mark"
              >
                <foreignObject x="18" y="10" width="36" height="36" class="iur-box-owner-fo">
                  <span
                    xmlns="http://www.w3.org/1999/xhtml"
                    class="iur-box-owner"
                    aria-hidden="true"
                  >
                    <img
                      v-if="showOwnerAvatar"
                      class="iur-box-owner__avatar"
                      :src="ownerAvatarUrl"
                      alt=""
                      width="36"
                      height="36"
                      decoding="async"
                      @error="onOwnerAvatarError"
                    />
                    <span v-else class="iur-box-owner__initial">{{ ownerInitial }}</span>
                  </span>
                </foreignObject>
                <text
                  x="36"
                  y="58"
                  text-anchor="middle"
                  class="iur-print-owner-name"
                  :aria-label="ownerLabel"
                >
                  {{ ownerPrintLabel }}
                </text>
              </g>

              <!-- 右侧箱面印刷：向上标志 + 搬家入库批号 -->
              <g transform="matrix(0.8944, -0.4472, 0, 1, 154, 123)">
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
                  <rect x="49" y="28" width="11" height="14" rx="1.4" />
                  <path d="M 52 32.5 H 57 M 52 36 H 56" />
                </g>
                <rect
                  x="24"
                  y="52"
                  width="38"
                  height="9.5"
                  fill="none"
                  stroke="var(--epr-ink-print)"
                  stroke-width="0.8"
                  stroke-dasharray="11 1 16 0.8"
                  opacity="0.36"
                />
                <text x="27.5" y="58.8" class="iur-print-code">INBOUND</text>
              </g>
            </g>

            <!-- 内侧防尘折翼（bl-out / fr-out） -->
            <g transform="translate(154, 49)">
              <g data-part="flap-bl-out" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L -74 37 L -48 50 L 26 13 Z"
                  fill="var(--epr-kraft-dust)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 0 0 L -74 37 L -48 50 L 26 13 Z" fill="url(#iur-kraft-flute)" />
              </g>
            </g>
            <g transform="translate(228, 86)">
              <g data-part="flap-fr-out" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L -74 37 L -100 24 L -26 -13 Z"
                  fill="var(--epr-kraft-dust)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 0 0 L -74 37 L -100 24 L -26 -13 Z" fill="url(#iur-kraft-flute)" />
              </g>
            </g>

            <!-- 外侧大箱盖（br-out / fl-out） -->
            <g transform="translate(154, 49)">
              <g data-part="flap-br-out" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z"
                  fill="url(#iur-grad-top)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 0 0 L 74 37 L 37 55.5 L -37 18.5 Z" fill="url(#iur-kraft-flute)" />
                <path
                  d="M 2 2.4 L 71 36.9"
                  stroke="var(--epr-kraft-highlight)"
                  stroke-width="0.9"
                  opacity="0.5"
                />
              </g>
            </g>
            <g transform="translate(80, 86)">
              <g data-part="flap-fl-out" class="iur-anim iur-hinge">
                <path
                  d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z"
                  fill="url(#iur-grad-top-shade)"
                  stroke="var(--epr-kraft-stroke)"
                  stroke-width="1.2"
                  stroke-linejoin="round"
                />
                <path d="M 0 0 L 74 37 L 111 18.5 L 37 -18.5 Z" fill="url(#iur-kraft-flute)" />
                <path
                  d="M 2.5 2.4 L 72 37.2"
                  stroke="var(--epr-kraft-edge-shadow)"
                  stroke-width="0.9"
                  opacity="0.3"
                />
              </g>
            </g>

            <!-- 中缝折痕 -->
            <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
              <g data-part="seam-crease" class="iur-anim iur-hinge">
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

            <!-- 鼠尾草绿印刷封箱胶带（拆箱时先扯起舌头，再沿中缝撕卷剥离） -->
            <g transform="matrix(0.8944, 0.4472, -0.8944, 0.4472, 117, 67.5)">
              <g data-part="tape-top" class="iur-anim iur-hinge">
                <path
                  d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
                  fill="var(--epr-tape)"
                  fill-opacity="0.78"
                  stroke="var(--epr-tape-border)"
                  stroke-width="0.6"
                />
                <path
                  d="M 1.4 -7.6 L 0 -5.2 L 1.6 -2.8 L 0.2 -0.3 L 1.7 2.2 L 0.1 4.8 L 1.5 7.6 L 82.73 7.6 L 82.73 -7.6 Z"
                  fill="url(#iur-tape-sheen)"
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
                <text x="42" y="1.9" text-anchor="middle" class="iur-tape-print">
                  YIVENO · YIVENO · YIVENO
                </text>
              </g>
            </g>
            <g transform="matrix(0.8944, -0.4472, 0, 1, 191, 104.5)">
              <g data-part="tape-tongue" class="iur-anim iur-hinge">
                <path
                  d="M -7.6 0 L 7.6 0 L 7.6 15.6 L 5.1 17.4 L 2.7 15.5 L 0.3 17.2 L -2.1 15.7 L -4.7 17.5 L -7.6 15.8 Z"
                  fill="var(--epr-tape-dark)"
                  fill-opacity="0.82"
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
                <text x="0" y="10.2" text-anchor="middle" class="iur-tape-print-sm">YIVENO</text>
              </g>
            </g>

            <!-- 撕起卷曲的胶带飘条（只在撕胶带瞬间掠过并淡出） -->
            <g transform="translate(191, 104.5)">
              <g data-part="tape-curl" class="iur-anim iur-hinge">
                <path
                  d="M -6 -5 C -2 -18, 12 -24, 24 -18 L 28 -10 C 15 -14, 4 -9, 1 3 Z"
                  fill="var(--epr-tape)"
                  fill-opacity="0.84"
                  stroke="var(--epr-tape-border)"
                  stroke-width="0.65"
                />
                <path
                  d="M -4 -6 C 1 -15, 11 -19, 22 -15"
                  fill="none"
                  stroke="var(--epr-tape-glint)"
                  stroke-width="1.1"
                  opacity="0.5"
                />
              </g>
            </g>
          </g>
        </g>

        <!-- ═══════ 诚实失败件小摞（独立置于箱与书架之间桌面，不藏不美化） ═══════ -->
        <g id="failed-zone" ref="failedZoneRef" data-part="failed-zone">
          <!-- 小摞投影 -->
          <ellipse
            data-part="failed-shadow"
            class="iur-anim iur-fail-shadow"
            cx="244"
            cy="197"
            rx="30"
            ry="6"
            fill="url(#iur-ground-grad)"
            opacity="0"
          />

          <!-- 单独落成的一小摞（3 张错落叠放的纸条，外层定位置，内层仅动 transform/opacity） -->
          <g id="failed-stack-layer">
            <!-- 第 1 张（底） -->
            <g transform="translate(221, 180) rotate(-3)">
              <g data-part="fail-stack-0" class="iur-anim iur-fail-card">
                <rect
                  x="0"
                  y="0"
                  width="44"
                  height="16"
                  rx="2"
                  fill="var(--epr-slip-bg-back)"
                  stroke="var(--epr-danger-border)"
                  stroke-width="1"
                />
                <rect x="3" y="3" width="2.8" height="10" rx="1.2" fill="var(--epr-danger)" />
                <rect
                  x="8.5"
                  y="5"
                  width="21"
                  height="2"
                  rx="1"
                  fill="var(--epr-slip-line-strong)"
                  opacity="0.7"
                />
                <rect
                  x="8.5"
                  y="9.5"
                  width="14"
                  height="1.8"
                  rx="0.9"
                  fill="var(--epr-slip-line)"
                  opacity="0.7"
                />
                <path
                  d="M 36.5 5.2 L 40.3 9 M 40.3 5.2 L 36.5 9"
                  stroke="var(--epr-danger)"
                  stroke-width="1.1"
                  stroke-linecap="round"
                />
              </g>
            </g>
            <!-- 第 2 张（中） -->
            <g transform="translate(224, 173.5) rotate(2.4)">
              <g data-part="fail-stack-1" class="iur-anim iur-fail-card">
                <rect
                  x="0"
                  y="0"
                  width="44"
                  height="16"
                  rx="2"
                  fill="var(--epr-slip-bg)"
                  stroke="var(--epr-danger-border)"
                  stroke-width="1"
                />
                <rect x="3" y="3" width="2.8" height="10" rx="1.2" fill="var(--epr-danger)" />
                <rect
                  x="8.5"
                  y="5"
                  width="23"
                  height="2"
                  rx="1"
                  fill="var(--epr-slip-line-strong)"
                  opacity="0.75"
                />
                <rect
                  x="8.5"
                  y="9.5"
                  width="16"
                  height="1.8"
                  rx="0.9"
                  fill="var(--epr-slip-line)"
                  opacity="0.7"
                />
                <path
                  d="M 36.5 5.2 L 40.3 9 M 40.3 5.2 L 36.5 9"
                  stroke="var(--epr-danger)"
                  stroke-width="1.1"
                  stroke-linecap="round"
                />
              </g>
            </g>
            <!-- 第 3 张（顶） -->
            <g transform="translate(222, 166.5) rotate(-1.6)">
              <g data-part="fail-stack-2" class="iur-anim iur-fail-card">
                <rect
                  x="0"
                  y="0"
                  width="44"
                  height="16"
                  rx="2"
                  fill="var(--epr-slip-bg)"
                  stroke="var(--epr-danger)"
                  stroke-width="1"
                />
                <rect x="3" y="3" width="2.8" height="10" rx="1.2" fill="var(--epr-danger)" />
                <rect
                  x="8.5"
                  y="5"
                  width="19"
                  height="2"
                  rx="1"
                  fill="var(--epr-slip-line-strong)"
                />
                <rect
                  x="8.5"
                  y="9.5"
                  width="13"
                  height="1.8"
                  rx="0.9"
                  fill="var(--epr-slip-line)"
                />
                <path
                  d="M 36.5 5.2 L 40.3 9 M 40.3 5.2 L 36.5 9"
                  stroke="var(--epr-danger)"
                  stroke-width="1.15"
                  stroke-linecap="round"
                />
              </g>
            </g>
          </g>

          <!-- 诚实纸签标签：3 条没能导入 -->
          <g
            data-part="failed-tag"
            class="iur-anim iur-fail-tag"
            role="button"
            tabindex="0"
            :aria-label="labels.failTagAria"
            @click.stop="toggleFailDrawer"
            @keydown="onFailTagKeydown"
          >
            <line
              x1="244"
              y1="201"
              x2="244"
              y2="210"
              stroke="var(--epr-danger-border)"
              stroke-width="1"
            />
            <rect
              x="197"
              y="210"
              width="94"
              height="23"
              rx="6"
              fill="var(--epr-danger-bg)"
              stroke="var(--epr-danger-border)"
              stroke-width="1"
            />
            <circle cx="209.5" cy="221.5" r="2.6" fill="var(--epr-danger)" />
            <text ref="failedLabelRef" x="217" y="224.8" class="iur-fail-tag-text"></text>
          </g>
        </g>

        <!-- ═══════ 成批飞出的划重点卡片层（由箱口裁切平滑涌出） ═══════ -->
        <g id="flying-slips-layer" ref="flyingLayerRef" clip-path="url(#iur-emerge-clip)"></g>

        <!-- 预览状态标签：落在箱子下方，不遮挡箱体（新增 / 重复 / 无法识别；0 不渲染） -->
        <g
          v-if="isPreview && waybillLines.length > 0"
          data-part="waybill"
          class="iur-waybill"
          data-testid="import-unbox-waybill"
        >
          <rect
            x="72"
            y="204"
            width="108"
            :height="14 + waybillLines.length * 12"
            rx="4"
            fill="var(--epr-slip-bg)"
            stroke="var(--epr-slip-stroke)"
            stroke-width="1"
          />
          <text
            v-for="(line, index) in waybillLines"
            :key="line.key"
            x="80"
            :y="218 + index * 12"
            class="iur-waybill-line"
            :class="{
              'iur-waybill-line--muted': line.tone === 'existing',
              'iur-waybill-line--danger': line.tone === 'fail'
            }"
          >
            {{ line.text }}
          </text>
        </g>
      </svg>
    </div>

    <footer class="import-unbox-ritual__footer">
      <div class="import-unbox-ritual__counts">
        <button
          v-if="!isPreview"
          type="button"
          class="import-unbox-ritual__count-btn"
          :class="{ 'import-unbox-ritual__count-btn--undone': isUndone || isUndoing }"
          data-testid="import-unbox-ritual-count"
        >
          <svg
            class="import-unbox-ritual__count-icon"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3.2 8.4L6.4 11.5L12.8 4.8"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{{ countLabel }}</span>
        </button>

        <span
          v-if="showSealedBlockedHint"
          class="import-unbox-ritual__confirm-hint"
          data-testid="import-unbox-confirm-disabled-reason"
        >
          {{ labels.confirmDisabledReason }}
        </span>

        <button
          v-if="showNotesCount && !isPreview"
          type="button"
          class="import-unbox-ritual__notes-btn"
          data-testid="import-unbox-ritual-notes"
        >
          <span>{{ notesBtnLabel }}</span>
        </button>

        <button
          v-if="hasFailures"
          type="button"
          class="import-unbox-ritual__fail-btn"
          data-testid="import-unbox-ritual-fail"
          :aria-expanded="failDrawerOpen"
          aria-controls="import-unbox-fail-drawer"
          @click="toggleFailDrawer"
        >
          <span>{{ failBtnLabel }}</span>
        </button>
      </div>

      <div class="import-unbox-ritual__actions">
        <button
          v-if="showUndo && !isPreview && !isUndone && !isUndoing"
          type="button"
          class="import-unbox-ritual__undo-btn"
          data-testid="import-unbox-ritual-undo"
          @click="handleUndoClick"
        >
          {{ labels.undo }}
        </button>
      </div>
    </footer>

    <div
      v-if="canOpenFailDrawer && failDrawerOpen"
      id="import-unbox-fail-drawer"
      class="import-unbox-ritual__fail-drawer"
      data-testid="import-unbox-ritual-fail-drawer"
    >
      <div class="import-unbox-ritual__fail-drawer-head">
        <span>{{ labels.failDrawerTitle }}</span>
        <button type="button" class="import-unbox-ritual__skip" @click="toggleFailDrawer">
          {{ labels.failDrawerClose }}
        </button>
      </div>
      <ul class="import-unbox-ritual__fail-list">
        <li v-for="(item, index) in failureItems" :key="index">
          <span class="import-unbox-ritual__fail-row-num">{{ item.line }}</span>
          <span>{{ item.reason }}</span>
        </li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
.import-unbox-ritual {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--epr-border);
  border-radius: var(--radius-lg);
  background: var(--epr-bg);
  color: var(--epr-fg);
  box-shadow: none;
  user-select: none;
}

.import-unbox-ritual__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  min-height: 2.375rem;
  padding: var(--space-xs) var(--space-sm);
  border-bottom: 1px solid color-mix(in srgb, var(--epr-border) 68%, transparent);
}

.import-unbox-ritual__title-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  min-width: 0;
}

.import-unbox-ritual__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: var(--radius-full);
  background: var(--epr-muted);
  opacity: 0.72;
  transition:
    opacity var(--motion-duration-short) var(--motion-easing-standard),
    background-color var(--motion-duration-short) var(--motion-easing-standard);
}

.import-unbox-ritual__dot--done {
  background: var(--epr-accent);
  opacity: 1;
}

.import-unbox-ritual__dot--undone {
  background: var(--epr-muted);
  opacity: 0.55;
}

.import-unbox-ritual__title {
  font-size: var(--text-body);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.import-unbox-ritual__header-right {
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  flex: none;
}

.import-unbox-ritual__skip {
  padding: var(--space-3xs) var(--space-xs);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--epr-muted);
  font: 500 var(--text-caption)/1.3 var(--font-sans);
  cursor: pointer;
  transition:
    color var(--motion-duration-fast) var(--motion-easing-standard),
    background-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.import-unbox-ritual__skip:hover {
  color: var(--epr-fg);
  background: color-mix(in srgb, var(--epr-accent) 13%, transparent);
}

.import-unbox-ritual__status-pill {
  padding: var(--space-3xs) var(--space-parcel-gap);
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--epr-accent) 13%, transparent);
  color: var(--epr-accent);
  font-size: var(--text-parcel-meta);
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.02em;
}

.import-unbox-ritual__status-pill--muted {
  background: color-mix(in srgb, var(--epr-muted) 14%, transparent);
  color: var(--epr-muted);
}

/* 舞台区域：暖纸底面 + 细微点阵质感 */
.import-unbox-ritual__stage {
  position: relative;
  width: 100%;
  aspect-ratio: 480 / 256;
  background:
    radial-gradient(
      circle at 28% 82%,
      color-mix(in srgb, var(--epr-kraft-top-lo) 18%, transparent),
      transparent 56%
    ),
    radial-gradient(
      circle at 78% 54%,
      color-mix(in srgb, var(--epr-accent) 7%, transparent),
      transparent 52%
    ),
    var(--epr-stage-bg);
  overflow: hidden;
}

.import-unbox-ritual__svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

/* SVG 合成层提示：所有动画严格只改 transform / opacity */
.iur-anim {
  will-change: transform, opacity;
}

.iur-box-root {
  transform-box: view-box;
  transform-origin: 126px 186px;
}

.iur-shadow {
  transform-box: view-box;
  transform-origin: 126px 190px;
}

.iur-hinge {
  transform-origin: 0 0;
}

.iur-slip-fly {
  transform-box: view-box;
  transform-origin: 0 0;
}

.iur-shelved-card {
  transform-box: fill-box;
  transform-origin: center bottom;
}

.iur-fail-card {
  transform-box: fill-box;
  transform-origin: center bottom;
}

.iur-fail-shadow {
  transform-box: view-box;
  transform-origin: 244px 197px;
}

.iur-fail-tag {
  transform-box: view-box;
  transform-origin: 244px 220px;
  cursor: pointer;
}

.iur-shelf-settle {
  transform-box: view-box;
  transform-origin: 382px 196px;
}

/* SVG 内印刷文字样式 */
.iur-print-owner-name {
  fill: var(--epr-ink-print);
  opacity: 0.88;
  font-size: var(--text-parcel-wb-party);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.iur-print-code {
  fill: var(--epr-ink-print);
  opacity: 0.42;
  font-family: var(--font-mono);
  font-size: var(--text-parcel-print-sm);
  letter-spacing: 0.06em;
}

.iur-tape-print {
  fill: var(--epr-tape-ink);
  opacity: 0.56;
  font-size: var(--text-parcel-tape);
  font-weight: 700;
  letter-spacing: 0.14em;
}

.iur-tape-print-sm {
  fill: var(--epr-tape-ink);
  opacity: 0.48;
  font-size: var(--text-parcel-tape-sm);
  font-weight: 700;
  letter-spacing: 0.06em;
}

.iur-shelf-brand-wordmark {
  fill: var(--epr-fg);
  font-size: var(--text-parcel-wb-val-strong);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.iur-shelf-title {
  fill: var(--epr-muted);
  font-size: var(--text-parcel-wb-mono-strong);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.iur-shelf-meta {
  fill: var(--epr-muted);
  font-family: var(--font-mono);
  font-size: var(--text-parcel-wb-mono-strong);
  font-variant-numeric: tabular-nums;
}

.iur-fail-tag-text {
  fill: var(--epr-danger);
  font-size: var(--text-caption);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* 结果先行底栏：t = 0ms 即清晰呈现并可点击，绝不阻塞 */
.import-unbox-ritual__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs) var(--space-sm);
  padding: var(--space-sm);
  border-top: 1px solid var(--epr-border);
  background: var(--epr-bg);
}

.import-unbox-ritual__counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-parcel-gap);
  min-width: 0;
}

.import-unbox-ritual__count-btn {
  position: relative;
  height: 1.875rem;
  padding: 0 var(--space-sm);
  border: 1px solid color-mix(in srgb, var(--epr-accent) 34%, var(--epr-border));
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--epr-accent) 13%, transparent);
  color: var(--epr-fg);
  font: 600 var(--text-body)/1 var(--font-sans);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    opacity var(--motion-duration-fast) var(--motion-easing-standard);
}

.import-unbox-ritual__count-btn:hover {
  background: color-mix(in srgb, var(--epr-accent) 20%, transparent);
  border-color: var(--epr-accent);
}

.import-unbox-ritual__count-btn--undone {
  border-color: var(--epr-border);
  background: var(--epr-bg);
  color: var(--epr-muted);
}

.import-unbox-ritual__confirm-hint {
  font-size: var(--text-caption);
  color: var(--epr-muted);
  line-height: 1.3;
}

.import-unbox-ritual__notes-btn {
  height: 1.875rem;
  padding: 0 var(--space-parcel-gap);
  border: 1px solid var(--epr-border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--epr-fg);
  font: 600 var(--text-caption)/1 var(--font-sans);
  font-variant-numeric: tabular-nums;
}

.iur-waybill-line {
  fill: var(--epr-fg);
  font-size: var(--text-parcel-meta);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.iur-waybill-line--muted {
  fill: var(--epr-muted);
  font-weight: 500;
}

.iur-waybill-line--danger {
  fill: var(--epr-danger);
}

.import-unbox-ritual__count-icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--epr-accent);
}

.import-unbox-ritual__count-btn--undone .import-unbox-ritual__count-icon {
  color: var(--epr-muted);
}

.import-unbox-ritual__fail-btn {
  height: 1.875rem;
  padding: 0 var(--space-parcel-gap);
  border: 1px solid var(--epr-danger-border);
  border-radius: var(--radius-sm);
  background: var(--epr-danger-bg);
  color: var(--epr-danger);
  font: 600 var(--text-caption)/1 var(--font-sans);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  cursor: pointer;
  transition:
    opacity var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard);
}

.import-unbox-ritual__fail-btn:hover {
  border-color: var(--epr-danger);
}

.import-unbox-ritual__fail-btn[hidden] {
  display: none;
}

.import-unbox-ritual__actions {
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  flex: none;
}

.import-unbox-ritual__undo-btn {
  height: 1.875rem;
  padding: 0 var(--space-parcel-btn-x);
  border: 1px solid var(--epr-border-strong);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--epr-fg);
  font: 500 var(--text-caption)/1 var(--font-sans);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);
  transition:
    background-color var(--motion-duration-fast) var(--motion-easing-standard),
    border-color var(--motion-duration-fast) var(--motion-easing-standard),
    color var(--motion-duration-fast) var(--motion-easing-standard);
}

.import-unbox-ritual__undo-btn:hover {
  background: color-mix(in srgb, var(--epr-fg) 6%, transparent);
  border-color: var(--epr-fg);
}

.import-unbox-ritual__undo-btn[hidden] {
  display: none;
}

/* 诚实失败清单（点击「3 条没能导入」可随时展开核对，不阻塞） */
.import-unbox-ritual__fail-drawer {
  border-top: 1px solid var(--epr-danger-border);
  background: var(--epr-danger-bg);
  padding: var(--space-sm);
  display: grid;
  gap: var(--space-parcel-gap);
}

.import-unbox-ritual__fail-drawer[hidden] {
  display: none;
}

.import-unbox-ritual__fail-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--epr-danger);
}

.import-unbox-ritual__fail-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-3xs);
  font-size: var(--text-caption);
  line-height: 1.45;
  color: var(--epr-fg);
}

.import-unbox-ritual__fail-list li {
  display: flex;
  align-items: baseline;
  gap: var(--space-xs);
}

.import-unbox-ritual__fail-row-num {
  font-family: var(--font-mono);
  font-size: var(--text-parcel-meta);
  color: var(--epr-danger);
  flex: none;
  font-variant-numeric: tabular-nums;
}

.iur-box-owner-fo {
  overflow: visible;
  pointer-events: none;
}

.iur-box-owner {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-full);
  overflow: hidden;
  background: color-mix(in srgb, var(--epr-ink-print) 14%, transparent);
  line-height: 0;
}

.iur-box-owner__avatar {
  display: block;
  width: 36px;
  height: 36px;
  object-fit: cover;
  opacity: 0.92;
  mix-blend-mode: multiply;
}

.iur-box-owner__initial {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: var(--text-parcel-wb-val-strong);
  font-weight: 700;
  line-height: 1;
  color: var(--epr-ink-print);
  opacity: 0.78;
  text-transform: uppercase;
}

.iur-shelf-brand-fo {
  overflow: visible;
  pointer-events: none;
}

.iur-shelf-brand {
  display: block;
  width: 18px;
  height: 18px;
  line-height: 0;
}

.iur-shelf-brand__img {
  display: block;
  width: 18px;
  height: 18px;
  object-fit: contain;
  opacity: 0.95;
}

.iur-shelf-brand__img--dark {
  display: none;
}

:global(:root[data-color-scheme='dark']) .iur-shelf-brand__img--light {
  display: none;
}

:global(:root[data-color-scheme='dark']) .iur-shelf-brand__img--dark {
  display: block;
}

:global(:root[data-color-scheme='dark']) .iur-box-owner__avatar {
  mix-blend-mode: screen;
  opacity: 0.82;
}

.import-unbox-ritual--animating .iur-anim {
  will-change: transform, opacity;
}

@media (prefers-reduced-motion: reduce) {
  .import-unbox-ritual__dot,
  .import-unbox-ritual__skip,
  .import-unbox-ritual__count-btn,
  .import-unbox-ritual__fail-btn,
  .import-unbox-ritual__undo-btn {
    transition: none;
  }
}
</style>
