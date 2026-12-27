<script setup lang="ts">
/**
 * 导出完成态快递包裹仪式：固定几何槽；WAAPI 仅 transform/opacity；RM 直落完成态。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { t } from '@/infrastructure/i18n/t'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'
import {
  buildExportPackageRitualSchedule,
  EXPORT_PACKAGE_RITUAL_MS,
  resolveExportPackageRitualFlySlots,
  type ExportPackageRitualSchedule
} from '@/ui/export-package-ritual-schedule'
import type { ExportPackageRitualLabel } from '@/ui/export-package-ritual-meta'

defineOptions({ name: 'ExportPackageRitual' })

const props = defineProps<{
  open: boolean
  label: ExportPackageRitualLabel | null
}>()

const emit = defineEmits<{
  dismiss: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const rootRef = ref<SVGSVGElement | null>(null)
const phase = ref<'idle' | 'throw' | 'seal' | 'label' | 'done'>('idle')

let activeAnimations: Animation[] = []
let doneTimer: ReturnType<typeof setTimeout> | null = null

const flySlots = computed(() => resolveExportPackageRitualFlySlots(props.label?.itemCount ?? 0))
const visualThrowSlots = computed(() => flySlots.value.individualCount)
const showStream = computed(() => flySlots.value.hasStream)

function clearTimersAndAnimations(): void {
  if (doneTimer != null) {
    clearTimeout(doneTimer)
    doneTimer = null
  }
  for (const anim of activeAnimations) {
    try {
      anim.cancel()
    } catch {
      /* ignore */
    }
  }
  activeAnimations = []
}

function readEasing(token: '--motion-easing-standard' | '--motion-easing-emphasized'): string {
  const el = rootRef.value ?? document.documentElement
  const raw = getComputedStyle(el).getPropertyValue(token).trim()
  return raw || 'cubic-bezier(0.2, 0, 0, 1)'
}

function snapToDone(): void {
  phase.value = 'done'
  const root = rootRef.value
  if (!root) return
  root.querySelectorAll<SVGElement>('[data-ritual-part]').forEach(node => {
    const part = node.dataset.ritualPart
    if (part === 'item' || part === 'stream') {
      node.style.opacity = '0'
      node.style.transform = 'translate(0px, 14px) scale(0.28)'
    } else if (part === 'lid') {
      node.style.opacity = '1'
      node.style.transform = 'translateY(0px)'
    } else if (part === 'label') {
      node.style.opacity = '1'
      node.style.transform = 'translateY(0px)'
    } else if (part === 'box' || part === 'mouth') {
      node.style.opacity = '1'
      node.style.transform = 'translateY(0px) scale(1)'
    }
  })
}

function runWaapi(plan: ExportPackageRitualSchedule): void {
  const root = rootRef.value
  if (!root || typeof root.animate !== 'function') {
    snapToDone()
    return
  }
  const easingStd = readEasing('--motion-easing-standard')
  const easingEmp = readEasing('--motion-easing-emphasized')

  phase.value = 'throw'
  // 飞入幕：自上落入盒口（仅 transform/opacity）；盒口约 (120, 88)
  for (const cue of plan.throws) {
    const selector =
      cue.kind === 'stream'
        ? '[data-ritual-part="stream"]'
        : `[data-ritual-part="item"][data-visual-index="${cue.visualIndex}"]`
    const el = root.querySelector<SVGElement>(selector)
    if (!el) continue
    const fromX =
      cue.kind === 'stream'
        ? 0
        : cue.visualIndex % 2 === 0
          ? -28 - cue.visualIndex * 4
          : 28 + cue.visualIndex * 4
    const fromY = cue.kind === 'stream' ? -78 : -92 - cue.visualIndex * 8
    const midX = fromX * 0.28
    const midY = fromY * 0.42
    el.style.opacity = '0'
    el.style.transform = `translate(${fromX}px, ${fromY}px) scale(0.9)`
    const anim = el.animate(
      [
        {
          opacity: 0,
          transform: `translate(${fromX}px, ${fromY}px) scale(0.9)`
        },
        {
          opacity: 1,
          transform: `translate(${midX}px, ${midY}px) scale(1)`,
          offset: 0.4
        },
        {
          opacity: 0.95,
          transform: 'translate(0px, -6px) scale(0.85)',
          offset: 0.72
        },
        {
          opacity: 0,
          transform: 'translate(0px, 14px) scale(0.28)'
        }
      ],
      {
        delay: cue.delayMs,
        duration: cue.durationMs,
        easing: easingEmp,
        fill: 'forwards'
      }
    )
    activeAnimations.push(anim)
  }

  const lid = root.querySelector<SVGElement>('[data-ritual-part="lid"]')
  if (lid) {
    lid.style.opacity = '1'
    const sealAnim = lid.animate(
      [
        { transform: 'translateY(-28px)', opacity: 0.9 },
        { transform: 'translateY(0px)', opacity: 1 }
      ],
      {
        delay: plan.sealAtMs,
        duration: plan.sealDurationMs,
        easing: easingStd,
        fill: 'forwards'
      }
    )
    sealAnim.addEventListener('finish', () => {
      if (phase.value !== 'done') phase.value = 'seal'
    })
    activeAnimations.push(sealAnim)
  }

  const labelEl = root.querySelector<SVGElement>('[data-ritual-part="label"]')
  if (labelEl) {
    const labelAnim = labelEl.animate(
      [
        { transform: 'translateY(12px)', opacity: 0 },
        { transform: 'translateY(0px)', opacity: 1 }
      ],
      {
        delay: plan.labelAtMs,
        duration: plan.labelDurationMs,
        easing: easingEmp,
        fill: 'forwards'
      }
    )
    labelAnim.addEventListener('finish', () => {
      if (phase.value !== 'done') phase.value = 'label'
    })
    activeAnimations.push(labelAnim)
  }

  const box = root.querySelector<SVGElement>('[data-ritual-part="box"]')
  if (box) {
    const settle = box.animate(
      [
        { transform: 'translateY(0px) scale(1)' },
        { transform: 'translateY(0px) scale(1.02)', offset: 0.5 },
        { transform: 'translateY(0px) scale(1)' }
      ],
      {
        delay: plan.doneAtMs - EXPORT_PACKAGE_RITUAL_MS.panel,
        duration: EXPORT_PACKAGE_RITUAL_MS.panel,
        easing: easingStd,
        fill: 'forwards'
      }
    )
    activeAnimations.push(settle)
  }

  doneTimer = setTimeout(() => {
    phase.value = 'done'
    doneTimer = setTimeout(() => {
      emit('dismiss')
    }, EXPORT_PACKAGE_RITUAL_MS.pulse)
  }, plan.doneAtMs)
}

async function startRitual(): Promise<void> {
  clearTimersAndAnimations()
  if (!props.open || !props.label) {
    phase.value = 'idle'
    return
  }

  const plan = buildExportPackageRitualSchedule({
    itemCount: props.label.itemCount,
    reducedMotion: prefersReducedMotion()
  })

  await nextTick()
  const dialog = dialogRef.value
  if (dialog && !dialog.open && typeof dialog.showModal === 'function') {
    dialog.showModal()
  }

  if (plan.reducedMotion || plan.totalMs === 0) {
    snapToDone()
    doneTimer = setTimeout(() => emit('dismiss'), EXPORT_PACKAGE_RITUAL_MS.medium)
    return
  }

  // 初始态：盖抬起露盒口、标签隐、飞入条在幕顶待命
  const root = rootRef.value
  if (root) {
    root
      .querySelectorAll<SVGElement>('[data-ritual-part="item"], [data-ritual-part="stream"]')
      .forEach(el => {
        el.style.opacity = '0'
        el.style.transform = 'translate(0px, -90px) scale(0.9)'
      })
    const lid = root.querySelector<SVGElement>('[data-ritual-part="lid"]')
    if (lid) {
      lid.style.opacity = '0.9'
      lid.style.transform = 'translateY(-28px)'
    }
    const mouth = root.querySelector<SVGElement>('[data-ritual-part="mouth"]')
    if (mouth) {
      mouth.style.opacity = '1'
    }
    const labelEl = root.querySelector<SVGElement>('[data-ritual-part="label"]')
    if (labelEl) {
      labelEl.style.opacity = '0'
      labelEl.style.transform = 'translateY(12px)'
    }
  }

  runWaapi(plan)
}

function handleSkip(): void {
  clearTimersAndAnimations()
  snapToDone()
  emit('dismiss')
}

function onDialogCancel(event: Event): void {
  event.preventDefault()
  handleSkip()
}

watch(
  () => [props.open, props.label?.checksumShort, props.label?.itemCount] as const,
  () => {
    void startRitual()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearTimersAndAnimations()
  const dialog = dialogRef.value
  if (dialog?.open) {
    dialog.close()
  }
})
</script>

<template>
  <Teleport to="body">
    <dialog
      v-show="open && label"
      ref="dialogRef"
      class="export-package-ritual"
      closedby="none"
      role="status"
      aria-live="polite"
      aria-labelledby="export-package-ritual-title"
      data-testid="export-package-ritual"
      :data-phase="phase"
      @cancel="onDialogCancel"
    >
      <div class="export-package-ritual__panel">
        <h2 id="export-package-ritual-title" class="export-package-ritual__title">
          {{ t('export_package_ritual_title') }}
        </h2>
        <!-- 固定槽：宽高恒定，零跳变 -->
        <div class="export-package-ritual__stage" data-testid="export-package-ritual-stage">
          <svg
            ref="rootRef"
            class="export-package-ritual__svg"
            viewBox="0 0 240 200"
            width="240"
            height="200"
            aria-hidden="true"
            focusable="false"
          >
            <!-- 箱体（先画；飞入层叠在盒口之上） -->
            <g data-ritual-part="box" class="export-package-ritual__box">
              <path
                d="M52 96 L120 72 L188 96 L188 152 L120 176 L52 152 Z"
                fill="var(--surface-card)"
                stroke="var(--border-strong)"
                stroke-width="2"
              />
              <path
                d="M52 96 L120 120 L188 96"
                fill="none"
                stroke="var(--border-strong)"
                stroke-width="2"
              />
              <path
                d="M120 120 L120 176"
                fill="none"
                stroke="var(--border-strong)"
                stroke-width="2"
              />
            </g>
            <!-- 盒口（盖抬起时可见；条目落入此口） -->
            <g data-ritual-part="mouth" class="export-package-ritual__mouth" aria-hidden="true">
              <path
                d="M64 98 L120 78 L176 98 L120 112 Z"
                fill="color-mix(in srgb, var(--on-surface) 14%, var(--surface-card))"
                stroke="var(--border-strong)"
                stroke-width="1"
              />
            </g>
            <!-- 飞入幕：前几条逐条 + 超量汇流股；条数联动 -->
            <g
              class="export-package-ritual__fly"
              data-testid="export-package-ritual-fly"
              data-ritual-part="fly"
              :data-fly-count="flySlots.flyElementCount"
              :data-item-count="flySlots.itemCount"
            >
              <g
                v-for="i in visualThrowSlots"
                :key="`item-${i - 1}`"
                class="export-package-ritual__item"
                data-ritual-part="item"
                data-testid="export-package-ritual-item"
                :data-visual-index="i - 1"
              >
                <rect
                  x="108"
                  y="70"
                  width="24"
                  height="14"
                  rx="2"
                  fill="var(--accent)"
                  opacity="0.95"
                />
              </g>
              <g
                v-if="showStream"
                class="export-package-ritual__stream"
                data-ritual-part="stream"
                data-testid="export-package-ritual-stream"
              >
                <rect
                  x="94"
                  y="62"
                  width="52"
                  height="10"
                  rx="3"
                  fill="var(--accent)"
                  opacity="0.55"
                />
                <rect
                  x="100"
                  y="74"
                  width="40"
                  height="8"
                  rx="2"
                  fill="var(--accent)"
                  opacity="0.42"
                />
                <rect
                  x="106"
                  y="84"
                  width="28"
                  height="7"
                  rx="2"
                  fill="var(--accent)"
                  opacity="0.32"
                />
              </g>
            </g>
            <!-- 箱盖：投完后落下封箱 -->
            <g data-ritual-part="lid" class="export-package-ritual__lid">
              <path
                d="M52 96 L120 72 L188 96 L120 118 Z"
                fill="color-mix(in srgb, var(--accent) 18%, var(--surface-card))"
                stroke="var(--border-strong)"
                stroke-width="2"
              />
            </g>
            <!-- 快递标签 -->
            <g data-ritual-part="label" class="export-package-ritual__label">
              <rect
                x="78"
                y="108"
                width="84"
                height="52"
                rx="4"
                fill="var(--surface)"
                stroke="var(--border-strong)"
                stroke-width="1.5"
              />
              <text
                x="120"
                y="122"
                text-anchor="middle"
                class="export-package-ritual__label-text export-package-ritual__label-text--strong"
              >
                {{ label ? `${label.itemCount}` : '' }}
              </text>
              <text x="120" y="134" text-anchor="middle" class="export-package-ritual__label-text">
                {{ label?.sizeLabel ?? '' }}
              </text>
              <text x="120" y="146" text-anchor="middle" class="export-package-ritual__label-text">
                {{ label?.dateLabel ?? '' }}
              </text>
              <text
                x="120"
                y="158"
                text-anchor="middle"
                class="export-package-ritual__label-text export-package-ritual__label-text--mono"
              >
                {{ label?.checksumShort ?? '' }}
              </text>
            </g>
          </svg>
        </div>
        <p class="export-package-ritual__hint ui-muted-meta">
          {{ t('export_package_ritual_hint') }}
        </p>
        <div class="export-package-ritual__actions">
          <button
            type="button"
            class="export-package-ritual__skip"
            data-testid="export-package-ritual-skip"
            :aria-label="t('export_package_ritual_skip')"
            @click="handleSkip"
          >
            {{ t('export_package_ritual_skip') }}
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.export-package-ritual {
  inset: 0;
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  margin: 0;
  padding: var(--space-lg);
  border: none;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: inherit;
}

.export-package-ritual[open] {
  display: flex;
  justify-content: center;
  align-items: center;
}

.export-package-ritual::backdrop {
  background: transparent;
}

.export-package-ritual__panel {
  display: grid;
  gap: var(--space-sm);
  justify-items: center;
  width: 240px;
  min-width: 240px;
  max-width: 240px;
}

.export-package-ritual__title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  text-align: center;
}

/* 固定舞台：禁止内容撑开 */
.export-package-ritual__stage {
  width: 240px;
  height: 200px;
  overflow: hidden;
}

.export-package-ritual__svg {
  display: block;
  width: 240px;
  height: 200px;
}

.export-package-ritual__item,
.export-package-ritual__stream,
.export-package-ritual__lid,
.export-package-ritual__label,
.export-package-ritual__box,
.export-package-ritual__mouth {
  /* view-box：飞入 translate 用 SVG 用户单位，盒口轨迹稳定 */
  transform-box: view-box;
  transform-origin: 120px 88px;
  will-change: transform, opacity;
}

.export-package-ritual__fly {
  pointer-events: none;
}

.export-package-ritual__label-text {
  fill: var(--on-surface-muted);
  font-size: var(--text-caption);
  font-family: var(--font-sans);
}

.export-package-ritual__label-text--strong {
  fill: var(--on-surface);
  font-size: var(--text-meta);
  font-weight: var(--font-weight-semibold);
}

.export-package-ritual__label-text--mono {
  font-family: var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
}

.export-package-ritual__hint {
  margin: 0;
  text-align: center;
}

.export-package-ritual__actions {
  display: flex;
  justify-content: center;
  min-height: 32px;
}

.export-package-ritual__skip {
  margin: 0;
  padding: var(--space-2xs) var(--space-sm);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--on-surface-muted);
  font: inherit;
  font-size: var(--text-caption);
  cursor: pointer;
}

.export-package-ritual__skip:hover {
  color: var(--on-surface);
}

.export-package-ritual__skip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .export-package-ritual__item,
  .export-package-ritual__stream,
  .export-package-ritual__lid,
  .export-package-ritual__label,
  .export-package-ritual__box {
    /* RM：WAAPI 不跑；直落完成态由脚本 snap */
    transition: none;
  }
}
</style>
