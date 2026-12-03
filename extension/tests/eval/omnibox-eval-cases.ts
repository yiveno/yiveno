import { RECALL_EVAL_IDS, type RecallEvalItemId } from './recall-eval-ids'
import type {
  RecallEvalCase,
  RecallEvalClueClass,
  RecallEvalExpectation
} from './recall-eval-cases'

/**
 * Omnibox 本机快跳轨 must 评测用例（ADR-007 · ADR-021）。
 * 仅具体锚点 + R0 负例；不含多轮 / need_a_clue / 逛一簇（属 Side Panel 契约）。
 */
export interface OmniboxEvalCase {
  id: string
  clue: string
  clueClass: RecallEvalClueClass
  expectation: RecallEvalExpectation
  /** 中文说明：为何 Omnibox 应过此 case */
  note: string
}

/** Omnibox must：全字符匹配入选；与 `run-omnibox-eval` / Vault 同口径。 */
export const OMNIBOX_EVAL_CASES: OmniboxEvalCase[] = [
  {
    id: 'omnibox-concrete-mv3',
    clue: 'Manifest V3',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.chromeExtensionMv3 },
    note: '标题专有名词快跳'
  },
  {
    id: 'omnibox-concrete-i18n-token',
    clue: 'i18n:check',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.deployChecklistExcerpt },
    note: '摘录独特 token（标点切分后各词项均须子串命中）'
  },
  {
    id: 'omnibox-concrete-github-path',
    clue: 'github.com/cqw',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.githubRepo },
    note: '域名+路径'
  },
  {
    id: 'omnibox-concrete-rt-host',
    clue: 'rottentomatoes.com',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.oppenheimerRtExcerpt },
    note: '纯 host 对齐摘录'
  },
  {
    id: 'omnibox-concrete-cloudflare',
    clue: 'Cloudflare Workers',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.cloudflareWorkersGuide },
    note: '书签标题词面'
  },
  {
    id: 'omnibox-concrete-retention-title',
    clue: 'retention analysis',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.retentionFramework },
    note: '标题关键词（全部词项须命中）'
  },
  {
    id: 'omnibox-concrete-product-doc',
    clue: 'product doc',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.yivenoProductDoc },
    note: '两篇 Yiveno 书签并存时靠更具体词'
  },
  {
    id: 'omnibox-concrete-empty-state',
    clue: 'empty-state tiers',
    clueClass: 'concrete',
    expectation: { kind: 'top1', expectedId: RECALL_EVAL_IDS.weeklyReviewNote },
    note: '摘录正文锚点'
  },
  {
    id: 'omnibox-prefix-github',
    clue: 'gi',
    clueClass: 'concrete',
    expectation: { kind: 'in_topk', expectedId: RECALL_EVAL_IDS.githubRepo, k: 5 },
    note: '2 字符域名前缀；地址栏每键即候选用例'
  },
  {
    id: 'omnibox-prefix-rottentomatoes',
    clue: 'rotte',
    clueClass: 'concrete',
    expectation: { kind: 'in_topk', expectedId: RECALL_EVAL_IDS.oppenheimerRtExcerpt, k: 5 },
    note: '域名前缀 rotte → rottentomatoes 摘录'
  },
  {
    id: 'omnibox-semi-note-deploy',
    clue: 'deploy',
    clueClass: 'concrete',
    expectation: { kind: 'in_topk', expectedId: RECALL_EVAL_IDS.deployNoteExcerpt, k: 3 },
    note: '附注字面 deploy（自然语言口语归 Side Panel，不在 Omnibox must）'
  },
  {
    id: 'omnibox-negative-songs',
    clue: 'play some songs I like',
    clueClass: 'negative',
    expectation: { kind: 'no_match' },
    note: '口语多词无法全字符命中 → 诚实空；引导 Side Panel'
  },
  {
    id: 'omnibox-negative-summarize',
    clue: 'summarize the latest news for me',
    clueClass: 'negative',
    expectation: { kind: 'no_match' },
    note: '助手摘要非关键字快跳'
  },
  {
    id: 'omnibox-negative-bored-pick',
    clue: 'pick something fun for me',
    clueClass: 'negative',
    expectation: { kind: 'no_match' },
    note: '纯助手发令 → 全字符无命中'
  },
  {
    id: 'omnibox-negative-zh-only',
    clue: '红白',
    clueClass: 'negative',
    expectation: { kind: 'no_match' },
    note: '语料无中文文本；Omnibox 纯词面无翻译 → 诚实 no_match'
  },
  {
    id: 'omnibox-concrete-deep-red',
    clue: 'deep red',
    clueClass: 'concrete',
    expectation: {
      kind: 'in_topk',
      expectedId: RECALL_EVAL_IDS.excerptMatchEmbedded,
      k: 3
    },
    note: '多词全字符：deep + red 均须子串命中'
  },
  {
    id: 'omnibox-concrete-deploy-checklist',
    clue: 'deploy checklist',
    clueClass: 'concrete',
    expectation: {
      kind: 'in_topk',
      expectedId: RECALL_EVAL_IDS.deployNoteExcerpt,
      k: 3
    },
    note: '附注短语：全部词项命中 + 短语连贯优先'
  }
]

/** 将 Omnibox case 转为 recall-eval runner 可复用的 gate=must 形态（单测 judge 复用）。 */
export function toRecallEvalMustCase(item: OmniboxEvalCase): RecallEvalCase {
  return {
    id: item.id,
    clue: item.clue,
    clueClass: item.clueClass,
    gate: 'must',
    expectation: item.expectation,
    note: item.note
  }
}

/** 断言用：期望命中的 corpus id 全集（防 case 写错 id）。 */
export const OMNIBOX_EVAL_EXPECTED_IDS: RecallEvalItemId[] = OMNIBOX_EVAL_CASES.flatMap(item => {
  const { expectation } = item
  if (expectation.kind === 'no_match') {
    return []
  }
  return [expectation.expectedId]
})
