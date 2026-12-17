---
created: 2026-12-17T06:19:55+08:00
updated: 2026-12-17T08:15:00+08:00
author: agent:cursor
scope: extension/src 目录分层宪法（层定位 / 允许依赖矩阵 / 落位判定 / 存量违规分档）
status: normative
upstream:
  - docs/product/Yiveno-产品文档-v4.0.md（架构铁律 · 单向数据流 / DDD）
  - .cursor/rules/project.mdc（分层边界）
downstream:
  - extension/src/tests/layer-dependency.contract.test.ts（执法本文矩阵）
---

# 扩展目录分层宪法

> **执法：** `extension/src/tests/layer-dependency.contract.test.ts` 扫描生产源码，断言本文允许依赖矩阵。  
> **枚举证据：** 修订批基线 `0db879dd`（2026-12-17）；矩阵违规精确锁边 **115** 条（另见特殊边：ui→messaging 1、offscreen 薄适配 2、DEV 白名单 4、横切对外 2）。  
> **路径别名：** `extension/tsconfig.json` 中 `@/*` → `./src/*`。  
> **ui 现址：** `extension/src/ui`（逻辑层 `ui`；批 2 已从 `infrastructure/ui` 物理迁入）——契约测试层映射为**单点常量** `LAYER_MAP.uiPathPrefix`。  
> **横切子层：** `infrastructure/{messaging,i18n,logging}`——契约测试 `LAYER_MAP.crossCuttingPrefixes` 单点常量。

---

## 1. 每层一句话定位

| 层                 | 定位                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| **core**           | 与宿主无关的规则 / 类型 / 算法 / 契约常量                                             |
| **application**    | 用例编排 service                                                                      |
| **infrastructure** | 宿主适配（IndexedDB / `chrome.storage` / 网络 / embedding / 消息网关）                |
| **ui**             | 共享 Vue 组件与交互原语（`extension/src/ui`）                                         |
| **background**     | SW 入口 / listener / handler 薄适配（解包 / 鉴权 / 回包；**新业务逻辑禁入** handler） |
| **pages**          | 扩展页面 Vue                                                                          |
| **content**        | 内容脚本；只经消息与 SW 通信                                                          |
| **offscreen**      | MV3 offscreen 单一职责宿主面；只经消息                                                |
| **dev**            | 开发探针；可 import 任意层；**生产构建禁止打入**                                      |
| **styles**         | token 与全局样式（纯 CSS；页面引导脚本不放此层）                                      |
| **tests**          | 跨层 bundle / post-build 契约与全局 mock / ambient；层内测试同目录共置                |

---

## 2. 允许依赖矩阵（生产代码）

同层边不计。`ui` 判为 **ui**；`infrastructure/{messaging,i18n,logging}` 判为横切子层；`infrastructure` 其余判 **infrastructure**。指向 `src` 外部（packages / node_modules / 逃出 `src`）的边不计入矩阵。

**横切子层（同 messaging 待遇）：** `pages` / `ui` / `content` / `offscreen` / `application` / `background` 允许 import `infrastructure/i18n` 与 `infrastructure/logging`。`core` 仍禁止（纯度）；存量 logger 边精确 allowlist、优先清理。i18n / logging **自身**只可依赖 `core` 与彼此，**禁** `infrastructure/messaging` 与其它 infrastructure 子目录（契约对源为 i18n/logging 的对外边强制进 crossOutbound，禁止靠同族静默放行；存量精确 allowlist）。

| 源层               | 允许目标                                                                       | 禁止                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **core**           | 仅 `core` 与 packages 类型                                                     | 其它 `src` 层；宿主 / DOM / `chrome.*` 运行时（见契约 core 纯度）                                                            |
| **application**    | `core`、`infrastructure`（含 messaging / i18n / logging）                      | `pages` / `background` / `content` / `dev` / `ui` / `offscreen`                                                              |
| **infrastructure** | `core`                                                                         | `application` / `pages` / `background` / `ui` / `dev` / `content` / `offscreen`                                              |
| **ui**             | `core`、`styles`、`infrastructure/i18n`、`infrastructure/logging`              | `application` / `background` / `content` / `dev`；`infrastructure/messaging`（仅存量例外）；以及 `infrastructure` 其它子目录 |
| **background**     | `application`、`core`、`infrastructure`（含 messaging / i18n / logging）       | `pages` / `ui` / `content` / `dev` / `offscreen`                                                                             |
| **pages**          | `ui`、`styles`、`core`、`infrastructure/messaging` / i18n / logging            | `application` / `background` / `content` / `dev`；以及 `infrastructure` 其它子目录                                           |
| **content**        | `core`、`styles`、`infrastructure/messaging` / i18n / logging                  | `application` / `pages` / `background` / `ui` / `dev`；以及 `infrastructure` 其它子目录                                      |
| **offscreen**      | `core`（含 `core/messaging`）、`infrastructure/i18n`、`infrastructure/logging` | `application` / `pages` / `background` / `ui` / `content` / `dev`；browser/speech 薄适配仅存量精确 allowlist                 |
| **dev**            | 可 import 任意层                                                               | —（生产代码**禁** import `dev`，合法模式见下）                                                                               |
| **styles**         | （无业务层）                                                                   | `core` / `application` / `infrastructure` / `ui` / `background` / `pages` / `content` / `dev`                                |
| **tests**          | 不受矩阵约束                                                                   | 只放跨层构建契约与全局 mock；层内测试仍共置                                                                                  |

### 2.1 生产直连 `dev` 合法模式

| 面       | 模式                                                                                 |
| -------- | ------------------------------------------------------------------------------------ |
| **SW**   | `import.meta.env.DEV` 守卫 + 静态 import；生产由 vite `prodDevStubs` 白名单指到 stub |
| **页面** | `import.meta.env.DEV` 守卫 + 动态 `import()`                                         |

白名单外生产 → `dev` 新增即红；白名单文件须含 `import.meta.env.DEV` 守卫文本。

### 2.2 `pages` → `application` 禁止（理由）

MV3 单向数据流：页面经 `infrastructure/messaging/background-client` 与 SW 通信，**不**直连 application 编排。纯类型边下沉 `core/`；本地运行时边（导入导出 zip、ObjectURL 媒体会话等）暂留精确 allowlist，随改动收敛到 `background-client`（类型下沉 `core`）。与 `.cursor/rules/project.mdc` 单向数据流 / DDD 口径一致。

---

## 3. 新增文件落位判定顺序

1. Vue 组件 / 交互原语 → **ui**（页面专属 → `pages/<page>`）
2. 页面 → **pages**
3. 内容脚本 → **content**
4. SW 入口 / listener / handler → **background**
5. 纯规则 / 算法 / 类型 / 契约常量 → **core/\<切片\>**
6. 用例编排 → **application/\<切片\>**
7. 宿主适配 → **infrastructure/\<切片\>**
8. 探针 → **dev**
9. 全局样式 / token → **styles**（纯 CSS；页面引导脚本 → `pages/shared/`）
10. 跨层构建契约 → **tests**

**切片名**优先复用既有领域切片（`memory` / `recall` / `identity` / `capture` / `dreaming` / `portrait` / `preferences` / `behavior` / `onboarding` / `search` / `ai` / `i18n` / `settings` / `speech` / `messaging` 等），不新造同义切片。**先选层，再选切片。**

### 3.1 同名切片一票判别

| 信号                                           | 落层               |
| ---------------------------------------------- | ------------------ |
| 触 `chrome.*` / IDB / DOM / `fetch` / 存储驱动 | **infrastructure** |
| 编排 ≥2 repo/service，或跨模块状态清理         | **application**    |
| 纯规则 / 算法，或 ≥2 层消费的类型              | **core**           |

### 3.2 落位补全（专项）

| 类别                    | 归属                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Web Worker 入口**     | `infrastructure/<切片>/`（或与驱动同目录）；禁止放 `core/`                                                                    |
| **WASM 资产与 loader**  | 资产随构建管线；loader 属 **infrastructure**                                                                                  |
| **codegen 生成代码**    | 生成物落对应层；契约 `walkProductionFiles` **排除** `*.gen.ts` / `*.gen.tsx` / `*.gen.js`                                     |
| **测试夹具**            | 命名 `*.fixture.*` 或目录 `fixtures/`；契约排除二者，避免生产扫描误扫                                                         |
| **vendored 第三方**     | `infrastructure/vendor/`（或 packages）；禁止塞进 `core/`                                                                     |
| **跨层共享 DTO**        | 被 ≥2 层消费的存储记录类型 / 用例 DTO / 消息 payload / 错误码 / i18n key 类型 → **必落 `core/`**                              |
| **页面引导脚本**        | `pages/shared/`（例：`bootstrap-extension-ui.ts`）；**不**放 `styles/`                                                        |
| **非 Vue DOM/样式原语** | 框架无关子集可暂留 `ui/`（如 `selection-toolbar-chrome*`、`color-mode/*`）；`content→ui` 存量精确 allowlist，物理迁移后续评估 |

---

## 4. 存量违规处置分档

矩阵违规以契约测试 **精确锁边** `(from, targetRelPath)` 锁定（当前 **115**）：新增 / 消失 / 换血都红。只许减少、不许新增。

| 分档                 | 含义                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **随改动收敛**       | `pages` 直连 `infrastructure` / 本地运行时 `application` 边等，随页面改动逐步收敛到 `background-client`（类型下沉 `core`）；handler 瘦身随改动修，不单开大重构         |
| **优先清理**         | `core` logger / note-match 直连 IDB / openai-compatible-chat 跟迁后的 importer 边；`infrastructure→application` 反向边；横切 i18n 对外；DEV 白名单内边（合法但宜收敛） |
| **ui原语存量**       | `ui→infrastructure` 非横切边；随改动收敛，不许新增                                                                                                                     |
| **框架无关原语存量** | `content→ui`（`selection-toolbar-chrome*` / `color-mode/*` 等）；物理迁移后续评估                                                                                      |

### 4.1 `core/recall/note-match.ts` 处置

直连 IDB repository + logger：**本批不做依赖反转**，精确 allowlist 标优先清理。后续批：repository 依赖反转，或编排上移 `application/recall`。

### 4.2 特殊边（不计入矩阵 115，单独断言）

| 类                              | 口径                                                                  |
| ------------------------------- | --------------------------------------------------------------------- |
| `ui → infrastructure/messaging` | **禁止**；仅 `ui/AppPageHeader.vue` 存量例外精确锁定                  |
| `offscreen` 薄适配              | `infrastructure/browser` / `infrastructure/speech` 逐边精确 allowlist |
| 生产 → `dev`                    | 合法模式白名单（须含 `import.meta.env.DEV`）；白名单外新增即红        |
| 横切 i18n/logging 对外          | 仅可依赖 core 与彼此；存量精确 allowlist                              |

---

## 5. 扫描与执法补强（契约测试）

- 精确锁边 `(from, to)`；失败列 `file:line`
- 动态 `import()` 非常量参数与 `require()` 生产禁止
- `infrastructure/messaging` 禁止 re-export 非 `core` / 非 messaging 符号
- core 纯度：禁 `window` / `document` / `localStorage` / `sessionStorage` / `navigator` / `location` / `HTMLElement` / `XMLHttpRequest` / `WebSocket` / `EventSource` / `Worker` / `BroadcastChannel` / `caches` / `browser.` 与 `globalThis.chrome` / `globalThis.fetch` / `chrome[`；存量精确 allowlist
- `.css` 与 Vue `<style>` 内 `@import` 纳入扫描；禁生产 import `@yiveno/probe*`；`import type` / `typeof import()` / `type X = import()` 统一计边（allowlist 可标 `typeOnly`）；剥离 `?raw` / `?url` / `?worker`；扫 `.tsx` / `.mts` / `.js`；`stripComments` 先保护字符串字面量
