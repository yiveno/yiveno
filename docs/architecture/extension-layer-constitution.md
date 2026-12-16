---
created: 2026-12-17T06:19:55+08:00
updated: 2026-12-17T06:19:55+08:00
author: agent:cursor
scope: extension/src 目录分层宪法（层定位 / 允许依赖矩阵 / 落位判定 / 存量违规分档）
status: normative
upstream:
  - docs/product/Yiveno-产品文档-v4.0.md（架构铁律 · 单向数据流 / DDD）
  - .cursor/rules/project.mdc（分层边界）
downstream:
  - extension/src/tests/layer-dependency.contract.test.ts（执法本文矩阵）
  - 批 2：infrastructure/ui → src/ui 物理迁移
---

# 扩展目录分层宪法

> **执法：** `extension/src/tests/layer-dependency.contract.test.ts` 扫描生产源码，断言本文允许依赖矩阵。  
> **枚举证据：** 全量 import 快照 `d901c5afd`（2026-12-17）；生产跨层违规 **221** 条 / **14** 组（另见特殊边：`ui → infrastructure/messaging` 1、`offscreen` 外向 6）。  
> **路径别名：** `extension/tsconfig.json` 中 `@/*` → `./src/*`。  
> **ui 现址：** `extension/src/infrastructure/ui`（逻辑层 `ui`）；批 2 才物理迁到 `src/ui`——契约测试层映射须写成**单点常量**，迁移后只改一处。

---

## 1. 每层一句话定位

| 层                 | 定位                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| **core**           | 与宿主无关的规则 / 类型 / 算法 / 契约常量                                             |
| **application**    | 用例编排 service                                                                      |
| **infrastructure** | 宿主适配（IndexedDB / `chrome.storage` / 网络 / embedding / 消息网关）                |
| **ui**             | 共享 Vue 组件与交互原语（现 `infrastructure/ui`，待迁 `src/ui`）                      |
| **background**     | SW 入口 / listener / handler 薄适配（解包 / 鉴权 / 回包；**新业务逻辑禁入** handler） |
| **pages**          | 扩展页面 Vue                                                                          |
| **content**        | 内容脚本；只经消息与 SW 通信                                                          |
| **offscreen**      | MV3 offscreen 单一职责宿主面；只经消息                                                |
| **dev**            | 开发探针；**不进**生产包                                                              |
| **styles**         | token 与全局样式                                                                      |
| **tests**          | 跨层 bundle / post-build 契约与全局 mock / ambient；层内测试同目录共置                |

---

## 2. 允许依赖矩阵（生产代码）

同层边不计。`infrastructure/ui` 判为 **ui**；`infrastructure/messaging` 判为网关子层 **infrastructure/messaging**；`infrastructure` 其余判 **infrastructure**。指向 `src` 外部（packages / node_modules / 逃出 `src`）的边不计入矩阵。

| 源层                        | 允许目标                                                | 禁止                                                                                          |
| --------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **core**                    | 仅 `core` 与 packages 类型                              | 其它 `src` 层；`chrome.*` 运行时                                                              |
| **application**             | `core`、`infrastructure`（含 messaging）                | `pages` / `background` / `content` / `dev` / `ui`                                             |
| **infrastructure**（非 ui） | `core`                                                  | `application` / `pages` / `background` / `ui` / `dev`                                         |
| **ui**                      | `core`、`styles`、`infrastructure/messaging`（网关边）  | `application` / `background` / `content` / `dev`；以及 `infrastructure` 其它子目录            |
| **background**              | `application`、`core`、`infrastructure`（含 messaging） | `pages` / `ui` / `content` / `dev`                                                            |
| **pages**                   | `ui`、`styles`、`core`、`infrastructure/messaging`      | `application` / `background` / `content` / `dev`；以及 `infrastructure` 其它子目录            |
| **content**                 | `core`、`styles`                                        | `application` / `pages` / `background` / `ui` / `dev` / `infrastructure`                      |
| **offscreen**               | 只经消息（存量外向边见契约 allowlist）                  | 新增跨层 import                                                                               |
| **dev**                     | 可只读 import 任意层                                    | —（生产代码**禁** import `dev`）                                                              |
| **styles**                  | （无业务层）                                            | `core` / `application` / `infrastructure` / `ui` / `background` / `pages` / `content` / `dev` |
| **tests**                   | 不受矩阵约束                                            | 只放跨层构建契约与全局 mock；层内测试仍共置                                                   |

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
9. 全局样式 / token → **styles**
10. 跨层构建契约 → **tests**

**切片名**优先复用既有领域切片（`memory` / `recall` / `identity` / `capture` / `dreaming` / `portrait` / `preferences` / `behavior` / `onboarding` / `search` / `ai` / `i18n` / `settings` / `speech` / `messaging` 等），不新造同义切片。**先选层，再选切片。**

---

## 4. 存量违规处置分档

全量枚举 **221** 条以契约测试 allowlist **锁定**：只许减少、不许新增。

| 分档            | 含义                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **随改动收敛**  | `pages` 直连 `infrastructure` 等随页面改动逐步收敛到 `background-client` / `application`；handler 瘦身随改动修，不单开大重构 |
| **优先清理**    | 生产直连 `dev` 的 **4** 条边优先清理                                                                                         |
| **批2迁移相关** | `ui` 物理迁 `src/ui` 为批 2 机械批；相关违规随迁移路径一并处理                                                               |

特殊边（不计入 221 矩阵 allowlist，单独断言）：

- `ui → infrastructure/messaging`：现有 **1** 条（允许的网关边；新增即红）
- `offscreen` 外向：现有 **6** 条（`→ core` 3、`→ infrastructure` 3；新增即红）
