<script setup lang="ts">
import { computed } from 'vue'

import AppIcon from '@/ui/icons/AppIcon.vue'
import '@/ui/vault-item-card-content.css'

defineOptions({ name: 'AppVaultItemCard' })

const props = withDefaults(
  defineProps<{
    /** 非多选模式下的跳转链接（由 @activate 侧处理打开） */
    href?: string | undefined
    /**
     * 主激活钮 aria-label（标题/摘录瘦身摘要；role=button 所需）。
     * 完整真相走悬浮详情卡，不挂原生 title。
     */
    activateAriaLabel?: string | undefined
    /** detail export 多选模式 */
    detailExportActive?: boolean
    detailExportSelected?: boolean
    /** 虚拟列表行内填满高度（书签树） */
    fillHeight?: boolean
    /** 悬浮详情锚定本卡：边框 + 底色强调（注意力聚焦） */
    hoverFocusActive?: boolean
    /**
     * 条目类型 paint（颜色/左轨等）；三 tab 几何同构，禁止靠 leading icon 区分。
     * 未传则无类型 paint（如文件夹行不用本卡）。
     */
    itemKind?: 'bookmark' | 'text_excerpt' | null
    /**
     * 树内嵌入：主激活钮不占 Tab 停（由 treeitem roving tabindex 承接焦点）。
     * 焦点落在树行时仍经 :focus-within 显示卡片外环。
     */
    treeEmbedded?: boolean
  }>(),
  {
    fillHeight: false,
    hoverFocusActive: false,
    itemKind: null,
    treeEmbedded: false
  }
)

const emit = defineEmits<{
  activate: [event: MouseEvent | KeyboardEvent]
}>()

const isInteractive = computed(() => props.detailExportActive === true || Boolean(props.href))

const activateTabIndex = computed(() => {
  if (!isInteractive.value) {
    return undefined
  }
  // 树内由 treeitem 承接 roving tabindex，避免双 Tab 停
  return props.treeEmbedded ? -1 : 0
})

function handleSurfaceActivate(event: MouseEvent): void {
  emit('activate', event)
}

/** 中键（button === 1）激活；右键保留上下文菜单。 */
function handleSurfaceAuxclick(event: MouseEvent): void {
  if (event.button !== 1) {
    return
  }
  emit('activate', event)
}

function handleSurfaceKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  event.preventDefault()
  emit('activate', event)
}
</script>

<template>
  <!--
    AUD-05：article 壳 + 铺满底层的主激活 button；
    已提炼签 / 右侧操作与主激活同级，零 button 嵌套。
  -->
  <article
    class="app-vault-item-card"
    :class="{
      'app-vault-item-card--fill': props.fillHeight,
      'app-vault-item-card--detail-export': props.detailExportActive === true,
      'app-vault-item-card--selected':
        props.detailExportActive === true && props.detailExportSelected === true,
      'app-vault-item-card--hover-focus': props.hoverFocusActive === true,
      'app-vault-item-card--excerpt': props.itemKind === 'text_excerpt',
      'app-vault-item-card--bookmark': props.itemKind === 'bookmark',
      'app-vault-item-card--interactive': isInteractive
    }"
  >
    <div class="app-vault-item-card__body">
      <button
        v-if="isInteractive"
        type="button"
        class="app-vault-item-card__activate"
        :role="props.detailExportActive === true ? 'checkbox' : undefined"
        :aria-label="props.activateAriaLabel || undefined"
        :aria-checked="
          props.detailExportActive === true ? props.detailExportSelected === true : undefined
        "
        :tabindex="activateTabIndex"
        @click="handleSurfaceActivate"
        @auxclick="handleSurfaceAuxclick"
        @keydown="handleSurfaceKeydown"
      />

      <div class="app-vault-item-card__content">
        <!--
          编辑态：Telegram 式圆形对号，锚定页脚来源 favicon 位（左下）；
          overlay 不占流式宽 → 模式切换零跳位；aria 仍在主激活 checkbox。
        -->
        <span
          v-if="props.detailExportActive === true"
          class="app-vault-item-card__selected-mark"
          :class="{
            'app-vault-item-card__selected-mark--on': props.detailExportSelected === true
          }"
          aria-hidden="true"
        >
          <AppIcon
            v-if="props.detailExportSelected === true"
            class="app-vault-item-card__selected-check"
            name="check"
            size="10px"
          />
        </span>

        <!-- 标题区；操作绝对定位不占行高（触控 28px 零重排） -->
        <div class="lib-item-row lib-item-row--split">
          <div class="lib-item-row__start">
            <span v-if="$slots.leading" class="app-vault-item-card__leading">
              <slot name="leading" />
            </span>
            <div class="app-vault-item-card__title">
              <slot name="title" />
            </div>
            <div v-if="$slots.badge" class="app-vault-item-card__badge" @click.stop @keydown.stop>
              <slot name="badge" />
            </div>
          </div>
        </div>

        <!-- 页脚：域名等来源短标识 -->
        <div v-if="$slots.footer" class="lib-item-row lib-item-row--split lib-item-row--footer">
          <div class="lib-item-row__start">
            <slot name="footer" />
          </div>
        </div>
      </div>

      <div
        v-if="$slots.actions && props.detailExportActive !== true"
        class="lib-item-actions"
        @click.stop
        @keydown.stop
      >
        <slot name="actions" />
      </div>
    </div>
  </article>
</template>

<style scoped>
/*
 * 指针设备：右侧按实际操作项占位（不盖标题/标记）；内容默认隐，悬停/聚焦从右滑入+淡入。
 * 位移经 CSS 变量写在非交互选择器上（浮层入场例外 · 产品文档 §3）；避 stylelint 交互态 transform。
 * 操作层 position:absolute：触控目标 28px 不抬高首行，虚拟列表行高仍 71。
 */
@media (hover: hover) {
  .lib-item-actions {
    --vault-actions-shift: 8px;
    --vault-actions-opacity: 0;

    opacity: var(--vault-actions-opacity);
    pointer-events: none;
    transform: translateX(var(--vault-actions-shift));
    transition:
      opacity 160ms var(--motion-easing-standard),
      transform 160ms var(--motion-easing-standard);
  }

  .app-vault-item-card:hover .lib-item-actions,
  .app-vault-item-card:focus-within .lib-item-actions {
    --vault-actions-shift: 0;
    --vault-actions-opacity: 1;

    pointer-events: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-vault-item-card__body {
    transition: none;
  }

  .lib-item-actions {
    --vault-actions-shift: 0;

    transition: none;
  }
}

.app-vault-item-card {
  position: relative;
  min-width: 0;
}

.app-vault-item-card--fill,
.app-vault-item-card--fill .app-vault-item-card__body {
  height: 100%;
}

.app-vault-item-card__body {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
  transition:
    background var(--motion-duration-short) var(--motion-easing-standard),
    border-color var(--motion-duration-short) var(--motion-easing-standard),
    box-shadow var(--motion-duration-short) var(--motion-easing-standard);
  overflow: hidden;
}

/* 类型 paint：摘录 ≤1px 左轨 accent；书签无轨（同底同描边，几何三 tab 一致） */
.app-vault-item-card--excerpt .app-vault-item-card__body {
  box-shadow: inset 1px 0 0 color-mix(in srgb, var(--accent) 55%, var(--border));
}

.app-vault-item-card--bookmark .app-vault-item-card__body {
  box-shadow: none;
}

.app-vault-item-card__content {
  position: relative;
  z-index: calc(var(--z-base) + 1);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  box-sizing: border-box;
  height: 100%;
  padding: var(--space-sm);
  pointer-events: none;
}

.app-vault-item-card__badge {
  flex-shrink: 0;
  pointer-events: auto;
}

/* 铺满卡片底层的主激活命中层（无可见文案；名走 aria-label） */
.app-vault-item-card__activate {
  position: absolute;
  inset: 0;
  z-index: var(--z-base);
  margin: 0;
  padding: 0;
  border: none;
  border-radius: inherit;
  background: transparent;
  cursor: pointer;
  appearance: none;
}

.app-vault-item-card--interactive {
  cursor: pointer;
}

/* 首行与单行标题对齐；悬浮操作层绝对贴齐，见 BOOKMARK_VAULT_ROW_HEIGHT=71 */
.app-vault-item-card__content > .lib-item-row--split:first-of-type {
  min-height: calc(var(--text-body) * var(--leading-snug));
}

/* 短内容时页脚贴底，与多行卡对齐（fill 行高时生效） */
.app-vault-item-card__content > .lib-item-row--footer {
  margin-top: auto;
}

.app-vault-item-card:hover .app-vault-item-card__body {
  background: var(--surface-chrome);
}

/* 悬浮详情锚定：描边 + 底色强调（弱于多选选中）；摘录保留类型左轨 */
.app-vault-item-card--hover-focus .app-vault-item-card__body {
  border-color: var(--border-strong);
  background: var(--surface-chrome);
}

.app-vault-item-card--hover-focus.app-vault-item-card--excerpt .app-vault-item-card__body {
  box-shadow: inset 1px 0 0 color-mix(in srgb, var(--accent) 55%, var(--border));
}

.app-vault-item-card--detail-export.app-vault-item-card--selected .app-vault-item-card__body {
  border-color: var(--accent);
  background: var(--surface-accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.app-vault-item-card--detail-export.app-vault-item-card--selected.app-vault-item-card--excerpt
  .app-vault-item-card__body {
  box-shadow:
    inset 1px 0 0 color-mix(in srgb, var(--accent) 55%, var(--border)),
    inset 0 0 0 1px var(--accent);
}

.app-vault-item-card--detail-export.app-vault-item-card--selected:hover .app-vault-item-card__body {
  background: var(--surface-accent-soft);
}

/*
 * 键盘聚焦主激活钮（或树内 focus-within）时卡片外环可见。
 * 内嵌焦点环：不出 border-box，避免被虚拟列表 overflow:auto 裁切。
 */
.app-vault-item-card:has(.app-vault-item-card__activate:focus-visible) .app-vault-item-card__body {
  outline: 2px solid transparent; /* forced-colors：box-shadow 被抑时仍可见 */
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.app-vault-item-card--excerpt:has(.app-vault-item-card__activate:focus-visible)
  .app-vault-item-card__body {
  box-shadow:
    inset 1px 0 0 color-mix(in srgb, var(--accent) 55%, var(--border)),
    inset 0 0 0 2px var(--focus-ring);
}

/*
 * Telegram 式多选：空圆 / 对号同位锚定页脚来源 favicon（14px · 左下）。
 * absolute overlay → 不遮标题、模式切换零跳位；页脚 favicon 仅视觉隐藏保槽位。
 */
.app-vault-item-card__selected-mark {
  position: absolute;
  bottom: var(--space-sm);
  left: var(--space-sm);
  z-index: calc(var(--z-base) + 1);
  display: inline-flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--border-control);
  border-radius: var(--radius-full);
  color: transparent;
  background: var(--surface);
  pointer-events: none;
}

.app-vault-item-card__selected-mark--on {
  border-color: var(--accent);
  color: var(--on-accent);
  background: var(--accent);
}

.app-vault-item-card__selected-check {
  display: block;
  flex-shrink: 0;
}

/* 操作模式：盖住页脚 favicon / 手动录入 icon，槽位几何不变（visibility 保占位） */
.app-vault-item-card--detail-export :deep(.lib-item-source-row__origin .app-vault-item-favicon),
.app-vault-item-card--detail-export
  :deep(.lib-item-source-row__origin .lib-item-source-row__manual-icon) {
  visibility: hidden;
}

/* 尺寸由槽位内容决定（混排类型位 24px / 书签树 favicon 等） */
.app-vault-item-card__leading {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  color: var(--accent);
}

.app-vault-item-card__title {
  flex: 1 1 auto;
  min-width: 0;
}

.lib-item-actions {
  position: absolute;
  top: var(--space-sm);
  right: var(--space-sm);
  z-index: calc(var(--z-base) + 2);
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
  pointer-events: auto;
}

/*
 * AUD-05 触控：右侧图标钮 ≥28px（无 28 的 space token；间距仍走 --space-*）。
 * 绝对定位 → 不抬高首行 / 不改 BOOKMARK_VAULT_ROW_HEIGHT=71 列表节奏。
 */
.lib-item-actions :deep(.app-icon-button) {
  width: 28px;
  height: 28px;
}
</style>
