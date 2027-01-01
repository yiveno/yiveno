# Scripts 目录

> 本目录包含 Yiveno 仓库的自动化脚本，分为**门禁脚本**（CI / git hook 强制）和**工具脚本**（按需使用）。  
> **现行门禁单一索引：** `yiveno-docs/specs/engineering/门禁地图.md`（本 README 只列脚本入口，不复制 L1/L2/L3 整表）。

---

## 总览

| 脚本                                 | 触发                                                        | 类别                                                        |
| ------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------- |
| `check-doc-drift.mjs`                | `doc:check`（经 `doc:check:all`）                           | CI / pre-push 门禁                                          |
| `check-doc-code-consistency.mjs`     | `doc:check:consistency`                                     | CI 门禁                                                     |
| `check-eslint-architecture-gate.mjs` | `doc:check` 内调（GATE-01）                                 | CI 门禁                                                     |
| `check-es1-vue-template-gate.mjs`    | `doc:check` 内调（ES-1）                                    | CI 门禁                                                     |
| `check-env-contract.mjs`             | `env:contract:check`                                        | CI / pre-push 门禁                                          |
| `sync-diagrams.mjs`                  | `docs:sync-diagrams` / `docs:check-diagrams`                | CI（经 `doc:check:all`） / Agent 工具                       |
| `diagram-change-impact.mjs`          | `docs:diagram-impact`                                       | Agent 工具（**不**改图、**不**进 CI 失败门禁）              |
| `check-commit-message.mjs`           | `.husky/commit-msg`                                         | git 门禁                                                    |
| `check-rag-memorysim-blobs.mjs`      | `.husky/pre-commit`                                         | git 门禁                                                    |
| `check-no-artifact-commit.mjs`       | `.husky/pre-commit` + CI `check:no-artifact-commit:tracked` | git / CI 门禁（任意路径段 dist\|dist-prod 或 zip 入库即拦） |
| `check-docs-batch-sync-warn.mjs`     | `doc:check` 内调（警告级）                                  | 行为面未交付 ↔ docs 同批迹象警告                            |
| `gate-baseline/*`                    | `lint:incremental` / `test:must:incremental` / lint-staged  | 存量红基线 + 增量判定（只拦新增）                           |
| `run-knip.mjs`                       | `knip` / `knip:extension`                                   | CI / 周检门禁（固定仓根 cwd）                               |
| `dev-env.mjs`                        | `env:sync*` / `env:check*`                                  | 工具                                                        |
| `sync-ide-boot.mjs`                  | `sync:ide-boot`                                             | 工具                                                        |
| `sync-brand-assets.mjs`              | `sync:brand-assets`                                         | 工具                                                        |
| `setup-git-lfs.sh`                   | `setup:git-lfs`                                             | 工具                                                        |
| `tte-summarize-telemetry.mjs`        | `tte:summarize`                                             | 研究工具                                                    |
| `dev-green-check.mjs`                | `dev:check`                                                 | 本地绿检                                                    |
| `reranker-2b0`（eval 目录）          | `reranker:2b0:*`                                            | 研究工具（非 CI；Workers AI reranker 探针）                 |
| `llm-adjudicate-2b1`（eval 目录）    | `llm-adjudicate:2b1`                                        | 研究工具（非 CI；条件 LLM 裁决离线探针）                    |

---

## 门禁脚本（CI 自动执行）

### `doc:check` → `check-doc-drift.mjs`

**作用：** 防止 message type / CURRENT / session-boot 指针 / ESLint 铁律在文档与代码之间漂移。**只读校验**（漂移则 exit 1；**不**自动改写文件）。`sync:ide-boot` 只校指针契约（**不再**把 CURRENT 复制进 `session-boot`）。

**校验项：**

- `background-message-types.registry` 中的 type ↔ `message-handler.ts` 中的 case 完整对应
- `message-handler.ts` 中的 type 在 `core/messaging/*.ts` 中有 Zod schema 定义
- 产品文档 §4 核心 type 已在 registry 中登记
- `CURRENT.md` 存在且包含「最后更新：YYYY-MM-DD」
- `session-boot.mdc` 指针契约（指向 CURRENT；禁 SYNC 复制块 /「当下」表；内调 `sync-ide-boot.mjs --check`）
- **GATE-01**：`check-eslint-architecture-gate.mjs`（仓根 / extension cwd 铁律一致 + 红绿探针）
- **ES-1**：`check-es1-vue-template-gate.mjs`（allowlist ≤10 + 红绿探针）
- **D-DOCS-BATCH（警告）**：`check-docs-batch-sync-warn.mjs`（行为面未交付且 docs 无同批迹象 → warn，不失败）

**运行：**

```bash
bun run doc:check                    # 仅校验；漂移 / 铁律失败 → exit 1
bun run doc:check:all                # = doc:check + doc:check:consistency + docs:check-diagrams
bun run sync:ide-boot                # 校 CURRENT + session-boot 指针（不再写入复制块）
bun run sync:ide-boot --check        # 同上（门禁用）
```

**CI / pre-push：** 走 `doc:check:all`（`.github/workflows/ci.yml` quality-check；`.husky/pre-push` 常驻）。

---

### `doc:check:consistency` → `check-doc-code-consistency.mjs`

**作用：** 验证代码实现与权威文档中的关键架构承诺一致。

**校验项（C1–C6）：**

| ID  | 校验内容                                                                  | 对应规范 |
| --- | ------------------------------------------------------------------------- | -------- |
| C1  | `core/` 中无 `chrome.*` / `indexedDB.*` 直接调用                          | ADR-004  |
| C2  | `indexedDB.open` 仅在 `infrastructure/indexeddb/manager.ts`               | ADR-004  |
| C3  | Omnibox listener 调用 `recallWithClue` 时必须带 `entry: 'omnibox'`        | ADR-007  |
| C4  | Manifest 无 `default_popup`，`side_panel.default_path = "sidepanel.html"` | ADR-001  |
| C5  | 闭集产品槽位词典存在（`RECALL_OBJECT_TYPE_LEXICON` 等）                   | ADR-005  |
| C6  | 翻牌句 `_Why should things just be things?_` 未在产品代码中实现           | ADR-012  |

**运行：**

```bash
bun run doc:check:consistency
bun run doc:check:all               # = doc:check + doc:check:consistency + docs:check-diagrams
```

**CI：** push / PR 时自动执行。

**扩展方法：** 在 `checks` 数组中追加 `{ id, description, fn }` 对象即可新增校验项。

---

### `docs:sync-diagrams` / `docs:check-diagrams` → `sync-diagrams.mjs`

**作用：** Mermaid 业务逻辑图清单门禁 + 生成 Cursor Agent 同步 Brief（**不**调用外部 LLM API）。

**校验项：**

- `docs/diagrams/registry.json` ↔ 宿主 MD 内 `<!-- diagram: id=… -->` 锚点一一对应
- kind / status 合法且与锚点一致；关联 `codePaths` / `docPaths` 存在
- 已登记宿主上每个 ````mermaid` fence 必须有锚点；结构语法粗检（图类型首行等）

**运行：**

```bash
bun run docs:sync-diagrams              # 校验 + 写 docs/diagrams/.cache/SYNC-BRIEF.md
bun run docs:sync-diagrams --id <id>    # 单图
bun run docs:check-diagrams             # 仅门禁（CI / doc:check:all）
```

**规范：** `yiveno-docs/specs/engineering/Yiveno-Mermaid图表规范.md` · `yiveno-docs/specs/diagrams/README.md`

---

### `docs:diagram-impact` → `diagram-change-impact.mjs`

**作用：** 把 Git base↔工作区（或显式 `--paths`）的文件变更映射到 `registry.json` 的 `codePaths` / `doc` / `docPaths`，输出建议复核的图 id。供 Cursor Agent 做语义复核入口。

**不做：** 不改 Mermaid；不判定语义对错；不改变 `docs:check-diagrams`；无外部网络。

**口径：** 命中 ≠ 过时；未命中 ≠ 无影响（无 import 依赖图，间接依赖不作确定性结论）。

```bash
bun run docs:diagram-impact --base HEAD
bun run docs:diagram-impact --base origin/main --write-brief
bun run docs:diagram-impact --paths extension/src/background/listeners/omnibox.ts
bun run docs:diagram-impact --paths A:new.ts D:old.ts M:changed.ts --json
bun run docs:diagram-impact --base HEAD --id runtime.omnibox-offline-recall
```

**输出：** stdout Markdown（或 `--json`）；可选 `--write-brief` → `docs/diagrams/.cache/DIAGRAM-CHANGE-IMPACT.md`（gitignore）。

**报告：** `yiveno-docs/reports/diagrams/2026-10-图表变更感知机制.md`

---

### `knip` → `run-knip.mjs`（根 `devDependencies`）

**作用：** 未使用代码检测（死文件、未引用导出、未声明依赖等）。

**说明：** 包装脚本**固定仓根 cwd + 显式 `knip.json`**，避免在 `extension/` 子目录误跑得到假数字。zod 4 起与 knip `zod/mini` 兼容。汇报须写全口径（如 `bun run knip` / `bun run knip -- --production`），禁止简写漏 cwd。

**运行：**

```bash
bun run knip                         # 全口径（CI / 周检 W-1）
bun run knip:extension               # 仅 extension workspace
bun run knip -- --workspace worker   # 仅 worker
bun run knip -- --workspace website  # 仅 website
bun run knip -- --production         # L3 周检记录（入口图未调完前可红）
bun run knip -- --no-exit-code       # 全量报告，不 exit 1
```

**CI：** push / PR `quality-check`；周检见下「Workflows」。

---

## 环境脚本（开发/发布时执行）

### `dev-env.mjs`

**作用：** 将多源 `.env.*` 文件合并同步至子项目运行时配置文件。

**源文件（手动维护）：**

- macOS dev：**全部**闭集键在 `~/Library/Keychains/yiveno.keychain-db`（`DEV_KEYCHAIN_KEYS` · `env:keychain:*`）；production 仍用 `.env.production.local`；`env:sync` 生成运行时文件

**目标文件（自动生成，勿手动编辑）：**

- `.env.runtime/.env.development` → `extension/vite` 构建时读取
- `worker/.dev.vars` → Wrangler 本地开发
- `website/.env.development` / `website/.env.production` → Astro 按 mode 读取

**运行：**

```bash
bun run env:sync:dev        # 同步 development 环境
bun run env:sync:prod      # 同步 production 环境
bun run env:check:dev      # 仅校验 development
bun run env:check:prod     # 仅校验 production
bun run watch              # = env:sync:dev + 启动 mprocs
```

**详细说明：** 见 `docs/ENVIRONMENT.md`。

---

### `sync-ide-boot.mjs`

**作用：** 校验 `CURRENT.md` 存在且含更新日期，并强制 `session-boot.mdc` **只留指针**（禁 SYNC 复制块 /「当下」状态表）。

**背景：** `CURRENT.md` 是当下焦点的唯一手写源。5-102-3 起**不再**把当下复制进 rules（复制即漂移）；`session-boot.mdc` 仅指针 + 冻结铁律（description 意图触发；习惯类 globs 见 `.cursor/rules/README.md`）。

**运行：**

```bash
bun run sync:ide-boot         # 校 CURRENT + session-boot 指针（不再写入复制块）
bun run sync:ide-boot --check  # 同上（门禁用）
```

**触发：** 换波次只改 `CURRENT.md`；`doc:check` 内调 `--check` 防 rules 再复制当下。

---

### `sync-brand-assets.mjs`

**作用：** 将 `docs/design/brand-assets/` 中的母本资源同步至扩展/官网运行时目录。

**母本 → 运行时映射：**

```
docs/design/brand-assets/chrome-extension/icon-{16,32,48,128}.png
  → extension/public/images/icon-{16,32,48,128}.png

docs/design/brand-assets/logo/yiveno-primary.svg
  → extension/public/images/logo-mark.svg
  → website/public/images/logo-mark.svg

docs/design/brand-assets/logo/logo-on-{light,dark}.svg
  → extension/public/images/logo-mark-mono-{light,dark}.svg
  → website/public/images/logo-mark-on-dark.svg

docs/design/brand-assets/applications/yiveno-product-hero.jpg
  → website/public/og-image.jpg
```

**运行：**

```bash
bun run sync:brand-assets         # 同步（如有差异则写入）
bun run sync:brand-assets --check # 仅校验，不同步
```

**详细说明：** 见 `yiveno-docs/specs/design/brand-asset-release-checklist.md`。

---

### `setup-git-lfs.sh`

**作用：** 配置本仓库 Git LFS filter（`filter.lfs.clean` / `smudge`），并拉取已存储的 LFS 对象。

**运行：**

```bash
bun run setup:git-lfs
```

**前置：** `git-lfs` CLI（macOS: `brew install git-lfs`）。

**背景：** 品牌资源（logo、og-image）通过 Git LFS 管理；本地 clone 后需运行本脚本拉取二进制文件（ADR-006）。

---

## 研究工具（非 CI）

### `tte-summarize-telemetry.mjs`

**作用：** 汇总 TTE（Time-to-Evidence）遥测数据，输出研究用表格。

**输入：** `chrome.storage.local` 导出的 JSON 或 JSONL（`{ events: RecallTelemetryEvent[] }`）。

**输出：**

- 按 `taskId` 分组的 TTE-V / TTE-C / max ECS / confirmed / Success@180 表格
- P50 / P90 统计
- Success@180 成功率

**运行：**

```bash
# 方式 1：文件
bun run tte:summarize -- path/to/P001-telemetry-export.json

# 方式 2：管道
cat export.json | bun run tte:summarize
```

**注意：** 本工具为研究用，**非** Beta 宣称或生产监控。详见 `yiveno-docs` `archive/repo-archive/research/`。

### `reranker:2b0:*`（意外输入批 2B-0）

**作用：** Workers AI `bge-reranker-base` 探针（schema/标度/四象限/延迟）与独立校准包（ROC/双阈值）。**非 CI / 非生产路径**。

**运行：**

```bash
bun run reranker:2b0:fixtures
bun run reranker:2b0:probe
bun run reranker:2b0:calibrate
```

**代码位置：** `extension/tests/eval/reranker-2b0/`（见该目录 README）。结论文档：`yiveno-docs` `reports/repo-audits/2026-12-意外输入批2B-0-reranker探针与校准.md`。

### `llm-adjudicate:2b1`（意外输入批 2B-1）

**作用：** 同一校准包上条件 LLM（DeepSeek flash）listwise 主题裁决离线验真。**非 CI / 非生产路径**；不碰冻结集。

**运行：**

```bash
# 冒烟
LLM_ADJ_2B1_LIMIT=5 bun run llm-adjudicate:2b1
# 全量 200
bun run llm-adjudicate:2b1
```

**代码位置：** `extension/tests/eval/llm-adjudicate-2b1/`。结论文档：`yiveno-docs` `reports/repo-audits/2026-12-意外输入批2B-1-条件LLM裁决离线探针.md`。

### `fit-context:*`（双向 NLU · 处境契合离线探针）

**作用：** 跨品类处境契合包（40+10）上验证 fitContext 解析 + listwise 契合重排。**非 CI / 非生产路径**；不碰冻结集、不改配额。

**运行：**

```bash
bun run fit-context:fixtures
# 冒烟
FIT_CTX_LIMIT=5 bun run fit-context:parse
FIT_CTX_LIMIT=5 bun run fit-context:rank
# 全量
bun run fit-context:parse
bun run fit-context:rank
```

**代码位置：** `extension/tests/eval/fit-context-probe/`。结论文档：`yiveno-docs` `reports/repo-audits/2026-12-双向NLU-处境契合离线探针.md`。

---

## 本地绿检（开发自检，非 CI 替代）

### `dev:check` → `dev-green-check.mjs`

**作用：** 改完一轮后的本地快检：`typecheck:extension` → `knip:extension` → `test:must` → `doc:check`。任一步失败即 exit 1。

**注意：** 非 CI / pre-push 全量替代；合入前仍须跑 `test:run` 与 pre-push。

**运行：**

```bash
bun run dev:check
```

---

## Git 门禁脚本（commit 时执行）

### `check-commit-message.mjs` + `.husky/commit-msg`

**作用：** 强制 commit message 双层校验——

1. **第一层（commitlint）**：首行必须为 `<type>(<scope>): <中文>`
2. **第二层（本脚本）**：body 中必须包含 git 已暂存文件的方括号索引（如 `[extension/src/.../foo.ts] 修改:`），一个文件不少

**背景：** AI 自动生成 message 容易遗漏改动文件索引，导致后续 `git log -p -- <path>` 难以定位历史。本门禁确保每次提交都有一份「按文件索引、分门别类」的归档。

**运行：**

```bash
git commit -m "feat(xxx): ..."   # 自动触发，无需手动调用
bun run check:commit-message -- .git/COMMIT_EDITMSG  # 手动调试
```

**CI：** 通过 `.husky/commit-msg` 在本地 commit 时强制执行；pre-push 不重复执行（已 commit 即通过）。

**格式参考：** `.cursor/rules/commit-message.mdc`

---

## GitHub Actions Workflows（`.github/workflows/`）

> 门禁层级与命令权威表：`yiveno-docs/specs/engineering/门禁地图.md`。此处只做路径索引。

| Workflow                                                                      | 触发                        | 职责摘要                                                                                         |
| ----------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| [`ci.yml`](../.github/workflows/ci.yml)                                       | PR / push `main`            | 三 job：`quality-check` · `build-test` · `secrets-scan`（增量）                                  |
| [`knip.yml`](../.github/workflows/knip.yml)                                   | 每周一 UTC 02:00 + dispatch | 全口径 knip · `knip --production`（L3 记录）· `bun audit`（high/critical 拦）· secrets-scan-full |
| [`recall-real-eval.yml`](../.github/workflows/recall-real-eval.yml)           | 每周一 UTC 06:00 + dispatch | 真实 BGE 消融；**不**挡 PR                                                                       |
| [`api-health.yml`](../.github/workflows/api-health.yml)                       | 调度 / dispatch             | API 健康探针                                                                                     |
| [`yiveno-api-keep-alive.yml`](../.github/workflows/yiveno-api-keep-alive.yml) | 每 12h + dispatch           | 防 Supabase 免费计划休眠                                                                         |

### `yiveno-api-keep-alive.yml`

**作用：** 定期 ping Supabase（worker JWT 校验依赖），防止免费计划 7 天无活动自动暂停。

**调度：** 每 12 小时（UTC）+ `workflow_dispatch` 手动触发。

**依赖：**

- `REPO VARIABLES`: `SUPABASE_URL`
- `REPO SECRETS`: `SUPABASE_ANON_KEY`

**注意：** 扩展 IndexedDB 为本机存储，与 Supabase 解耦；Supabase 仅用于 worker auth。

---

## 维护约定

| 规则           | 说明                                                                                  |
| -------------- | ------------------------------------------------------------------------------------- |
| **新增脚本**   | 需在 `package.json` scripts 中登记；CI 相关脚本需在 `.github/workflows/ci.yml` 中引用 |
| **生成物脚本** | 如 `dev-env.mjs` 生成的 `.env.*` 文件，自动生成、勿手动编辑                           |
| **研究工具**   | 标注「非 CI / 非生产」，不影响门禁                                                    |
| **删除脚本**   | 需同步清理 `package.json` scripts、`eslint.config.js`、`knip.json` 中的残留引用       |
