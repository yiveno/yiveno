---
title: 2026-12 AG-OPT-03 Batch 3B posting 未命中分类与最大可修类修复
created: 2026-12-07T02:31:49+08:00
updated: 2026-12-07T02:43:43+08:00
author: agent:cursor
scope: AG-OPT-03 Batch 3B；开发集 76 条 posting 未命中分类；objectType posting 桥接；不调验证集/E3
status: complete
upstream: Batch 3A 701e314d；本会话开工 HEAD e57b96ee（已含 9f112ff6 修复）；证据补齐 + 分类母集冻结
downstream: runs/candidate-stage-diag-2026-12-07 复测；runs/candidate-stage-diag-2026-12-07-pre3b；runs/posting-miss-classify-3b
---

# AG-OPT-03 Batch 3B · posting 未命中分类与修复

## Step 0

| 项               | 值                                                                          |
| ---------------- | --------------------------------------------------------------------------- |
| 本会话开工 HEAD  | `e57b96eeca2238b28b3f9d44b0dd7e22f7e04205`（已含 `9f112ff6` 生产修复）      |
| 工作区           | 干净起步；eval runs 仅本批将写入的诊断/分类产物；与源码面可交集但属本批交付 |
| 改前 `test:must` | **29 files / 214 tests** 全绿                                               |
| 验证集 / E3      | **未**跑选型指标、**未**调参                                                |

> 说明：生产修复已在 `9f112ff6` 落地；本会话补齐「修前 76 分类母集」冻结、门控单测与 disposition 可复核数字（先前 classify 产物曾被修后残差 53 覆盖）。

## 1. 修前分类（开发集 76 · 互斥 · 和=76）

母集：`runs/candidate-stage-diag-2026-12-07-pre3b/`（= Batch 3A `701e314d` 诊断行）。  
分类脚本默认读该基线，避免修后复跑冲掉 76。

| 机制桶                        |   计数 | 代表性机制（不贴线索原文）                                                                                                                                          |
| ----------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 线索词不在文档任何字段        | **65** | 联想层 contentTerms 与 title/keywords/url 无子串重叠（vague-associative 为主）                                                                                      |
| 查询侧 token 选择丢弃         | **11** | 规则 parse 把闭集 objectType 词面（video/page…）从 content 残留抠走，精排 filterClue 不再含该词；金标 URL/domain/title 上仍有同形 token → raw 可交、filterClue 不交 |
| 词在文档但未入索引            |  **0** | —                                                                                                                                                                   |
| CJK 切分不一致                |  **0** | —                                                                                                                                                                   |
| 书签字段稀疏（仅 url/domain） |  **0** | 76 条均有 title+keywords 等字段                                                                                                                                     |

**计数之和 = 76。** 产物：`runs/posting-miss-classify-3b/summary.json`（`sumEquals76: true`）。

### 为何不修最大计数桶（65）

「词不在字段」无通用 posting/分词修复：禁止内容别名灰名单，Batch 3 向量保底已否决。本批修**最大可修机制桶** = 查询侧 token 丢弃（11）。

## 2. 修复机制

1. **`pickPostingLookupTokensFromParsed`**：对 content 词面与各 objectType canonical **分别**分词再并集（禁止拼成一句改写 hyphen 折词）。
2. **门控**：仅当 **content posting 非空** 时，用并集 tokens 扩倒排池；content posting 全空 → 仍走 scan（避免 `page` 等类型词单独锁倒排、挤掉 scan 回退）。
3. **精排 / 佐证不变**：`buildFilterClueFromParsed` 仍 content-only；`retrievalContentTerms` 不含类型词面；**不**放宽佐证门、**不**降低 `RECALL_MIN_MATCH_SCORE`。
4. 生产：`lookupCandidateIdsByTokens`；eval/诊断内存近似：`filterItemsByPostingLookupTokens`（稀有度截断，对齐 IDB）。

同类变体单测：video（domain/URL）与 page（title）桥接；content token 在分别并集后不得丢失；`listForKeywordRecall` content-first 扩池 / 全空 scan 门控。

## 3. 开发集复测（规则 parse · 零 hosted LLM）

| 指标                                | 修前 |                                              修后 |
| ----------------------------------- | ---: | ------------------------------------------------: |
| 正例候选未入池                      |   76 |                                     **53**（↓23） |
| 新未入池（相对修前 miss 集）        |    — |                                             **0** |
| 其中 query_token_discarded 入倒排池 | 0/11 |                **10/11**（inverted + postingHit） |
| content 全空→scan 顺带入池          |    — | **13**（仍无 postingHit；属门控副作用，非类型桥） |
| 入池后佐证通过（本批救援 23）       |    — |                                             **0** |
| 入池后 keywordScore≥10（救援 23）   |    — |                                             **0** |
| 错误记忆未救援                      |  137 |                               **137**（本批不修） |
| 错误记忆 corrPass 线索数            |  123 |                                     **123**（Δ0） |
| 错误记忆 finalRank≤5                |   45 |                                      **45**（Δ0） |

`test:must`：**29 files / 214+**（含本批新增门控用例）全绿。

## 4. 文件清单

| 路径                                                                 | 说明                                           |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| `extension/src/core/recall/orchestrate-keyword-recall.ts`            | `pickPostingLookupTokensFromParsed` + 门控语义 |
| `extension/src/application/memory/memory-item-service.ts`            | content-first 再扩 objectType posting          |
| `extension/src/infrastructure/indexeddb/keyword-index-repository.ts` | `lookupCandidateIdsByTokens`                   |
| `extension/src/core/recall/extract-document-index-tokens.ts`         | `filterItemsByPostingLookupTokens`             |
| eval stub / `candidate-stage-diag.ts` / classify 脚本                | 对齐生产 posting；分类读 pre3b 基线            |
| `runs/candidate-stage-diag-2026-12-07-pre3b/`                        | 修前 76 未入池冻结                             |
| 术语表 + 产品文档 § 理解链路                                         | filterClue vs posting tokens                   |
| 本文件                                                               | disposition                                    |
