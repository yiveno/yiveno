#!/usr/bin/env python3
"""beforeShellExecution：拦截 Agent 代跑打包 / build:watch / wrangler deploy。"""
from __future__ import annotations

import json
import re
import sys

data = json.load(sys.stdin)
command = data.get("command") or ""

# 口径：project.mdc「打包归属」——维护者独占；Agent 禁 build* / vite build / wrangler deploy。
patterns: list[tuple[str, str]] = [
    (
        r"\bbun\s+run\b(?:\s+--cwd\s+\S+)?\s+build(?:[:\w.-]*)?\b",
        "bun run build* / build:watch",
    ),
    (r"\bvite\s+build\b", "vite build"),
    (r"\bwrangler\s+deploy\b", "wrangler deploy"),
]

for pattern, label in patterns:
    if re.search(pattern, command):
        print(
            json.dumps(
                {
                    "permission": "deny",
                    "user_message": (
                        f"已拦截打包命令（{label}）。"
                        "见 .cursor/rules/project.mdc「打包归属」："
                        "本机常驻 build:watch 由维护者独占，Agent 禁止代跑/重启。"
                    ),
                    "agent_message": (
                        "Do not run build*, build:watch, vite build, or wrangler deploy. "
                        "Assume maintainer watch already writes dist/; ask the user if dist "
                        "looks stale. Use typecheck / test / lint / doc:check instead."
                    ),
                }
            )
        )
        raise SystemExit(0)

print(json.dumps({"permission": "allow"}))
