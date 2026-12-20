<script setup lang="ts">
/**
 * Vault 悬浮详情卡：纯展示；pointer-events:none 不拦卡片点击与操作钮。
 * 状态机：hidden → entering → visible → leaving；换卡只更新字段/位置，不重走进入动画。
 */
import { computed, onUnmounted, ref, watch } from 'vue'

import { getRegionPreview } from '@/infrastructure/messaging/background-client'
import { t } from '@/infrastructure/i18n/t'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'
import type {
  VaultHoverDetailFields,
  VaultHoverDetailPlacement
} from '@/pages/vault/vault-item-hover-detail'

defineOptions({ name: 'VaultItemHoverDetailCard' })

const props = defineProps<{
  visible: boolean
  fields: VaultHoverDetailFields | null
  placement: VaultHoverDetailPlacement | null
  /** 搜索高亮词项；空则正文/备注/来源等文本不高亮 */
  highlightTerms?: readonly string[] | null
}>()

type Phase = 'hidden' | 'entering' | 'visible' | 'leaving'

const phase = ref<Phase>('hidden')
/** 离开动画期间保留最后一帧内容，避免立刻卸载闪空。 */
const renderFields = ref<VaultHoverDetailFields | null>(null)
const renderPlacement = ref<VaultHoverDetailPlacement | null>(null)

const regionPreviewDataUrl = ref<string | null>(null)
const regionPreviewLoading = ref(false)
let regionPreviewRequestToken = 0
let enterTimer: ReturnType<typeof setTimeout> | null = null
let leaveTimer: ReturnType<typeof setTimeout> | null = null

const ENTER_MS = 140
const LEAVE_MS = 110

function clearEnterTimer(): void {
  if (enterTimer !== null) {
    clearTimeout(enterTimer)
    enterTimer = null
  }
}

function clearLeaveTimer(): void {
  if (leaveTimer !== null) {
    clearTimeout(leaveTimer)
    leaveTimer = null
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

watch(
  () => ({
    visible: props.visible,
    fields: props.fields,
    placement: props.placement
  }),
  next => {
    if (next.visible && next.fields && next.placement) {
      clearLeaveTimer()
      renderFields.value = next.fields
      renderPlacement.value = next.placement
      // 已在可见态换卡：只更新字段/位置，不重走进入动画
      if (phase.value === 'visible' || phase.value === 'entering') {
        phase.value = 'visible'
        clearEnterTimer()
        return
      }
      if (prefersReducedMotion()) {
        phase.value = 'visible'
        return
      }
      phase.value = 'entering'
      clearEnterTimer()
      // 下一帧再标 visible，让 CSS transition 从 entering 起点跑
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (phase.value !== 'entering') {
            return
          }
          phase.value = 'visible'
        })
      })
      enterTimer = setTimeout(() => {
        enterTimer = null
        if (phase.value === 'entering') {
          phase.value = 'visible'
        }
      }, ENTER_MS)
      return
    }

    // 收起
    clearEnterTimer()
    if (phase.value === 'hidden' || phase.value === 'leaving') {
      return
    }
    if (!renderFields.value || !renderPlacement.value) {
      phase.value = 'hidden'
      return
    }
    if (prefersReducedMotion()) {
      phase.value = 'hidden'
      renderFields.value = null
      renderPlacement.value = null
      return
    }
    phase.value = 'leaving'
    clearLeaveTimer()
    leaveTimer = setTimeout(() => {
      leaveTimer = null
      phase.value = 'hidden'
      renderFields.value = null
      renderPlacement.value = null
    }, LEAVE_MS)
  },
  { immediate: true }
)

const style = computed(() => {
  const placed = renderPlacement.value
  if (!placed) {
    return undefined
  }
  const base: Record<string, string> = {
    left: `${placed.left}px`,
    width: `${placed.width}px`,
    '--vault-hover-max-h': `${placed.maxHeight}px`,
    '--vault-hover-arrow-x': `${placed.arrowOffsetX}px`
  }
  if (placed.side === 'above' && placed.bottom !== undefined) {
    base.bottom = `${placed.bottom}px`
  } else if (placed.top !== undefined) {
    base.top = `${placed.top}px`
  }
  return base
})

const mounted = computed(
  () => phase.value !== 'hidden' && Boolean(renderFields.value && renderPlacement.value)
)

const sideClass = computed(() => {
  const side = renderPlacement.value?.side ?? 'below'
  return side === 'above' ? 'vault-hover-detail--above' : 'vault-hover-detail--below'
})

const phaseClass = computed(() => `vault-hover-detail--${phase.value}`)

async function loadRegionPreview(memoryItemId: string): Promise<void> {
  const token = ++regionPreviewRequestToken
  regionPreviewLoading.value = true
  regionPreviewDataUrl.value = null
  try {
    const response = await getRegionPreview({ memoryItemId })
    if (token !== regionPreviewRequestToken) {
      return
    }
    if (response.ok && 'dataUrl' in response && typeof response.dataUrl === 'string') {
      regionPreviewDataUrl.value = response.dataUrl
    } else {
      regionPreviewDataUrl.value = null
    }
  } catch {
    if (token === regionPreviewRequestToken) {
      regionPreviewDataUrl.value = null
    }
  } finally {
    if (token === regionPreviewRequestToken) {
      regionPreviewLoading.value = false
    }
  }
}

watch(
  () =>
    mounted.value && renderFields.value?.regionPreviewMemoryItemId
      ? renderFields.value.regionPreviewMemoryItemId
      : null,
  memoryItemId => {
    regionPreviewRequestToken += 1
    regionPreviewDataUrl.value = null
    regionPreviewLoading.value = false
    if (memoryItemId) {
      void loadRegionPreview(memoryItemId)
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  regionPreviewRequestToken += 1
  clearEnterTimer()
  clearLeaveTimer()
})

/**
 * 有 region id → 截图槽恒挂（aspect 预留）；图只填充。
 * 无 region id → 不挂空槽。loading/ready 两态盒高恒等（治 H10 卡内晚撑）。
 */
const showRegionShotSlot = computed(() => Boolean(renderFields.value?.regionPreviewMemoryItemId))

/** 图就绪才填 img；槽位本身由 showRegionShotSlot 预留。 */
const showRegionShot = computed(
  () => Boolean(regionPreviewDataUrl.value) && !regionPreviewLoading.value
)

/** 片段渲染用词项；未传 / undefined → null（不高亮）。 */
const resolvedHighlightTerms = computed(() => props.highlightTerms ?? null)
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="mounted && renderFields && renderPlacement"
      class="vault-hover-detail"
      :class="[sideClass, phaseClass]"
      :style="style"
      role="note"
      :aria-label="t('vault_hover_detail_aria')"
      aria-hidden="true"
    >
      <span class="vault-hover-detail__arrow" aria-hidden="true" />

      <div class="vault-hover-detail__body">
        <!-- 内容组 -->
        <section
          v-if="renderFields.contentText || renderFields.note || showRegionShotSlot"
          class="vault-hover-detail__group"
        >
          <p v-if="renderFields.contentText" class="vault-hover-detail__content">
            <VaultHighlightText :text="renderFields.contentText" :terms="resolvedHighlightTerms" />
          </p>
          <p v-if="renderFields.contentTruncated" class="vault-hover-detail__truncate-hint">
            {{ t('vault_hover_excerpt_truncated_hint') }}
          </p>
          <p v-if="renderFields.note" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_note') }}</span>
            <span class="vault-hover-detail__value">
              <VaultHighlightText :text="renderFields.note" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <div
            v-if="showRegionShotSlot"
            class="vault-hover-detail__shot"
            :data-shot-ready="showRegionShot ? 'true' : 'false'"
          >
            <img
              v-if="showRegionShot"
              :src="regionPreviewDataUrl!"
              alt=""
              width="320"
              height="180"
              decoding="async"
            />
          </div>
        </section>

        <!-- 来源组 -->
        <section
          v-if="
            renderFields.sourceTitle ||
            renderFields.domain ||
            renderFields.url ||
            renderFields.folderPath
          "
          class="vault-hover-detail__group"
        >
          <p class="vault-hover-detail__group-label">{{ t('vault_hover_label_source') }}</p>
          <p v-if="renderFields.sourceTitle" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_source_title') }}</span>
            <span class="vault-hover-detail__value">
              <VaultHighlightText
                :text="renderFields.sourceTitle"
                :terms="resolvedHighlightTerms"
              />
            </span>
          </p>
          <p v-if="renderFields.domain" class="vault-hover-detail__row">
            <span class="vault-hover-detail__value vault-hover-detail__value--muted">
              <VaultHighlightText :text="renderFields.domain" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <p
            v-if="renderFields.url"
            class="vault-hover-detail__row vault-hover-detail__url"
            :title="renderFields.url"
          >
            <span class="vault-hover-detail__value vault-hover-detail__value--url">
              <VaultHighlightText :text="renderFields.url" :terms="resolvedHighlightTerms" />
            </span>
          </p>
          <p v-if="renderFields.folderPath" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_folder') }}</span>
            <span class="vault-hover-detail__value">{{ renderFields.folderPath }}</span>
          </p>
        </section>

        <!-- 时间组 -->
        <section
          v-if="renderFields.primaryTimeValue || renderFields.updatedTimeValue"
          class="vault-hover-detail__group vault-hover-detail__group--time"
        >
          <p v-if="renderFields.primaryTimeValue" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t(renderFields.primaryTimeLabelKey) }}</span>
            <span class="vault-hover-detail__value">{{ renderFields.primaryTimeValue }}</span>
          </p>
          <p v-if="renderFields.updatedTimeValue" class="vault-hover-detail__row">
            <span class="vault-hover-detail__label">{{ t('vault_hover_label_updated_at') }}</span>
            <span class="vault-hover-detail__value">{{ renderFields.updatedTimeValue }}</span>
          </p>
        </section>
      </div>
    </aside>
  </Teleport>
</template>

<style scoped>
.vault-hover-detail {
  --vault-hover-enter-shift: 4px;

  position: fixed;
  z-index: var(--z-popover);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  color: var(--on-surface);
  background: var(--surface);
  opacity: 0;
  pointer-events: none;
  transition:
    opacity var(--motion-duration-short) ease,
    transform var(--motion-duration-short) ease;

  /* 外层 visible，避免箭头被 overflow 裁切；滚动交给 __body */
  overflow: visible;
  box-shadow: var(--shadow-ink-md);
}

.vault-hover-detail__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  box-sizing: border-box;
  max-height: var(--vault-hover-max-h, 280px);
  padding: var(--space-sm) var(--space-md);
  border-radius: inherit;
  overflow: auto;
}

.vault-hover-detail--below {
  transform: translateY(var(--vault-hover-enter-shift));
}

.vault-hover-detail--above {
  transform: translateY(calc(var(--vault-hover-enter-shift) * -1));
}

.vault-hover-detail--visible {
  opacity: 1;
  transform: translateY(0);
}

.vault-hover-detail--leaving {
  opacity: 0;
  transition:
    opacity var(--motion-duration-fade) ease,
    transform var(--motion-duration-fade) ease;
}

.vault-hover-detail--leaving.vault-hover-detail--below {
  transform: translateY(var(--vault-hover-enter-shift));
}

.vault-hover-detail--leaving.vault-hover-detail--above {
  transform: translateY(calc(var(--vault-hover-enter-shift) * -1));
}

.vault-hover-detail__arrow {
  position: absolute;
  left: var(--vault-hover-arrow-x, 24px);
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  transform: translateX(-50%) rotate(45deg);
}

.vault-hover-detail--below .vault-hover-detail__arrow {
  top: -6px;
  border-right: none;
  border-bottom: none;
}

.vault-hover-detail--above .vault-hover-detail__arrow {
  bottom: -6px;
  border-top: none;
  border-left: none;
}

@media (prefers-reduced-motion: reduce) {
  .vault-hover-detail,
  .vault-hover-detail--leaving {
    transform: none;
    transition: opacity var(--motion-duration-fade) ease;
  }

  .vault-hover-detail--below,
  .vault-hover-detail--above,
  .vault-hover-detail--leaving.vault-hover-detail--below,
  .vault-hover-detail--leaving.vault-hover-detail--above {
    transform: none;
  }
}

.vault-hover-detail__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
}

.vault-hover-detail__group + .vault-hover-detail__group {
  padding-top: var(--space-xs);
  border-top: 1px solid var(--border);
}

.vault-hover-detail__group-label {
  margin: 0;
  font-size: var(--text-caption, 12px);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.vault-hover-detail__content {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-snug);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.vault-hover-detail__truncate-hint {
  margin: 0;
  font-size: var(--text-caption, 12px);
  color: var(--on-surface-muted);
}

.vault-hover-detail__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs) var(--space-xs);
  min-width: 0;
  margin: 0;
  font-size: var(--text-caption, 12px);
  line-height: var(--leading-snug);
}

.vault-hover-detail__label {
  flex-shrink: 0;
  color: var(--on-surface-muted);
}

.vault-hover-detail__value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.vault-hover-detail__value--muted {
  color: var(--on-surface-muted);
}

.vault-hover-detail__value--url {
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  line-height: 1.4;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.vault-hover-detail__url {
  user-select: text;
}

.vault-hover-detail__shot {
  aspect-ratio: 16 / 9;
  width: 100%;
  max-height: 160px;
  margin-top: var(--space-2xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--on-surface) 6%, var(--surface-chrome));
  overflow: hidden;
}

.vault-hover-detail__shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--surface-chrome);
}
</style>
