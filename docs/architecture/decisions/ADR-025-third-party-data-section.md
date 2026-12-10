---
created: 2026-11-16T21:57:50+08:00
updated: 2026-12-11T03:59:00+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已取代（2026-12-11：第三方导入整块移除）
upstream: docs/product/Yiveno-产品文档-v4.0.md（§5.5 Settings IA）
downstream: 无（导入 UI / storage / 消息已删除）
---

# ADR-025: 第三方数据独立分区与按来源管理

> **取代注（2026-12-11）：** 书签数据属于浏览器；Yiveno 只维护摘录，对书签只做只读索引加标注层。第三方导入会在 Yiveno 库里造第二个书签所有者，已整块移除（Raindrop / Pocket 文件导入、Settings 小节、消息与 `corpusSource` 字段）。迁移走 Chrome 书签管理器导入 HTML。下文为历史原文，不再是现行契约。

- **状态：** 已取代（2026-12-11）。历史：已接受（2026-12-09：侧栏不再单列 `third_party`，UI 并入 `capture`「保存与导入」小节；`?section=third_party` 深链别名保留。按来源管理 / 硬删 / 状态 map 契约不变。）
- **日期：** 2026-11-16
- **决策者：** 维护者（Task Brief：第三方数据分区）
- **前置：** §5.10.6 Raindrop / Pocket 文件导入已上线；Settings「数据与隐私」曾内嵌导入组

## 背景

Raindrop / Pocket 导入原先塞在「数据与隐私」的 Bring in 组，没有按来源的条数/上次导入可见性，也无法只清某一来源的本机导入副本。用户需要统一管理入口，且隐私分区应聚焦披露、备份与清除，而非第三方迁入。

## 决定

1. **单独立栏：** Settings 新增 `third_party`（文案「第三方数据」/ Third-party data），插在 `capture` 之后；导入 UI 从 `privacy` 迁出。
2. **按来源管理：** 每来源一张卡（仅 Raindrop + Pocket）：导入 + 状态行（条数 / 上次导入；失败可见）+ 一键删除全部导入。
3. **硬删语义：** 按 `corpusSource` 硬删本机 bookmark 副本（`hardDeleteMany` 同路径）；清除该来源导入状态；失效书签对齐缓存；不动原服务与 Chrome 书签；同文件可再导入带回。
4. **状态按来源记：** `yiveno.thirdPartyCorpusImport` 由单条 State 改为 `{ raindrop?, pocket? }` map；读路径迁移旧单条。消息：`GET_THIRD_PARTY_CORPUS_SUMMARY`、`DELETE_THIRD_PARTY_CORPUS_BY_SOURCE`；删除无人调用的 `GET_THIRD_PARTY_CORPUS_IMPORT_STATUS`。

## 不做

- 不新增导入来源；不改导入字段（正文/tag/collection）；不在 UI 新提 50 条上限文案变更（§5.10.6 Normative 上限仍在）。
- 不改摘录 Tab、Omnibox、云同步、Dreaming、Recall 主路径。
