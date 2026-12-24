import { z } from 'zod'

/** chrome.storage.local：enrichment 存量回填进度。 */
export const MEMORY_ENRICHMENT_BACKFILL_STORAGE_KEY = 'yiveno.memoryEnrichmentBackfill'

/**
 * 回填版本。规则词典大变时递增，触发再跑一遍存量合并。
 * v1：P0 域名 / 类型词 / 实体词典。
 * v2：recall 导向 keywords（类型补充词 + 正文词面规则 + 扩展域名）。
 * v3：video 类型；YouTube/Bilibili 从 song 纠正。
 * v4：拆除主题/实体 seed；合并时 scrub 退役词面（keywords/entities）。
 * v5：clip 仅线索侧；正文/enrichment 不再因「clip」打 video；scrub 存量误标。
 * v6：停灌同义 keywords；scrub 旧 music/listen/youtube/… 等（仅留 canonical 类型词）。
 * v7：拆除高频站 host→类型表；scrub 仅靠 host 钉上的 objectType tag。
 * v8：track/tracks 仅 clueOnly；ASCII 词边界；scrub tracking⊂track 等误钉 song。
 * v9：英文 music clueOnly；有 summary 的 LLM 类型 tag 不被规则 scrub 清掉。
 * v10：中文歌曲 clueOnly；hasSummary 互斥闭集 tag 冲突消解（保留最后写入）。
 * v11：video 以合并后 tags 为准保护 LLM video；闭集 slug keywords 与 tags 同步 scrub。
 * v12：互斥 objectType tag 无需 summary、enrichment 未主张媒体时保非媒体（纠错十）。
 * v13：双媒体按 title/summary/note 实证消解；主题 tag+末尾 song 无实证 scrub；单闭集+summary 全保护（纠错十一）。
 * v14：单闭集媒体 tag+summary 须媒体实证才保；云 pull 写回前 merge scrub（纠错十二）。
 */
export const MEMORY_ENRICHMENT_BACKFILL_VERSION = 14

export const MemoryEnrichmentBackfillStateSchema = z.object({
  version: z.number().int().nonnegative(),
  /** 最近一次回填写库的条目数（只读诊断；旧状态可无） */
  updated: z.number().int().nonnegative().optional()
})

export type MemoryEnrichmentBackfillState = z.infer<typeof MemoryEnrichmentBackfillStateSchema>
