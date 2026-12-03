<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { getChromeFaviconUrl } from '@/infrastructure/browser/chrome-favicon'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'

defineOptions({ name: 'AppVaultItemFavicon' })

const props = withDefaults(
  defineProps<{
    /** 源页 URL（Chrome `/_favicon/` 缓存） */
    pageUrl: string
    /** favicon 加载失败时的 Lucide 回退图标 */
    fallbackIcon: AppIconName
    /** 显示边长（px）；由调用方控制（列表 leading / 页脚来源行） */
    size?: number
  }>(),
  {
    size: 16
  }
)

const faviconBroken = ref(false)

const faviconUrl = computed(() => getChromeFaviconUrl(props.pageUrl, 32))

const sizePx = computed(() => `${props.size}px`)

watch(
  () => props.pageUrl,
  () => {
    faviconBroken.value = false
  }
)
</script>

<template>
  <span class="app-vault-item-favicon" :style="{ width: sizePx, height: sizePx }">
    <img
      v-if="!faviconBroken"
      class="app-vault-item-favicon__img"
      :src="faviconUrl"
      alt=""
      :width="props.size"
      :height="props.size"
      loading="lazy"
      decoding="async"
      @error="faviconBroken = true"
    />
    <AppIcon v-else :name="props.fallbackIcon" :size="sizePx" />
  </span>
</template>

<style scoped>
.app-vault-item-favicon {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  align-items: center;
}

.app-vault-item-favicon__img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: var(--radius-xs);
  object-fit: contain;
}
</style>
