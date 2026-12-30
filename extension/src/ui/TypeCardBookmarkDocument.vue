<script setup lang="ts">
import { computed, toRef } from 'vue'

import AppVaultItemFavicon from '@/ui/AppVaultItemFavicon.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { useBookmarkOgPreviewCard } from '@/ui/use-bookmark-og-preview-card'
import type { TypeCardSurfaceMode } from '@/ui/type-card-form-types'
import VaultHighlightText from '@/ui/VaultHighlightText.vue'

defineOptions({ name: 'TypeCardBookmarkDocument' })

const props = withDefaults(
  defineProps<{
    mode?: TypeCardSurfaceMode | undefined
    pageUrl?: string | undefined
    title: string
    titleHref?: string | null | undefined
    domain?: string | undefined
    savedAtLabel?: string | undefined
    savedAtDatetime?: string | undefined
    savedAtTitle?: string | undefined
    previewObjectUrl?: string | null | undefined
    ownerId?: string | undefined
    memoryItemId?: string | undefined
    matchClue?: string | undefined
    detailExportActive?: boolean | undefined
    detailExportSelected?: boolean | undefined
    titleLinkAriaLabel?: string | undefined
    highlightTerms?: readonly string[] | undefined
  }>(),
  {
    mode: 'library',
    highlightTerms: () => []
  }
)

const emit = defineEmits<{
  titleLinkClick: [event: MouseEvent]
  titleLinkAuxclick: [event: MouseEvent]
}>()

const internalPreviewUrl = useBookmarkOgPreviewCard({
  enabled: computed(
    () =>
      props.previewObjectUrl == null && Boolean(props.ownerId?.trim() && props.memoryItemId?.trim())
  ),
  ownerId: toRef(props, 'ownerId'),
  memoryItemId: toRef(props, 'memoryItemId')
})

const resolvedPreviewObjectUrl = computed(() => props.previewObjectUrl ?? internalPreviewUrl.value)
</script>

<template>
  <div class="type-card-bookmark-doc" :class="`type-card-bookmark-doc--mode-${mode}`">
    <div class="type-card-bookmark-doc__preview">
      <img
        v-if="resolvedPreviewObjectUrl"
        class="type-card-bookmark-doc__preview-img"
        :src="resolvedPreviewObjectUrl"
        alt=""
        width="96"
        height="72"
        loading="lazy"
        decoding="async"
      />
      <span v-else class="type-card-bookmark-doc__preview-tray" aria-hidden="true">
        <AppVaultItemFavicon
          v-if="pageUrl"
          :page-url="pageUrl"
          fallback-icon="bookmark"
          :size="28"
        />
        <AppIcon v-else name="bookmark" size="28px" />
      </span>
      <span
        v-if="detailExportActive && mode === 'library'"
        class="type-card-select-mark type-card-select-mark--preview"
        :class="{ 'type-card-select-mark--on': detailExportSelected }"
        aria-hidden="true"
      >
        <AppIcon v-if="detailExportSelected" name="check" size="12px" />
      </span>
    </div>
    <div class="type-card-bookmark-doc__main">
      <div class="type-card-bookmark-doc__title-row">
        <slot v-if="$slots.title" name="title" />
        <a
          v-else-if="titleHref"
          class="type-card-bookmark-doc__title type-card-bookmark-doc__title--link"
          :href="titleHref"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="titleLinkAriaLabel || undefined"
          @click="emit('titleLinkClick', $event)"
          @auxclick="emit('titleLinkAuxclick', $event)"
        >
          <VaultHighlightText :text="title" :terms="highlightTerms" />
        </a>
        <p v-else class="type-card-bookmark-doc__title">
          <VaultHighlightText :text="title" :terms="highlightTerms" />
        </p>
        <slot name="titleTrailing" />
      </div>
      <div v-if="mode === 'library'" class="type-card-bookmark-doc__meta-row">
        <span class="type-card-bookmark-doc__origin">
          <AppIcon
            name="bookmark"
            size="14px"
            class="type-card-bookmark-doc__origin-icon"
            aria-hidden="true"
          />
          <p v-if="domain" class="type-card-bookmark-doc__origin-domain">
            <VaultHighlightText :text="domain" :terms="highlightTerms" />
          </p>
        </span>
        <time
          v-if="savedAtLabel"
          class="type-card-bookmark-doc__saved"
          :datetime="savedAtDatetime"
          :title="savedAtTitle || undefined"
          >{{ savedAtLabel }}</time
        >
      </div>
      <div
        v-else-if="mode === 'recall' && (domain || savedAtLabel || $slots.domain)"
        class="type-card-bookmark-doc__meta-row type-card-bookmark-doc__meta-row--recall"
      >
        <span class="type-card-bookmark-doc__origin">
          <AppIcon
            name="bookmark"
            size="12px"
            class="type-card-bookmark-doc__origin-icon"
            aria-hidden="true"
          />
          <p v-if="domain || $slots.domain" class="type-card-bookmark-doc__origin-domain">
            <slot name="domain">
              <VaultHighlightText :text="domain!" :terms="highlightTerms" />
            </slot>
          </p>
        </span>
        <time
          v-if="savedAtLabel"
          class="type-card-bookmark-doc__saved"
          :datetime="savedAtDatetime"
          :title="savedAtTitle || undefined"
          >{{ savedAtLabel }}</time
        >
      </div>
      <div
        v-if="mode === 'recall' && (matchClue || $slots.matchClue)"
        class="type-card-bookmark-doc__clue-row"
      >
        <p class="type-card-bookmark-doc__clue-text">
          <slot name="matchClue">
            {{ matchClue }}
          </slot>
        </p>
      </div>
    </div>
  </div>
</template>
