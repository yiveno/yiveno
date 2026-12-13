---
created: 2026-12-13T15:00:08+08:00
updated: 2026-12-13T15:00:08+08:00
author: agent:cursor
scope: docs/architecture/decisions
status: 已接受
upstream: 用户定版（来源命名消歧 + 连接器所有权契约）；ADR-017 / ADR-023 / ADR-025（已取代）/ ADR-031
downstream: docs/product/Yiveno-来源连接契约.md；产品文档 Settings / 空态用户面文案；i18n en/zh_CN；docs/README · ADR 索引
---

# ADR-032: 来源命名消歧与连接所有权契约

- **状态：** 已接受
- **日期：** 2026-12-13
- **决策者：** 维护者（定版：用户面「跟随/连接」vs 云「同步」；M/V/S/D 所有权；断开语义）
- **前置：** [ADR-017](./ADR-017-cloud-sync-excerpt-only.md)（云同步仅摘录）；[ADR-023](./ADR-023-chrome-bookmark-delete-tombstone.md)（墓碑）；[ADR-031](./ADR-031-chrome-bookmark-sync-single-switch.md)（书签单一开关 · 关=保留已入库停跟随）；[ADR-025](./ADR-025-third-party-data-section.md)（第三方分区 · **已取代**，导入路径已移除）
- **关系：** **补充** ADR-017 / ADR-023 / ADR-031 的用户面命名与跨源所有权分类；**不改写**上述 ADR 原文。机制字段名（如 `chromeBookmarkSyncEnabled`）仍以 ADR-031 为准。

## 背景

书签入库与摘录上云都曾用「同步 / sync」，用户面与云端叙事混淆。设置栏「保存与导入」在第三方导入移除后也不再贴切。需要在**不改行为**的前提下固定命名消歧，并把「接外部源」的所有权 / 断开 / Vault 组织规则写成可复用契约，避免第二源落地时各写一套。

## 决定

1. **用户面命名**
   - 栏名：**来源 / Sources**（设置侧相关分区用户面现为 **保存与来源 / Save & sources**）。
   - 行内动作：**连接 / 断开**（Connect / Disconnect）。
   - 书签行：**跟随 Chrome 书签 / Follow Chrome bookmarks**（进度「跟随中 / Following」；关开关说明保留已入库、停止跟随）。
   - 内部可叫 connector；**用户面不用「连接器」一词**。
2. **方向消歧**
   - 外部数据**进来** → **跟随 / 连接**。
   - 摘录**上云** → 保留 **同步 / sync**（云同步开关、同步状态、将记忆同步到云端等文案不动）。
3. **断开语义（M/V 类默认）**  
   断开 / 关闭 = **保留已入库、停止跟随**；清除另行。与 ADR-031 关开关语义一致。
4. **四轴划分（正交）**  
   `kind` / `source` / `origin` / `ownership` — 详见 [`Yiveno-来源连接契约.md`](../../product/Yiveno-来源连接契约.md)。
5. **Vault 组织**  
   主 tab **只按 `kind`**；`source` 只作二级筛选。未来来源**不**新增厂商 tab；文档 / 笔记 kind **暂不**新增（本 ADR 只定规则，不改 Vault UI）。
6. **所有权分类 M / V / S / D** 与 **十二问模板** — 权威全文见契约文档；Chrome 书签 = **M 类首例**。
7. **排队边界**  
   Readwise 高亮 = 第二连接器排队项（排在 P0「保存时回响」狗食判断之后）。本 ADR **不**实现、**不**预留代码。
8. **明确不做**  
   连接器货架 / 目录、来源列表 UI、第三方连接器 SDK、Notion / Drive 接入、RSS、向任何源双向回写、抽共用代码框架（建议接口形状仅记在契约；第二源落地时再抽管线）。

## 不做（本 ADR）

- 不改开关行为、存储 key、消息协议、Vault tab 结构。
- 不接 Readwise 或任何新源；不新增清除 UI。
- 不改写 ADR-017 / 023 / 025 / 031 历史原文。

## 后果

- 用户面 i18n：书签语境 sync → follow / 跟随；设置栏 Save & import → Save & sources；云 sync 文案保留。
- 产品 / 工程文档引用本 ADR + 契约文档；内部标识符可继续用 `*bookmark*sync*`。
- 新源准入须过契约十二问，并标明 M/V/S/D。
