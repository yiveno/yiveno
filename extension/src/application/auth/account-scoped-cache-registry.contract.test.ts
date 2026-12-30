/**
 * 账号级缓存注册表契约：静态扫描 extension/src 生产源码，
 * 发现的 yiveno 键字面量必须归入四集合之一；未归类即红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

import { listAccountScopedStorageKeys } from '@/application/auth/account-scoped-cache-registry'

const SRC_ROOT = join(import.meta.dirname, '../..')

/** 会话核心：device / binding / legacy auth（退出与 handoff 单独写，不进账号缓存注册表）。 */
const SESSION_CORE_KEYS = new Set([
  'yiveno:device_session',
  'yiveno:account_binding',
  'yiveno:auth_session'
])

/**
 * 设备级：跟安装/本机设备走，换号保留。
 * 逐项理由，禁止通配符放行。
 */
const DEVICE_SCOPED_KEYS: Readonly<Record<string, string>> = {
  'yiveno:extension_install_id': '安装级设备指纹，跨账号保留',
  'yiveno:trial_token_session': '安装级试用令牌，未登录云 AI',
  'yiveno:local_profile': '本机档 localProfileId，回迁目标',
  'yiveno:uninstall_revoke_token': '卸载票；退出路径单独清，非账号缓存注册表',
  'yiveno:turnstile_captcha_state': '本机 Turnstile 失败态，跟设备',
  'yiveno:anon_exchange_401_backoff': '遗留匿名交换退避；启动清 legacy 键',
  'yiveno:anonymous_captcha_state': '遗留匿名 captcha；启动清 legacy 键',
  'yiveno:pending_anon_session': '遗留匿名 pending；启动清 legacy 键',
  'yiveno.userSettings': '本机用户设置（AI/书签开关等），非账号桶',
  'yiveno.installOnboardingDone': '安装级 onboarding 完成标记',
  'yiveno.colorModePreference': '本机外观偏好',
  'yiveno.accentPreference': '本机强调色偏好',
  'yiveno.voiceMicGranted': '本机麦克风授权记忆',
  'yiveno.firstRecallOpenDone': '本机首次开 Recall 标记',
  'yiveno.firstDataEncouragementShown': '本机首次鼓励条',
  'yiveno.greetingLastShownKey': '本机日历问候上次展示 key（避开连续重复）',
  'yiveno.coldStartPostReleaseBannerDismissedReadyAt': '本机冷启动条关闭',
  'yiveno.dev.warnErrorLogRing.v1': '本机开发者 warn 环（非账号）',
  'yiveno.dev.lastSaneFusionDecision':
    '本机 DEV：最近一次 SANE 融合判定快照（session；非账号；不含 clue）',
  'yiveno.dev.lastBridgeCorroborationDecision':
    '本机 DEV：最近一次 bridge/content 佐证判定快照（session；可含词集；不含 clue）',
  'yiveno.dev.bridgeCorroborationDecisionRing':
    '本机 DEV：bridge/content 佐证判定环（session；历史剥 cos 表/书签标题；不含 clue）',
  // 非 yiveno 前缀：Vault / Library 书签树展开态（chrome.storage.session）
  vault_bookmark_tree_expanded_v1: '设备级 UI：本机会话书签树展开文件夹；跟浏览器会话不跟账号桶',
  library_bookmark_tree_expanded_v1: '设备级 UI 遗留键（Vault 改名前）；迁移后删除，跟设备会话'
}

/**
 * 全局 / 设备共享运行态：alarm 名、DOM 事件、域名、跨会话 tab id、导入进度等。
 * 逐项理由。
 */
const GLOBAL_OR_NON_ACCOUNT_KEYS: Readonly<Record<string, string>> = {
  'yiveno.com': '官网域名字面量，非 storage key',
  'yiveno.cn': '官网域名字面量，非 storage key',
  'yiveno:accent-changed': '页内 CustomEvent 名',
  'yiveno:color-scheme-changed': '页内 CustomEvent 名',
  'yiveno.memory_cloud_sync': 'chrome.alarms 名',
  'yiveno.dreaming': 'chrome.alarms 名',
  'yiveno.link_status_sweep': 'chrome.alarms 名',
  'yiveno.excerpt-media-fetch': 'chrome.alarms 名',
  'yiveno.chrome_bookmark_repair': 'chrome.alarms 名',
  'yiveno.media-byte-download': 'chrome.alarms 名（媒体字节下拉）',
  'yiveno.media-byte-upload': 'chrome.alarms 名（媒体字节上传）',
  'yiveno.gettingStartedTabId': '扩展页 tab 跟踪（设备级 UI）',
  'yiveno.settingsTabId': '扩展页 tab 跟踪',
  'yiveno.vaultTabId': '扩展页 tab 跟踪',
  'yiveno.libraryTabId': '扩展页 tab 跟踪',
  'yiveno.reviewTabId': '扩展页 tab 跟踪',
  'yiveno.websiteAccountAuthTabId': '官网登录 tab 跟踪',
  'yiveno.popupRecallPrefill': '会话预填（session；关 Panel 丢）',
  'yiveno.recallPrefill': '会话预填',
  'yiveno.voiceRecallHandoff': '语音 handoff session',
  'yiveno.voiceOffscreenOpenedAt': '语音 offscreen 打开时间戳（session；孤儿时长上限）',
  'yiveno.voiceRecallNotificationClickMap':
    '语音通知点击映射（chrome.storage.session；开面板不依赖 await 读此键）',
  'yiveno.captureEchoCooldown': '本机体验痕迹：在场回响冷却时间戳；换号保留（本批不改清理语义）',
  'yiveno.coldStartEnrichmentBatch': '冷启动 enrichment 批进度（本机）',
  'yiveno.coldStartPipeline': '冷启动管道态（本机）',
  'yiveno.dualThreadSketchUpload': '双线程 sketch 上传态（本机）',
  'yiveno.excerptCaptureCount': '本机摘录计数展示',
  'yiveno.memoryEnrichmentBackfill': 'enrichment 回填游标（本机）',
  'yiveno.memoryLibraryRevision': '库修订信号（本机）',
  'yiveno.memoryVaultRevision': '库修订信号（本机）',
  'yiveno.portraitInferenceSuppressions': '画像抑制规则（本机偏好）',
  'yiveno.recallOutcomePairs': '本机体验痕迹：Recall 适应缓冲对；清库路径另清（本批不改清理语义）',
  'yiveno.recallTelemetry': '本机体验痕迹：TTE 环缓冲；跟设备诊断（本批不改清理语义）',
  'yiveno:nlgGateMetrics': 'NLG 门禁计数（本机诊断）',
  'yiveno:privacy_prefs': '隐私确认偏好（本机；删号路径另清）',
  'yiveno:residual_provenance': '身份残留 provenance（本机）',
  'yiveno:sign_out_remap_notice': '退出回迁提示（一次性 UI）',
  'yiveno:detail_delete_success_notice':
    '详情删除成功一次性提示（chrome.storage.session；回重点本消费；非账号桶）',
  'yiveno:pending_vault_purge': '退出/清库半毁脏标记；SW 启动补清',
  'yiveno:signout_remap_marker': '回迁 marker（本机）',
  'yiveno:behavior_history_import': '浏览习惯导入进度（本机）',
  'yiveno:bookmark_import_decision': '书签导入决策（本机）',
  'yiveno:chrome_bookmark_import': '书签导入进度（本机）',
  'yiveno:chrome_bookmark_repair_state': '书签修复态（本机）',
  'yiveno:chrome_bookmark_sync_pending': '书签同步 pending（本机）',
  'yiveno:chrome_bookmark_sync_activity':
    '书签增量同步活动态（session；金库胶囊同步中/上次同步；本机 UI，非账号桶）',
  'yiveno:chrome_bookmark_tombstones': '书签 tombstone（本机；ADR-023；按 owner 分桶）',
  'yiveno:import_batches': '通用文件导入批次元数据（本机；按账号清理）'
}

/**
 * 页面 sessionStorage 账号态（UI 清，不进 SW 注册表 storageKeys）。
 */
const PAGE_ACCOUNT_SCOPED_KEYS: Readonly<Record<string, string>> = {
  'yiveno.settings.personalization.understandingLayout.v1':
    'Settings 了解卡布局提示；退登/换号由页内 clearUnderstandingLayoutHint'
}

/** yiveno 前缀键（主扫描）。 */
const KEY_LITERAL_RE = /['"](yiveno[.:][a-zA-Z0-9_.:-]+)['"]/g

/**
 * 非 yiveno 前缀的 chrome.storage session/local 键常量。
 * 仅匹配 *STORAGE_KEY / *SESSION_KEY 导出，避免误扫普通 `_KEY`（如 type/section）。
 */
const NON_YIVENO_STORAGE_KEY_RE =
  /(?:STORAGE_KEY|SESSION_KEY)\s*=\s*['"]([a-z][a-zA-Z0-9_.:-]{2,})['"]/g

function shouldSkipSourcePath(relPath: string): boolean {
  if (relPath.includes(`${join('dev')}${join('/')}`) || relPath.includes('/dev/')) {
    return true
  }
  // DEV 探针横切（原 dev/）；生产 alias 空桩，键不进账号级清理注册表
  if (
    relPath.includes(`${join('infrastructure', 'debug')}${join('/')}`) ||
    relPath.includes('/infrastructure/debug/')
  ) {
    return true
  }
  if (/\.(test|spec)\.(ts|tsx|vue|js|mjs)$/.test(relPath)) {
    return true
  }
  if (
    relPath.includes('__tests__') ||
    relPath.includes('/fixtures/') ||
    relPath.includes('/fixture/')
  ) {
    return true
  }
  if (relPath.includes('/mocks/')) {
    return true
  }
  return false
}

function walkProductionSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = statSync(abs)
    if (st.isDirectory()) {
      out.push(...walkProductionSourceFiles(abs))
      continue
    }
    if (!/\.(ts|tsx|vue|js|mjs)$/.test(name)) {
      continue
    }
    const rel = relative(SRC_ROOT, abs)
    if (shouldSkipSourcePath(rel)) {
      continue
    }
    out.push(abs)
  }
  return out
}

function collectYivenoKeyLiteralsFromSource(source: string): Set<string> {
  const keys = new Set<string>()
  for (const match of source.matchAll(KEY_LITERAL_RE)) {
    const key = match[1]
    if (key) {
      keys.add(key)
    }
  }
  // 直接 chrome.storage.local/session 调用中的字面量键（含数组项）
  const storageCallRe =
    /chrome\.storage\.(local|session)\.(get|set|remove)\(\s*(\[[^\]]*\]|['"][^'"]+['"]|\{[^}]*\})/g
  for (const match of source.matchAll(storageCallRe)) {
    const arg = match[3] ?? ''
    for (const inner of arg.matchAll(KEY_LITERAL_RE)) {
      const key = inner[1]
      if (key) {
        keys.add(key)
      }
    }
    // 非 yiveno 前缀字面量：仅收 vault_/library_ 书签树展开键族，避免误扫
    for (const inner of arg.matchAll(/['"]((?:vault|library)_[a-zA-Z0-9_.:-]{2,})['"]/g)) {
      const key = inner[1]
      if (key) {
        keys.add(key)
      }
    }
  }
  // 导出常量名 *STORAGE_KEY / *SESSION_KEY = '…'
  for (const match of source.matchAll(NON_YIVENO_STORAGE_KEY_RE)) {
    const key = match[1]
    if (key && !key.startsWith('yiveno')) {
      keys.add(key)
    }
  }
  return keys
}

function classifyKey(key: string): 'account' | 'device' | 'global' | 'session_core' | null {
  const accountKeys = new Set([
    ...listAccountScopedStorageKeys(),
    ...Object.keys(PAGE_ACCOUNT_SCOPED_KEYS)
  ])
  if (accountKeys.has(key)) {
    return 'account'
  }
  if (SESSION_CORE_KEYS.has(key)) {
    return 'session_core'
  }
  if (key in DEVICE_SCOPED_KEYS) {
    return 'device'
  }
  if (key in GLOBAL_OR_NON_ACCOUNT_KEYS) {
    return 'global'
  }
  return null
}

describe('account-scoped-cache-registry contract · 真扫描', () => {
  it('生产源码 yiveno 与非 yiveno storage 键字面量均已归类到四集合之一', () => {
    const files = walkProductionSourceFiles(SRC_ROOT)
    const discovered = new Set<string>()
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      for (const key of collectYivenoKeyLiteralsFromSource(source)) {
        discovered.add(key)
      }
    }

    expect(discovered.size).toBeGreaterThan(20)

    const unclassified: string[] = []
    for (const key of [...discovered].sort()) {
      if (!classifyKey(key)) {
        unclassified.push(key)
      }
    }
    expect(unclassified, `未归类键：${unclassified.join(', ')}`).toEqual([])
  })

  it('负例：样本中出现未归类账号级 key 时红灯，归类后绿灯', () => {
    const sampleUnclassified = `
      const BAD = 'yiveno.tempUnclassifiedAccountCache.v1'
      await chrome.storage.session.set({ [BAD]: 1 })
    `
    const keys = collectYivenoKeyLiteralsFromSource(sampleUnclassified)
    expect(keys.has('yiveno.tempUnclassifiedAccountCache.v1')).toBe(true)
    expect(classifyKey('yiveno.tempUnclassifiedAccountCache.v1')).toBeNull()

    const sampleClassified = `
      const OK = 'yiveno.subscriptionSnapshot'
    `
    const okKeys = collectYivenoKeyLiteralsFromSource(sampleClassified)
    expect(classifyKey([...okKeys][0]!)).toBe('account')
  })

  it('设备级与全局级白名单每项有归类理由（非空）', () => {
    for (const [key, reason] of Object.entries(DEVICE_SCOPED_KEYS)) {
      expect(reason.trim().length, key).toBeGreaterThan(0)
    }
    for (const [key, reason] of Object.entries(GLOBAL_OR_NON_ACCOUNT_KEYS)) {
      expect(reason.trim().length, key).toBeGreaterThan(0)
    }
    for (const [key, reason] of Object.entries(PAGE_ACCOUNT_SCOPED_KEYS)) {
      expect(reason.trim().length, key).toBeGreaterThan(0)
    }
  })

  it('注册表仍导出 clearAll 且含本批扩面 id', () => {
    const abs = join(import.meta.dirname, 'account-scoped-cache-registry.ts')
    const source = readFileSync(abs, 'utf8')
    expect(source).toContain('export async function clearAllAccountScopedCaches')
    expect(source).toContain("id: 'memoryDuplicateReuseCache'")
    expect(source).toContain("id: 'asyncMemoryLlmEnrichment'")
    expect(source).toContain("id: 'asyncMemoryEmbedding'")
    expect(source).toContain("id: 'bookmarkVaultTreeCache'")
    expect(source).toContain("id: 'vaultTitleCache'")
    expect(source).toContain("id: 'embedCacheByToken'")
    expect(source).toContain("id: 'gsClueSamples'")
    expect(source).toContain("id: 'contentExtractOwnerScanStatus'")
    expect(source).toContain("id: 'excerptMediaRepairInventory'")
    expect(source).toContain("id: 'excerptMediaRepairJob'")
    expect(source).toContain("id: 'captureNotePending'")
  })
})
