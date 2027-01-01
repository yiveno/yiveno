# AGENTS.md（Yiveno AI 协作脚手架 · 仓库根薄指针）

> **薄指针**——所有权威硬规则集中在 `.cursor/rules/`（**alwaysApply 高频核 3 份**：`agent-core` / `docs-sync-iron` / `project`；其余 description / globs 按需；见 `.cursor/rules/README.md`）与独立文档仓 `yiveno-docs/specs/product/`（Normative 文档）。  
> 本文件只做：**仓库归属 + 入口索引 + 当前 AI 工具说明 + 未来扩展接口**。

**仓库归属（勿误判）：** GitHub **Org** `yiveno` · 主仓 [`yiveno/yiveno`](https://github.com/yiveno/yiveno)；对应品牌 [`yiveno.com`](https://yiveno.com)，**不是**维护者个人名下的实验仓。Issue/PR 作者显示个人 GitHub 账号属正常，**不以作者判断仓库归属**。

## 当前 AI 工具

现行分工（非单一 IDE）：

| 角色     | 工具                            | 入口                                                                            |
| -------- | ------------------------------- | ------------------------------------------------------------------------------- |
| 主力编码 | **Gemini**                      | 根目录 [`GEMINI.md`](./GEMINI.md)（须人工读 rules；不自动加载 `.cursor/rules`） |
| 机械批量 | **gb**（Grok Build，原 Cursor） | 自动加载 `.cursor/rules/*.mdc`                                                  |
| 场外参谋 | **Antigravity**                 | 审计/复核；不走改码主路径                                                       |

历史其它 IDE 薄指针删除见 ADR-013；**现已恢复** `GEMINI.md` 为 Gemini 入口（与 ADR-013 变更记录一致）。

## 权威入口（开机必读，按序）

1. **Gemini 入口**（薄指针）：[`GEMINI.md`](./GEMINI.md)
2. **Yiveno 硬规则（单一权威 · alwaysApply）**：`.cursor/rules/project.mdc`
3. **行为元规则 / 文档同步铁律（alwaysApply）**：`.cursor/rules/agent-core.mdc` · `.cursor/rules/docs-sync-iron.mdc`
4. **术语（唯一权威）**：`yiveno-docs/specs/product/Yiveno-术语表.md`（速查 `.cursor/rules/terminology.mdc`）
5. **当下焦点（唯一手写源）**：`yiveno-docs/specs/product/CURRENT.md`（`session-boot.mdc` 只留指针；`bun run sync:ide-boot` 校指针）
6. **产品行为契约**：`yiveno-docs/specs/product/Yiveno-产品文档-v4.0.md` §0–§7
7. **架构决策（ADR）**：`yiveno-docs/decisions/adr/`
8. **视觉/品牌（Normative）**：`yiveno-docs/specs/design/Yiveno-设计标准-v1.md`

冲突时遵循权威优先级（见 `project.mdc`）。

## 未来扩展接口（新增 AI 工具时怎么加）

维护者**切换或新增 AI 工具**时（如 Claude Code、Gemini CLI、Codex CLI、Windsurf 等），按 ADR-013 §7：

1. **新增工具启动文件**：`.<tool>/.<tool>.md`（或工具约定的位置）。
2. **只放工具特有偏好**：caveman 强度、commit 风格、本地路径差异等；**不复述**项目硬规则。
3. **追加入口行**：在本文件"权威入口"上添加一行指向新文件。
4. **必要时扩展同步门禁**：参考现有 `scripts/sync-ide-boot.mjs`（CURRENT 存在性 + `session-boot` 指针契约；**不再**把当下复制进 rules）。

**原则：** Yiveno 项目准则永远是同一份（产品文档 / 术语表 / 当前焦点 / 架构铁律 / 代码约定）。AI 工具差异只发生在格式层，**不发生在内容层**。

## 维护

- **新增/改 Yiveno 项目规则**：先改 `.cursor/rules/project.mdc`（单一权威）。
- **换波次**：只改 `yiveno-docs/specs/product/CURRENT.md`；`bun run sync:ide-boot` 只校指针（禁复制当下进 `session-boot`）。
- **不可逆架构决策**：补 ADR 到 `yiveno-docs/decisions/adr/`。
- **每会话首条**：复制 `yiveno-docs/specs/product/AGENT-TASK-BRIEF.template.md` 填 scope；当下读 `CURRENT.md`。
- **CI / 本地门禁**：单一索引 `yiveno-docs/specs/engineering/门禁地图.md`（hooks 三件 · CI 三 job · 周检 · SL/ES/G）。常用：`bun run doc:check:all`（含 `doc:check` → session-boot 指针 / GATE-01 / ES-1）、`env:contract:check`、`lint:check`、全口径 `bun run knip`、`test:run` / `test:must`。细则 `.cursor/rules/ci-and-tooling.mdc`。

详细索引：[`.cursor/rules/README.md`](./.cursor/rules/README.md) · [`docs/README.md`](./docs/README.md) · [`CHROMEWEBSTORE.md`](./CHROMEWEBSTORE.md)（Chrome 上架）· [`EDGEADDONS.md`](./EDGEADDONS.md)（Edge Add-ons · ADR-020）· `ADR-013`（`yiveno-docs/decisions/adr/ADR-013-ai-collaboration-scaffolding.md`，脚手架收敛决策）· Org 共用规则 [`yiveno/agent-rules`](https://github.com/yiveno/agent-rules)（L0 sync；说明见 `yiveno-docs/specs/engineering/org-agent-rules/README.md`）。
