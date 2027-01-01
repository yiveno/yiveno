# `.cursor/rules/` — Agent 规则分层

> 按 frontmatter 加载：`alwaysApply`、`globs`（打开匹配文件时附着）、`description`（智能/意图触发）。本目录**平铺**，勿依赖子目录。  
> **仓库：** GitHub Org [`yiveno/yiveno`](https://github.com/yiveno/yiveno) · 品牌 [`yiveno.com`](https://yiveno.com)。  
> **Org L0 权威：** [`yiveno/agent-rules`](https://github.com/yiveno/agent-rules) → `./scripts/sync-to-repo.sh <本仓>` 平铺回灌。分层说明：`yiveno-docs/specs/engineering/org-agent-rules/README.md`。

## alwaysApply 常驻（3 · 高频核 · 目标 ≤7.5KB）

| 文件                 | 角色                                                                           |
| -------------------- | ------------------------------------------------------------------------------ |
| `agent-core.mdc`     | 行为元规则·高频核；详规 → `agent-core-deep.mdc`                                |
| `docs-sync-iron.mdc` | 文档↔代码同步铁律（Org L0）                                                    |
| `project.mdc`        | 本仓硬规则·高频核（语言/灰名单/打包/架构/批执行核）；详规 → `project-deep.mdc` |

## 触发方式全表（alwaysApply:false · 无遗漏）

> **原则（5-102-3 第4步）：** 能绑准文件路径 → `globs`；纯行为/判断/跨切意图 → 保留 `description`；绑不准不硬绑。Org L0 正文与加载策略以上游 sync 为准，本仓不改 L0 frontmatter。

| 文件                         | 触发                | 路径 / 保留理由                                                                                                               |
| ---------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `extension-gesture-gate.mdc` | globs               | `extension/**`                                                                                                                |
| `store-disclosure.mdc`       | globs               | `extension/public/manifest.json,CHROMEWEBSTORE.md,EDGEADDONS.md`                                                              |
| `ci-and-tooling.mdc`         | globs               | `.github/**,.husky/**,package.json,knip.json,tsconfig.base.json,eslint.config.js,.lintstagedrc.js`                            |
| `testing-real-vault.mdc`     | globs               | `extension/tests/**,extension/src/tests/**,packages/yiveno-probe/**`                                                          |
| `commit-message.mdc`         | globs + description | globs=`.husky/commit-msg,commitlint.config.cjs,scripts/check-commit-message.mjs`；description=用户要求 commit/push 时仍要加载 |
| `dev-chinese-plain.mdc`      | globs + description | globs=`docs/**`；description=鉴权/ADR/图表面分散，不硬绑代码路径                                                              |
| `commit-message-core.mdc`    | description         | Org L0；主触发=commit 意图；改加载须上游 `agent-rules`                                                                        |
| `dev-chinese-plain-core.mdc` | description         | Org L0；主触发=写注释/文档意图；改加载须上游 `agent-rules`                                                                    |
| `agent-core-deep.mdc`        | description         | 行为/判断详规，无单一文件面                                                                                                   |
| `project-deep.mdc`           | description         | 产品叙事/MCP/组件/环境混触发，绑不准                                                                                          |
| `session-boot.mdc`           | description         | 开机/Brief/换波次意图，非文件触发                                                                                             |
| `session-discipline.mdc`     | description         | Brief/优先级/交接判断（Org L0）                                                                                               |
| `git-workdir-safety.mdc`     | description         | git 破坏性操作意图；不可文件化（Org L0）                                                                                      |
| `invariant-enumeration.mdc`  | description         | 集合不变量判断，入口随任务变                                                                                                  |
| `collaboration.mdc`          | description         | 协作分工/接管意图                                                                                                             |
| `collaboration-ops.mdc`      | description         | UI 批规格/检查点/验收证据意图                                                                                                 |
| `terminology.mdc`            | description         | 沟通/产品面用词；权威表在 docs 仓                                                                                             |
| `doc-report-meta.mdc`        | description         | 报告在 `yiveno-docs/reports/`，本仓 globs 绑不准                                                                              |
| `mcp-chrome-tab-reuse.mdc`   | description         | MCP 开页动作，非仓库文件触发                                                                                                  |

## Org L0（sync 生成 · 正文约定只读；加载策略见上表）

| 文件                                                    | 加载        | 角色                                 |
| ------------------------------------------------------- | ----------- | ------------------------------------ |
| `agent-core.mdc`                                        | alwaysApply | 行为元规则·高频核                    |
| `agent-core-deep.mdc`                                   | description | 行为元规则·详规（§1–2 / §6–9 / §11） |
| `docs-sync-iron.mdc`                                    | alwaysApply | 文档↔代码同步原则                    |
| `git-workdir-safety.mdc`                                | description | 禁静默丢 WIP                         |
| `commit-message-core.mdc`                               | description | commit 格式核                        |
| `dev-chinese-plain-core.mdc`                            | description | 开发者沟通原则核                     |
| `session-discipline.mdc`                                | description | Brief / 必选可选 / 优先级            |
| `.cursor/rules/ORG_L0_SYNC.md` / `ORG_L0_SYNC_META.txt` | —           | sync 标记（非规则正文）              |

改 L0 正文 → 改 `agent-rules` → 再 sync；**禁止**在本仓改 L0 正文当权威。

## 本仓 L2（手写）

| 文件                         | 加载                      | 角色                                                             |
| ---------------------------- | ------------------------- | ---------------------------------------------------------------- |
| `session-boot.mdc`           | description               | 开机指针 + 冻结铁律                                              |
| `terminology.mdc`            | description               | 产品术语速查                                                     |
| `project.mdc`                | alwaysApply               | **本仓硬规则·高频核**                                            |
| `project-deep.mdc`           | description               | project 详规（产品定位 / MCP·验证 / 组件查表 / 环境变量）        |
| `collaboration.mdc`          | description               | 三方协作·高频核                                                  |
| `collaboration-ops.mdc`      | description               | collaboration 操作详规（测试分工 / UI 流水线 / 检查点 / 版本库） |
| `commit-message.mdc`         | globs + description       | commit **附录**（hook/示例/术语）                                |
| `dev-chinese-plain.mdc`      | globs + description       | 沟通 **附录**（`docs/**` + 鉴权词表）                            |
| `testing-real-vault.mdc`     | globs                     | 维护者真库测试偏好                                               |
| `mcp-chrome-tab-reuse.mdc`   | description               | Chrome DevTools MCP **开页先复用标签**                           |
| `invariant-enumeration.mdc`  | description               | 集合不变量：枚举入口 + 数据流十项                                |
| `doc-report-meta.mdc`        | description               | 长篇报告命名 + frontmatter                                       |
| `extension-gesture-gate.mdc` | globs `extension/**`      | 手势门详表与检查法                                               |
| `store-disclosure.mdc`       | globs manifest / 商店披露 | CWS/Edge 商店披露                                                |
| `ci-and-tooling.mdc`         | globs CI/husky/package 等 | 质量门禁三层 / CI 矩阵                                           |

**用户每会话：** 复制 `yiveno-docs/specs/product/AGENT-TASK-BRIEF.template.md` 填 scope；当下读 `CURRENT.md`。**长会话收尾：** Handoff 块（不绑定 commit/push）。

**校验：** `bun run doc:check`（含 `sync:ide-boot --check` 指针契约）· message registry

**跨 IDE：** [`AGENTS.md`](../../AGENTS.md) · `ADR-013`（`yiveno-docs/decisions/adr/ADR-013-ai-collaboration-scaffolding.md`）· [`yiveno/agent-rules`](https://github.com/yiveno/agent-rules)
