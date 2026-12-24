# 门禁存量红基线（gate-front-shift）

> **用途：** 批内定向门禁、pre-commit 残留、以及 CI `quality-check` 的 lint / must——**存量红放行并计数，只拦新增红**。  
> **不是**豁免永久不修；清零后重新 `*:baseline:generate` 收紧基线。  
> **CI 与本地同口径**（`lint:incremental` / `test:must:incremental`）；全量 `lint:check` / `test:must` 可与增量分计，不挡合入。

| 文件                        | 生成                                  | 增量判定                        |
| --------------------------- | ------------------------------------- | ------------------------------- |
| `lint-known-reds.json`      | `bun run lint:baseline:generate`      | `bun run lint:incremental`      |
| `test-must-known-reds.json` | `bun run test:must:baseline:generate` | `bun run test:must:incremental` |

**lint 条目（`file-rule-quota-v1`）：** `file` + `rule` + `count`（同 file+rule 命中配额；**零行号敏感**）+ `tool`（eslint|stylelint）+ `severity`。插入空行不构成新增红；同规则再多 1 处超配额才拦。  
**test:must 条目：** `file` + `test` + `fullName`（vitest 祖先标题链；须 **caseId 级**独立用例，禁止整套件一条指纹假绿）。地板 `TEST_MUST_BASELINE_FLOOR`（手删装绿会拒；以 regenerate 实测为准）。

**更新纪律：** 仅在实测确认「当前红集合」应成为新地板时 regenerate；禁止为过门禁手工删减条目装绿。
