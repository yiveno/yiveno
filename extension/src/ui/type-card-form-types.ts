/** 类型卡展示面：library=Vault 完整；recall=Side Panel 紧凑。 */
export const TYPE_CARD_SURFACE_MODES = ['library', 'recall'] as const

export type TypeCardSurfaceMode = (typeof TYPE_CARD_SURFACE_MODES)[number]

export const TYPE_CARD_MEMORY_KINDS = ['bookmark', 'text_excerpt'] as const

export type TypeCardMemoryKind = (typeof TYPE_CARD_MEMORY_KINDS)[number]

/** library 书签预览尺（契约测）。 */
export const TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_WIDTH_PX = 96 as const
export const TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_HEIGHT_PX = 72 as const
export const TYPE_CARD_BOOKMARK_RECALL_PREVIEW_WIDTH_PX = 72 as const
export const TYPE_CARD_BOOKMARK_RECALL_PREVIEW_HEIGHT_PX = 54 as const
export const TYPE_CARD_HIGHLIGHT_LIBRARY_HEIGHT_PX = 114 as const
