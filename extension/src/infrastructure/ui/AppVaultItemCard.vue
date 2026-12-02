<script setup lang="ts">
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import '@/infrastructure/ui/vault-item-card-content.css'

defineOptions({ name: 'AppVaultItemCard' })

const props = withDefaults(
  defineProps<{
    /** 非多选模式下的跳转链接（由 @activate 侧处理打开） */
    href?: string | undefined
    /** 可激活用 aria-label（标题文本；role=button 所需）。完整真相走悬浮详情卡，不挂原生 title。 */
    activateAriaLabel?: string | undefined
    /** detail export 多选模式 */
    detailExportActive?: boolean
    detailExportSelected?: boolean
    /** 虚拟列表行内填满高度（书签树） */
    fillHeight?: boolean
    /** 悬浮详情锚定本卡：边框 + 底色强调（注意力聚焦） */
    hoverFocusActive?: boolean
  }>(),
  {
    fillHeight: false,
    hoverFocusActive: false
  }
)

const emit = defineEmits<{
  activate: [event: MouseEvent | KeyboardEvent]
}>()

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
  <div
    class="app-vault-item-card"
    :class="{
      'app-vault-item-card--fill': props.fillHeight,
      'app-vault-item-card--detail-export': props.detailExportActive === true,
      'app-vault-item-card--selected':
        props.detailExportActive === true && props.detailExportSelected === true,
      'app-vault-item-card--hover-focus': props.hoverFocusActive === true
    }"
    role="group"
  >
    <div
      class="app-vault-item-card__body"
      :class="{
        'app-vault-item-card__body--interactive':
          props.detailExportActive === true || Boolean(props.href)
      }"
      role="button"
      :aria-label="props.activateAriaLabel || undefined"
      :aria-pressed="
        props.detailExportActive === true ? props.detailExportSelected === true : undefined
      "
      :tabindex="props.detailExportActive || props.href ? 0 : undefined"
      @click="handleSurfaceActivate"
      @auxclick="handleSurfaceAuxclick"
      @keydown="handleSurfaceKeydown"
    >
      <span
        v-if="props.detailExportActive && props.detailExportSelected"
        class="app-vault-item-card__selected-mark"
        aria-hidden="true"
      >
        <AppIcon name="check_circle" size="16px" />
      </span>

      <!-- 标题区 + 操作（space-between）；附注/时间下沉悬浮卡 -->
      <div class="lib-item-row lib-item-row--split">
        <div class="lib-item-row__start">
          <span v-if="$slots.leading" class="app-vault-item-card__leading">
            <slot name="leading" />
          </span>
          <div class="app-vault-item-card__title">
            <slot name="title" />
          </div>
        </div>
        <div
          v-if="$slots.actions && props.detailExportActive !== true"
          class="lib-item-row__end lib-item-actions"
          @click.stop
          @keydown.stop
        >
          <slot name="actions" />
        </div>
      </div>

      <!-- 页脚：域名等来源短标识 -->
      <div v-if="$slots.footer" class="lib-item-row lib-item-row--split lib-item-row--footer">
        <div class="lib-item-row__start">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 指针设备：操作钮默认隐藏，悬停或键盘聚焦条目时显示 */
@media (hover: hover) {
  .app-vault-item-card__body > .lib-item-row--split:first-of-type {
    position: relative;
  }

  .lib-item-actions {
    position: absolute;
    top: 0;
    right: 0;
    z-index: 1;
    height: 100%;
    margin: 0;
    padding-left: var(--space-sm);
    background: linear-gradient(
      270deg,
      var(--surface) 55%,
      color-mix(in srgb, var(--surface) 88%, transparent) 100%
    );
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
  }

  .app-vault-item-card:hover .lib-item-actions,
  .app-vault-item-card:focus-within .lib-item-actions {
    opacity: 1;
    pointer-events: auto;
  }

  .app-vault-item-card:hover .lib-item-actions {
    background: linear-gradient(
      270deg,
      var(--surface-chrome) 55%,
      color-mix(in srgb, var(--surface-chrome) 88%, transparent) 100%
    );
  }

  .app-vault-item-card--detail-export.app-vault-item-card--selected .lib-item-actions {
    background: linear-gradient(
      270deg,
      var(--surface-accent-soft) 55%,
      color-mix(in srgb, var(--surface-accent-soft) 88%, transparent) 100%
    );
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-vault-item-card__body {
    transition: none;
  }

  .lib-item-actions {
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
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  box-sizing: border-box;
  width: 100%;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
  transition:
    background var(--motion-duration-short) var(--motion-easing-standard),
    border-color var(--motion-duration-short) var(--motion-easing-standard);
  overflow: hidden;
}

/* 首行与单行标题对齐；悬浮操作层 height:100% 贴齐，见 BOOKMARK_VAULT_ROW_HEIGHT=71 */
.app-vault-item-card__body > .lib-item-row--split:first-of-type {
  min-height: calc(var(--text-body) * var(--leading-snug));
}

/* 短内容时页脚贴底，与多行卡对齐（fill 行高时生效） */
.app-vault-item-card__body > .lib-item-row--footer {
  margin-top: auto;
}

.app-vault-item-card__body--interactive {
  cursor: pointer;
}

.app-vault-item-card:hover .app-vault-item-card__body {
  background: var(--surface-chrome);
}

/* 悬浮详情锚定：描边 + 底色强调（弱于多选选中） */
.app-vault-item-card--hover-focus .app-vault-item-card__body {
  border-color: var(--border-strong);
  background: var(--surface-chrome);
}

.app-vault-item-card--detail-export.app-vault-item-card--selected .app-vault-item-card__body {
  border-color: var(--accent);
  background: var(--surface-accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.app-vault-item-card--detail-export.app-vault-item-card--selected:hover .app-vault-item-card__body {
  background: var(--surface-accent-soft);
}

/* 选择器需压过 selected 的 inset accent shadow（同权时靠后胜出） */
.app-vault-item-card .app-vault-item-card__body:focus-visible {
  /* 内嵌焦点环：不出 border-box，避免被虚拟列表 overflow:auto 裁切 */
  outline: 2px solid transparent; /* forced-colors：box-shadow 被抑时仍可见 */
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.app-vault-item-card__selected-mark {
  position: absolute;
  top: var(--space-xs);
  right: var(--space-xs);
  z-index: 1;
  display: inline-flex;
  color: var(--yiveno-semantic-success);
  pointer-events: none;
}

.app-vault-item-card__leading {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 20px;
  height: 20px;
  color: var(--accent);
}

.app-vault-item-card__title {
  flex: 1 1 auto;
  min-width: 0;
}

.lib-item-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2xs);
}

/* 操作钮缩至首行高度，避免 40×40 覆盖层溢出单行卡 */
.lib-item-actions :deep(.app-icon-button) {
  width: 20px;
  height: 20px;
}
</style>
