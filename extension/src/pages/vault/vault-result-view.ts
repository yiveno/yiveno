/**
 * 金库结果视图状态：由加载态 + 筛选/浏览形态汇合派生的判别联合。
 * 展示组件只消费本状态，不持有 query / 筛选。
 */

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import { shouldShowVaultListCapNote } from '@/core/memory/vault-tabs'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'

/** 页面级加载态（与 Vault.vue LoadState 对齐）。 */
export type VaultResultLoadState = 'loading' | 'ready' | 'error'

/**
 * 书签树导入 / 空态表面。
 * - waiting：导入中且尚无可见书签
 * - failed_empty：导入失败且树空
 * - empty：无导入忙碌、树空
 * - content：有书签可渲染（可选进度/失败横幅）
 */
export type VaultTreeImportSurface =
  | {
      type: 'waiting' // 导入等待空态
      detailLine: string
      percent: number | undefined
    }
  | {
      type: 'failed_empty' // 导入失败空态
      reason: string
    }
  | {
      type: 'empty' // 无书签空态
    }
  | {
      type: 'content' // 树内容 + 可选横幅
      banner:
        | { kind: 'unknown' } // 导入态未落定：槽预留定高，树暂不揭示
        | { kind: 'none' } // 无横幅：槽高与底距收敛 0
        | {
            kind: 'progress' // 导入进度横幅
            detailLine: string
            percent: number | undefined
          }
        | {
            kind: 'failed' // 导入失败横幅（树仍可见）
            reason: string
          }
    }

/**
 * 统一结果状态（内容区渲染契约）。
 * - loading / error：状态面
 * - flat：平铺列表（含搜索无结果 / 空态 / 分页提示）
 * - tree：书签树（含导入表面）
 */
export type VaultResultView =
  | {
      kind: 'loading' // 整页加载
      /** 镜像终态列表形态：平铺卡 vs 书签树目录行 */
      listShape: 'flat' | 'tree'
    }
  | { kind: 'error'; message: string } // 错误态
  | {
      kind: 'flat' // 平铺命中 / 浏览列表
      rows: readonly ExcerptVaultListRow[]
      total: number
      /** 尚有未加载条目（触发无缝 loadMore）。 */
      hasMore: boolean
      /** 已加载全部且列表非空 → 到底状态文案。 */
      showEndNote: boolean
      showSearchNoResults: boolean
      emptyTitle: string
      emptyBody: string
      /** 书签 tab：空态展示「开启自动收录」CTA（开关实证为关）。 */
      emptyShowBookmarkSyncCta: boolean
      /** 书签 tab 空态预留 CTA 槽（事实/关同高，落定不跳）。 */
      emptyReserveBookmarkActionSlot: boolean
      /** ready 态下列表静默重拉时的状态行。 */
      listRefreshing: boolean
    }
  | {
      kind: 'tree' // 书签树浏览态
      index: BookmarkVaultIndex | null
      total: number
      emptyTitle: string
      emptyBody: string
      /** 书签 tab：空态展示「开启自动收录」CTA（开关实证为关）。 */
      emptyShowBookmarkSyncCta: boolean
      /** 书签 tab 空态预留 CTA 槽（事实/关同高，落定不跳）。 */
      emptyReserveBookmarkActionSlot: boolean
      syncReady: boolean
      importSurface: VaultTreeImportSurface
      listRefreshing: boolean
    }

/** deriveVaultResultView 输入（容器已算好的布尔与文案）。 */
export interface DeriveVaultResultViewInput {
  loadState: VaultResultLoadState
  errorMessage: string
  showingBookmarkTreeBrowse: boolean
  listRows: readonly ExcerptVaultListRow[]
  listTotal: number
  /** 游标分页模式显式覆盖 hasMore（缺省按 listTotal > listRows.length 推导）。 */
  hasMoreOverride?: boolean | undefined
  hasActiveVaultQuery: boolean
  emptyTitle: string
  emptyBody: string
  /** 书签 tab 空态 CTA；非书签面传 false。 */
  emptyShowBookmarkSyncCta: boolean
  /** 书签 tab 空态预留 CTA 槽；非书签面传 false。 */
  emptyReserveBookmarkActionSlot: boolean
  listRefreshing: boolean
  bookmarkIndex: BookmarkVaultIndex | null
  showBookmarkImportWaiting: boolean
  showBookmarkImportFailedEmpty: boolean
  showBookmarkImportProgress: boolean
  showBookmarkImportFailedBanner: boolean
  bookmarkImportDetailLine: string
  bookmarkImportPercent: number | undefined
  bookmarkImportFailedReason: string
  bookmarkSyncReady: boolean
  /**
   * 导入状态是否已完成至少一次探测（成功或失败均算落定）。
   * 未落定 → content 横幅为 unknown（预留槽、不揭示树）。
   */
  bookmarkImportStatusSettled: boolean
}

/** 由容器输入派生统一结果状态（纯函数，无副作用）。 */
export function deriveVaultResultView(input: DeriveVaultResultViewInput): VaultResultView {
  if (input.loadState === 'loading') {
    return {
      kind: 'loading',
      listShape: input.showingBookmarkTreeBrowse ? 'tree' : 'flat'
    }
  }
  if (input.loadState === 'error') {
    return { kind: 'error', message: input.errorMessage }
  }

  if (input.showingBookmarkTreeBrowse) {
    return {
      kind: 'tree',
      index: input.bookmarkIndex,
      total: input.listTotal,
      emptyTitle: input.emptyTitle,
      emptyBody: input.emptyBody,
      emptyShowBookmarkSyncCta: input.emptyShowBookmarkSyncCta,
      emptyReserveBookmarkActionSlot: input.emptyReserveBookmarkActionSlot,
      syncReady: input.bookmarkSyncReady,
      importSurface: deriveTreeImportSurface(input),
      listRefreshing: input.listRefreshing
    }
  }

  const hasMore =
    input.hasMoreOverride !== undefined
      ? input.hasMoreOverride
      : shouldShowVaultListCapNote(input.listTotal, input.listRows.length)
  return {
    kind: 'flat',
    rows: input.listRows,
    total: input.listTotal,
    hasMore,
    showEndNote: input.listRows.length > 0 && !hasMore,
    showSearchNoResults: input.hasActiveVaultQuery && input.listRows.length === 0,
    emptyTitle: input.emptyTitle,
    emptyBody: input.emptyBody,
    emptyShowBookmarkSyncCta: input.emptyShowBookmarkSyncCta,
    emptyReserveBookmarkActionSlot: input.emptyReserveBookmarkActionSlot,
    listRefreshing: input.listRefreshing
  }
}

function deriveTreeImportSurface(input: DeriveVaultResultViewInput): VaultTreeImportSurface {
  if (input.showBookmarkImportWaiting) {
    return {
      type: 'waiting',
      detailLine: input.bookmarkImportDetailLine,
      percent: input.bookmarkImportPercent
    }
  }
  if (input.showBookmarkImportFailedEmpty) {
    return {
      type: 'failed_empty',
      reason: input.bookmarkImportFailedReason
    }
  }
  if (!input.bookmarkIndex || input.bookmarkIndex.bookmarkCount === 0) {
    return { type: 'empty' }
  }
  // 未落定：预留横幅槽；禁止先按 none 画树再收敛导致上跳
  if (!input.bookmarkImportStatusSettled) {
    return { type: 'content', banner: { kind: 'unknown' } }
  }
  if (input.showBookmarkImportProgress) {
    return {
      type: 'content',
      banner: {
        kind: 'progress',
        detailLine: input.bookmarkImportDetailLine,
        percent: input.bookmarkImportPercent
      }
    }
  }
  if (input.showBookmarkImportFailedBanner) {
    return {
      type: 'content',
      banner: {
        kind: 'failed',
        reason: input.bookmarkImportFailedReason
      }
    }
  }
  return { type: 'content', banner: { kind: 'none' } }
}

/**
 * 树组件是否应保持挂载。
 * - 须有可渲染书签索引
 * - 且本会话已进入过树浏览（避免「全部」混排仅因拉索引就挂树）
 * 显隐由 isBookmarkTreeHostVisible 控制；打字切平铺不卸载。
 */
export function shouldKeepBookmarkTreeMounted(
  index: BookmarkVaultIndex | null,
  sessionEnteredTreeBrowse: boolean
): boolean {
  return sessionEnteredTreeBrowse && index !== null && index.bookmarkCount > 0
}

/** 书签树宿主是否可见（仅树 content 表面）。 */
export function isBookmarkTreeHostVisible(result: VaultResultView): boolean {
  return result.kind === 'tree' && result.importSurface.type === 'content'
}

/**
 * 树行是否可揭示：横幅已落定（非 unknown）。
 * 零跳位：unknown 预留槽期间不画树；落定 none 时槽收敛与树同帧出现在终位。
 */
export function isBookmarkTreeRowsRevealable(result: VaultResultView): boolean {
  if (result.kind !== 'tree' || result.importSurface.type !== 'content') {
    return true
  }
  return result.importSurface.banner.kind !== 'unknown'
}

/** 进入书签树浏览后置位会话保活标志（只升不降，直到页卸载）。 */
export function resolveTreeBrowseSessionEntered(
  previouslyEntered: boolean,
  showingBookmarkTreeBrowse: boolean
): boolean {
  return previouslyEntered || showingBookmarkTreeBrowse
}
