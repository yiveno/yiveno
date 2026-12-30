<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import type {
  DailyReviewFeaturedReason,
  DailyReviewNoteView,
  DailyReviewRelation
} from '@/core/dreaming/build-daily-review'
import { DAILY_REVIEW_GROUP_NOTE_LIMIT } from '@/core/dreaming/build-daily-review'
import {
  resolveReviewNotePresentation,
  type ReviewNotePresentation
} from '@/core/dreaming/review-note-presentation'
import type { GetDailyReviewResponse } from '@/core/messaging/daily-review-messages'
import {
  openExtensionOptionsPage,
  openExtensionVaultPage
} from '@/infrastructure/browser/extension-pages'
import { getUILanguage, t } from '@/infrastructure/i18n/t'
import { fetchDailyReview } from '@/infrastructure/messaging/background-client'
import AppButton from '@/ui/AppButton.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import {
  handlePageHeaderOpenProbeConsole,
  handlePageHeaderSignIn
} from '@/pages/shared/page-header-auth-actions'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppToastHost from '@/ui/AppToastHost.vue'
import { useAppToast } from '@/ui/use-app-toast'

defineOptions({ name: 'ReviewPage' })

type LoadState = 'loading' | 'ready' | 'error'

const loadState = ref<LoadState>('loading')
const errorMessage = ref('')
const review = ref<Extract<GetDailyReviewResponse, { ok: true }> | null>(null)
const vaultOpenError = ref('')
const settingsOpenError = ref('')
const { error: showToastError } = useAppToast()

const detailPageUrl = chrome.runtime.getURL('detail.html')

/** 空态出口：打开金库（Review 存量面 → 回库存，不重开引导）。 */
async function handleOpenVault(): Promise<void> {
  vaultOpenError.value = ''
  try {
    await openExtensionVaultPage()
  } catch {
    vaultOpenError.value = t('error_open_vault')
  }
}

/** 未登录空态：打开设置账号区。 */
async function handleOpenSettings(): Promise<void> {
  settingsOpenError.value = ''
  try {
    await openExtensionOptionsPage()
  } catch {
    settingsOpenError.value = t('error_open_settings')
  }
}

function formatRelation(relation: DailyReviewRelation): string {
  if (relation.kind === 'same_source') {
    if (relation.title) {
      return t('review_relation_same_source', [relation.title])
    }
    return t('review_relation_same_source_no_title')
  }
  return t('review_relation_shared_topic', [String(relation.memberCount), relation.term])
}

function formatFeaturedReason(reason: DailyReviewFeaturedReason): string {
  if (reason.kind === 'shared_with_older') {
    return t('review_featured_shared_older', [reason.term, String(reason.olderHitCount)])
  }
  if (reason.kind === 'recent_topic') {
    return t('review_featured_recent_topic', [reason.term])
  }
  if (reason.kind === 'latest_today') {
    return t('review_featured_latest_today')
  }
  return t('review_featured_latest_yesterday')
}

function sourceDetailHref(note: DailyReviewNoteView): string | null {
  if (!note.sourceExists) {
    return null
  }
  const url = new URL(detailPageUrl)
  url.searchParams.set('id', note.sourceMemoryItemId)
  return url.href
}

/** 命题列表：每条只解析一次去复读展示。 */
function presentNotes(
  notes: DailyReviewNoteView[]
): Array<{ note: DailyReviewNoteView; presentation: ReviewNotePresentation }> {
  return notes.map(note => ({
    note,
    presentation: resolveReviewNotePresentation(note)
  }))
}

function formatStaleDate(iso: string | null): string | null {
  if (!iso) {
    return null
  }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso.slice(0, 10)
  }
  try {
    return new Intl.DateTimeFormat(getUILanguage(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(new Date(ms))
  } catch {
    return iso.slice(0, 10)
  }
}

async function loadReview(): Promise<void> {
  loadState.value = 'loading'
  errorMessage.value = ''
  vaultOpenError.value = ''
  settingsOpenError.value = ''
  try {
    const response = await fetchDailyReview()
    if (!response.ok) {
      loadState.value = 'error'
      errorMessage.value = t('review_load_failed')
      review.value = null
      return
    }
    review.value = response
    loadState.value = 'ready'
  } catch {
    loadState.value = 'error'
    errorMessage.value = t('review_load_failed')
    review.value = null
  }
}

const showDreamingOff = computed(
  () => loadState.value === 'ready' && review.value != null && !review.value.aiFeaturesEnabled
)

const showNoNotes = computed(
  () =>
    loadState.value === 'ready' &&
    review.value != null &&
    review.value.aiFeaturesEnabled &&
    review.value.totalNotes === 0
)

const showReviewBody = computed(
  () =>
    loadState.value === 'ready' &&
    review.value != null &&
    review.value.aiFeaturesEnabled &&
    review.value.totalNotes > 0
)

const showFeaturedSection = computed(
  () =>
    showReviewBody.value &&
    review.value != null &&
    (review.value.yesterdayCount > 0 || review.value.todayCount > 0)
)

const todayGroupsTruncationNote = computed(() => {
  if (!review.value?.todayGroupsTruncated) {
    return null
  }
  return t('review_today_groups_truncated', [
    String(review.value.todayCount),
    String(DAILY_REVIEW_GROUP_NOTE_LIMIT)
  ])
})

const groupsTruncationNote = computed(() => {
  if (!review.value?.groupsTruncated) {
    return null
  }
  return t('review_groups_truncated', [
    String(review.value.yesterdayCount),
    String(DAILY_REVIEW_GROUP_NOTE_LIMIT)
  ])
})

onMounted(() => {
  void loadReview()
})
</script>

<template>
  <AppToastHost />
  <AppScrollJump target="document" />
  <main class="review-shell">
    <header class="review-header">
      <AppPageHeader
        current="none"
        class="review-header-top"
        @navigate-error="showToastError"
        @sign-in="() => handlePageHeaderSignIn(showToastError)"
        @open-probe-console="() => handlePageHeaderOpenProbeConsole(showToastError)"
      />
      <h1 class="review-title ui-page-title">{{ t('review_title') }}</h1>
      <p class="review-subtitle">{{ t('review_subtitle') }}</p>
    </header>

    <!-- DEF-27：loading 镜像 ready 多节结构（今日/分组/精选），禁单节→多节推标题 -->
    <template v-if="loadState === 'loading'">
      <p class="ui-visually-hidden review-visually-hidden" role="status">
        {{ t('review_loading') }}
      </p>
      <div class="review-body review-pending" aria-hidden="true">
        <section class="review-section" aria-labelledby="review-today-heading-pending">
          <h2 id="review-today-heading-pending" class="review-section-title">
            {{ t('review_section_today_title') }}
          </h2>
          <div class="review-content-slot" />
        </section>
        <section class="review-section" aria-labelledby="review-groups-heading-pending">
          <h2 id="review-groups-heading-pending" class="review-section-title">
            {{ t('review_section_groups_title') }}
          </h2>
          <div class="review-content-slot" />
        </section>
        <section class="review-section" aria-labelledby="review-featured-heading-pending">
          <h2 id="review-featured-heading-pending" class="review-section-title">
            {{ t('review_section_featured_title') }}
          </h2>
          <div class="review-content-slot" />
        </section>
      </div>
    </template>

    <AppEmptyState
      v-else-if="loadState === 'error'"
      icon="circle_alert"
      role="alert"
      :title="t('review_load_failed')"
      :description="errorMessage || t('review_load_failed')"
    >
      <template #action>
        <AppButton
          type="button"
          variant="outlined"
          :title="t('review_retry')"
          :aria-label="t('review_retry')"
          @click="loadReview"
        >
          <AppIcon name="refresh" size="18px" />
          <span>{{ t('review_retry') }}</span>
        </AppButton>
      </template>
    </AppEmptyState>

    <!-- 空/关态：AppEmptyState 标准形 + 动作出口（禁死胡同） -->
    <AppEmptyState
      v-else-if="showDreamingOff"
      icon="sparkles"
      :title="t('review_empty_dreaming_off_title')"
      :description="t('review_empty_dreaming_off_body')"
    >
      <template #action>
        <AppButton
          type="button"
          variant="outlined"
          data-testid="review-dreaming-off-open-vault"
          :title="t('review_open_vault')"
          :aria-label="t('review_open_vault')"
          @click="handleOpenVault"
        >
          <AppIcon name="library_books" size="18px" />
          {{ t('review_open_vault') }}
        </AppButton>
        <p v-if="vaultOpenError" class="review-action-error" role="alert">{{ vaultOpenError }}</p>
      </template>
    </AppEmptyState>

    <AppEmptyState
      v-else-if="showNoNotes"
      icon="inbox"
      :title="t('review_empty_no_notes_title')"
      :description="
        review?.compileBlockedReason === 'not_signed_in'
          ? t('review_empty_not_signed_in_body')
          : t('review_empty_no_notes_body')
      "
    >
      <template #action>
        <AppButton
          v-if="review?.compileBlockedReason === 'not_signed_in'"
          type="button"
          variant="outlined"
          data-testid="review-no-notes-sign-in"
          :title="t('nav_sign_in')"
          :aria-label="t('nav_sign_in')"
          @click="handleOpenSettings"
        >
          <AppIcon name="account_circle" size="18px" />
          {{ t('nav_sign_in') }}
        </AppButton>
        <AppButton
          v-else
          type="button"
          variant="outlined"
          data-testid="review-no-notes-open-vault"
          :title="t('review_open_vault')"
          :aria-label="t('review_open_vault')"
          @click="handleOpenVault"
        >
          <AppIcon name="library_books" size="18px" />
          {{ t('review_open_vault') }}
        </AppButton>
        <p v-if="vaultOpenError" class="review-action-error" role="alert">{{ vaultOpenError }}</p>
        <p v-if="settingsOpenError" class="review-action-error" role="alert">
          {{ settingsOpenError }}
        </p>
      </template>
    </AppEmptyState>

    <div v-else-if="showReviewBody && review" class="review-body">
      <!-- 今天：有今日命题才渲染 -->
      <section
        v-if="review.todayCount > 0"
        class="review-section"
        aria-labelledby="review-today-heading"
      >
        <h2 id="review-today-heading" class="review-section-title">
          {{ t('review_section_today_title') }}
        </h2>
        <p v-if="todayGroupsTruncationNote" class="review-truncation" role="status">
          {{ todayGroupsTruncationNote }}
        </p>
        <article
          v-for="(group, groupIndex) in review.todayGroups"
          :key="`today-group-${groupIndex}`"
          class="review-group surface-panel-white"
        >
          <p v-if="group.relation" class="review-relation">
            {{ formatRelation(group.relation) }}
          </p>
          <ul class="review-note-list">
            <li v-for="row in presentNotes(group.notes)" :key="row.note.id" class="review-note">
              <p class="review-note-text">{{ row.presentation.text }}</p>
              <p v-if="row.presentation.quote" class="review-note-quote">
                “{{ row.presentation.quote }}”
              </p>
              <a
                v-if="row.presentation.showSourceLink && sourceDetailHref(row.note)"
                class="review-note-source"
                :href="sourceDetailHref(row.note)!"
                :title="t('review_open_source')"
              >
                {{ row.presentation.sourceLabel || t('review_open_source') }}
              </a>
            </li>
          </ul>
        </article>
      </section>

      <!-- 昨日关系分组（与 featured 独立；阻塞/空态不得连带隐藏分组） -->
      <section class="review-section" aria-labelledby="review-groups-heading">
        <h2 id="review-groups-heading" class="review-section-title">
          {{ t('review_section_groups_title') }}
        </h2>
        <p v-if="review.yesterdayCount === 0" class="review-empty-inline" role="status">
          {{ t('review_empty_no_yesterday') }}
        </p>
        <!-- 有存量命题但今昨皆无新增时：次级展示编译阻塞原因（勿只留「昨天没有新整理」） -->
        <p
          v-if="
            review.todayCount === 0 &&
            review.yesterdayCount === 0 &&
            review.compileBlockedReason === 'not_signed_in'
          "
          class="review-blocked-reason"
          role="status"
        >
          {{ t('review_empty_not_signed_in_body') }}
        </p>
        <p v-if="groupsTruncationNote" class="review-truncation" role="status">
          {{ groupsTruncationNote }}
        </p>
        <article
          v-for="(group, groupIndex) in review.groups"
          :key="`group-${groupIndex}`"
          class="review-group surface-panel-white"
        >
          <p v-if="group.relation" class="review-relation">
            {{ formatRelation(group.relation) }}
          </p>
          <ul class="review-note-list">
            <li v-for="row in presentNotes(group.notes)" :key="row.note.id" class="review-note">
              <p class="review-note-text">{{ row.presentation.text }}</p>
              <p v-if="row.presentation.quote" class="review-note-quote">
                “{{ row.presentation.quote }}”
              </p>
              <a
                v-if="row.presentation.showSourceLink && sourceDetailHref(row.note)"
                class="review-note-source"
                :href="sourceDetailHref(row.note)!"
                :title="t('review_open_source')"
              >
                {{ row.presentation.sourceLabel || t('review_open_source') }}
              </a>
            </li>
          </ul>
        </article>
      </section>

      <!-- 值得再看（与昨日分组独立；空/阻塞不连带隐藏昨日） -->
      <section
        v-if="showFeaturedSection && review.featured"
        class="review-section"
        aria-labelledby="review-featured-heading"
      >
        <h2 id="review-featured-heading" class="review-section-title">
          {{ t('review_section_featured_title') }}
        </h2>
        <article
          v-for="row in presentNotes([review.featured.note])"
          :key="row.note.id"
          class="review-featured surface-panel-white"
        >
          <p class="review-note-text">{{ row.presentation.text }}</p>
          <p v-if="row.presentation.quote" class="review-note-quote">
            “{{ row.presentation.quote }}”
          </p>
          <a
            v-if="row.presentation.showSourceLink && sourceDetailHref(row.note)"
            class="review-note-source"
            :href="sourceDetailHref(row.note)!"
            :title="t('review_open_source')"
          >
            {{ row.presentation.sourceLabel || t('review_open_source') }}
          </a>
          <p class="review-featured-reason">
            {{ formatFeaturedReason(review.featured.reason) }}
          </p>
        </article>
      </section>

      <!-- 第三节：可能过时（有才显示） -->
      <section v-if="review.stale" class="review-section" aria-labelledby="review-stale-heading">
        <h2 id="review-stale-heading" class="review-section-title">
          {{ t('review_section_stale_title') }}
        </h2>
        <article
          v-for="row in presentNotes([review.stale.note])"
          :key="row.note.id"
          class="review-stale surface-panel-white"
        >
          <p class="review-stale-badge">{{ t('review_stale_reference_only') }}</p>
          <p class="review-note-text">{{ row.presentation.text }}</p>
          <p v-if="row.presentation.quote" class="review-note-quote">
            “{{ row.presentation.quote }}”
          </p>
          <a
            v-if="row.presentation.showSourceLink && sourceDetailHref(row.note)"
            class="review-note-source"
            :href="sourceDetailHref(row.note)!"
            :title="t('review_open_source')"
          >
            {{ row.presentation.sourceLabel || t('review_open_source') }}
          </a>
          <p v-if="formatStaleDate(review.stale.firstStaleAt)" class="review-stale-date">
            {{ t('review_stale_first_seen', [formatStaleDate(review.stale.firstStaleAt)!]) }}
          </p>
        </article>
      </section>
    </div>
  </main>
</template>

<style scoped>
.review-shell {
  box-sizing: border-box;
  max-width: 720px;
  min-height: 100vh;
  margin: 0 auto;
  padding: var(--page-shell-padding-top) var(--page-shell-padding-x)
    var(--page-shell-padding-bottom);
  color: var(--on-surface);
}

.review-header {
  margin-bottom: var(--space-lg);
}

.review-header-top {
  margin-bottom: var(--space-2xs);
}

.review-subtitle {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.review-pending .review-section {
  display: grid;
  gap: var(--space-sm);
}

.review-content-slot {
  min-height: 12rem;
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--on-surface) 8%, var(--surface));
}

.review-empty-inline,
.review-blocked-reason,
.review-truncation {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
}

.review-action-error {
  width: 100%;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: center;
  color: var(--danger);
}

.review-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-xl);
}

.review-section-title {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-title);
  line-height: var(--leading-tight);
}

.review-group,
.review-featured,
.review-stale {
  margin-bottom: var(--space-sm);
  padding: var(--space-md);
  border-radius: var(--radius);
}

.review-relation,
.review-stale-date,
.review-stale-badge {
  margin: 0 0 var(--space-sm);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.review-featured-reason {
  margin: var(--space-sm) 0 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.review-stale-badge {
  display: inline-block;
  padding: var(--space-3xs) var(--space-xs);
  border-radius: var(--radius-sm);
  font-weight: var(--font-weight-medium);
  color: var(--on-surface);
  background: var(--surface-2);
}

.review-note-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 长回顾列表：跳过屏外绘制；预估含正文+引用+来源与分隔 */
.review-note {
  content-visibility: auto;
  contain-intrinsic-size: auto 5.5rem;
}

.review-note + .review-note {
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}

.review-note-text {
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
}

.review-note-quote {
  margin: 0 0 var(--space-2xs);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.review-note-source {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-height: 24px;
  padding: var(--space-3xs) 0;
  border-radius: var(--radius-sm);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-decoration: underline;
  color: var(--accent);
  text-underline-offset: 2px;
}

.review-note-source:hover {
  opacity: 0.85;
}

.review-note-source:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  opacity: 1;
}

.review-truncation {
  margin-bottom: var(--space-sm);
  color: var(--on-surface-muted);
}

.review-empty-inline {
  color: var(--on-surface-muted);
}

.review-blocked-reason {
  margin-top: var(--space-2xs);
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}
</style>
