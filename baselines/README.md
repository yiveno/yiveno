# 门禁存量红基线（gate-front-shift）

> **用途：** 批内定向门禁与 pre-commit 残留判定——**存量红放行并计数，只拦新增红**。  
> **不是**豁免永久不修；清零后重新 `*:baseline:generate` 收紧基线。  
> **CI 全量**（`lint:check` / `test:must`）仍可红；本基线只服务「不挡批」的增量面。

| 文件                        | 生成                                  | 增量判定                        |
| --------------------------- | ------------------------------------- | ------------------------------- |
| `lint-known-reds.json`      | `bun run lint:baseline:generate`      | `bun run lint:incremental`      |
| `test-must-known-reds.json` | `bun run test:must:baseline:generate` | `bun run test:must:incremental` |

**lint 条目：** `file` + `rule` + `line` + `column`（同 file+rule 多命中靠行列区分）+ `tool`（eslint|stylelint）+ `severity`。  
**test:must 条目：** `file` + `test` + `fullName`（vitest 祖先标题链）。

**更新纪律：** 仅在实测确认「当前红集合」应成为新地板时 regenerate；禁止为过门禁手工删减条目装绿。
