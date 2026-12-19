# `.cursor/rules/` — Agent 规则分层

> **Cursor** 按 frontmatter 加载本目录规则：`alwaysApply`、`description`（条件/智能触发）与 `globs`（打开匹配文件时附着）；本目录仍**平铺**，勿依赖子目录。
> **仓库：** GitHub Org [`yiveno/yiveno`](https://github.com/yiveno/yiveno) · 品牌 [`yiveno.com`](https://yiveno.com)。  
> **Org L0 权威：** [`yiveno/agent-rules`](https://github.com/yiveno/agent-rules) → `./scripts/sync-to-repo.sh <本仓>` 平铺回灌。分层说明：[`docs/engineering/org-agent-rules/`](../../docs/engineering/org-agent-rules/README.md)。

## Org L0（sync 生成 · 约定只读）

| 文件                                                                  | 角色                      |
| --------------------------------------------------------------------- | ------------------------- |
| `agent-core.mdc`                                                      | 行为元规则                |
| `git-workdir-safety.mdc`                                              | 禁静默丢 WIP              |
| `commit-message-core.mdc`                                             | commit 格式核             |
| `dev-chinese-plain-core.mdc`                                          | 开发者沟通原则核          |
| `session-discipline.mdc`                                              | Brief / 必选可选 / 优先级 |
| `docs-sync-iron.mdc`                                                  | 文档↔代码同步原则         |
| `.cursor/rules/ORG_L0_SYNC.md` / `.cursor/rules/ORG_L0_SYNC_META.txt` | sync 标记（非规则正文）   |

改 L0 → 改 `agent-rules` → 再 sync；**禁止**在本仓改这些文件当权威。

## 本仓 L2（手写）

| 文件                         | 角色                                                                                          | 何时改                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **`session-boot.mdc`**       | 开机层（CURRENT 同步）                                                                        | 改 `CURRENT.md` → `bun run sync:ide-boot` |
| `terminology.mdc`            | 产品术语锚点                                                                                  | 改术语表后同步                            |
| `project.mdc`                | **本仓硬规则权威**（产品/架构/MCP/栈；参考段已外移）                                          | 架构/验证策略变更                         |
| `commit-message.mdc`         | commit **附录**（hook/示例/术语）                                                             | 本仓示例或 hook 变更                      |
| `dev-chinese-plain.mdc`      | 沟通 **附录**（鉴权词表等）                                                                   | 本仓对照表变更                            |
| `testing-real-vault.mdc`     | 维护者真库测试偏好                                                                            | 维护者偏好变更                            |
| `mcp-chrome-tab-reuse.mdc`   | Chrome DevTools MCP **开页先复用标签**                                                        | MCP 开页堆重复标签 / 真机流程变更         |
| `collaboration.mdc`          | 三方协作契约（用户 / Muse / Cursor；含 UI 流水线 / 在线·接管验证模式）                        | 分工、UI 批规格/证据、验证模式变更        |
| `doc-report-meta.mdc`        | 长篇报告命名 + frontmatter 时间戳（长篇落 `yiveno-docs` `reports/`；本仓 globs：engineering） | 写审计/工程长文时                         |
| `extension-gesture-gate.mdc` | 手势门详表与检查法（globs：`extension/**`）                                                   | 改扩展权限 / Side Panel 开壳路径          |
| `store-disclosure.mdc`       | CWS/Edge 商店披露与 `CHROMEWEBSTORE.md` 模板说明                                              | 改 manifest 权限或商店披露                |
| `ci-and-tooling.mdc`         | 质量门禁三层 / TS 工程图 / CI 矩阵 / 本地命令（description）                                  | 改 CI、husky、tsconfig、knip、scripts     |
| `invariant-enumeration.mdc`  | 集合不变量：改码前枚举全部入口 + 数据流十项 + 每入口测试 + 对抗自审                           | 集合型「所有 X 须 Y」或持久化/同步/迁移面 |

> **当前 AI 工具 = Cursor**。其它 IDE 薄指针按 ADR-013 §7。

**用户每会话：** 复制 [`docs/product/AGENT-TASK-BRIEF.template.md`](../../docs/product/AGENT-TASK-BRIEF.template.md) 填 scope。**长会话收尾：** Handoff 块（不绑定 commit/push）。

**校验：** `bun run doc:check`（含 `sync:ide-boot --check`）· message registry

**跨 IDE：** [`AGENTS.md`](../../AGENTS.md) · [`ADR-013`](../../docs/architecture/decisions/ADR-013-ai-collaboration-scaffolding.md) · [`yiveno/agent-rules`](https://github.com/yiveno/agent-rules)
