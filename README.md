# 📖 Yiveno

> 🎯 那个找东西的 · Chrome 扩展 Monorepo（Capture + Recall 邻域）

[![Bun](https://img.shields.io/badge/Bun-1.4.0-black?logo=bun)](https://bun.sh)
[![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883?logo=vue.js)](https://vuejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript)](https://www.typescriptlang.org)
[![Cloudflare](https://img.shields.io/badge/Cloudflare-Worker-f38020?logo=cloudflare)](https://workers.cloudflare.com)

Yiveno：**那个找东西的**（Capture 低负担 + Recall 高置信邻域；Top1=建议）。基于 Vue 3 + TypeScript + Cloudflare Worker 的 Monorepo。产品规格以 `yiveno-docs/specs/product/Yiveno-产品文档-v4.0.md` 为准；**术语**见 `yiveno-docs/specs/product/Yiveno-术语表.md`。

**仓库与品牌：** 本仓归 GitHub Organization **[`yiveno`](https://github.com/yiveno)**（[`yiveno/yiveno`](https://github.com/yiveno/yiveno)），对应独立产品 **[yiveno.com](https://yiveno.com)**，不是维护者个人名下的 side project。

---

## ✨ 特性

- 🧠 **模糊寻回（Recall）** - 凭一点印象找回曾经保存的内容
- 🔍 **本地筛选（Filter）** - 从 IndexedDB 已有集合中快速过滤
- 💾 **本机存储** - IndexedDB 本机金库；业务履约默认在线，离线仅薄适配（ADR-021）
- 🎨 **现代化 UI** - Vue 3 Composition API
- 🔄 **书签灌库** - Chrome 书签可选导入 / 持续同步开关（均默认关 · ADR-024；内容来源之一）
- ⚡ **极速构建** - Bun + Vite 驱动的开发体验
- 🏗️ **分层架构** - DDD 领域驱动设计（v4 重建中）

---

## 🚀 快速开始

### 前置要求

- **Bun** >= 1.0.0 ([安装指南](https://bun.sh))
- **Git LFS**（品牌母本大图；`yiveno-docs/decisions/adr/ADR-006-brand-assets-git-lfs.md`）
- **Chrome** / **Edge** 浏览器 (Manifest V3支持)

### 安装依赖

```bash
# 克隆仓库
git clone https://github.com/yiveno/yiveno.git
cd Yiveno

# Git LFS（品牌资产母本；勿 git lfs install --force，见 ADR-006）
brew install git-lfs   # macOS
bun run setup:git-lfs

# 安装所有依赖 (使用Bun Workspaces)
bun install
```

### 开发模式

```bash
# 启动所有服务 (扩展构建 + Worker + 官网)
bun run watch                 # mprocs TUI：上下键切换 ext/worker/web（需本机安装 mprocs）
bun run dev                   # 同 watch
bun run watch:stream          # concurrently 混流日志（无 TUI 时用）

# 或者单独启动
bun run dev:worker              # Worker (Cloudflare - 端口 8787；默认 remote bindings，embed/Workers AI 可用)
# bun run --cwd worker dev:local  # 仅离线排障；Workers AI/embed 不可用
bun run dev:web             # 官网 (Astro - 端口 3001)
bun run --cwd extension build:watch            # 扩展 vite build --watch（改完后 chrome://extensions 刷新）
bun run dev:extension              # 扩展 Vite 开发服务器（页面级调试；MV3 仍以 dist watch 为准）
```

本机安装 mprocs（任选其一）：

```bash
brew install mprocs
# 或：https://github.com/pvolok/mprocs/releases （darwin-aarch64 等）
```

> **扩展热更新**：`bun run --cwd extension build:watch` / `watch` 的 extension 进程是 `vite build --watch`，不是浏览器 HMR。content IIFE **按需**重打（仅触及 `content` / `core` / `infrastructure` 时）；收尾日志含 `content=` / `finalize=` ms。每次「dist 已更新」后到 `chrome://extensions` 刷新本扩展再验。

### 环境变量

只维护 3 个源文件：

- `.env.development.local` / `.env.production.local`（profile 单层源；已退役 `.env.shared.local`）
- `.env.development.local`
- `.env.production.local`

生成产物不手改：

- `.env.runtime/.env.development`
- `.env.runtime/.env.production`
- `worker/.dev.vars`
- `website/.env.development` / `website/.env.production`

常用命令：

```bash
bun run env:sync:dev
bun run env:check:dev
bun run env:sync:prod
bun run env:check:prod
```

规则：

- 第三方机密与 Worker secret 放对应 profile 源（本地开发 → `.env.development.local`）
- `localhost` 只允许出现在 development
- 正式域名只允许出现在 production

详见：`docs/ENVIRONMENT.md`

### 构建扩展

```bash
# 生产构建 (全 workspace)
bun run build:prod

# 仅构建扩展
bun run --cwd extension build:prod

# 生产构建产物: ./dist-prod/（扩展；development/watch 仍写 ./dist/）
# 官网产物: ./website/dist/
```

### 加载扩展到Chrome

1. 打开 Chrome，访问 `chrome://extensions/`
2. 开启右上角的 **开发者模式**
3. 点击 **加载已解压的扩展程序**
4. 选择项目中的 `dist/` 目录

---

## 🎨 品牌资产入口

后续找品牌规范、logo 母本、favicon、商店宣传图，优先看这 4 个入口：

- 视觉规范：`yiveno-docs/specs/design/Yiveno-设计标准-v1.md`
- 设计摘要：`yiveno-docs/specs/design/DESIGN.md`
- **品牌发版母本：** `docs/design/brand-assets/` → `yiveno-docs/specs/design/brand-asset-release-checklist.md`（`bun run sync:brand-assets`）
- 项目内正式品牌资产目录说明：`yiveno-docs/specs/design/brand-assets-README.md`

运行时使用中的资产位置：

- 扩展：`extension/public/images/`
- 官网：`website/public/`

---

## 📂 项目结构

```
yiveno/                             # Monorepo 根目录
├── extension/                       # Chrome 扩展 (Vue 3 + Vite)
│   ├── src/
│   │   ├── background/            # Service Worker
│   │   ├── application/           # 应用服务（Recall / Capture 等）
│   │   ├── core/                  # 领域模型与消息契约
│   │   ├── infrastructure/        # IndexedDB、browser、messaging client
│   │   ├── pages/                 # sidepanel / settings / vault / detail / getting-started
│   │   ├── content/               # content scripts（划词浮层等）
│   │   ├── offscreen/             # Offscreen 占位（manifest 未注册 permission）
│   │   └── styles/
│   ├── public/                    # manifest、静态资源
│   ├── vite/                      # 构建配置
│   └── package.json
│
├── worker/                        # Cloudflare Worker API
├── website/                        # Astro 营销站
├── packages/
│   ├── design-tokens/             # @yiveno/design-tokens
│   ├── types/                     # @yiveno/types
│   ├── yiveno-mcp/                # 只读 MCP stdio 桥（beta）
│   └── yiveno-probe/              # DEV 探针语料 / Probe Console
│
├── scripts/                        # 跨 workspace 脚本（见 scripts/README.md）
├── docs/                           # 仅存机器契约与 LFS 品牌母本（见 docs/README.md）
│   ├── ENVIRONMENT.md             # env 契约回写目标
│   ├── diagrams/registry.json     # Mermaid 业务图注册表
│   ├── engineering/background-message-types.registry
│   └── design/brand-assets/       # LFS 品牌母本与截图脚本（散文正本全量在 yiveno-docs）
│
├── supabase/                       # 数据库迁移
├── .cursor/rules/                  # AI 硬规则（gb alwaysApply；Gemini 经 GEMINI.md 入口）
├── .github/                        # CI、PR 模板
├── .husky/                         # pre-commit / pre-push
├── .agents/skills/                 # 本地 Agent Skills（gitignore）
│
├── AGENTS.md                       # 跨 IDE 薄指针
├── GEMINI.md                       # Gemini 开工入口（薄指针）
├── CHROMEWEBSTORE.md               # CWS 上架元数据
├── eslint.config.js
├── knip.json
├── mprocs.yaml
├── package.json
└── bun.lock
```

**本地可删、会再生成：** `dist/`、`artifacts/`、`.cache/`、`.astro/`、`.env.runtime/`（见 `docs/ENVIRONMENT.md`）。研究材料在独立文档仓 `yiveno-docs` `archive/repo-archive/`；历史 `yiveno-brand-kit/` 已移除。

### 架构分层（Extension）

DDD 分层（约定见 `yiveno-docs/specs/product/Yiveno-产品文档-v4.0.md`）：

```
┌─────────────────────────────────────────┐
│  pages/（Vue UI · Side Panel 主壳）     │
├─────────────────────────────────────────┤
│  application/                           │  ← Recall / Capture 等服务
├─────────────────────────────────────────┤
│  core/                                  │  ← 领域模型、消息 Zod
├─────────────────────────────────────────┤
│  infrastructure/ + background/          │  ← IndexedDB、Chrome API、SW
└─────────────────────────────────────────┘
```

UI → `background-client` → SW handler → application → core。未引入 Pinia；会话态以组件状态为主（关 Side Panel 即丢）。

---

## 🛠️ 技术栈

### Extension（Chrome Extension）

| 类别           | 技术        | 版本   | 说明             |
| -------------- | ----------- | ------ | ---------------- |
| **框架**       | Vue 3       | 3.5.18 | Composition API  |
| **语言**       | TypeScript  | 5.8.3  | 严格模式         |
| **构建工具**   | Vite        | 8.0.x  | 扩展打包         |
| **校验**       | Zod         | 4.x    | 领域/消息 schema |
| **Chrome API** | Manifest V3 | -      | 最新标准         |

### Worker（Cloudflare）

| 类别       | 技术              | 版本   | 说明               |
| ---------- | ----------------- | ------ | ------------------ |
| **运行时** | Cloudflare Worker | -      | 全球边缘计算       |
| **语言**   | TypeScript (ESM)  | 5.8.x  | Bun + Wrangler     |
| **数据库** | Supabase          | 2.79.x | PostgreSQL + Auth  |
| **验证**   | Zod               | 4.x    | 类型安全的数据验证 |

### Website (营销站)

| 类别     | 技术  | 版本   | 说明         |
| -------- | ----- | ------ | ------------ |
| **框架** | Astro | 5.18.x | 静态站点生成 |
| **UI**   | Vue 3 | 3.5.x  | 交互组件     |

### Monorepo工具链

| 类别          | 技术           | 版本   | 说明                     |
| ------------- | -------------- | ------ | ------------------------ |
| **包管理器**  | Bun Workspaces | 1.4.0  | 高性能依赖管理           |
| **代码检查**  | ESLint         | 9.35.0 | Flat Config + TypeScript |
| **样式检查**  | Stylelint      | 16.9.0 | CSS/SCSS/Vue             |
| **代码格式**  | Prettier       | -      | 统一格式化               |
| **Git Hooks** | Husky          | 9.0.11 | Pre-commit自动修复       |
| **提交规范**  | lint-staged    | 15.2.7 | 暂存文件检查             |

---

## 📜 可用脚本

### 根目录命令 (Monorepo)

```bash
# 🚀 开发
bun run watch                 # 扩展 watch + Worker + 官网（mprocs 分栏）
bun run dev                   # 同 watch
bun run watch:stream          # 同上，concurrently 混流
bun run --cwd extension build:watch              # 仅扩展 build --watch（重建后 chrome://extensions 刷新）
bun run dev:extension                # 仅扩展 Vite 开发服务器
bun run dev:worker                # 仅 Worker - 端口 8787)
bun run dev:web               # 仅官网 (Astro - 端口 3001)
# 🏗️ 构建
bun run build                 # 开发 profile 全量构建
bun run build:prod            # 生产 profile 全量构建
bun run build:extension              # 仅构建扩展 (development)
bun run --cwd extension build:prod         # 仅构建扩展 (production)
bun run --cwd website build:prod        # 仅构建官网 (production)

# 🧪 类型检查
bun run typecheck             # 全 workspace（extension=vue-tsc -b：app+node+vitest，与 IDE 同图）
bun run typecheck:force       # 强制重建 TS 增量缓存后检查（主要影响 extension）
bun run typecheck:ci          # CI：packages + worker + website（extension 整图由 build 内 vue-tsc -b 覆盖）

# 🔍 代码质量
bun run lint:check            # ESLint + Stylelint 只读检查（各包跑完再汇总；不含 typecheck）
bun run lint                  # Prettier 格式化 + ESLint + Stylelint 修复（各包跑完再汇总；不含 typecheck）
bun run knip                  # Dead code 检测

# 🚀 部署
bun run deploy:worker             # 部署 Worker 到 Cloudflare
bun run deploy:web            # 构建官网

# 🗄️ 数据库
bun run db:start              # 启动本地 Supabase
bun run --cwd worker db:reset # 重置本地数据库

# 🧹 清理
bun run clean                 # 清理各 workspace 缓存
bun run clean:deps            # 清理所有依赖后重装
```

### Extension 独立命令

```bash
cd extension

bun run dev                   # Vite 开发服务器
bun run build                 # 开发 profile 构建
bun run build:prod            # 生产 profile 构建
bun run build:watch           # Watch 模式构建
bun run typecheck             # TypeScript 类型检查
bun run lint:check            # ESLint + Stylelint 只读检查（不含 typecheck）
bun run test                  # Vitest 单元测试
bun run clean                 # 清理 dist/
```

### Worker 独立命令

```bash
cd worker

bun run dev                   # Wrangler 本地开发
bun run deploy                # 部署到 Cloudflare Worker
bun run test                  # Bun 单元测试
bun run db:start              # 启动本地 Supabase
bun run --cwd worker db:reset # 重置本地数据库
```

---

## 📚 文档导航

### 📦 产品文档（唯一正文）

- `yiveno-docs/specs/product/Yiveno-术语表.md`（概念叫法唯一权威）
- `yiveno-docs/specs/product/Yiveno-产品文档-v4.0.md`（产品文档 v4.0）
- [`docs/` 目录说明](docs/README.md)
- [环境变量方案](docs/ENVIRONMENT.md)

架构与分层约定以 **产品文档 v4.0** 为准；代码入口见各 workspace 的 `src/` 目录。

### 🏗️ 架构与工程

- 以 `yiveno-docs/specs/product/Yiveno-产品文档-v4.0.md` 为准；散文与 ADR 正本全量维护于独立文档仓 `yiveno-docs`。
- Cursor 规则：`.cursor/rules/project.mdc`
- AI 协作：`AGENTS.md`

---

## 🔧 开发环境配置

### VS Code推荐插件

```json
{
  "recommendations": [
    "vue.volar", // Vue 3 语言支持
    "dbaeumer.vscode-eslint", // ESLint
    "stylelint.vscode-stylelint", // Stylelint
    "esbenp.prettier-vscode", // Prettier
    "oven.bun-vscode" // Bun支持
  ]
}
```

### 保存时自动修复

项目已配置 `.vscode/settings.json`，保存时自动运行：

- ✅ ESLint 自动修复
- ✅ Stylelint 自动修复
- ✅ Prettier 格式化

### Git Hooks (Husky)

提交前自动运行 (`.husky/pre-commit` → lint-staged)：

1. ✅ Prettier 格式化
2. ✅ Stylelint 增强修复
3. ✅ ESLint 增强修复
4. ✅ 自动重新暂存修复后的文件

类型检查不在 pre-commit：日常用 `bun run typecheck`（extension=`vue-tsc -b` 整图 app+node+vitest，与 Cursor TS 语言服务同图）。推送时 extension 经 `build:extension`（含同图 vue-tsc），worker / website / `packages/*` 按变更跑对应 typecheck。根 `build` / `build:prod` 先全量 `env:sync:dev` 一次再走各端 `*:compile`。Cursor Problems 里的 ESLint 项不属于 typecheck，看 `bun run lint:check`。改 `extension/tsconfig*.json` 后请 Restart TS Server。CI 见 `.github/workflows/ci.yml`。

**注意**: 只有无法自动修复的问题才会阻止提交。

---

## 🧪 测试

```bash
bun run test:must             # 召回 eval 快轨（src/core/recall/eval；本地迭代用）
bun run test:run              # extension Vitest + worker bun test 全量（合入 / CI / pre-push）
bun run dev:check             # 本地绿检：typecheck:extension + knip:extension + test:must + doc:check
cd extension && bun run test   # 交互式 Vitest
```

日常改 Recall 可先 `bun run test:must`；改完一轮可 `bun run dev:check`；合入前仍跑全量 `test:run` / pre-push。扩展用户可感路径：相关单测通过后用 **Chrome DevTools MCP** 真机 UI 抽测（产品文档 §1.1）。不上大型 Playwright/Puppeteer E2E；历史 CDP 脚本 `e2e-management.mjs` 已退役。

环境变量：`.env.*.local` + `bun run env:sync:dev`（见 `docs/ENVIRONMENT.md`）。

---

## 📊 性能优化

### Extension 优化

- ✅ **IndexedDB 缓存** - 本地持久化存储
- ✅ **Tree Shaking** - Vite 自动移除未使用代码
- ✅ **代码分割** - 按入口异步加载（sidepanel / settings / background 等）
- ✅ **CSS 优化** - Stylelint 自动排序属性

### Worker 优化

- ✅ **边缘计算** - Cloudflare Worker全球部署，低延迟
- ✅ **无服务器** - 按需执行，零冷启动
- ✅ **Bun运行时** - 高性能JavaScript执行

---

## 🚀 部署

### Extension（Chrome 扩展）

```bash
# 1. 生产构建
bun run --cwd extension build:prod

# 2. 打包扩展 (手动)
cd dist-prod
zip -r ../yiveno-v1.0.0.zip .

# 3. 上传到 Chrome Web Store
# https://chrome.google.com/webstore/devconsole
```

### Worker（Cloudflare）

```bash
# 1. 配置 Wrangler (首次)
cd worker
bunx wrangler login

# 2. 部署到生产环境
bun run deploy

# 3. 查看部署状态
bunx wrangler deployments list
```

---

## 🤝 贡献指南

我们欢迎所有形式的贡献！

### 提交PR前

1. ✅ 确保测试通过: `bun run test && bun run --cwd worker test`
2. ✅ 确保代码检查通过: `bun run lint:check`
3. ✅ 确保类型检查通过: `bun run typecheck:force`
4. ✅ 确保构建成功: `bun run build:prod`

### 提交消息规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 格式；**说明正文必须中文**（类型前缀可用英文）：

```
feat: 添加书签导出功能
fix: 修复筛选结果排序问题
docs: 更新 README 文档
style: 优化管理页 UI 样式
refactor: 重构书签服务层
perf: 优化虚拟滚动性能
test: 添加书签树单元测试
chore: 升级依赖版本
```

### 代码规范

- ✅ 使用 **TypeScript** (不要使用 `any`)
- ✅ 遵循 **ESLint** 和 **Stylelint** 规则
- ✅ 使用 **Prettier** 格式化代码
- ✅ 编写清晰的注释 (复杂逻辑必须注释)
- ✅ 遵循 **DDD 分层架构**（Extension）

---

## 📄 许可证

[MIT License](LICENSE) © 2025 Yiveno Team

---

## 🙏 致谢

- [Vue.js](https://vuejs.org) - 渐进式JavaScript框架
- [Vite](https://vitejs.dev) - 下一代前端构建工具
- [Bun](https://bun.sh) - 高性能JavaScript运行时
- [Cloudflare Workers](https://workers.cloudflare.com) - 边缘计算平台

---

## 📞 联系我们

- **Issues**: [GitHub Issues](https://github.com/yiveno/yiveno/issues)
- **Discussions**: [GitHub Discussions](https://github.com/yiveno/yiveno/discussions)
- **Email**: support@yiveno.com

---

<p align="center">
  Made with ❤️ by Yiveno Team
</p>
