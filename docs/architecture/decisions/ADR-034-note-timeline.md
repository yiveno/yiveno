---
created: 2026-12-18T20:40:00+08:00
updated: 2026-12-18T21:20:00+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已接受
upstream: 用户定版（附注时间轴）；ADR-017 · ADR-033
downstream: IDB v17 note_entries；asset noteEntries；DetailNoteTimeline；Backup noteEntries
---

# ADR-034: 附注时间轴（NoteEntry）

- **状态：** 已接受
- **日期：** 2026-12-18
- **决策者：** 维护者（定版：附注即备注，统一改成时间轴；不得静默丢/盖/复活）
- **前置：** [ADR-033](./ADR-033-cloud-sync-asset-channel.md)（asset 通道）；[ADR-017](./ADR-017-cloud-sync-excerpt-only.md)（书签 Memory 不上云）
- **关系：** **扩展** ADR-033 的 asset 面（`noteEntries`）；**取代**「每锚点单条 `clues.note` / 单条 bookmark annotation 为真相源」的语义——二者降为**兼容投影**。

## 背景

用户对同一摘录/书签会在不同时间留下多条见解。旧模型每锚点只存一条附注，新写会覆盖旧写，静默丢历史。详情、Recall、云同步、导出/导入、账号桶迁移都必须以**不可静默丢失**为不变量。

## 决定

1. **真相源 = `note_entries`（NoteEntry）**  
   摘录按 `memoryItemId` 锚；书签按规范化 `urlKey` 锚（书签删后时间轴存活，同 URL 再收藏重新附着）。节点可增/改/软删（墓碑）；详情默认最近 3 条，可展开其余。

2. **兼容投影（非真相）**  
   `MemoryItem.clues.note` = 最近一条存活节点正文；书签另写 `BookmarkNoteAnnotation` 最新投影。投影只服务旧客户端与存量消费面；**禁止**从投影反向造节点。Recall / 倒排 / 语义文本消费**全部存活节点**；有节点覆盖时**不得**再叠投影，避免同一证据双计。

3. **存量回填**  
   IDB 升 v17 只建表；应用层幂等回填（**定长确定性哈希 id**）；可中断续跑。旧备份无 `noteEntries` 时，导入后由 `clues.note` / annotation 回填成单节点。  
   **确定性 id 口径（纠错后）：** `nle_` / `nlb_` / `nls_` + SHA-256 hex（Web Crypto `sha256HexOfString`）。哈希材料为 **JSON 数组**（无歧义字段边界），含 owner / 来源种类 / 锚点键 /（合成）`legacyUpdatedAt`+正文等；**id 本身不得含 NUL、不得嵌入正文 / urlKey / ownerId 原文**；总长远低于 Worker `id` max 512。  
   升级前本机若已写入旧 NUL 拼接 id：`ensureNoteEntriesBackfill` **每次先 remap**（不看 backfill meta）；新旧同节点 LWW，墓碑不得被更旧存活行复活。

4. **云同步**  
   asset 通道新增 `noteEntries`，与 preference / bookmarkNotes **同生命周期**（隐私 ack、Pro 门禁、水位、切片）。过渡期双写：push 节点 + 最新投影；旧客户端改投影 → 新客户端合成节点（确定性哈希 synth id），不得盖整轴。  
   **摘录与书签均接线合成：** pull 后对照 `clues.note`（戳 = `MemoryItem.updatedAt`，无独立附注时间）与 bookmark annotation；legacy 更新更晚且正文不同 → 合成；清空且更晚 → 只墓碑最新节点。

5. **保全面**  
   purge / remap / orphan / Backup / 退出保全 / 登录迁移 Export·Import 均覆盖 `note_entries`（含墓碑语义）。退登 remap 前硬清时间轴墓碑，只迁存活，防跨号吸收。

6. **门禁**  
   Free 本机时间轴完整可用；云同步门禁与现有 asset 一致，不拿本机数据当付费杠杆。

## 后果

**必须：**

- Supabase：`user_note_entries` + RLS + 删除面覆盖（migration 已写；**生产 migration / Worker 部署不在本 ADR 执行范围**）。
- 扩展：IDB v17、timeline service、Detail 共用 `DetailNoteTimeline`、Recall 挂载存活正文、倒排重建含历史节点。
- 产品文档：事后附注从「单条 `UPDATE_MEMORY_NOTE`」改为时间轴 + 兼容消息。

**禁止：**

- 静默覆盖/清空整条时间轴；用投影冒充「只有一条附注」的全量用户通解。
- 把时间轴塞进 `memory_items` 通道或 `memory_sync_backups` 快照。
- 文档宣称已部署生产 migration 或已真机验收（本批未做）。

## 拒绝的替代

| 方案                               | 为何不选                                   |
| ---------------------------------- | ------------------------------------------ |
| 仅本机时间轴、不同步               | 违反「资产须有云端副本」与 ADR-033 扩展面  |
| 丢掉投影、立刻断旧客户端           | 过渡期会丢旧客户端可见最新附注             |
| 把多条附注拼进 `clues.note` 持久化 | 破坏旧客户端与投影语义；详情无法按节点增删 |

## 修订

- 2026-12-18：初版接受。
- 2026-12-18：确定性 id 改为定长 SHA-256 前缀哈希（废止 NUL 拼接）；本机旧 id remap；摘录投影合成接线；Recall 历史节点归因带日期。
