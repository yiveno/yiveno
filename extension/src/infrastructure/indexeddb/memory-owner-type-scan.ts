/**
 * Owner 按类型全量扫描预算（AG-OPT-04）。
 *
 * 历史：五处业务路径散落 `limit: 5000` 硬截断 → 超窗条目静默当「不存在」
 * （第三方幂等漏更新、auto_extract 漏节流/重复建、计数/硬删不全）。
 * 现：按页续读直至耗尽；`LEGACY_SCAN_CAP` 仅作跨窗可观测阈值，禁止再当静默截断上限。
 */

/** 分页读全时每页条数（与 Vault / Omnibox 全量拉取同量级）。 */
export const MEMORY_OWNER_TYPE_SCAN_PAGE_SIZE = 500

/**
 * 历史单次硬截断上限（治理前魔法数 5000）。
 * 仅用于：已扫条数越过此值时打日志 / 写可观测状态，然后继续分页；不得截断返回。
 */
export const MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP = 5000
