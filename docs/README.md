# `docs/` — 机器契约与品牌母本（薄指针）

> **散文正本全量在私有文档仓 `yiveno-docs`**（产品文档、术语表、CURRENT、ADR、设计标准、工程规范、报告、归档）。**新散文不要写回代码仓。**

本目录仅保留被脚本 / 门禁 / Git LFS 按路径读取的机器文件：

- `docs/ENVIRONMENT.md` — 环境变量契约（`env:contract:check` 回写目标）
- `docs/diagrams/registry.json` — Mermaid 业务图注册表（`docs:check-diagrams`）
- `docs/engineering/background-message-types.registry` — Background message type 注册表（`doc:check`）
- `docs/design/brand-assets/` — Git LFS 品牌母本与截图脚本（`sync:brand-assets`）

**双仓约定：** 本地与 `yiveno` 同级 clone `yiveno-docs`（`../yiveno-docs`），或设环境变量 `YIVENO_DOCS_DIR` 指向文档仓根目录；缺失文档仓时 `doc:check` / `doc:check:all` **显式 skip** 跨仓文档校验并打印原因（仓内 registry / GATE-01 / ES-1 / session-boot 仍跑；禁静默冒充全绿）。
