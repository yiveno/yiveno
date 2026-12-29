<script setup lang="ts">
/**
 * 页上下文 / 来源范围：展开为模态 dialog（showModal + closedby=any）。
 * 判定：原 inert 外侧阻断 = 需模态；光驱退 / Esc 交给 closedby=any，不再手写 inert / mask。
 */
import { computed, nextTick, ref, watch } from 'vue'

import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { UiLocaleId } from '@/core/i18n/ui-locale'
import { joinAriaLabelParts } from '@/infrastructure/i18n/join-aria-label-parts'
import { getEffectiveUiLocale, t } from '@/infrastructure/i18n/t'
import AppHoverTip from '@/ui/AppHoverTip.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { resolvePageContextHoverTip } from '@/pages/sidepanel/page-context-hover-tip'

defineOptions({ name: 'RecallPageContextControls' })

const props = defineProps<{
  /** 当前浏览页域名；内置页 / 新标签时为空，图标仍显示 */
  domain: string | null
  /** 页上下文三态：none / boost / restrict（互斥单选） */
  mode: PageContextMode
  /** 来源范围；默认 all */
  sourceScope: 'all' | 'text_excerpt' | 'bookmark'
  expanded: boolean
  disabled?: boolean
  toggleLabel: string
  dismissLabel: string
  /** 上下文范围 radiogroup 名 */
  contextGroupLabel: string
  /** 来源范围 radiogroup 名 */
  sourceGroupLabel: string
  noneLabel: string
  combineLabel: string
  combineHint: string
  onlySiteLabel: string
  onlySiteHint: string
  noSiteHint: string
  sourceAllLabel: string
  sourceAllHint: string
  sourceExcerptsLabel: string
  sourceExcerptsHint: string
  sourceBookmarksLabel: string
  sourceBookmarksHint: string
}>()

const emit = defineEmits<{
  'update:expanded': [value: boolean]
  'update:mode': [value: PageContextMode]
  'update:sourceScope': [value: 'all' | 'text_excerpt' | 'bookmark']
}>()

/** 当前 UI locale（仅用于 aria 拼接标点）。 */
function resolveAriaLocale(): UiLocaleId {
  return getEffectiveUiLocale()
}

const hasActiveOption = computed(
  () => (Boolean(props.domain) && props.mode !== 'none') || props.sourceScope !== 'all'
)

const pageUnavailable = computed(() => !props.domain)

const sourceSummary = computed(() => {
  if (props.sourceScope === 'text_excerpt') {
    return props.sourceExcerptsLabel
  }
  if (props.sourceScope === 'bookmark') {
    return props.sourceBookmarksLabel
  }
  return ''
})

/** 有生效选项时拼进 a11y，可见层仅图标。 */
const toggleAriaLabel = computed(() => {
  const source = sourceSummary.value
  let active = ''
  if (props.domain && props.mode === 'restrict') {
    const onlyDomain = t('recall_page_context_only_domain', [props.domain])
    active = source ? `${source} · ${onlyDomain}` : onlyDomain
  } else if (props.domain && props.mode === 'boost') {
    const withDomain = t('recall_page_context_with_domain', [props.domain])
    active = source ? `${source} · ${withDomain}` : withDomain
  } else if (source) {
    active = source
  }
  return active
    ? joinAriaLabelParts(props.toggleLabel, active, resolveAriaLocale())
    : props.toggleLabel
})

const combineHintLine = computed(() => {
  if (!props.domain) {
    return props.noSiteHint
  }
  return `${props.domain} · ${props.combineHint}`
})

const onlySiteHintLine = computed(() => (props.domain ? props.onlySiteHint : props.noSiteHint))

const noneHoverTip = computed(() => resolvePageContextHoverTip(props.noneLabel, props.noneLabel))
const combineHoverTip = computed(() =>
  resolvePageContextHoverTip(
    props.domain ? props.combineLabel : '',
    props.domain ? combineHintLine.value : ''
  )
)
const onlySiteHoverTip = computed(() =>
  resolvePageContextHoverTip(
    props.domain ? props.onlySiteLabel : '',
    props.domain ? onlySiteHintLine.value : ''
  )
)
const sourceAllHoverTip = computed(() =>
  resolvePageContextHoverTip(props.sourceAllLabel, props.sourceAllHint)
)
const sourceExcerptsHoverTip = computed(() =>
  resolvePageContextHoverTip(props.sourceExcerptsLabel, props.sourceExcerptsHint)
)
const sourceBookmarksHoverTip = computed(() =>
  resolvePageContextHoverTip(props.sourceBookmarksLabel, props.sourceBookmarksHint)
)

const panelRef = ref<HTMLDialogElement | null>(null)

function toggleExpanded(): void {
  if (props.disabled) {
    return
  }
  emit('update:expanded', !props.expanded)
}

function selectMode(mode: PageContextMode): void {
  if (props.disabled) {
    return
  }
  if (mode !== 'none' && !props.domain) {
    return
  }
  emit('update:mode', mode)
}

function selectSource(scope: 'all' | 'text_excerpt' | 'bookmark'): void {
  if (props.disabled) {
    return
  }
  emit('update:sourceScope', scope)
}

/** 光驱退 / Esc / 编程 close → 回写 expanded。 */
function onPanelClose(): void {
  if (props.expanded) {
    emit('update:expanded', false)
  }
}

watch(
  () => props.expanded,
  async expanded => {
    await nextTick()
    const panel = panelRef.value
    if (!panel) {
      return
    }
    if (expanded) {
      if (!panel.open) {
        panel.showModal()
      }
      return
    }
    if (panel.open) {
      panel.close()
    }
  }
)
</script>

<template>
  <div class="page-context">
    <button
      type="button"
      class="page-context__toggle"
      :class="{ 'page-context__toggle--active': hasActiveOption || props.expanded }"
      :title="props.toggleLabel"
      :aria-label="toggleAriaLabel"
      :aria-expanded="props.expanded"
      :aria-haspopup="true"
      :disabled="props.disabled"
      @click="toggleExpanded"
    >
      <AppIcon name="sliders_horizontal" size="18px" />
    </button>

    <dialog
      ref="panelRef"
      class="page-context__panel"
      closedby="any"
      :aria-label="props.toggleLabel"
      @close="onPanelClose"
    >
      <!-- 显式关闭（closedby=any 已覆盖光驱退/Esc；保留 dismiss 文案给读屏） -->
      <form method="dialog" class="page-context__dismiss">
        <button type="submit">{{ props.dismissLabel }}</button>
      </form>
      <div class="page-context__context" role="radiogroup" :aria-label="props.contextGroupLabel">
        <AppHoverTip fill align="start" :title="noneHoverTip.title" :hint="noneHoverTip.hint">
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{ 'page-context__source--on': props.mode === 'none' }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.mode === 'none'"
              :aria-label="props.noneLabel"
              :disabled="props.disabled"
              @click="selectMode('none')"
            >
              <AppIcon name="radio_unchecked" size="18px" />
              <span class="page-context__source-label">{{ props.noneLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
        <AppHoverTip fill :title="combineHoverTip.title" :hint="combineHoverTip.hint">
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{
                'page-context__source--on': props.mode === 'boost' && Boolean(props.domain),
                'page-context__source--unavailable': pageUnavailable
              }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.mode === 'boost'"
              :aria-disabled="pageUnavailable || props.disabled"
              :aria-label="
                joinAriaLabelParts(props.combineLabel, combineHintLine, resolveAriaLocale())
              "
              :disabled="props.disabled || pageUnavailable"
              @click="selectMode('boost')"
            >
              <AppIcon name="globe" size="18px" />
              <span class="page-context__source-label">{{ props.combineLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
        <AppHoverTip fill align="end" :title="onlySiteHoverTip.title" :hint="onlySiteHoverTip.hint">
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{
                'page-context__source--on': props.mode === 'restrict' && Boolean(props.domain),
                'page-context__source--unavailable': pageUnavailable
              }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.mode === 'restrict'"
              :aria-disabled="pageUnavailable || props.disabled"
              :aria-label="
                joinAriaLabelParts(props.onlySiteLabel, onlySiteHintLine, resolveAriaLocale())
              "
              :disabled="props.disabled || pageUnavailable"
              @click="selectMode('restrict')"
            >
              <AppIcon name="funnel" size="18px" />
              <span class="page-context__source-label">{{ props.onlySiteLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
      </div>

      <hr class="page-context__rule" />

      <div class="page-context__sources" role="radiogroup" :aria-label="props.sourceGroupLabel">
        <AppHoverTip
          fill
          align="start"
          :title="sourceAllHoverTip.title"
          :hint="sourceAllHoverTip.hint"
        >
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{ 'page-context__source--on': props.sourceScope === 'all' }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.sourceScope === 'all'"
              :aria-label="
                joinAriaLabelParts(props.sourceAllLabel, props.sourceAllHint, resolveAriaLocale())
              "
              :disabled="props.disabled"
              @click="selectSource('all')"
            >
              <AppIcon name="layers" size="18px" />
              <span class="page-context__source-label">{{ props.sourceAllLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
        <AppHoverTip fill :title="sourceExcerptsHoverTip.title" :hint="sourceExcerptsHoverTip.hint">
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{ 'page-context__source--on': props.sourceScope === 'text_excerpt' }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.sourceScope === 'text_excerpt'"
              :aria-label="
                joinAriaLabelParts(
                  props.sourceExcerptsLabel,
                  props.sourceExcerptsHint,
                  resolveAriaLocale()
                )
              "
              :disabled="props.disabled"
              @click="selectSource('text_excerpt')"
            >
              <AppIcon name="highlighter" size="18px" />
              <span class="page-context__source-label">{{ props.sourceExcerptsLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
        <AppHoverTip
          fill
          align="end"
          :title="sourceBookmarksHoverTip.title"
          :hint="sourceBookmarksHoverTip.hint"
        >
          <template #default="{ interestFor }">
            <button
              type="button"
              class="page-context__source"
              :class="{ 'page-context__source--on': props.sourceScope === 'bookmark' }"
              role="radio"
              :interestfor="interestFor"
              :aria-checked="props.sourceScope === 'bookmark'"
              :aria-label="
                joinAriaLabelParts(
                  props.sourceBookmarksLabel,
                  props.sourceBookmarksHint,
                  resolveAriaLocale()
                )
              "
              :disabled="props.disabled"
              @click="selectSource('bookmark')"
            >
              <AppIcon name="bookmark" size="18px" />
              <span class="page-context__source-label">{{ props.sourceBookmarksLabel }}</span>
            </button>
          </template>
        </AppHoverTip>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
/* 坐在 composer 工具条左侧；面板相对壳锚点定位（.recall-composer-shell anchor-name） */
.page-context {
  position: static;
  flex-shrink: 0;
  width: auto;
  margin: 0;
  padding: 0;
}

.page-context__toggle {
  position: relative;
  z-index: calc(var(--z-base) + 5);
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius);

  /* idle 亦吃 accent，随强调色预设切换（非中性灰） */
  color: var(--accent);
  background: transparent;
  cursor: pointer;
  font: inherit;
  transition:
    background-color var(--motion-duration-short) var(--motion-easing-emphasized),
    color var(--motion-duration-short) var(--motion-easing-emphasized);
}

.page-context__toggle--active {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.page-context__toggle:hover:not(:disabled) {
  color: var(--accent-hover);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.page-context__toggle--active:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}

/* disabled 置末：保留原色相 + 蒙版滤镜（批 V5.1 · 取代中性灰） */
.page-context__toggle:disabled {
  filter: var(--disabled-filter);
  cursor: default;
}

.page-context__toggle:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.page-context__toggle--active:focus-visible {
  outline-color: var(--accent);
}

@media (prefers-reduced-motion: reduce) {
  .page-context__toggle {
    transition: none;
  }
}

.page-context__panel {
  /* 禁 inset:auto 冲掉锚点（与 Accent 下拉同根因） */
  inset: auto anchor(right) calc(anchor(top) + var(--space-2xs)) anchor(left);
  gap: var(--space-xs);
  width: auto;
  max-width: none;

  /* 重置 UA dialog 居中；贴 composer 壳顶缘全宽 */
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  color: inherit;
  background: var(--surface-card);
  position-anchor: --recall-composer-shell;
  box-shadow: var(--shadow-menu);
}

/* 基座禁 display；仅 [open] 设 flex（与 AppModal / popover-dialog-base-display 契约一致） */
.page-context__panel[open] {
  display: flex;
  flex-direction: column;
}

.page-context__panel::backdrop {
  background: var(--overlay-scrim);
}

.page-context__dismiss {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
  overflow: hidden;
  clip-path: inset(50%);
}

.page-context__context {
  display: flex;
  gap: var(--space-xs);
}

.page-context__rule {
  height: 1px;
  margin: var(--space-2xs) 0;
  border: 0;
  background: var(--border);
}

.page-context__sources {
  display: flex;
  gap: var(--space-xs);
}

.page-context__source {
  /* 选项 icon 常态 accent；标签字色仍 muted（--app-icon-color，禁 :deep） */
  --app-icon-color: var(--accent);

  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  justify-content: center;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  margin: 0;
  padding: var(--space-sm) var(--space-xs);
  border: 0;
  border-radius: var(--radius-lg);
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface) 4%, transparent);
  cursor: pointer;
  font: inherit;
}

.page-context__source-label {
  max-width: 100%;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-medium);
  line-height: var(--leading-tight);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.page-context__source:hover:not(:disabled, .page-context__source--unavailable) {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 8%, transparent);
}

.page-context__source--on {
  --app-icon-color: var(--accent);

  color: var(--on-surface);
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-card));
}

.page-context__source--on:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 22%, var(--surface-card));
}

.page-context__source:disabled,
.page-context__source--unavailable {
  /* unavailable 与 disabled 同蒙版口径（不可用态） */
  filter: var(--disabled-filter);
  cursor: default;
}

.page-context__source--unavailable:hover {
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface) 4%, transparent);
}

.page-context__source:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.page-context__source--on:focus-visible {
  outline-color: var(--accent);
}
</style>
