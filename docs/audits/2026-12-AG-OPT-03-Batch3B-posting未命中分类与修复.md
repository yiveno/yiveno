---
title: 2026-12 AG-OPT-03 Batch 3B posting 未命中分类与最大可修类修复
created: 2026-12-07T02:31:49+08:00
updated: 2026-12-07T02:31:49+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3B；开发集 76 条 posting 未命中分类；objectType posting 桥接；不调验证集/E3
status: complete
upstream: Batch 3A 701e314d；开工 HEAD 10601f16
downstream: runs/candidate-stage-diag-2026-12-07 复测；runs/posting-miss-classify-3b
---

# AG-OPT-03 Batch 3B · posting 未命中分类与修复

## Step 0

| 项               | 值                                                                     |
| ---------------- | ---------------------------------------------------------------------- |
| 开工 HEAD        | `10601f16d0c3e28a2a015d5651c06298f1c7e6ed`                             |
| 工作区           | 干净；eval runs 仅 gitignore/未跟踪产物，与本批源码面零交集 → 直接继续 |
| 改前 `test:must` | **29 files / 214 tests** 全绿                                          |
| 验证集 / E3      | **未**跑选型指标、**未**调参                                           |

## 1. 修前分类（开发集 76 · 互斥 · 和=76）

对 Batch 3A 诊断中 `mergedCandidate=false` 的 76 条正例书签（全 `postingHit=false`）逐条归类：

| 机制桶                        |   计数 | 代表性机制（不贴线索原文）                                                                                                                                                              |
| ----------------------------- | -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 线索词不在文档任何字段        | **65** | 联想层 contentTerms 与 title/keywords/url 无子串重叠（vague-associative 为主）                                                                                                          |
| 查询侧 token 选择丢弃         | **11** | 规则 parse 把闭集 objectType 词面（video/page…）从 content 残留抠走，`buildFilterClueFromParsed` 精排词面不再含该词；金标 URL/domain/title 上仍有同形 token → raw 可交、filterClue 不交 |
| 词在文档但未入索引            |  **0** | —                                                                                                                                                                                       |
| CJK 切分不一致                |  **0** | —                                                                                                                                                                                       |
| 书签字段稀疏（仅 url/domain） |  **0** | 76 条均有 title+keywords 等字段                                                                                                                                                         |

**计数之和 = 76。**

### 为何不修最大计数桶（65）

「词不在字段」无通用 posting/分词修复：既不能灰名单别名，也不能开已否决的向量保底。本批修**最大可修机制桶** = 查询侧 token 丢弃（11）。

## 2. 修复机制

1. **`pickPostingLookupTokensFromParsed`**：对 content 词面与各 objectType canonical **分别**分词再并集（禁止拼成一句改写 hyphen 折词）。
2. **门控**：仅当 **content posting 非空** 时，用并集 tokens 扩倒排池；content posting 全空 → 仍走 scan（避免 `page` 等类型词单独锁倒排、挤掉 scan 回退）。
3. **精排 / 佐证不变**：`buildFilterClueFromParsed` 仍 content-only；`retrievalContentTerms` 不含类型词面；**不**放宽佐证门、**不**降低 `RECALL_MIN_MATCH_SCORE`。
4. 生产：`lookupCandidateIdsByTokens`；eval/诊断内存近似：`filterItemsByPostingLookupTokens`（稀有度截断，对齐 IDB）。

同类变体单测：video（domain/URL）与 page（title）桥接；content token 在分别并集后不得丢失。

## 3. 开发集复测（规则 parse · 零 hosted LLM）

| 指标                               | 修前 |                                      修后 |
| ---------------------------------- | ---: | ----------------------------------------: |
| 正例候选未入池                     |   76 |                             **53**（↓23） |
| 新未入池（相对修前 miss 集）       |    — |                                     **0** |
| 入池后佐证通过（本批救援子集）     |    — | **0**（类型桥接只入池，佐证仍要 content） |
| 入池后 keywordScore≥10（救援子集） |    — |                                     **0** |
| 错误记忆未救援                     |  137 |                       **137**（本批不修） |
| 负例佐证误命中线索数（粗口径）     |   14 |                              **14**（Δ0） |

`test:must`：**29 files / 214 tests** 全绿。

## 4. 文件清单

| 路径                                                                 | 说明                                           |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| `extension/src/core/recall/orchestrate-keyword-recall.ts`            | `pickPostingLookupTokensFromParsed` + 门控语义 |
| `extension/src/application/memory/memory-item-service.ts`            | content-first 再扩 objectType posting          |
| `extension/src/infrastructure/indexeddb/keyword-index-repository.ts` | `lookupCandidateIdsByTokens`                   |
| `extension/src/core/recall/extract-document-index-tokens.ts`         | `filterItemsByPostingLookupTokens`             |
| eval stub / `candidate-stage-diag.ts` / classify 脚本                | 对齐生产 posting                               |
| 术语表 + 产品文档 § 理解链路                                         | filterClue vs posting tokens                   |
| 本文件                                                               | disposition                                    |
