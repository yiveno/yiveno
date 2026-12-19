/**
 * 产品面文案策略（映射表 + 分层禁用词）。
 *
 * ## 工程概念 → 用户叫法（映射表）
 * - Recall → Find / 找东西
 * - Vault → vault / 金库
 * - Dreaming → 去名词化：页面名 Daily review / 每日回顾；后台整理主语用 Yiveno（不造第二人格名）
 * - Embedding / Token / Index → 用户面不出现
 * - Quota → allowance（计数）/ limit（触顶）；zh 额度 / 上限；禁 quota / 配额
 * - Server → cloud / 云端
 * - page preview cache → page previews / 页面预览图；通用 cache 不出现
 * - Proposition → note / insight；小结（可数）
 * - Weak match → possibly related / 可能相关
 * - Follow → Follow Chrome bookmarks；zh 自动收录 Chrome 书签（存量改名批 D）
 * - Memory 三层：容器 Vault/金库；数据对象 saved items/已存内容；仅品牌叙事保留「记忆」
 * - Sync 机制词 → 只说同步结果
 *
 * ## 分层
 * - L1 硬禁：命中且未豁免 → i18n:check 报错（Search/Library/搜索/资料库永不豁免）
 * - L3 软提示：命中 → warn 不阻断；隐私保证 / 用户动作类靠豁免消 warn
 *
 * 供 i18n:check 全量扫描与单测复用。
 */

/** 整词 Search 及其动词形态（大小写不敏感）；research 等不命中。 */
const FORBIDDEN_SEARCH_PATTERN = /\bsearch(?:es|ed|ing)?\b/i

/** 整词 Library（大小写不敏感）；须用 vault。 */
const FORBIDDEN_LIBRARY_PATTERN = /\blibrary\b/i

/** L1 英文整词（大小写不敏感；含文案硬禁复数形态）。 */
const L1_EN_PATTERNS: RegExp[] = [
  FORBIDDEN_SEARCH_PATTERN,
  FORBIDDEN_LIBRARY_PATTERN,
  /\bdreaming\b/i,
  /\bembeddings?\b/i,
  /\btokens?\b/i,
  /\bquota\b/i,
  /\bincremental\b/i,
  /\bweak matches?\b/i,
  /\btombstones?\b/i,
  /\bbinaries\b/i,
  /\bbinary\b/i,
  /\bpropositions?\b/i,
  /\benrichment\b/i,
  /\bbackfill\b/i,
  /\bindexeddb\b/i,
  /\bdisplay anchors?\b/i,
  /\bdown-ranks?ed\b/i,
  /\bdown-rank\b/i,
  /\brouted\b/i,
  /\battributions?\b/i
]

/** L1 中文子串（含 Dreaming 专名）。 */
const L1_ZH_SUBSTRINGS = [
  '搜索',
  '资料库',
  '向量',
  '令牌',
  '配额',
  '增量',
  '弱候选',
  '命题',
  '库存',
  '登录态',
  '墓碑',
  '二进制',
  '充实',
  '回灌',
  '软警告线',
  '降权',
  '归因',
  '混排资产流',
  '此树中',
  '语义匹配',
  '规则理解',
  '高置信',
  '邻域',
  'Dreaming'
] as const

/** L3 英文机制动词（软提示）。 */
const L3_EN_PATTERNS: RegExp[] = [
  /\breceived\b/i,
  /\bsent\b/i,
  /\bpull(?:ed|ing|s)?\b/i,
  /\bpushed?\b/i,
  /\bmerging\b/i,
  /\bmerged\b/i,
  /\bmerge\b/i,
  /\baligned\b/i,
  /\balign\b/i,
  /\bfetch(?:ed|ing|es)?\b/i,
  /\bupload(?:ed|ing|s)?\b/i,
  /\bservers?\b/i,
  /\bcache(?:d|s)?\b/i,
  /\bindex(?:ed|ing|es)?\b/i
]

/** L3 中文机制词（软提示）。 */
const L3_ZH_SUBSTRINGS = ['收到', '发送', '对齐', '合并', '抓取', '服务器', '缓存', '索引'] as const

export type ProductSurfaceLocale = 'en' | 'zh_CN'

export type ProductSurfaceHitLevel = 'L1' | 'L3'

export interface ProductSurfaceLabelViolation {
  key: string
  message: string
  matched: string
  level: ProductSurfaceHitLevel
  locale: ProductSurfaceLocale
}

export interface ProductSurfaceWebsiteExemption {
  /** 相对仓根路径 */
  file: string
  /** 1-based 行号 */
  line: number
  /** 理由与批次 */
  reason: string
}

/**
 * 豁免清单：key → 理由与批次。
 * 只放行该 key 的新增词表命中；Search / Library / 搜索 / 资料库永不豁免。
 */
export const PRODUCT_SURFACE_EXEMPT_KEYS: Readonly<Record<string, string>> = {
  // —— 隐私保证 · never uploaded（消 L3 upload 等）——
  getting_started_consent_detail_local: '隐私保证 never uploaded · 批 A 豁免',
  settings_chrome_bookmark_sync_intro: '隐私保证 never uploaded · 批 A 豁免',
  settings_behavior_toggle_hint: '隐私保证 never uploaded · 批 A 豁免',
  settings_dual_thread_local_learning_hint: '隐私保证 never uploaded · 批 A 豁免',
  settings_dual_thread_contribute_tip: '隐私保证 / 用户动作（uploads·sent）· 批 A 豁免',

  // —— 下载备份类 ——
  settings_login_migration_export_hint: '下载备份类（JSON backup 字面）· 批 A 豁免',
  settings_privacy_export_media_note: '下载备份类（Backup JSON / binaries）· 批 A 豁免',

  // —— 模型透明度句 ——
  settings_ai_model_note: '模型透明度句（routed）· 批 A 豁免',
  settings_ai_bullet_boundary: '模型透明度句（send / model）· 批 A 豁免',

  // —— JSON 格式名 ——
  detail_export_format_json: 'JSON 格式名 · 批 A 豁免',
  settings_personalization_export_json: 'JSON 格式名 · 批 A 豁免',

  // —— 占位符名 $token$（chrome.i18n 占位，非产品词）· 批 D ——
  explain_reason_field_contains: '占位符名 $token$ · 批 D 收口',
  explain_reason_dated_note_contains: '占位符名 $token$ · 批 D 收口',

  // —— 批 B 待改（配额 / enrichment / weak match / 降权 / 规则理解 等）——
  cold_start_post_release_banner: '批 B 待改 · 充实',
  cold_start_post_release_banner_progress: '批 B 待改 · 充实',
  cold_start_post_release_banner_paused: '批 B 待改 · enrichment / 充实',
  cold_start_post_release_progress_aria: '批 B 待改 · enrichment / 充实',
  popup_reply_ranked_weak_partial: '批 B 待改 · weak matches / 弱候选',
  popup_reply_ranked_weak_all: '批 B 待改 · weak matches / 弱候选',
  settings_link_sweep_toggle_hint: '批 B 待改 · down-ranked / 降权',
  settings_ai_bullet_clue: '批 B 待改 · quota / 配额 / servers',
  settings_ai_quota_loading: '批 B 待改 · quota / 配额',
  settings_ai_quota_failed: '批 B 待改 · quota / 配额',
  settings_ai_quota_failed_offline: '批 B 待改 · quota / 配额',
  settings_ai_quota_failed_server: '批 B 待改 · quota / 配额 / server',
  settings_personalization_err_optimize_quota: '批 B 待改 · quota / 配额',
  settings_personalization_optimize_quota_hint: '批 B 待改 · 配额',
  settings_personalization_err_optimize_provider: '批 B 待改 · 配额',
  framing_rules_quota_degraded: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_quota_monthly: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_quota_monthly_no_numbers: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_quota_daily: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_quota_daily_no_numbers: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_timeout: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_network: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_auth: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_provider_error: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_not_configured: '批 B 待改 · 规则理解',
  sidepanel_recall_deeper_reading_empty_response: '批 B 待改 · 规则理解',
  popup_miss_degraded_ai_off_prefix: '批 B 待改 · 语义匹配 / 规则理解',
  popup_miss_degraded_not_signed_in_prefix: '批 B 待改 · 语义匹配 / 规则理解',
  settings_media_usage_detail: '批 B 待改 · 软警告线',
  settings_media_usage_meter_aria: '批 B 待改 · 软警告线',
  settings_media_soft_quota_warn: '批 B 待改 · 软警告线',

  // —— 批 C 待改（命题 / 归因 / 墓碑 / Memory 叙事）——
  settings_dual_thread_learning_no_attributions: '批 C 待改 · attributions / 归因',
  review_featured_latest_today: '批 C 待改 · proposition / 命题',
  review_featured_latest_yesterday: '批 C 待改 · 命题',
  review_featured_shared_older: '批 C 待改 · 命题',
  review_empty_no_notes_title: '批 C 待改 · 命题',
  review_empty_no_yesterday: '批 C 待改 · 命题',
  settings_personalization_notes_count: '批 C 待改 · 命题',
  settings_privacy_restore_done: '批 C 待改 · 命题（zh）/ memories 叙事',
  settings_personalization_export_v2_tip: '批 C 待改 · tombstones / 墓碑',
  settings_voice_recall_open_hint: '批 C 待改 · 高置信',
  settings_voice_recall_open_tip: '批 C 待改 · 高置信',

  // —— 批 D 待改（Vault 空态 / Follow 改名 / 清库回灌等）——
  vault_empty_all_body: '批 D 待改 · 混排资产流',
  vault_empty_bookmarks_body: '批 D 待改 · 此树中',
  getting_started_excerpts_load_failed: '批 D 待改 · 库存',
  settings_data_clear_device_confirm_signed_in: '批 D 待改 · 回灌'
}

/** 官网字面量豁免（file:line）；legal IndexedDB 与批 D 双源备忘。 */
export const PRODUCT_SURFACE_WEBSITE_EXEMPTIONS: readonly ProductSurfaceWebsiteExemption[] = [
  {
    file: 'website/src/seo/json-ld.ts',
    line: 114,
    reason: 'legal 隐私正文 IndexedDB · 批 A 豁免'
  },
  {
    file: 'website/src/seo/json-ld.ts',
    line: 119,
    reason: '批 D 待改 · display anchors（FAQ 双源）'
  },
  {
    file: 'website/src/i18n/en.ts',
    line: 342,
    reason: 'legal 隐私正文 IndexedDB · 批 A 豁免'
  },
  {
    file: 'website/src/i18n/en.ts',
    line: 345,
    reason: '批 D 待改 · display anchors（FAQ 双源）'
  },
  {
    file: 'website/src/i18n/zh.ts',
    line: 165,
    reason: '批 B 待改 · 配额（Pricing 文案）'
  },
  {
    file: 'website/src/i18n/zh.ts',
    line: 317,
    reason: '批 D 待改 · 邻域（FAQ 双源）'
  },
  {
    file: 'website/src/i18n/zh.ts',
    line: 320,
    reason: 'legal 隐私正文 IndexedDB · 批 A 豁免'
  }
]

/** Search / Library / 搜索 / 资料库：永不豁免。 */
export function isNeverExemptProductSurfaceMatch(matched: string): boolean {
  if (FORBIDDEN_SEARCH_PATTERN.test(matched)) return true
  if (FORBIDDEN_LIBRARY_PATTERN.test(matched)) return true
  if (matched === '搜索' || matched === '资料库') return true
  if (/^library$/i.test(matched)) return true
  return false
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const hit = text.match(pattern)
    if (hit?.[0]) return hit[0]
  }
  return null
}

function firstSubstring(text: string, needles: readonly string[]): string | null {
  for (const needle of needles) {
    if (text.includes(needle)) return needle
  }
  return null
}

/** 返回命中的禁用词（默认仅 Search/Library，兼容旧调用）；无违规则 null。 */
export function findProductSurfaceLabelViolation(text: string): string | null {
  const search = text.match(FORBIDDEN_SEARCH_PATTERN)
  if (search) return search[0]
  const library = text.match(FORBIDDEN_LIBRARY_PATTERN)
  return library ? library[0] : null
}

/** L1 扫描（按 locale）。 */
export function findProductSurfaceL1Hit(text: string, locale: ProductSurfaceLocale): string | null {
  if (locale === 'en') {
    return firstMatch(text, L1_EN_PATTERNS)
  }
  return firstSubstring(text, L1_ZH_SUBSTRINGS)
}

/** L3 扫描（按 locale）。 */
export function findProductSurfaceL3Hit(text: string, locale: ProductSurfaceLocale): string | null {
  if (locale === 'en') {
    return firstMatch(text, L3_EN_PATTERNS)
  }
  return firstSubstring(text, L3_ZH_SUBSTRINGS)
}

/**
 * 判定单条文案命中：优先 L1，否则 L3。
 * `keyExempt` 为 true 时仍拦永不豁免词（Search/Library/搜索/资料库）。
 */
export function classifyProductSurfaceHit(
  text: string,
  locale: ProductSurfaceLocale,
  options?: { keyExempt?: boolean }
): { level: ProductSurfaceHitLevel; matched: string } | null {
  const keyExempt = options?.keyExempt === true
  const l1 = findProductSurfaceL1Hit(text, locale)
  if (l1) {
    if (!keyExempt || isNeverExemptProductSurfaceMatch(l1)) {
      return { level: 'L1', matched: l1 }
    }
    // 豁免 key 且非永不豁免词：跳过该 L1，继续扫 L3（亦因豁免而忽略）
  }

  if (keyExempt) return null

  const l3 = findProductSurfaceL3Hit(text, locale)
  if (l3) return { level: 'L3', matched: l3 }
  return null
}

/** 校验单条用户可见文案（Search/Library 硬禁，兼容旧调用）。 */
export function assertProductSurfaceLabelAllowed(label: string): void {
  const matched = findProductSurfaceLabelViolation(label)
  if (matched) {
    throw new Error(`产品面文案禁止包含 ${matched}: ${label}`)
  }
}

/** 扫描 chrome.i18n messages.json（指定 locale）。 */
export function scanMessagesForProductSurfaceViolations(
  messages: Record<string, { message?: string }>,
  locale: ProductSurfaceLocale
): { errors: ProductSurfaceLabelViolation[]; warnings: ProductSurfaceLabelViolation[] } {
  const errors: ProductSurfaceLabelViolation[] = []
  const warnings: ProductSurfaceLabelViolation[] = []
  for (const [key, entry] of Object.entries(messages)) {
    const message = entry.message ?? ''
    const keyExempt = Object.prototype.hasOwnProperty.call(PRODUCT_SURFACE_EXEMPT_KEYS, key)
    const hit = classifyProductSurfaceHit(message, locale, { keyExempt })
    if (!hit) continue
    const row: ProductSurfaceLabelViolation = {
      key,
      message,
      matched: hit.matched,
      level: hit.level,
      locale
    }
    if (hit.level === 'L1') errors.push(row)
    else warnings.push(row)
  }
  errors.sort((a, b) => a.key.localeCompare(b.key))
  warnings.sort((a, b) => a.key.localeCompare(b.key))
  return { errors, warnings }
}

/** @deprecated 兼容旧名：仅 en L1（含 Search/Library 与新词表）。 */
export function scanEnMessagesForProductSurfaceViolations(
  messages: Record<string, { message?: string }>
): ProductSurfaceLabelViolation[] {
  return scanMessagesForProductSurfaceViolations(messages, 'en').errors
}

/** 豁免 key 必须仍存在于 en（防清单腐烂）。 */
export function findStaleProductSurfaceExemptKeys(enKeys: Iterable<string>): string[] {
  const present = new Set(enKeys)
  return Object.keys(PRODUCT_SURFACE_EXEMPT_KEYS)
    .filter(key => !present.has(key))
    .sort()
}
