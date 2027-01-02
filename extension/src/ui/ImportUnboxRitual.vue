<script setup lang="ts">
/**
 * Vault 导入完成态：拆箱上架仪式（弹窗内原地变舞台，不出新表面）。
 * 结果先行：计数 / 失败入口 / 撤销从 t=0 可点；撤销倒放与落库并行；失败中止不假装退回。
 * RM 上架/撤销均直达终态；运动仅 transform / opacity。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { ImportFailureEntry } from '@/application/import/import-types'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { t } from '@/infrastructure/i18n/t'
import {
  formatImportUnboxFooterFailLabel,
  formatImportUnboxFailureLine,
  formatImportUnboxOwnerPrintLabel,
  resolveImportUnboxOwnerInitial,
  resolveImportUnboxOwnerLabel,
  resolveImportUnboxSampling,
  type ImportUnboxFailureItem,
  type ImportUnboxRitualLabels
} from '@/ui/import-unbox-ritual-meta'
import AppButton from '@/ui/AppButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import {
  applyImportUnboxImportingStatic,
  applyImportUnboxPreviewSealed,
  applyImportUnboxSettledVisual,
  applyImportUnboxUndoneBox,
  buildImportUnboxBookshelfCubbies,
  playImportUnboxImportingLoop,
  playImportUnboxSequence,
  playImportUnboxUndoRetract,
  setImportUnboxFailedStack,
  setImportUnboxShelfCards,
  type ImportUnboxPlayHost,
  type ImportUnboxRitualVisualState
} from '@/ui/import-unbox-ritual-play'
import type { ParcelBoxMark, ParcelBoxState } from '@/ui/parcel-box'
import ParcelBox from '@/ui/ParcelBox.vue'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'

defineOptions({ name: 'ImportUnboxRitual' })

const props = withDefaults(
  defineProps<{
    /** 预览封箱 / 导入中循环上架 / 结果拆箱（同容器零跳变） */
    act?: ImportUnboxRitualAct
    /** 结果态：已上架条数 */
    importedCount: number
    failedCount: number
    failures: readonly ImportFailureEntry[]
    labels: ImportUnboxRitualLabels
    /** 结果态是否为中途取消导入 */
    cancelled?: boolean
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
    cancelled: false,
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

type ImportUnboxRitualAct = 'preview' | 'importing' | 'result'

const svgRef = ref<SVGSVGElement | null>(null)
const cubbiesLayerRef = ref<SVGGElement | null>(null)
const flyingLayerRef = ref<SVGGElement | null>(null)
const failedZoneRef = ref<SVGGElement | null>(null)
const visualState = ref<ImportUnboxRitualVisualState>('idle')
const failDrawerOpen = ref(false)
const cubbiesReady = ref(false)

let activeTimers: ReturnType<typeof setTimeout>[] = []
let activeAnimations: Animation[] = []
let runToken = 0
let lastPlayedAct: ImportUnboxRitualAct | null = null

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

const boxMark = computed<ParcelBoxMark>(() => ({
  kind: 'owner',
  label: ownerLabel.value,
  printLabel: ownerPrintLabel.value,
  initial: ownerInitial.value,
  avatarUrl: ownerAvatarUrl.value,
  avatarBroken: ownerAvatarBroken.value,
  valuableLabel: t('export_parcel_ritual_valuable_tag')
}))

const boxState = computed<ParcelBoxState>(() => {
  switch (visualState.value) {
    case 'importing':
    case 'animating':
      return 'opening'
    case 'settled':
      return 'open'
    case 'undoing':
      return 'closing'
    case 'undone':
    case 'idle':
    default:
      return 'sealed'
  }
})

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
const isImporting = computed(() => props.act === 'importing')
const resultCount = computed(() => (isPreview.value ? props.newCount : props.importedCount))
/** 底栏失败分：重复 + 无法识别；舞台失败摞仍看 failedCount / unrecognized */
const footerDuplicateCount = computed(() => props.existingCount)
const footerUnrecognizedCount = computed(() =>
  isPreview.value ? props.unrecognizedCount : Math.max(props.failedCount, props.unrecognizedCount)
)
const footerFailTotal = computed(() => footerDuplicateCount.value + footerUnrecognizedCount.value)

const sampling = computed(() => resolveImportUnboxSampling(resultCount.value))

function localizeFailReason(reason: string): string {
  if (reason === 'empty') return props.labels.failReasonEmptyName
  if (reason === 'too_large') return props.labels.failReasonTooLargeName
  if (reason === 'parse_error') return t('import_fail_reason_parse_error')
  if (reason === 'binary') return t('import_fail_reason_binary')
  const skippedMatch = /^skipped:(\d+)$/u.exec(reason)
  if (skippedMatch) {
    return t('import_fail_reason_skipped', [skippedMatch[1] ?? '0'])
  }
  // 未知枚举走兜底，不直出原值
  return t('import_fail_reason_unknown')
}

const failureItems = computed<ImportUnboxFailureItem[]>(() => {
  return props.failures.map((f, i) => ({
    line: formatImportUnboxFailureLine(f.path, i),
    reason: localizeFailReason(f.reason)
  }))
})

/** 底栏失败：失败 M 条（重复 X、无法识别 Y）；M=0 不渲染 */
const failFooterLabel = computed(() =>
  formatImportUnboxFooterFailLabel(
    footerDuplicateCount.value,
    footerUnrecognizedCount.value,
    props.labels
  )
)

const isUndoing = computed(() => visualState.value === 'undoing')
const isUndone = computed(() => visualState.value === 'undone')
const isCancelled = computed(
  () => props.act === 'result' && props.cancelled && !isUndone.value && !isUndoing.value
)
const showFailFooter = computed(
  () =>
    footerFailTotal.value > 0 &&
    !isImporting.value &&
    !isUndone.value &&
    !isUndoing.value &&
    !!failFooterLabel.value
)
const isAnimating = computed(() => visualState.value === 'animating')
/** 标题前状态点：成功绿 / 有失败红 / 进行中·已取消·撤销中性；仅非取消 settled 跟结果 */
const titleDotTone = computed<'ok' | 'fail' | 'neutral'>(() => {
  if (visualState.value !== 'settled' || isCancelled.value) return 'neutral'
  return footerFailTotal.value > 0 ? 'fail' : 'ok'
})
/** 上架或倒放进行中均可跳过（导入落库进行中不可跳过，走取消导入） */
const showSkip = computed(() => isAnimating.value || isUndoing.value)
const activeTitle = computed(() => {
  if (isPreview.value) return props.labels.titlePreview
  if (isImporting.value) return props.labels.titleAnimating
  if (isUndone.value || isUndoing.value) return props.labels.titleUndone
  if (isCancelled.value) return props.labels.titleCancelled ?? props.labels.titleSettled
  if (isAnimating.value) {
    return props.failedCount > 0
      ? props.labels.titleAnimatingWithFails
      : props.labels.titleAnimating
  }
  // 完成态标题只留「已上架至重点本」；失败明细走底栏/失败摞，不改标题
  return props.labels.titleSettled
})

/** 底栏成功行：预览用新增数；结果用已上架数；撤销另句 */
const successCountLabel = computed(() => {
  if (isUndone.value || isUndoing.value) {
    return props.labels.undoneCount(String(props.importedCount))
  }
  if (isPreview.value && props.labels.previewNewCount) {
    return props.labels.previewNewCount(String(props.newCount))
  }
  const n = isPreview.value ? props.newCount : props.importedCount
  return props.labels.shelvedCount(String(n))
})

const showSuccessFooter = computed(() => !isUndone.value && !isUndoing.value)
const showUndoneFooter = computed(() => isUndone.value || isUndoing.value)

const notesBtnLabel = computed(() => {
  const fn = props.labels.notesCount
  if (!fn || props.notesCount <= 0) return ''
  return fn(String(props.notesCount))
})
const showNotesCount = computed(() => props.notesCount > 0 && !!props.labels.notesCount)

const canOpenFailDrawer = computed(
  () => showFailFooter.value && props.failures.length > 0 && !isPreview.value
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

/** 失败摞显隐 + 明细抽屉门禁（货架顶无数字；计数只在底栏） */
function syncChrome(): void {
  const zone = failedZoneRef.value
  const failStackCount = isImporting.value
    ? 0
    : isPreview.value
      ? props.unrecognizedCount
      : props.failedCount
  if (zone) {
    zone.style.display = failStackCount > 0 ? '' : 'none'
  }
  if (!canOpenFailDrawer.value) {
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
  const prevAct = lastPlayedAct
  lastPlayedAct = props.act
  clearRuntime()
  runToken += 1
  const tok = runToken
  ensureCubbies()
  syncChrome()

  if (isPreview.value) {
    applyPreviewStage()
    return
  }

  if (isImporting.value) {
    visualState.value = 'importing'
    syncChrome()
    if (!interfaceAnimationEnabled()) {
      applyImportUnboxImportingStatic(buildHost())
      return
    }
    playImportUnboxImportingLoop(buildHost())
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

  if (!interfaceAnimationEnabled() || props.cancelled || prevAct === 'importing') {
    applySettled()
    if (interfaceAnimationEnabled() && !props.cancelled && prevAct === 'importing') {
      trackAnim(
        queryPart('shelf-settled-glow'),
        [{ opacity: 0 }, { opacity: 0.45, offset: 0.45 }, { opacity: 0 }],
        { delay: 0, duration: 340, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
      )
    }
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

  if (!interfaceAnimationEnabled()) {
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
      props.cancelled,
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
    :class="{ 'import-unbox-ritual--animating': showSkip || isImporting }"
    role="region"
    :aria-label="labels.regionAria"
    data-testid="import-unbox-ritual"
  >
    <header class="import-unbox-ritual__header">
      <span class="import-unbox-ritual__title-group">
        <span
          class="import-unbox-ritual__dot"
          :class="`import-unbox-ritual__dot--${titleDotTone}`"
          data-testid="import-unbox-ritual-title-dot"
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
        <span
          v-else-if="isCancelled && labels.statusCancelled"
          class="import-unbox-ritual__status-pill import-unbox-ritual__status-pill--muted"
          data-testid="import-unbox-ritual-cancelled-pill"
        >
          {{ labels.statusCancelled }}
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

          <!-- 货架柜体微噪（箱体滤镜已迁 ParcelBox） -->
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

          <!--
            支脚：柜底左右对称（距左右缘 ≈ 宽 8%）；上宽下窄、底圆角 2；
            先于柜体绘制，柜底遮住顶端 2px 形成连接；落在既有留白，不改 viewBox / 落点。
            柜：x306 w152 → 底 y196；脚高 11、宽 14、inset 12。
          -->
          <g data-testid="import-unbox-shelf-feet" aria-hidden="true">
            <path
              data-testid="import-unbox-shelf-foot-left"
              data-part="shelf-foot-left"
              d="M 318 194 L 332 194 L 330 203 Q 330 205 328 205 L 322 205 Q 320 205 320 203 Z"
              fill="var(--epr-shelf-foot)"
              stroke="var(--epr-shelf-stroke)"
              stroke-width="1"
              stroke-linejoin="round"
            />
            <path
              data-testid="import-unbox-shelf-foot-right"
              data-part="shelf-foot-right"
              d="M 432 194 L 446 194 L 444 203 Q 444 205 442 205 L 436 205 Q 434 205 434 203 Z"
              fill="var(--epr-shelf-foot)"
              stroke="var(--epr-shelf-stroke)"
              stroke-width="1"
              stroke-linejoin="round"
            />
          </g>

          <!-- 书架主柜体（压住支脚顶端 2px） -->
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

        <!-- ═══════ 左侧中央：搬家牛皮纸箱（ParcelBox · size=import） ═══════ -->
        <ParcelBox
          :mark="boxMark"
          :state="boxState"
          size="import"
          @avatar-error="onOwnerAvatarError"
        >
          <template #cavity>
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
          </template>
        </ParcelBox>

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

          <!-- 失败文案只在底栏出现一次；舞台仅保留失败摞视觉 -->
        </g>

        <!-- ═══════ 成批飞出的划重点卡片层（由箱口裁切平滑涌出） ═══════ -->
        <g id="flying-slips-layer" ref="flyingLayerRef" clip-path="url(#iur-emerge-clip)"></g>
        <!-- 结果文案统一底栏；箱下状态标签已移除 -->
      </svg>

      <div
        v-if="isImporting && $slots['importing-overlay']"
        class="import-unbox-ritual__importing-overlay"
        data-testid="import-unbox-importing-overlay"
      >
        <slot name="importing-overlay" />
      </div>
    </div>

    <footer class="import-unbox-ritual__footer">
      <template v-if="isImporting">
        <slot name="importing-footer" />
      </template>
      <template v-else>
        <div class="import-unbox-ritual__counts">
          <!-- 成功绿 · 失败红；失败为 0 只显成功行 -->
          <span
            v-if="showUndoneFooter"
            class="import-unbox-ritual__status import-unbox-ritual__status--undone"
            data-testid="import-unbox-ritual-count"
          >
            {{ successCountLabel }}
          </span>
          <template v-else-if="showSuccessFooter">
            <span
              class="import-unbox-ritual__status import-unbox-ritual__status--ok"
              data-testid="import-unbox-ritual-count"
            >
              {{ successCountLabel }}
            </span>
            <span v-if="showFailFooter" class="import-unbox-ritual__status-sep" aria-hidden="true">
              ·
            </span>
            <button
              v-if="showFailFooter && canOpenFailDrawer"
              type="button"
              class="import-unbox-ritual__fail-summary"
              data-testid="import-unbox-ritual-fail"
              :aria-expanded="failDrawerOpen"
              :aria-label="labels.failTagAria"
              aria-controls="import-unbox-fail-drawer"
              @click="toggleFailDrawer"
            >
              {{ failFooterLabel }}
            </button>
            <span
              v-else-if="showFailFooter"
              class="import-unbox-ritual__fail-summary"
              data-testid="import-unbox-ritual-fail"
            >
              {{ failFooterLabel }}
            </span>
          </template>

          <span
            v-if="showNotesCount && !isPreview"
            class="import-unbox-ritual__status import-unbox-ritual__status--muted"
            data-testid="import-unbox-ritual-notes"
          >
            {{ notesBtnLabel }}
          </span>
        </div>

        <div class="import-unbox-ritual__actions">
          <AppButton
            v-if="showUndo && !isPreview && !isImporting && !isUndone && !isUndoing"
            type="button"
            variant="outlined"
            class="import-unbox-ritual__undo-action"
            data-testid="import-unbox-ritual-undo"
            :title="labels.undo"
            :aria-label="labels.undo"
            @click="handleUndoClick"
          >
            <AppIcon name="undo" size="16px" />
            <span>{{ labels.undo }}</span>
          </AppButton>
        </div>
      </template>
    </footer>

    <div
      v-if="canOpenFailDrawer && failDrawerOpen"
      id="import-unbox-fail-drawer"
      class="import-unbox-ritual__fail-drawer"
      data-testid="import-unbox-ritual-fail-drawer"
    >
      <div class="import-unbox-ritual__fail-drawer-head">
        <span>{{ labels.failDrawerTitle }}</span>
        <AppIconButton
          type="button"
          class="import-unbox-ritual__fail-drawer-close"
          :title="labels.failDrawerClose"
          :aria-label="labels.failDrawerClose"
          @click="toggleFailDrawer"
        >
          <AppIcon name="close" size="16px" />
        </AppIconButton>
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
  /* 顶栏 / 底栏同高同字号：各态零跳变；行高对齐撤销 icon 36 */
  --iur-chrome-row: 36px;
  --iur-chrome-pad-y: var(--space-sm);
  --iur-chrome-pad-x: var(--space-md);
  --iur-chrome-min-h: calc(var(--iur-chrome-row) + 2 * var(--iur-chrome-pad-y));
  --iur-chrome-font: 600 var(--text-parcel-meta) / 1.3 var(--font-sans);

  display: flex;
  flex-direction: column;
  flex: none;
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

.import-unbox-ritual__header,
.import-unbox-ritual__footer {
  display: flex;
  flex: none;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  box-sizing: border-box;
  min-height: var(--iur-chrome-min-h);
  height: var(--iur-chrome-min-h);
  padding: var(--iur-chrome-pad-y) var(--iur-chrome-pad-x);
}

.import-unbox-ritual__header {
  border-bottom: 1px solid color-mix(in srgb, var(--epr-border) 68%, transparent);
}

.import-unbox-ritual__title-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-parcel-gap);
  min-width: 0;
  min-height: var(--iur-chrome-row);
}

.import-unbox-ritual__dot {
  flex: none;
  align-self: center;
  width: 7px;
  height: 7px;
  border-radius: var(--radius-full);
  background: var(--epr-muted);
  opacity: 0.72;
  transition:
    opacity var(--motion-duration-short) var(--motion-easing-standard),
    background-color var(--motion-duration-short) var(--motion-easing-standard);
}

.import-unbox-ritual__dot--ok {
  background: var(--epr-accent);
  opacity: 1;
}

.import-unbox-ritual__dot--fail {
  background: var(--epr-danger);
  opacity: 1;
}

.import-unbox-ritual__dot--neutral {
  background: var(--epr-muted);
  opacity: 0.72;
}

.import-unbox-ritual__title {
  font: var(--iur-chrome-font);
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.import-unbox-ritual__header-right {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-parcel-gap);
  flex: none;
  min-height: var(--iur-chrome-row);
  min-width: var(--iur-chrome-row);
}

.import-unbox-ritual__skip {
  box-sizing: border-box;
  min-height: var(--iur-chrome-row);
  padding: 0 var(--space-xs);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--epr-muted);
  font: 500 var(--text-parcel-meta) / 1.3 var(--font-sans);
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
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  min-height: var(--iur-chrome-row);
  padding: 0 var(--space-parcel-gap);
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--epr-accent) 13%, transparent);
  color: var(--epr-accent);
  font: 600 var(--text-parcel-meta) / 1.3 var(--font-sans);
  letter-spacing: 0.02em;
}

.import-unbox-ritual__status-pill--muted {
  background: color-mix(in srgb, var(--epr-muted) 14%, transparent);
  color: var(--epr-muted);
}

/* 舞台区域：暖纸底面 + 细微点阵质感；flex none 避免被压扁裁切底栏 */
.import-unbox-ritual__stage {
  position: relative;
  flex: none;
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

/* 导入中真实进度条 + done/total 叠在动画舞台底部留白带，不遮挡箱体与书架 */
.import-unbox-ritual__importing-overlay {
  position: absolute;
  inset-inline: var(--space-sm);
  bottom: var(--space-xs);
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-2xs) var(--space-sm);
  border: 1px solid color-mix(in srgb, var(--epr-border) 82%, transparent);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--epr-bg) 92%, transparent);
}

/* SVG 合成层提示：所有动画严格只改 transform / opacity */
.iur-anim {
  will-change: transform, opacity;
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

.iur-shelf-settle {
  transform-box: view-box;
  transform-origin: 382px 196px;
}

.iur-shelf-brand-wordmark {
  fill: var(--epr-fg);
  font-size: var(--text-parcel-wb-val-strong);
  font-weight: 700;
  letter-spacing: 0.02em;
}

/* 底栏：与顶栏同 token；成功/失败同口径；与撤销 icon 上下居中 */
.import-unbox-ritual__footer {
  border-top: 1px solid var(--epr-border);
  background: var(--epr-bg);
}

.import-unbox-ritual__counts {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-xs) var(--space-sm);
  min-width: 0;
  min-height: var(--iur-chrome-row);
}

.import-unbox-ritual__status {
  font: var(--iur-chrome-font);
  font-variant-numeric: tabular-nums;
  color: var(--epr-fg);
}

/* 成功上架：绿色语义（跟 accent / sage） */
.import-unbox-ritual__status--ok {
  color: var(--epr-accent);
}

.import-unbox-ritual__status--undone,
.import-unbox-ritual__status--muted {
  color: var(--epr-muted);
  font-weight: 500;
}

.import-unbox-ritual__status-sep {
  color: var(--epr-muted);
  font: var(--iur-chrome-font);
}

/* 失败：红色语义；字号与顶栏/成功同行 */
.import-unbox-ritual__fail-summary {
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--epr-danger);
  font: var(--iur-chrome-font);
  font-variant-numeric: tabular-nums;
  text-align: start;
}

button.import-unbox-ritual__fail-summary {
  cursor: pointer;
}

button.import-unbox-ritual__fail-summary:hover {
  text-decoration: underline;
}

.import-unbox-ritual__actions {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-parcel-gap);
  flex: none;
  min-height: var(--iur-chrome-row);
  min-width: var(--iur-chrome-row);
}

.import-unbox-ritual__undo-action {
  min-height: var(--iur-chrome-row);
  height: var(--iur-chrome-row);
  padding: 0 var(--space-sm);
  font: var(--iur-chrome-font);
  white-space: nowrap;
}

/* 失败明细：浅色警示底（禁黑底）；舞台失败文案不重复） */
.import-unbox-ritual__fail-drawer {
  border-top: 1px solid color-mix(in srgb, var(--epr-danger) 28%, var(--epr-border));
  background: color-mix(in srgb, var(--epr-danger) 12%, var(--surface-card));
  padding: var(--space-sm) var(--space-md);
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

.import-unbox-ritual--animating .iur-anim,
.import-unbox-ritual--animating :deep(.parcel-box__anim) {
  will-change: transform, opacity;
}

@media (prefers-reduced-motion: reduce) {
  .import-unbox-ritual__dot,
  .import-unbox-ritual__skip {
    transition: none;
  }
}
</style>
