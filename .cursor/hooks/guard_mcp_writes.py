#!/usr/bin/env python3
"""beforeMCPExecution：拦截远端/生产写 MCP 与高危本地脚本。"""
from __future__ import annotations

import json
import re
import sys
from typing import Any

# beforeMCPExecution 支持 ask（Cursor 官方 hooks 文档）。
SUPPORTS_ASK = True

# 工具名命中即 deny（跨 server；未知 server 也拦）。
DESTRUCTIVE_TOOL_NAMES = frozenset(
    {
        "merge_pull_request",
        "push_files",
        "delete_file",
        "apply_migration",
        "reset_branch",
        "delete_branch",
        "deploy_edge_function",
        "pause_project",
        "create_edge_function_secret",
    }
)

SUPABASE_DENY_TOOLS = frozenset(
    {
        "apply_migration",
        "reset_branch",
        "delete_branch",
        "deploy_edge_function",
        "pause_project",
        "create_edge_function_secret",
    }
)

# 与提示词清单对齐；「等写关键字」仅补 UPSERT（INSERT 别名语义）。
SQL_WRITE_KEYWORDS = frozenset(
    {
        "INSERT",
        "UPDATE",
        "DELETE",
        "DROP",
        "ALTER",
        "TRUNCATE",
        "GRANT",
        "REVOKE",
        "CREATE",
        "REPLACE",
        "MERGE",
        "UPSERT",
    }
)

SQL_READONLY_LEADERS = frozenset({"SELECT", "WITH", "EXPLAIN", "SHOW"})

CF_WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
CF_READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

EVAL_DENY_LITERALS = (
    "CLEAR_LOCAL_MEMORY",
    "deleteDatabase",
    "deviceToken",
    "uninstallRevokeToken",
    "chrome.storage.local.clear",
)

EVAL_SEED_REPLACE_RE = re.compile(
    r"seedRecallProbe[\s\S]{0,400}?replace\s*:\s*true",
    re.IGNORECASE,
)
EVAL_STORAGE_TOKEN_RE = re.compile(
    r"chrome\.storage\.[a-zA-Z_]+\.(?:get|remove|clear)\s*\([^)]*"
    r"(?:token|session)[^)]*\)",
    re.IGNORECASE,
)
EVAL_STORAGE_KEY_RE = re.compile(
    r"""['"`][^'"`]*(?:token|session)[^'"`]*['"`]""",
    re.IGNORECASE,
)

TOOL_KEY_CANDIDATES = (
    "tool_name",
    "tool",
    "name",
    "toolName",
    "mcp_tool",
    "mcp_tool_name",
)
SERVER_KEY_CANDIDATES = (
    "mcp_server_name",
    "server",
    "server_name",
    "mcp_server",
    "serverName",
    "mcpServer",
    "mcpServerName",
)
INPUT_KEY_CANDIDATES = (
    "tool_input",
    "arguments",
    "args",
    "input",
    "params",
    "parameters",
)


def emit(permission: str, *, user_message: str = "", agent_message: str = "") -> None:
    payload: dict[str, str] = {"permission": permission}
    if user_message:
        payload["user_message"] = user_message
    if agent_message:
        payload["agent_message"] = agent_message
    print(json.dumps(payload, ensure_ascii=False))


def deny(server: str, tool: str, category: str, detail: str) -> None:
    server_label = server or "<unknown-server>"
    tool_label = tool or "<unknown-tool>"
    msg = (
        f"已拦截 MCP 写/高危调用（类别={category}；"
        f"server={server_label}；tool={tool_label}）。{detail}"
    )
    emit("deny", user_message=msg, agent_message=msg)


def ask_or_deny(server: str, tool: str, category: str, detail: str) -> None:
    server_label = server or "<unknown-server>"
    tool_label = tool or "<unknown-tool>"
    msg = (
        f"MCP 调用无法证明只读（类别={category}；"
        f"server={server_label}；tool={tool_label}）。{detail}"
    )
    if SUPPORTS_ASK:
        emit("ask", user_message=msg, agent_message=msg)
    else:
        emit("deny", user_message=msg, agent_message=msg)


def first_str(data: dict[str, Any], keys: tuple[str, ...]) -> str:
    for key in keys:
        value = data.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def normalize_server(raw: str) -> str:
    name = raw.strip().lower()
    for prefix in ("user-", "plugin-", "cursor-"):
        if name.startswith(prefix):
            name = name[len(prefix) :]
    return name


def server_kind(server: str) -> str:
    n = normalize_server(server)
    if "computer-use" in n or n == "computer_use":
        return "computer-use"
    if "supabase" in n:
        return "supabase"
    if "cloudflare" in n:
        return "cloudflare"
    if "chrome-devtools" in n or n.endswith("chrome_devtools"):
        return "chrome-devtools"
    return n


def parse_tool_input(raw: Any) -> Any:
    if raw is None:
        return {}
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return {}
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return {"_raw": text}
    return {"_raw": str(raw)}


def collect_strings(value: Any, out: list[str]) -> None:
    if value is None:
        return
    if isinstance(value, str):
        if value:
            out.append(value)
        return
    if isinstance(value, dict):
        for item in value.values():
            collect_strings(item, out)
        return
    if isinstance(value, (list, tuple)):
        for item in value:
            collect_strings(item, out)
        return
    if isinstance(value, (int, float, bool)):
        out.append(str(value))


def strip_sql_literals(sql: str) -> str:
    """去掉引号串，降低字面量误触发写关键字。"""
    out: list[str] = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch in ("'", '"'):
            quote = ch
            i += 1
            while i < n:
                if sql[i] == quote:
                    if i + 1 < n and sql[i + 1] == quote:
                        i += 2
                        continue
                    i += 1
                    break
                if sql[i] == "\\" and i + 1 < n:
                    i += 2
                    continue
                i += 1
            out.append(" ")
            continue
        if sql.startswith("$$", i):
            end = sql.find("$$", i + 2)
            if end < 0:
                break
            i = end + 2
            out.append(" ")
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def strip_sql_comments(sql: str) -> str:
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    sql = re.sub(r"--.*?$", " ", sql, flags=re.MULTILINE)
    return sql


def extract_sql(args: Any, strings: list[str]) -> str:
    if isinstance(args, dict):
        for key in ("query", "sql", "statement", "statements"):
            value = args.get(key)
            if isinstance(value, str) and value.strip():
                return value
            if isinstance(value, list):
                parts = [p for p in value if isinstance(p, str) and p.strip()]
                if parts:
                    return "\n".join(parts)
    return "\n".join(strings)


def sql_is_readonly(sql: str) -> tuple[bool, str]:
    cleaned = strip_sql_comments(sql)
    cleaned = strip_sql_literals(cleaned)
    cleaned = cleaned.strip()
    if not cleaned:
        return False, "SQL 为空或无法解析"

    # 按分号拆语句；空段忽略。
    statements = [s.strip() for s in cleaned.split(";") if s.strip()]
    if not statements:
        return False, "SQL 为空或无法解析"

    write_re = re.compile(
        r"\b(" + "|".join(sorted(SQL_WRITE_KEYWORDS)) + r")\b",
        re.IGNORECASE,
    )

    for stmt in statements:
        if write_re.search(stmt):
            return False, "检测到写/DDL/权限类 SQL 关键字"
        leader = re.match(r"^([A-Za-z]+)", stmt)
        if not leader:
            return False, "无法识别语句类型"
        if leader.group(1).upper() not in SQL_READONLY_LEADERS:
            return False, f"非只读语句前缀（{leader.group(1).upper()}）"
    return True, ""


def cloudflare_decision(args: Any, strings: list[str]) -> tuple[str, str]:
    """返回 (allow|deny|ask, detail)。"""
    method = ""
    if isinstance(args, dict):
        for key in ("method", "httpMethod", "http_method", "verb"):
            value = args.get(key)
            if isinstance(value, str) and value.strip():
                method = value.strip().upper()
                break

    body_blob = "\n".join(strings)
    looks_graphql = bool(
        re.search(r"\b(query|mutation|subscription)\b", body_blob, re.IGNORECASE)
        or (isinstance(args, dict) and any(k in args for k in ("query", "graphql", "document")))
    )

    if looks_graphql:
        # mutation/subscription 一律拦；纯 query 可放行。
        if re.search(r"\bmutation\b|\bsubscription\b", body_blob, re.IGNORECASE):
            return "deny", "GraphQL 含 mutation/subscription"
        if re.search(r"\bquery\b", body_blob, re.IGNORECASE):
            return "allow", "GraphQL 只读 query"
        return "ask", "GraphQL 无法证明只读"

    if not method:
        # 参数里也可能出现 "GET /..." 形式。
        m = re.search(r"\b(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b", body_blob, re.IGNORECASE)
        if m:
            method = m.group(1).upper()

    if method in CF_READ_METHODS:
        return "allow", f"HTTP {method}"
    if method in CF_WRITE_METHODS:
        return "deny", f"HTTP {method} 写操作"
    return "ask", "HTTP 方法缺失或无法证明只读"


def evaluate_script_is_dangerous(script: str) -> tuple[bool, str]:
    if EVAL_SEED_REPLACE_RE.search(script):
        return True, "含 seedRecallProbe replace:true"
    for lit in EVAL_DENY_LITERALS:
        if lit in script:
            return True, f"含高危字面量 {lit}"
    if EVAL_STORAGE_TOKEN_RE.search(script):
        return True, "读写/删除 token|session 类 chrome.storage key"
    # 宽松：storage 调用附近出现 token/session 键名。
    if re.search(r"chrome\.storage\.", script) and EVAL_STORAGE_KEY_RE.search(script):
        if re.search(
            r"chrome\.storage\.[a-zA-Z_]+\.(?:get|remove|clear)",
            script,
            re.IGNORECASE,
        ):
            return True, "疑似读写 token|session storage key"
    return False, ""


def extract_eval_script(args: Any, strings: list[str]) -> str:
    if isinstance(args, dict):
        for key in ("function", "script", "expression", "code", "source"):
            value = args.get(key)
            if isinstance(value, str) and value.strip():
                return value
    return "\n".join(strings)


def decide(data: dict[str, Any]) -> None:
    tool = first_str(data, TOOL_KEY_CANDIDATES)
    server = first_str(data, SERVER_KEY_CANDIDATES)
    raw_input = None
    for key in INPUT_KEY_CANDIDATES:
        if key in data:
            raw_input = data.get(key)
            break
    args = parse_tool_input(raw_input)
    strings: list[str] = []
    collect_strings(args, strings)

    tool_l = tool.lower()
    kind = server_kind(server)

    # computer-use：全工具 deny（按 server；无 server 时用 computer_ 工具名前缀兜底）。
    if kind == "computer-use" or (
        not server and tool_l.startswith("computer_")
    ):
        deny(server, tool, "computer-use", "computer-use 全工具默认禁止")
        return

    # 具名破坏性工具：直接 deny（含未知 server）。
    if tool_l in DESTRUCTIVE_TOOL_NAMES:
        deny(server, tool, "destructive-tool", "破坏性工具名默认禁止")
        return

    if kind == "supabase":
        if tool_l in SUPABASE_DENY_TOOLS:
            deny(server, tool, "supabase-write", "Supabase 写/破坏性工具默认禁止")
            return
        if tool_l == "execute_sql":
            sql = extract_sql(args, strings)
            ok, reason = sql_is_readonly(sql)
            if ok:
                emit("allow")
                return
            deny(server, tool, "supabase-sql-write", reason)
            return
        # 其它 supabase 工具默认放行（list_tables 等只读）。
        emit("allow")
        return

    if kind == "cloudflare" and tool_l == "execute":
        decision, detail = cloudflare_decision(args, strings)
        if decision == "allow":
            emit("allow")
            return
        if decision == "deny":
            deny(server, tool, "cloudflare-write", detail)
            return
        ask_or_deny(server, tool, "cloudflare-uncertain", detail)
        return

    if kind == "chrome-devtools" and tool_l == "evaluate_script":
        script = extract_eval_script(args, strings)
        dangerous, reason = evaluate_script_is_dangerous(script)
        if dangerous:
            deny(server, tool, "chrome-devtools-dangerous-script", reason)
            return
        emit("allow")
        return

    # 未知工具：名称已在 DESTRUCTIVE_TOOL_NAMES 拦过；其余放行。
    emit("allow")


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if not isinstance(data, dict):
            raise ValueError("stdin JSON 必须是 object")
        decide(data)
        return 0
    except Exception as exc:  # noqa: BLE001 — 门禁失败必须显式 deny
        # failClosed=true 也会拦；此处再输出 deny，避免异常路径空输出歧义。
        msg = (
            "MCP 写门禁脚本异常，已按 fail-closed 拦截。"
            f"原因类型={type(exc).__name__}。请检查 .cursor/hooks/guard_mcp_writes.py。"
        )
        emit("deny", user_message=msg, agent_message=msg)
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
