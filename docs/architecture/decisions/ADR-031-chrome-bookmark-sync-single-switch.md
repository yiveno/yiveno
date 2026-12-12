---
created: 2026-12-13T06:15:53+08:00
updated: 2026-12-13T07:00:00+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已接受
upstream: 用户定版（书签同步合并：只问是否开启同步；首次全量=内部结果）；取代 ADR-024；产品文档 Settings / 书签 Normative
downstream: extension/src/core/settings/user-settings.ts；settings-handler；Settings 保存分区；GS Bookmarks tab；CHROMEWEBSTORE.md；CURRENT / session-boot 冻结句；空态/i18n（批 3）· service 门禁收敛（批 4）
---

# ADR-031: 书签单一同步开关（取代 Import ≠ Sync）

- **状态：** 已接受
- **日期：** 2026-12-13
- **决策者：** 维护者（定版：只问是否开启书签同步；首次全量是内部结果）
- **前置：** ADR-023 墓碑；**取代** [ADR-024](./ADR-024-chrome-bookmark-ingest-vs-sync.md)
- **取代：** ADR-024（一次性导入与持续同步拆分）

## 背景

ADR-024 把 `chromeBookmarkIngestEnabled`（一次性导入授权）与 `chromeBookmarkSyncEnabled`（持续同步）拆成两键，Settings 另挂「导入现有书签」按钮。用户面同时出现「导入」与「同步」两套概念，知情同意与产品心智过载；首次全量灌库本是开同步后的内部结果，不应再当独立用户动作。

## 决定

1. **用户面只问同步：** Settings 与 Getting Started Bookmarks tab 只暴露 **是否开启书签同步**；**删除**用户面「一次性导入 / 重新导入」按钮、一次性条款与 GS 同步建议卡。
2. **开 = 全量 + 跟随：** `chromeBookmarkSyncEnabled=true` 时一并置 `chromeBookmarkIngestEnabled=true`，触发幂等 `ensure`（首次全量 / 补洞为**内部**结果）并挂 `bookmarks.on*` + repair / reconcile 门禁。
3. **关 = 保留已入库、停止跟随：** `chromeBookmarkSyncEnabled=false` 时**连带**置 `chromeBookmarkIngestEnabled=false`；卸监听、停 ensure 触发、停对账门禁；**不删**已入库书签 Memory。
4. **内部字段：** `chromeBookmarkIngestEnabled` 为 sync 的内部派生（开 sync 写 true、关写 false；读路径 parse 强制相等）；service 门禁（ensure / scheduleEnsure / 冷启动）查 **sync**；**禁止**再作为 Settings 用户面独立开关或「只导入不开同步」产品路径。
5. **迁移（sync 权威）：** 存量「只导入」（`ingest=true` 且 `sync=false`）→ **映射为关**（两键均 false）；**数据不动**、**不重跑全量**。缺 `chromeBookmarkSyncEnabled` 字段时仍 `sync = ingest`（旧升级语义保留）。
6. **披露：** 商店 `bookmarks` 权限口径 = 用户**开启同步**后读浏览器书签入本机库并跟随变更；非静默扫描、非独立「Import」CTA。

## 不做（本 ADR；分批落地）

- ~~不改 GS 书签 tab 产品壳（批 2）~~ → **已落地**（同意即写 `chromeBookmarkSyncEnabled=true`；删 onetime / 建议卡）。
- ~~不扫空态 / 残留 i18n 导入词（批 3）~~ → **已落地**（空态 fuel `sync_off`；Vault/Side Panel 用户面 Import→Sync；删 Settings 导入专用 i18n key）。
- ~~不收敛 service 层 ingest vs sync 门禁细节（批 4）~~ → **已落地**（ensure/scheduleEnsure/冷启动门查 sync；ingest 读路径派生自 sync；handler 忽略单独 ingest patch）。
- 不改摘录 Tab / Omnibox / 云同步叙事；不把书签写成云 sync。

## 后果

- Settings 保存分区：单一 sync 开关 + 开关下进度（「同步中」）；无导入按钮。
- GS Bookmarks tab：与 Settings 同语义；一点开启同步（handler 连带 ingest + ensure）；无同步建议卡。
- `handleUpdateUserSettings`：用户面以 sync 为权威；关 sync 必关 ingest 且不调用 ensure。
- 产品文档 / CURRENT / session-boot 冻结句以本 ADR 为准；ADR-024 标为已取代。
