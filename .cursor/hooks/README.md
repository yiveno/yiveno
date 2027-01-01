# Cursor Hooks（Yiveno 项目级）

> **配置：** [`.cursor/hooks.json`](../hooks.json)  
> **Agent 开机上下文：** 当下读 `yiveno-docs/specs/product/CURRENT.md`；[`.cursor/rules/session-boot.mdc`](../rules/session-boot.mdc) 为指针+冻结（description），**不依赖** hook 注入。

| Hook                   | 脚本                       | 作用                                                                     |
| ---------------------- | -------------------------- | ------------------------------------------------------------------------ |
| `beforeShellExecution` | `block_destructive_git.py` | 拦截 `checkout --` / `restore` / `reset --hard` / `clean -fd`            |
| `beforeShellExecution` | `block_agent_build.py`     | 拦截 `bun run build*` / `build:watch` / `vite build` / `wrangler deploy` |
| `beforeMCPExecution`   | `guard_mcp_writes.py`      | 拦截远端/生产写 MCP 与高危本地脚本（`failClosed: true`）                 |

### MCP 写门禁（`beforeMCPExecution`）

**默认拦截：** `computer-use` 全工具；`merge_pull_request` / `push_files` / `delete_file`；Supabase 迁移/删分支/部署 edge/`execute_sql` 写语句；Cloudflare `execute` 的 POST/PUT/PATCH/DELETE；`evaluate_script` 里 `seedRecallProbe({replace:true})`、清库/清 storage、读删 token·session 类 key。

**默认放行：** Supabase 只读 SQL（`SELECT` / `WITH…SELECT` / `EXPLAIN` / `SHOW`）；Cloudflare `GET`（及只读 GraphQL `query`）；普通 chrome-devtools 排查（DOM / i18n / console）；未命中破坏性工具名的其它 MCP（如 Figma 只读）。

**边界：** 本 hook 是 repo 内确定性闸门；用户级只读令牌与 Cursor MCP 审批仍是真安全底线。不确定只读时返回 `ask`。

修改后保存 `hooks.json`；未生效时重载 Cursor 窗口。
