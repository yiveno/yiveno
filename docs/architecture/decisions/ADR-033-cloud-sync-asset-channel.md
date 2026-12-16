---
created: 2026-12-16T06:20:00+08:00
updated: 2026-12-16T07:20:00+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已接受
upstream: 用户定版（云同步覆盖面批 A · 协议与云端）；ADR-017
downstream: supabase migrations（user_preferences / bookmark_notes）；Worker /api/memory/sync/assets/*；扩展 SyncPrefs asset 水位；批 B 偏好 + 批 C 附注已接线；批 D 计数
---

# ADR-033: 云同步 asset 通道（亲写偏好 + 书签附注层）

- **状态：** 已接受
- **日期：** 2026-12-16
- **决策者：** 维护者（定版：资产类数据须有云端副本；asset 通道与摘录通道同生命周期、独立端点/表/水位）
- **前置：** [ADR-017](./ADR-017-cloud-sync-excerpt-only.md)（云同步仅摘录；禁止借书签整行上云偷渡附注）
- **关系：** **扩展** ADR-017 的同步面（摘录 + 偏好 + 书签附注层）；**不改写** ADR-017 第 2 条（书签 MemoryItem 本体仍不上云）。

## 背景

资产类数据（摘录、亲写偏好、书签附注、图片字节）须有云端副本；退出清空只清缓存与已同步副本。现状云同步只同步 `text_excerpt`；偏好与书签附注只在本机，退出弹窗因此强制导出。

不能塞进现有 `memory_items` 通道：现有语义是整行 LWW + replace 整侧盖云；ADR-017 明文禁止借书签整行上云偷渡附注，要求另开按 URL 附着的附注层。

## 决定

1. **独立 asset 通道**  
   端点、表、水位与摘录通道分离；与摘录同生命周期（开关 / alarm / 串行队列 / Pro 门禁），但 `replace` 与 `restore-latest-backup` **永不**读写 asset 表，也不得把 asset 塞进 `memory_sync_backups` 快照。

2. **同步面扩展**  
   云同步可感范围 = **摘录 + 亲写偏好 + 书签附注层**。书签 `MemoryItem` 本体仍不上云（ADR-017 第 2 条不变）。

3. **书签附注层**  
   按规范化 URL（`url_key`）附着；同 URL 共享；书签删附注存活；仅显式清附注产生墓碑。`url_key` 归一（批 C）：去 hash、host 小写、去默认端口、query 原样保留；本机真相源 = `bookmark_note_annotations`，`clues.note` 为投影。

4. **亲写偏好**  
   每 owner 单例；LWW；首次对齐并集合并；超限阻断。云端单段原文上限 20000 字。

5. **门禁**  
   Free 用户 asset 同步与 Pro 同门禁（`requireProForSync`）；`GET /status` 与 `delete-all` 仍仅需登录。

6. **隐私 ack**  
   隐私说明 ack **只卡 asset 通道**（批 B 已落地：`hasAckedCurrentPrivacyNotice` 在 asset pull/push 入口；未 ack 时 asset 零上行零拉取，摘录通道照跑）。`PRIVACY_NOTICE_VERSION` 随偏好上云披露递增（批 B → 5）。

7. **计数口径**  
   用户面计数改「未同步」口径由批 D 落地。本批 `status.assets` 字段语义为**云端存在数**（未软删行数）；字段缺失或 `null` = 未知/不可用，**禁止**当 0。

8. **服务端盲 upsert**  
   与摘录对齐：服务端不做 `updated_at` 条件更新；客户端批 B/C 负责 pull 后 LWW 再 push。已知风险：旧设备未 pull 直接 push 可盖新值——靠客户端纪律防，不在本批自创服务端条件更新。

9. **删除全覆盖**  
   所有云端删除路径（`delete-all`、`delete-account`）必须同批覆盖 `user_preferences` 与 `bookmark_notes`；显式删除 + FK `ON DELETE CASCADE` 双保险。

10. **图片字节**  
    不在本 ADR 范围。

## 后果

**必须：**

- Supabase：`user_preferences` / `bookmark_notes` 两表 + RLS（`(select auth.uid())` + `TO authenticated`）+ 存活行非空 CHECK + `(owner_id, updated_at DESC)` 索引；owner → `auth.users` CASCADE。
- **生产部署时序（P1）：** 必须先执行 migration `20261216060000_create_sync_asset_tables`，再部署含 asset 端点 / delete-all·delete-account 覆盖两表的 Worker；否则生产缺表会导致 delete-all / delete-account **500**。
- Worker：`POST /api/memory/sync/assets/pull`、`POST /api/memory/sync/assets/push`；`GET /status` 扩展可选 `assets`（失败隔离为 `null`）；`latestAssetUpdatedAt` 经 ISO 归一后 `Date.parse` 取最大。
- 扩展：`SyncPrefs` 含 `assetLastPushedAt` / `assetLastPulledAt`；批 B 亲写偏好 + 批 C 书签附注（对齐/增量 LWW、push 切片、双写投影、remap/purge/orphan/export）均已接线；asset 隐私 ack gate（`PRIVACY_NOTICE_VERSION` 批 C → 6）。
- 附注服务端 schema 上限 20000（存量超限可原样上云一次）；客户端新写 cap 5000（超限拒绝不截断）。

**禁止：**

- 把偏好 / 附注塞进 `memory_items` 或 `memory_sync_backups`。
- replace / restore 读写 asset 两表。
- 服务端在无真实计数时把 `assets` 填 0；消费方把缺失/`null` 当 0。
- 未执行 production migration 就部署依赖两表的 Worker 删除路径。

## 拒绝的替代

| 方案                                  | 为何不选                                                   |
| ------------------------------------- | ---------------------------------------------------------- |
| 偏好 / 附注写入 `memory_items` 借 LWW | 与 replace 整侧盖云耦合；ADR-017 禁止书签整行偷渡附注      |
| 附注跟 bookmark MemoryItem 上云       | 重开书签林合并；违反 ADR-017 第 2/3 条                     |
| 服务端条件 upsert（按 updated_at）    | 与现行摘录盲 upsert 分叉；本批对齐摘录，风险由客户端纪律控 |
| Free 开放 asset、Pro 才开摘录         | 门禁叙事分裂；定版 Free 同 Pro                             |

## 相关

- ADR-017（摘录-only 历史决定；本 ADR 扩展附注层与偏好）
- 产品文档 §账户与同步 / 隐私
- 批 B（偏好同步）· 批 C（附注同步）· 批 D（计数与退出）
