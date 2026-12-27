<script setup lang="ts">
/**
 * 官网语言切换：popover=auto + popovertarget（Baseline 跨浏览器）。
 * 定位：优先 CSS anchor；不支持时用触发器 getBoundingClientRect 写入自定义属性降级。
 * aria-expanded 跟 popover toggle 同步；光驱退 / Esc 由浏览器承担。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { t } from '../i18n/t'
import {
  getWebsiteEffectiveUiLocale,
  readWebsiteUiLocalePreference,
  writeWebsiteUiLocalePreference,
  type WebsiteUiLocaleId,
  type WebsiteUiLocalePreference
} from '../i18n/locale'

defineOptions({ name: 'WebsiteLanguageSwitcher' })

withDefaults(
  defineProps<{
    /** 菜单展开方向：页脚用 above，避免贴视口底被裁切 */
    menuPlacement?: 'below' | 'above'
  }>(),
  { menuPlacement: 'below' }
)

/** 菜单选项：本语种自指标签（不随 UI 语言改写，便于认出） */
const LOCALE_OPTIONS: ReadonlyArray<{ id: WebsiteUiLocaleId; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'zh_CN', label: '中文' }
]

const MENU_ID = 'yiveno-site-lang-menu'

/**
 * SSR / 首帧 hydration 稳定回落：preference=system、effective=en、anchor=fallback。
 * onMounted 再读 localStorage / CSS.supports，避免 SSR HTML 与客户端首帧不一致。
 */
const hydrated = ref(false)
const preference = ref<WebsiteUiLocalePreference>('system')
const open = ref(false)
const menuEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)
const anchorMode = ref<'css' | 'fallback'>('fallback')
const effective = computed(() =>
  hydrated.value ? getWebsiteEffectiveUiLocale(preference.value) : 'en'
)
/** 触发器短码（B · globe + 语言短码）；菜单选项仍用全称（C） */
const triggerLabel = computed(() => (effective.value === 'zh_CN' ? 'ZH' : 'EN'))

/** 是否可用 CSS anchor()（扩展面 148 必有；官网须降级）。 */
function cssAnchorSupported(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    ? CSS.supports('top', 'anchor(bottom)')
    : false
}

function applyAnchorFallbackPosition(): void {
  const root = rootEl.value
  const trigger = triggerEl.value
  const menu = menuEl.value
  if (!root || !trigger || !menu || anchorMode.value === 'css') {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const gap = 4
  const placement = root.dataset.placement === 'above' ? 'above' : 'below'
  if (placement === 'above') {
    root.style.setProperty('--site-lang-menu-top', 'auto')
    root.style.setProperty(
      '--site-lang-menu-bottom',
      `${Math.max(0, window.innerHeight - rect.top + gap)}px`
    )
  } else {
    root.style.setProperty('--site-lang-menu-top', `${rect.bottom + gap}px`)
    root.style.setProperty('--site-lang-menu-bottom', 'auto')
  }
  root.style.setProperty(
    '--site-lang-menu-right',
    `${Math.max(0, window.innerWidth - rect.right)}px`
  )
}

function clearAnchorFallbackPosition(): void {
  const root = rootEl.value
  if (!root) {
    return
  }
  root.style.removeProperty('--site-lang-menu-top')
  root.style.removeProperty('--site-lang-menu-bottom')
  root.style.removeProperty('--site-lang-menu-right')
}

onMounted(() => {
  preference.value = readWebsiteUiLocalePreference()
  anchorMode.value = cssAnchorSupported() ? 'css' : 'fallback'
  hydrated.value = true
})

onUnmounted(() => {
  clearAnchorFallbackPosition()
})

function onMenuToggle(event: Event): void {
  const toggle = event as ToggleEvent
  open.value = toggle.newState === 'open'
  if (open.value) {
    applyAnchorFallbackPosition()
  } else {
    clearAnchorFallbackPosition()
  }
}

/** 显式选 en / zh_CN；首访默认仍是 system */
function pick(locale: WebsiteUiLocaleId): void {
  menuEl.value?.hidePopover()
  if (preference.value === locale) {
    return
  }
  writeWebsiteUiLocalePreference(locale)
  preference.value = locale
  window.location.reload()
}
</script>

<template>
  <div
    ref="rootEl"
    class="site-lang"
    :data-effective="effective"
    :data-open="open ? 'true' : 'false'"
    :data-placement="menuPlacement"
    :data-anchor="anchorMode"
  >
    <button
      ref="triggerEl"
      type="button"
      class="site-lang__trigger"
      :popovertarget="MENU_ID"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :aria-controls="MENU_ID"
      :aria-label="`${t('nav.language')}: ${triggerLabel}`"
    >
      <span class="site-lang__icon" aria-hidden="true">
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6" />
          <path
            d="M3.5 12h17M12 3.5c2.5 2.8 3.8 5.6 3.8 8.5S14.5 17.7 12 20.5C9.5 17.7 8.2 14.9 8.2 12S9.5 6.3 12 3.5Z"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <span class="site-lang__current" aria-hidden="true">{{ triggerLabel }}</span>
      <span class="site-lang__chevron" aria-hidden="true">
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M2.5 4.25 6 8l3.5-3.75"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </span>
    </button>

    <div
      :id="MENU_ID"
      ref="menuEl"
      class="site-lang__menu"
      popover="auto"
      role="listbox"
      :aria-label="t('nav.language')"
      @toggle="onMenuToggle"
    >
      <p class="site-lang__menu-heading" aria-hidden="true">{{ t('nav.language') }}</p>
      <ul class="site-lang__list">
        <li v-for="opt in LOCALE_OPTIONS" :key="opt.id">
          <button
            type="button"
            class="site-lang__option"
            role="option"
            :aria-selected="effective === opt.id"
            :data-selected="effective === opt.id ? 'true' : 'false'"
            @click="pick(opt.id)"
          >
            {{ opt.label }}
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.site-lang {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.site-lang__trigger {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-2xs) 2px;
  border: 0;
  background: transparent;
  color: var(--nav-muted);
  font: inherit;
  font-size: var(--text-meta);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.01em;
  line-height: var(--leading-tight);
  cursor: pointer;
}

.site-lang__trigger:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--radius-2xs);
}

.site-lang__trigger:hover,
.site-lang__trigger:focus-visible,
.site-lang[data-open='true'] .site-lang__trigger {
  color: var(--nav-fg);
}

:global(body[data-chrome='home'][data-nav-over-hero='true']) .site-lang__trigger:focus-visible {
  outline-color: var(--on-accent);
}

.site-lang__icon {
  display: inline-flex;
  flex-shrink: 0;
  opacity: 0.9;
}

.site-lang__chevron {
  display: inline-flex;
  opacity: 0.7;
  transition: transform var(--motion-duration-short) var(--motion-easing-standard);
}

.site-lang[data-open='true'] .site-lang__chevron {
  transform: rotate(180deg);
}

/* 浮层始终纸面底：深/浅顶栏背后都可读（对齐参考站 LANGUAGE 卡片）
 * 开合：popover=auto + popovertarget（Baseline）
 * 定位：优先 CSS anchor；无 anchor 时用 --site-lang-menu-*（JS 写入）fixed 降级 */
.site-lang__menu {
  margin: 0;
  inset: auto;
  top: var(--site-lang-menu-top, auto);
  right: var(--site-lang-menu-right, auto);
  bottom: var(--site-lang-menu-bottom, auto);
  left: auto;
  z-index: calc(var(--z-nav) + 5);
  min-width: 11.5rem;
  padding: var(--space-sm) var(--space-xs) var(--space-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-raised);
  box-shadow: var(--shadow-ink-md);
  color: var(--on-surface);
}

@supports (top: anchor(bottom)) {
  .site-lang__menu {
    position-anchor: auto;
    top: calc(anchor(bottom) + var(--space-xs));
    right: anchor(right);
    bottom: auto;
  }

  .site-lang[data-placement='above'] .site-lang__menu {
    top: auto;
    bottom: calc(anchor(top) + var(--space-xs));
  }
}

.site-lang__menu-heading {
  margin: 0 var(--space-xs) var(--space-xs);
  font-family: var(--font-sans);
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
}

.site-lang__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
}

.site-lang__option {
  display: block;
  width: 100%;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--text-body);
  font-weight: 450;
  text-align: left;
  cursor: pointer;
}

.site-lang__option:hover,
.site-lang__option:focus-visible {
  background: color-mix(in srgb, var(--sage) 14%, transparent);
}

.site-lang__option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.site-lang__option[data-selected='true'] {
  background: color-mix(in srgb, var(--sage) 22%, transparent);
  font-weight: var(--font-weight-semibold);
}
</style>
