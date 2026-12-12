---
created: 2026-11-16T20:02:02+08:00
updated: 2026-12-13T06:15:53+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已取代
upstream: docs/product/Yiveno-产品文档-v4.0.md（§5.8 Getting Started · Settings 书签）
downstream: 见 ADR-031
---

# ADR-024: 书签一次性导入与持续同步拆分（已取代）

- **状态：** **已取代**（由 [ADR-031](./ADR-031-chrome-bookmark-sync-single-switch.md) 取代 · 2026-12-13）
- **日期：** 2026-11-16
- **决策者：** 维护者（知情同意：Import ≠ Sync）
- **前置：** 产品文档书签灌库默认关；Getting Started 一次性 Import 文案；ADR-023 墓碑

## 背景

原先单一 `chromeBookmarkIngestEnabled` 同时控制一次性 bulk 与 `bookmarks.*` 持续监听。Getting Started 授权文案是一次性说法，但点下后实际开启持续同步——知情同意缺口。

## 决定（历史 · 已失效）

1. **两键：** `chromeBookmarkIngestEnabled` = 一次性导入授权记录（默认关）；`chromeBookmarkSyncEnabled` = 持续同步（默认关）。
2. **GS：** 同意只置 ingest → 立即 bulk；导入完成后可建议开 sync（可 dismissal）；不暗开 sync。
3. **Settings：** 主开关 = sync（开时披露并导入现有；关只卸监听）；ingest 已开时提供「重新导入」；锚点 `#chrome-bookmark-sync`。
4. **门禁：** 监听 / repair alarm / reconcile·repair = sync；会话级 ensure 补洞仍查 ingest（finalize 内对账仍受 sync）。
5. **迁移：** 存量缺 `chromeBookmarkSyncEnabled` 时 `sync = ingest`。

## 取代说明

用户面改为**只问是否开启书签同步**；首次全量为开同步后的内部结果；删除 Settings 导入按钮 / 一次性产品概念。权威见 **ADR-031**。

## 不做

- 不改摘录 Tab / Omnibox / 云同步叙事。
- 不把 Side Panel 空库燃料改成第三套授权流（仍深链 Settings sync 开关）。
