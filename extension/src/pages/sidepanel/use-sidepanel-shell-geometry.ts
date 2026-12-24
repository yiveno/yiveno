/**
 * Side Panel 壳几何：滚动黏底、离线横幅、banner 栈、画像挂载点、每日回顾入口。
 * 从 use-sidepanel-page 机械抽出；经 DI，零行为。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import {
  resolveSidepanelBannerStack,
  splitSidepanelBannerStack,
  type SidepanelBannerId
} from '@/pages/sidepanel/sidepanel-banner-stack'
import { useRecallShellScroll } from '@/pages/sidepanel/use-recall-shell-scroll'
import {
  openExtensionReviewPage,
  openExtensionVaultPage
} from '@/infrastructure/browser/extension-pages'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { t } from '@/infrastructure/i18n/t'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { PortraitPanelExposed } from '@/pages/sidepanel/portrait-panel-api'
import type { SignOutRemapNotice } from '@/infrastructure/storage/sign-out-remap-notice-storage'

export type UseSidepanelShellGeometryOptions = {
  conversationTurns: Ref<ConversationTurn[]>
  isRecallRefreshing: Ref<boolean>
  /** 可由 assembler 先建，供 Composer placeholder 与本域共用。 */
  isBrowserOnline: Ref<boolean>
  signOutRemapNotice: Ref<SignOutRemapNotice | null>
  showColdStartPostReleaseBanner: ComputedRef<boolean> | Ref<boolean>
  showToastError: (message: string) => void
}

/** Side Panel 壳几何与壳级横幅。 */
export function useSidepanelShellGeometry(options: UseSidepanelShellGeometryOptions) {
  const {
    conversationTurns,
    isRecallRefreshing,
    isBrowserOnline,
    signOutRemapNotice,
    showColdStartPostReleaseBanner,
    showToastError
  } = options

  /** 画像块挂载点（入口 / 调度 / 批准忽略）。 */
  const portraitPanelRef = ref<PortraitPanelExposed | null>(null)
  /** 画像批准/忽略进行中的 factId（经 PortraitPanel v-model 同步）。 */
  const portraitBusyFactIds = ref<string[]>([])
  /** 每日回顾入口 pending（busy 唯一真相）。 */
  const dailyReviewBusy = ref(false)
  /** 壳级断网薄适配（ADR-021）：本机库可读、云端理解不可用（不可 dismiss；恢复在线自动隐） */
  const showOfflineBanner = computed(() => !isBrowserOnline.value)
  /** header 横幅「更多提示」是否已展开（会话级）。 */
  const bannerStackExpanded = ref(false)

  /** header 横幅：按优先级有序；同屏最多 2 条，其余进展开行。 */
  const activeBannerStack = computed(() =>
    resolveSidepanelBannerStack({
      offline: showOfflineBanner.value,
      sign_out_remap: Boolean(signOutRemapNotice.value),
      post_release: showColdStartPostReleaseBanner.value
    })
  )
  const bannerStackSplit = computed(() => splitSidepanelBannerStack(activeBannerStack.value))
  const bannerOverflowCount = computed(() => bannerStackSplit.value.overflow.length)
  const renderedBannerIds = computed((): SidepanelBannerId[] => {
    if (bannerStackExpanded.value) {
      return activeBannerStack.value
    }
    return bannerStackSplit.value.visible
  })
  const showBannerMoreRow = computed(
    () => !bannerStackExpanded.value && bannerOverflowCount.value > 0
  )
  function expandBannerStack(): void {
    bannerStackExpanded.value = true
  }

  const recallBodyRef = ref<HTMLElement | null>(null)

  const {
    stickToBottom,
    recallShellScrollListener,
    markScrollJumpedToTop,
    markScrollJumpedToBottom
  } = useRecallShellScroll({
    recallBodyRef,
    conversationTurns,
    isRecallRefreshing
  })

  /** 导航失败：走 toast，不写 errorMessage（留给 Recall 失败轮）。 */
  function handleNavigateError(message: string) {
    showToastError(message)
  }

  async function openDailyReview(): Promise<void> {
    if (dailyReviewBusy.value) {
      return
    }
    dailyReviewBusy.value = true
    try {
      await openExtensionReviewPage()
    } catch {
      handleNavigateError(t('error_open_review'))
    } finally {
      dailyReviewBusy.value = false
    }
  }

  /** 类型空出口：看全部收藏 → 金库 */
  async function handleOpenVaultFromMiss(): Promise<void> {
    try {
      await openExtensionVaultPage()
    } catch {
      handleNavigateError(t('error_open_vault'))
    }
  }

  /** 同步读一次在线态（mount 时与原文一致）。 */
  function syncBrowserOnlineFromEnvironment(): void {
    isBrowserOnline.value = readBrowserOnline()
  }

  return {
    portraitPanelRef,
    portraitBusyFactIds,
    dailyReviewBusy,
    isBrowserOnline,
    showOfflineBanner,
    bannerStackExpanded,
    activeBannerStack,
    bannerStackSplit,
    bannerOverflowCount,
    renderedBannerIds,
    showBannerMoreRow,
    expandBannerStack,
    recallBodyRef,
    stickToBottom,
    recallShellScrollListener,
    markScrollJumpedToTop,
    markScrollJumpedToBottom,
    handleNavigateError,
    openDailyReview,
    handleOpenVaultFromMiss,
    syncBrowserOnlineFromEnvironment
  }
}
