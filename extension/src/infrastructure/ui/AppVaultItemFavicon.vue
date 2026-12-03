<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { getChromeFaviconUrl } from '@/infrastructure/browser/chrome-favicon'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'

defineOptions({ name: 'AppVaultItemFavicon' })

const props = defineProps<{
  /** 源页 URL（Chrome `/_favicon/` 缓存） */
  pageUrl: string
  /** favicon 加载失败时的 Lucide 回退图标 */
  fallbackIcon: AppIconName
  /**
   * 可选类型角标（favicon 右下角）。
   * 仅 favicon 成功加载时叠角标；走 fallback 时不叠（fallback 本身即类型图标）。
   */
  typeBadgeIcon?: AppIconName
}>()

const faviconBroken = ref(false)

const faviconUrl = computed(() => getChromeFaviconUrl(props.pageUrl, 32))

/** favicon 可用且传入角标时才叠类型角标 */
const showTypeBadge = computed(() => Boolean(props.typeBadgeIcon) && !faviconBroken.value)

watch(
  () => props.pageUrl,
  () => {
    faviconBroken.value = false
  }
)
</script>

<template>
  <span class="app-vault-item-favicon">
    <img
      v-if="!faviconBroken"
      class="lib-item-favicon"
      :src="faviconUrl"
      alt=""
      width="16"
      height="16"
      loading="lazy"
      decoding="async"
      @error="faviconBroken = true"
    />
    <AppIcon v-else :name="props.fallbackIcon" size="20px" />
    <span
      v-if="showTypeBadge && props.typeBadgeIcon"
      class="app-vault-item-favicon__badge"
      aria-hidden="true"
    >
      <AppIcon :name="props.typeBadgeIcon" size="11px" />
    </span>
  </span>
</template>

<style scoped>
.app-vault-item-favicon {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
  width: 16px;
  height: 16px;
}

/* 类型角标：约 16px 圆底叠在 favicon 右下；不参与可访问名 */
.app-vault-item-favicon__badge {
  position: absolute;
  right: -6px;
  bottom: -6px;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  color: var(--on-surface);
  background: var(--surface);
  pointer-events: none;
}
</style>
