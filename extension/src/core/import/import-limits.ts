/** 输入单文件上限（字节）。超限跳过计数，不整批报错。 */
export const IMPORT_INPUT_MAX_BYTES = 100 * 1024 * 1024

/** 候选条数上限。 */
export const IMPORT_MAX_CANDIDATES = 20_000

/**
 * 单条正文上限（字符）。
 * Normative：长度 ≥ 本值 → too_large（5000 字须判失败，不静默截断入库）。
 */
export const IMPORT_MAX_TEXT_CHARS = 5000

/** ZIP 内条目数上限。 */
export const IMPORT_ZIP_MAX_ENTRIES = 20_000

/** ZIP 解压后累计未压缩字节上限。 */
export const IMPORT_ZIP_MAX_UNCOMPRESSED_TOTAL = 500 * 1024 * 1024

/** 单条目压缩比超过该倍数计 too_large。 */
export const IMPORT_ZIP_MAX_COMPRESSION_RATIO = 100
