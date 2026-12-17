# Yiveno 设计标准 v1.74

| 项                      | 内容                                                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 状态                    | **Normative（规范）**                                                                                                                                                  |
| 生效                    | 2026-08-15（v1.5：2026-08-20；**官网响应式契约**：2026-10-26；**扩展颜色模式**：2026-12-09；**UI/UX 审计裁决**：2026-12-10；**批 3E 页壳/官网/阅读字号**：2026-12-10） |
| 品牌色 / Roles 权威实现 | [`packages/design-tokens/css/brand.css`](../../packages/design-tokens/css/brand.css)（官网已接入；`site-critical.css` 仅壳层）                                         |
| 机器可读摘要            | [`docs/design/DESIGN.md`](./DESIGN.md)（含批 **V6** icon accent 摘要）                                                                                                 |
| 产品定位权威            | [`docs/product/Yiveno-产品文档-v4.0.md`](../product/Yiveno-产品文档-v4.0.md) §0                                                                                        |
| 冲突时                  | **产品文档 §0 > 本标准 > 旧实验色 / 历史 logo 备注色**                                                                                                                 |

---

## 0. 目的与适用范围

本标准定义 Yiveno **视觉与交互气质的统一约束**，用于后续所有：

- 官网与营销落地页
- Chrome 扩展（Side Panel 找东西主壳 / 金库 / 设置 / 详情等）
- Logo、favicon、OG、商店图、邮件、幻灯、印刷与社交物料
- 设计令牌（**自研 Brand Core + 产品角色**；不以第三方主题生成器为标准）
- 对内演示、对招聘/合作方的视觉呈现

**本标准不替代产品功能规范。** 功能、数据流、LLM 边界以产品文档为准；**术语（Filter / Recall / clue 等）唯一权威**见 `docs/product/Yiveno-术语表.md`。

### 0.1 权威声明（必须遵守）

1. **官网色彩基调 = Yiveno 品牌核。** Ink / Paper / Sage 已敲定，日常优化不得换皮。
2. **Brand Core + Product Roles 权威在 `@yiveno/design-tokens/css/brand.css`。** Roles **v1 已冻结**。官网与扩展均直接消费 Roles；扩展自研控件（`AppButton` 等）+ Lucide 内联图标。增补角色须先在官网验证再写入 §3.3 与 `brand.css`。
3. **历史上的实验色板 / Theme Builder / 蓝紫实验色 = 废弃，不作标准。**
4. **其他产品面跟进官网沉淀后的 token。**
5. **扩展图标：Lucide 线框按需内联（`AppIcon`）**——禁止第二套图标库 / 图标字体 CDN。

---

## 1. 品牌性格与设计北星

### 1.1 性格关键词

沉稳 · 直接 · 可托付 · 安静 · 智能 · 人性 · 克制 · 持久

技术应显得有力，但**不必在视觉上大声宣布自己**。

> 目标感受：「这东西安静地懂我。」  
> 反感：「看我们的 AI 多强。」

### 1.2 视觉公式

**Quiet Technology + Editorial Precision + Personal Memory**

（安静科技 + 编辑精度 + 个人记忆）

### 1.3 产品一句话（视觉亦须服务）

Yiveno = **扔进就记着 + 想找就找得着**（Capture 低负担 + Recall 高置信邻域）。

核心资产是**附着原文的个人痕迹**（摘录 + 附注）；书签是配角。

### 1.4 明确不是什么（视觉禁止滑向）

| 禁止滑向             | 典型错误视觉                            |
| -------------------- | --------------------------------------- |
| AI 工具 / ChatGPT 壳 | 紫渐变、光球、脑/机器人、对话气泡主视觉 |
| 书签管理器           | 文件夹树、彩色标签墙当主画面            |
| 知识库 / Notion      | 白板卡片网格、数据库表格 hero           |
| 生产力仪表盘         | 首屏大仪表盘截图、KPI 条                |
| 奢侈时尚站           | 过度衬线装饰、大片留白无产品证明        |

---

## 2. 品牌色彩核（Brand Core）— 锁定

### 2.1 主色板（Normative）

| Token          | Hex                                   | 角色              | 典型用途                                  |
| -------------- | ------------------------------------- | ----------------- | ----------------------------------------- |
| **Ink**        | `#192420`                             | 品牌深色          | Hero、深色段、深底 Logo/OG、theme-color   |
| **Ink Mid**    | `#1e2c26`                             | 深色变体          | 深底分层、次级深面                        |
| **Paper**      | `#f0f3ee`                             | 品牌浅底          | 默认页面底、内容区                        |
| **Paper Dim**  | `#e8ece5`                             | 浅底交替          | 间隔段、页脚、次级纸面                    |
| **Sage**       | `#4b6054`                             | 品牌强调 / 主操作 | 主按钮、Closest 徽章、关键强调            |
| **Sage Dark**  | `#3a4e44`                             | 强调悬停/按下     | Primary hover                             |
| **Sage On**    | `#d8ede2`                             | 强调色上的前景    | 主按钮文字/图标                           |
| **Charcoal**   | `#222c24`                             | 浅底主文字        | 正文                                      |
| **Muted**      | `#586860`                             | 次级文字          | 说明、meta                                |
| **Border**     | `#ced8cb`                             | 分割线            | hairline、卡片描边                        |
| **Sage Muted** | `#82998c`                             | 弱强调            | 标签、次要图标                            |
| **Sage Faint** | `#c6d6ca`                             | 极弱强调          | 引用条、淡分割                            |
| **Hero FG**    | `#dce8de`                             | 深底主文字        | Hero 标题                                 |
| **Hero Muted** | `color-mix(sage-on 55%, transparent)` | 深底次文字        | Hero 副文案（实现见 `site-critical.css`） |
| **Danger**     | `#a05a3c`                             | 错误              | 表单错误（克制，非警报红）                |

### 2.2 使用比例（经验法则）

- **Paper / Ink**：大面积（底与门面）
- **Charcoal / Muted / Hero FG**：文字
- **Sage**：≤ 约 10–15% 视觉权重（行动与强调）
- **Danger**：仅错误态

### 2.3 硬禁止（品牌色）

- 亮紫、电蓝、霓虹、彩虹渐变作为品牌或主 CTA
- 第二套「产品主色」（例如扩展另立亮绿 `#1d6b4f` 当品牌）
- 用高饱和色表达「AI / 智能」
- 纯黑 `#000` 大面积替代 Ink（除非极端打印/单色工艺）

### 2.4 派生规则

允许：

- 同色相透明度 / `color-mix` 做 hover、scrim、state layer
- **disabled** 用蒙版滤镜 token `--disabled-filter`（降透明度 + 降饱和、**保留原色相**；批 **V5.1**；**取代**旧「统一中性灰 / 裸 opacity」口径）
- 在 Brand Core 之上增加 **语义角色别名**（见 §3），仍指向同一色相

不允许：

- 另选无关色相再称为「Yiveno 色」
- 为「多皮肤」引入第二套主色宇宙（除非未来产品明确要主题市场）
- 再引入第三方 Theme 生成器作为色板权威
- 用 `--on-surface-muted` / `--surface-chrome` 换色冒充 disabled，或写裸 `opacity` 小数 / 直接消费 `--disabled-opacity` 当禁用样式（须走 `--disabled-filter`）

---

## 3. 色系演进：官网冻结 → 外推

Yiveno 追求**长期维护与品牌特色**，不以「标准组件库快速上色」为色板路径。

### 3.1 两层模型

| 层                | 内容                    | 状态                                             |
| ----------------- | ----------------------- | ------------------------------------------------ |
| **Brand Core**    | §2 锁定核色             | ✅ 已定稿                                        |
| **Product Roles** | 语义角色 + space/radius | ✅ **v1 冻结**；官网 + 扩展业务 CSS；MW 经 alias |

### 3.2 外推流程（Normative）

1. **权威实现：** [`packages/design-tokens/css/brand.css`](../../packages/design-tokens/css/brand.css)（TS：`src/brand.ts`）。
2. 增补角色：先在官网组件验证 → 写入本标准 §3.3、`docs/design/DESIGN.md`、`brand.css` → 再外推。
3. **已完成：** Brand 进包；官网/扩展业务 CSS 写 Roles + `--space-*` / `--radius-*`；扩展自研控件 + Lucide 内联图标；语义色直连 Roles。
4. **维护：** 增补 token 先写 `brand.css` + §3.3，再外推。
5. Logo / OG / 邮件跟 Brand Core。

**原则：** 外推面不得另立第二套主色；未写入 §3.3 的角色不急着铺进 Side Panel（召回主壳）。

**样式色值红线（可判定 · v1.29）：**

| #   | 规则                    | 可执行要求                                                                                                                                                                                                                                                                                             |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **零裸色值**            | 业务 / 组件 CSS **禁止**裸写 `#…` / `rgb()` / `hsl()` / `oklch()` 等色值（含 alpha）；一律 `var(--…)` Roles / 语义 token。Brand Core hex **仅**允许出现在 `brand.css` / `dark.css` / `accent.css` / `semantic-colors.css` 权威实现层。                                                                 |
| 2   | **零普通命名色**        | **禁止** `red` / `white` / `black` / `gray` / `transparent` 以外的 CSS 具名色作 UI 色；`transparent` 仅允许作「无底 / 无描边」语义，不得冒充品牌色。                                                                                                                                                   |
| 3   | **零 CSS 系统色关键字** | **禁止** `Canvas` / `CanvasText` / `Field` / `FieldText` / `ButtonFace` / `ButtonText` / `GrayText` / `Highlight` / `HighlightText` / `LinkText` / `VisitedText` / `AccentColor` 等系统色关键字。**唯一例外：** `@media (forced-colors: active)`（或等价强制色）块内为无障碍适配可写系统色；块外仍禁。 |
| 4   | **压暗遮罩**            | 弹窗 / 抽屉 / 全屏打断层的压暗遮罩 **一律** `var(--overlay-scrim)`。**禁止** `var(--on-surface)` / `var(--ink)` / Brand Core 混透明冒充 scrim。                                                                                                                                                        |
| 5   | **控件空闲边框**        | 输入框 / 复选 / 单选 / 开关关态的空闲描边用 `var(--border-control)`。相对**父容器表面**对比度 **≥ 3.0:1**。                                                                                                                                                                                            |
| 6   | **语义四色对比**        | `info` / `success` / `warning` / `error`（`--yiveno-semantic-*` 与 `--danger`）相对 `--surface` / `--surface-raised` / `--surface-card` / `--surface-chrome`：作**图标** ≥ **3.0:1**；作**文字** ≥ **4.5:1**。                                                                                         |

### 3.3 产品角色冻结表（v1 · 可外推）

| 角色 token                    | 语义                                       | 初值 / 派生                                                               |
| ----------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| `--surface`                   | 默认浅表面                                 | Paper                                                                     |
| `--surface-2`                 | 次级浅表面                                 | Paper Dim                                                                 |
| `--surface-ink`               | 深门面                                     | Ink                                                                       |
| `--surface-raised`            | 浅抬升面（卡/toast）                       | `color-mix(paper 72%, white)`                                             |
| `--surface-white`             | mock 控件底                                | `#ffffff`                                                                 |
| `--surface-chrome`            | mock 窗框条                                | `color-mix(paper, paper-dim)`                                             |
| `--surface-accent-soft`       | Closest / 强调浅底                         | `color-mix(accent 14%, paper)`（默认 accent=sage）                        |
| `--on-surface`                | 浅底主文字                                 | Charcoal                                                                  |
| `--on-surface-muted`          | 浅底次文字                                 | Muted                                                                     |
| `--on-ink`                    | 深底主文字                                 | Hero FG                                                                   |
| `--on-ink-muted`              | 深底次文字                                 | Hero Muted                                                                |
| `--accent`                    | 主操作 / 强调                              | Sage                                                                      |
| `--accent-hover`              | 强调悬停                                   | Sage Dark                                                                 |
| `--on-accent`                 | 强调上前景                                 | Sage On                                                                   |
| `--border`                    | 分割线                                     | Border                                                                    |
| `--border-strong`             | 强调描边 / 抬升描边                        | `color-mix(border 62%, charcoal)`                                         |
| `--border-control`            | 输入/复选/单选/开关关态空闲边框            | 浅 `#7d8c82`；深 `#6e7f74`（`dark.css`）；对父容器 ≥3.0:1（见 §3.2）      |
| `--overlay-scrim`             | 弹窗/抽屉压暗遮罩                          | 浅 `rgb(0 0 0 / 45%)`；深 `rgb(0 0 0 / 55%)`（`dark.css`）                |
| `--surface-card`              | 卡/弹层内容底                              | 浅 `#fff`；深见 `dark.css`                                                |
| `--danger`                    | 错误                                       | Danger                                                                    |
| `--focus-ring`                | 焦点环                                     | `color-mix(accent 68%, transparent)`（非文本 ≥3:1）                       |
| `--danger-ring`               | 错误焦点环                                 | `color-mix(danger 75%, transparent)`（非文本 ≥3:1）                       |
| `--shadow-ink-sm`             | 小抬升阴影（Ink 相）                       | 多层 `color-mix(ink …)`                                                   |
| `--shadow-ink-md`             | 中抬升阴影                                 | 多层 `color-mix(ink …)`                                                   |
| `--disabled-opacity`          | 禁用透明度**校准常量**（禁止控件直接消费） | `0.55`（旧 AppIconButton 裸 opacity 基准；批 **V5.1**）                   |
| `--disabled-saturate`         | 禁用饱和度**校准常量**                     | `0.65`                                                                    |
| `--disabled-filter`           | **禁用蒙版滤镜**（状态层；保留原色相）     | `opacity(0.55) saturate(0.65)`；**取代**中性灰换色 / 裸 opacity           |
| `--space-2xs` … `--space-3xl` | 间距阶梯                                   | 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 px                                    |
| `--space-indent`              | 列表/设置缩进                              | 20px（Queue 2B-1b）                                                       |
| `--space-section` / `-lg`     | 区块间距                                   | 40 / 56px（Queue 2B-1b）                                                  |
| `--space-hero-sm` … `-xl`     | 官网营销/页壳大间距                        | 72 / 80 / 88 / 96 / 112px（Queue 2B-1b）                                  |
| `--text-fluid-*`              | 流体字号 clamp 边界                        | 15–88px 闭集档（营销/大标题；Queue 2B-1b；见 `brand.css` 注释）           |
| `--radius-xs` … `--radius-xl` | 圆角                                       | 4 / 8 / 10 / 12 / 16 px；别名 `--radius` = 10px；另 `--radius-full`       |
| `--page-shell-padding-*`      | 整页壳内边距 composite                     | 定义于 `extension-ui.css`：`top`/`x`/`bottom`/`bottom-compact`（见 §6.3） |
| `--text-display`              | 页级标题字号                               | 28px（语义档 display，§4.5）                                              |
| `--text-title`                | 分区标题字号                               | 20px（语义档 title）                                                      |
| `--text-body`                 | 正文 / 卡片标题字号                        | 14px（语义档 heading / label）                                            |
| `--text-meta`                 | 说明 / 状态字号                            | 13px（语义档 meta）                                                       |
| `--text-caption`              | 提示 / eyebrow 字号                        | 12px（语义档 caption / eyebrow）                                          |
| `--text-reading-body`         | 长文阅读正文字号                           | 15px（闭集例外区，§4.5；批 **3E** 落地）                                  |
| `--text-reading-h1`           | 长文阅读一级标题                           | 22px                                                                      |
| `--text-reading-h2`           | 长文阅读二级标题                           | 19px                                                                      |
| `--text-reading-h3`           | 长文阅读三级及以下标题                     | 16.5px                                                                    |
| `--font-weight-regular`       | 正文字重                                   | 400                                                                       |
| `--font-weight-medium`        | 可交互标签字重                             | 500                                                                       |
| `--font-weight-semibold`      | 内容标题字重（上限）                       | 600（扩展 UI 最大字重；不设 700）                                         |
| `--leading-tight`             | 紧凑行高                                   | 1.3（页/分区标题）                                                        |
| `--leading-snug`              | 常用行高                                   | 1.4（卡片标题 / 标签 / 提示）                                             |
| `--leading-relaxed`           | 宽松行高                                   | 1.5（分区说明等正文）                                                     |

**场景覆盖（不升为跨产品角色）：** `--nav-*` 仅官网 Nav 深/浅切换。首页以 `data-nav-over-hero` 为准：采样**顶栏背后**是否落在 Ink（`#hero` / `.home-sec--ink`）——是则浅色字 + `logo-mark-on-dark.svg`，否则深色字 + `logo-mark.svg`（`home-page.ts` scroll/resize；勿用「视口内任意 ink」以免 Paper 顶栏被下方深段误切）。

**Core 兼容别名（实现层）：** `--paper-2` → `--paper-dim`；`--line` → `--border`；`--sage-hover` → `--sage-dark`。

亮色为默认（`brand.css` 浅色值冻结，**禁止**为深色改浅色声明）。深门面仍可用 `surface-ink` 局部切换。

#### 3.3.1 扩展颜色模式（Normative · 2026-12-09；Appearance 三档 · 同日）

| 项                 | 口径                                                                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **范围**           | **仅 Chrome 扩展**（Side Panel / Vault / Settings / 详情 / 划词 Shadow / 语音横幅 / 框选 Shadow）                                                                                                     |
| **偏好**           | Settings → Appearance：`colorModePreference` = `system`（默认）/ `light` / `dark`；旧数据缺字段按 `system`                                                                                            |
| **判定**           | **单点**：`system` 跟 OS `prefers-color-scheme`；`light`/`dark` 强制覆盖媒体。生效态写 DOM `data-color-scheme`；全表面吃同一结果                                                                      |
| **官网**           | **不跟随**；不得向与 website 共用的 `brand.css` / `semantic-colors.css` 加 `prefers-color-scheme` / `data-color-scheme` / `data-accent` 块                                                            |
| **覆盖层**         | [`packages/design-tokens/css/dark.css`](../../packages/design-tokens/css/dark.css)；仅 `extension-ui.css` 与 content Shadow 注入，官网不 import；选择器 `:root[data-color-scheme='dark']`（色值冻结） |
| **加载序**         | `brand.css` → `variables.css` → `semantic-colors.css` → **`dark.css`** → **`accent.css`**；`color-scheme` 随 `data-color-scheme`（`light` / `dark`），禁写死 `light dark`                             |
| **首帧**           | 扩展页 `<head>` 同步外链 `/scripts/color-mode-fouc.js` 读 localStorage 镜像写 `data-color-scheme` + `data-accent`（MV3 禁内联脚本），避免先浅后深 / 先默认后 Accent 跳变                              |
| **组件层**         | 只消费 Product Roles / 语义 token；**禁止**硬编码 hex/rgb/hsl、**禁止**直用 Brand Core 原始色板（`--ink` / `--paper` / `--sage`…）                                                                    |
| **新增语义色义务** | 凡新增主题敏感语义 token（色 / 阴影 / 遮罩），**必须**同批在 `dark.css` 给 dark 值；缺覆盖由单测拦下                                                                                                  |
| **对比度**         | 深色下正文与次要文字对各自底色 ≥4.5:1；大字 / 图标 / 焦点环 ≥3:1；深底避免纯黑、浅字避免纯白                                                                                                          |
| **Logo**           | 扩展页头浅色 `logo-mark.svg`；深色 `logo-mark-mono-dark.svg`（跟 `data-color-scheme`，不跟系统媒体）；**不**随 Accent                                                                                 |

#### 3.3.2 扩展 Accent 强调色预设（Normative · 2026-12-09）

| 项         | 口径                                                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **范围**   | **仅 Chrome 扩展**（与 §3.3.1 同表面）；与颜色模式正交（任意预设 × 任意模式）                                                                                                                 |
| **偏好**   | Settings → Appearance：`accentPreference` = `sage`（默认）/ `blue` / `amber` / `rose` / `violet` / `graphite` / `teal` / `terracotta`；旧数据缺字段按 `sage`                                  |
| **生效**   | DOM `data-accent`；覆盖层 [`packages/design-tokens/css/accent.css`](../../packages/design-tokens/css/accent.css)（官网不 import）；Sage **不写**选择器，吃 brand/dark 原值（默认零差异）      |
| **只覆盖** | `--accent` / `--accent-hover` / `--on-accent`；派生 `focus-ring` / `surface-accent-soft` / `voice-meter-bar` / `yiveno-semantic-info` / `yiveno-primary-alpha-10` 经 `var(--accent)` 自动跟随 |
| **不覆盖** | surface / on-surface / border / danger 等其余 Roles；**Pro 渐变 token 钉死 Sage**（品牌身份装饰，不随 Accent）                                                                                |
| **不做**   | Custom 取色、主题预设导入导出、背景/前景色、字号；Yellow / Pink / Green 不进闭集                                                                                                              |
| **对比度** | 每预设浅/深：`on-accent` 对 accent、accent 对 surface/card ≥4.5:1；focus-ring（accent 68% mix）对 surface/card/raised ≥3:1                                                                    |
| **UI**     | Appearance 行：左标题+说明，右下拉（色点+名称+箭头；菜单色点+名称+选中对勾）；即时生效、无需 reload                                                                                           |

### 3.4 明确不做什么

- 不维护 forest/ocean 等多品牌预设（Accent 闭集八色除外，见 §3.3.2）
- 不把 Theme Builder 当长期色板源
- 不为了「和 MD 一样全」而一次发明 40+ 角色——**按真实组件需要增量添加，并回写 §3.3**
- **不做**主题商店 / Custom 取色 / 字号调节 / 背景前景自选；颜色模式仅 system/light/dark 三档；Accent 仅闭集八预设
- **不**让官网整站跟随系统深色或扩展 Accent（本批口径；营销深段仍用局部 `surface-ink`）

**产品壳明确不做（v1.29 · 全面 UI/UX 审计裁决）：**

| 不做项                                         | 理由                                                                                                        |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **全局 Cmd+K 命令面板**                        | 主路径是 Side Panel 线索找东西；全局命令板会把产品拖向「生产力壳 / 快捷启动器」，稀释 Capture→Recall 心智。 |
| **主题 / 皮肤市场与 Custom Accent 自定义取色** | 品牌核与 Accent 闭集已定；开放取色与皮肤市场必然漂移成第二套色板，破坏可维护对比度与识别。                  |
| **Vault 标签目录、双向链接图谱与块编辑器**     | Yiveno 不是笔记创作工具 / Notion；Vault 是资产浏览与关键字查找，不做知识图谱与块编辑主路径。                |
| **Side Panel 历史会话列表**                    | Recall 主壳关 Panel 即丢会话（P0）；持久多会话 / 历史列表属 Chat 产品化，本波明确不做。                     |
| **字号档位（用户可调 UI 字号）**               | 字阶由 `--text-*` 冻结；开放字号档位会击穿密集 UI 几何与对比验收，与 Appearance 禁字号一致。                |

---

## 4. 字体

### 4.1 品牌字体对

| 角色          | 字体          | 用途                                       |
| ------------- | ------------- | ------------------------------------------ |
| **Display**   | **Fraunces**  | 官网标题、品牌词标、编辑向强调、营销大标题 |
| **Body / UI** | **Work Sans** | 正文、导航、表单、按钮、说明               |

回退：`Georgia, Times New Roman, serif` / `system-ui, sans-serif`。

### 4.2 分面规则

| 面                     | 规则                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 官网 / 营销 / 幻灯封面 | Fraunces + Work Sans 完整使用                                                                                                                |
| 扩展密集 UI            | **默认 Work Sans**（`extension/public/fonts`）；系统栈仅作 fallback；CJK 无字形仍回退系统黑体/苹方；Fraunces 仅极少品牌点缀，勿进密集 chrome |
| Logo 字标              | 与品牌词标一致或经品牌确认的定制字形；不得随意换网红字体                                                                                     |

### 4.3 排版气质

- 标题：自信、字距略收（约 -0.03em 量级）、行高紧凑
- 正文：字重可偏 300–400，行高宽松（营销约 1.6–1.8）
- 斜体 Fraunces 用于从句/强调，勿整页斜体化

### 4.4 禁止

- 以 Inter / Roboto / Arial 作为**品牌声线**（系统回退除外）
- 时尚杂志式过度装饰衬线
- 在 11px 以下堆 ALL-CAPS 作为主要层级（徽章类 ≥12px）
- UI 字色 / 底色 / 描边使用 CSS 系统色关键字或裸色值（色值红线见 §3.2）

### 4.5 字号阶梯（扩展密集 UI）

扩展密集 UI 字号 / 字重 / 行高以本表语义档为准；token 见 §3.3 与 `brand.css`。  
**禁止**为消 lint 警告而从历史写死像素反推一串字号别名；type scale 须先在本节写明语义档再接线（本表即权威语义档）。

| 语义档  | 字号 | 字重 | 行高 | 角色与用例                                                                          |
| ------- | ---- | ---- | ---- | ----------------------------------------------------------------------------------- |
| display | 28px | 600  | 1.3  | 页级 h1（设置、Vault 等整页标题）                                                   |
| title   | 20px | 600  | 1.3  | 分区 h2（面板内一级标题）                                                           |
| heading | 14px | 600  | 1.4  | 卡片内容标题（toggle / 命令行标题 / banner 等）                                     |
| label   | 14px | 500  | 1.4  | 可交互/字段标签（Settings `settings-field-row__label`、按钮、折叠摘要、未选中 tab） |
| meta    | 13px | 400  | 1.5  | 分区说明、状态行、错误行、同步统计                                                  |
| caption | 12px | 400  | 1.4  | 提示、次级说明、统计行、状态条行                                                    |
| eyebrow | 12px | 600  | 1.4  | 仅非容器型小节眉题（无描边组框时）；**描边分组标题**走 body 同档（见下单调准则）    |

**层级单调（Normative）：** 容器标题字阶 ≥ 组内 label ≥ 正文/说明。**同档时**靠**字重 / 颜色 / 位置**区分，**不要求**大一档；**禁止**父级字号小于子级（反例：caption 分组标题包 body 字段名）。Settings 描边分组标题（`AppOutlinedGroupLabel`）= `--text-body` + semibold + muted + 微字距；组内行 label = `--text-body` + 字重/主色区分。

**阶梯关系：** 28 → 20 → 14 约 1.4x 一档；14 → 13 → 12 为正文/说明的细档；同一字号内用字重分角色（600 内容 / 500 交互 / 400 正文）。扩展 UI 最大字重 600（见 `DESIGN.md` 范围），700 不进 token。行高收敛为 1.3 / 1.4 / 1.5 三档（`--leading-tight` / `--leading-snug` / `--leading-relaxed`）。

**间距 / 圆角 / 字号 100% token 化（可判定 · v1.29）：**

| 面                           | 规则                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **间距**                     | `padding` / `margin` / `gap`（含多值简写与 `rem`/`em`）**100%** 取自 `--space-*` 或 `--page-shell-padding-*`。**例外：** `0`、以及 `1px` / `2px` 发丝光学微调。**相邻 `AppButton` / `AppIconButton`：** 只经 **`AppButtonGroup`** 排布，组内 `gap` = `--space-xs`（见 §6.5）；**禁止**业务手写 flex/gap 容器冒充按钮组。**原语禁借布局类：** `AppCheckbox` / `AppRadioGroup` / `AppInput` / `AppTextarea` / `AppSwitch` / `AppButton` **禁止**挂 `settings-field-row*` 等行布局类借 padding/排布；行内嵌套走行原语（`AppFieldRow`）插槽。 |
| **圆角**                     | `border-radius`（含多值简写与 `rem`/`em`）**100%** 取自 `--radius` / `--radius-*`（含 `--radius-full`）。**例外：** 同上 `0` / `1px` / `2px`。用途闭集见 §5.1。                                                                                                                                                                                                                                                                                                                                                                           |
| **UI 字号**                  | 扩展 / 官网控件层字号 **100%** 取自 `--text-caption` / `--text-meta` / `--text-body` / `--text-title` / `--text-display`。                                                                                                                                                                                                                                                                                                                                                                                                                |
| **长文阅读例外（闭集列名）** | **仅**下列区域可消费 `--text-reading-*`（token **批 3E 已落地**于 `brand.css`；未列名区域**不**享例外，不得继续裸写阅读字号）：① 扩展 Detail 摘录 Markdown / 纯文本阅读区（`excerpt-markdown` / `.ex-md*` / `.ex-plain-*` / `.detail-excerpt-original`）；② 官网法律/长文 prose（`.page__prose` 及同等 legal prose——**现状**仍用 UI `--text-body`/`--text-title`，升阅读档会改视觉，**不**在 3E 强迁）。例外区仍禁品牌 UI chrome 字号旁路。                                                                                               |

---

## 5. 形状、深度、运动

### 5.1 圆角

**裁决（v1.29 · 用户确认）：** 常规按钮、菜单触发钮、输入框圆角 **一律** `var(--radius)`（**10px**）。

| 用途                                    | Token                                      | 说明                                                                                                                                  |
| --------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 常规按钮 / 菜单触发 / 文本输入 / 文本域 | `--radius`（10px）                         | 含扩展 `AppButton` / `AppMenuButton` 触发器 / `AppInput` / `AppTextarea`；官网 `.ui-btn` **同口径**（批 **3E** 已改 `var(--radius)`） |
| 小元素（图标井内角、细标签等）          | `--radius-xs` / `--radius-sm`（4 / 8px）   | 非「常规按钮」                                                                                                                        |
| 大卡片 / 弹层面板                       | `--radius-lg` / `--radius-xl`（12 / 16px） | 如 `AppModal` 面板、`AppVaultItemCard`                                                                                                |
| **全胶囊（闭集）**                      | `--radius-full`                            | **仅**筛选/追问 Chip、划词悬浮工具条外壳、开关轨道（及拇指）、徽标圆点。**禁止**常规按钮 / 菜单触发 / 输入框再用 full                 |

避免「万物大胶囊」。旧文「官网 `.ui-btn` = 8px（`--radius-sm`）」作**过期描述**废止；**现状**统一 `var(--radius)` 10px（批 3E）。

### 5.2 深度

- 优先：纸面色阶差 + 1px `border`
- 阴影：轻、低、偏 Ink 色相；禁止多层霓虹 glow、厚重拟物
- 禁止玻璃拟态堆叠作为品牌语言

### 5.3 交互态（全产品硬约束）

`:hover` / `:focus` / `:active`：

- ✅ 背景、透明度、描边、outline、state layer
- ❌ `translate` / `scale` / `rotate`（浮层入场与产品文档允许的例外除外）

### 5.4 运动

- 目的：理解与氛围，不是表演
- 允许：scroll reveal、结果列表 stagger、光标闪烁、短淡入
- **Side Panel Recall 结果卡（已接线）：** 邻域列表 opacity stagger；集合 sibling 短淡入；仅 opacity（无位移/缩放）
- 禁止：全页视差、常驻漂浮物、循环渐变动画、夸张 AI 粒子
- 必须尊重 `prefers-reduced-motion`

### 5.5 布局稳定（硬原则）

**元素显隐不得引起相邻元素偏移、闪烁或跳动。**

| 优先 | 做法                                                          |
| ---- | ------------------------------------------------------------- |
| ✅   | **禁用态**（占位保留、视觉弱化、不可点）                      |
| ✅   | **占位保留**（opacity / `visibility` / 固定宽高槽；内容可变） |
| ✅   | **过渡动画**（在已占位容器内形变，如查找入口单容器加宽）      |
| ❌   | 靠 `v-if` / 条件卸载改变同行或邻行布局几何                    |

**适用范围：** 工具栏、底栏 chrome、列表行操作区、状态行计数等**会随数据/交互反复切换**的控件。**首帧起即须稳态**——静态 chrome / 文案直接渲染；异步位只填充、不因数据到达重排（详见 §5.6）。**禁止**以「尚未进入稳态」为由整页挂通用骨架再换真版式。

**Vault 工具栏（已接线 · 批 V4）：** ready 时页头「共 N 项」（含 0）恒占位；编辑态同槽切为已选纯数字（`aria-live` 保留）。导出归编辑态（所选 N；选中 0 时 **disabled**），显示态无导出入口。查找入口仍用单容器形变（§6.2.5），不另卸载邻钮。

### 5.6 加载与占位交互契约（硬原则）

**目标：** 异步数据到达只填充数值位，**零重排、零移位**；用户永远看到最终版式的壳，而不是「先骨架再整页换脸」。

| #   | 规则                                             | 可执行要求                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **静态内容首帧定版**                             | 标题、字段名、说明文、按钮等**已知、不依赖异步**的内容：首帧直接渲染终态文案与几何。**永不**骨架化、**永不**等数据再挂。                                                                                                                                                                                                                                                                                              |
| 2   | **仅异步数值位占位**                             | 只有尚不知值的异步位可占位。占位与最终内容**同几何**（行高、宽度槽、对齐一致）；数据到达只填充该槽，**禁止**整区卸载重挂、整页重排或邻区跳动。                                                                                                                                                                                                                                                                        |
| 3   | **本地/缓存优先 · 分区独立填充**                 | 本机或缓存已有数据 → **直接显示**，不等远端。各数据区**独立到达、独立填充**；一区慢**不得**拖住整页或其它区空白/骨架。                                                                                                                                                                                                                                                                                                |
| 4   | **禁用通用骨架**                                 | 与最终版式无关的列表/卡片/整页通用骨架**禁止使用**。若用骨架，必须**镜像最终版式**（行高、间距、栏位位置一致）。做不到镜像 → **不用骨架**，只做数值位占位（规则 2）。                                                                                                                                                                                                                                                 |
| 5   | **失败诚实 · 无可见「加载中」· pending 收口**    | 失败归因到**具体字段/区块**并给**重试入口**；**禁止**整页骨架顶住、**禁止**把失败装成空数据。**禁止**可见「加载中」类文案；`role="status"` 等读屏状态可保留但**视觉隐藏**。每个异步交互须有 **pending 防重复**，并以真实成功或真实失败结束（不得挂死在 pending）。**错误/失败提示不预留恒高槽**：无错误时槽高度为零；出现时按内容占位顶开邻区（与规则 2 异步数值位恒占几何区分；读屏 `aria-live` 可保留在零高宿主）。 |
| 6   | **零「仅 loading 挂载」的可见文字节点**（v1.29） | 模板**禁止**出现：仅在 loading 分支挂载、就绪后卸载的**可见**文字节点（不论 i18n key 名是否含 loading / 加载）。读屏专用文案须**视觉隐藏**且不得占布局。                                                                                                                                                                                                                                                              |
| 7   | **标题栏图标钮首帧锁高**（v1.29）                | 标题栏就绪态含图标按钮时：loading 首帧须**预留同高**或渲染**禁用态**同尺寸按钮；首帧与到达帧**高度差 = 0**（禁止 loading 矮一截、ready 再长高）。                                                                                                                                                                                                                                                                     |
| 8   | **先占位、禁猜测值**（v1.48）                    | 任何异步数据展示：值未知时用**同几何加载占位**（规则 2），**禁止**用默认档位 / 默认数字 / 默认开关态 / 默认人名冒充真实状态。解析 `unknown` **不得**映射为 Trial / Free / Pro 或其它产品档位文案。失败走规则 5（诚实归因 + 重试），不得把失败装成某一档。                                                                                                                                                             |
| 9   | **同排进出 · 条件节点须占位**（v1.54）           | 异步元素在**同一排行**内出现/消失，或条件增删可见节点时：须**同几何占位**（规则 2）或**定高容器**承接，**禁止**靠增删节点改变邻区位置。与 §5.5 显隐不抖一并成立；验收指标见 §5.7。                                                                                                                                                                                                                                    |

**正例：** Settings「使用情况」栏——分区标题 / 字段名 / 说明 / 按钮首帧定版；配额数字等异步位用与终值同宽高的槽位（或 tabular 空槽）占位；本机已知用量立刻显示；远端配额后到只填数字位，邻区不动。页头身份胶囊未 settle 时同宽档位槽（无 Trial 字），settle 后只填真实档位。

**反例：** 鉴权未回或 `unknown` 时把身份胶囊写成 Trial；Settings 套餐行未登录默认试用文案。**= 违规，须改。**

#### 5.6.1 异步数据展示面枚举（v1.48）

凡用户可见、值来自异步的字段/签/计数，须对照规则 2 / 5 / 8。本表 = 盘点；**已处置**可机械回归，**backlog** 不阻塞本批身份胶囊。

| 面                                  | 异步位             | 处置                                                                                                                                                                                                                             |
| ----------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 页头身份胶囊档位字                  | 鉴权 / 订阅        | **已合规（DEF-01）**：pending 同几何 `__slot`；`unknown` 空槽无档位文案；禁止 unknown→trial；tabular + en/zh_CN sizer；**图标槽 14px 恒在** + `min-width: 4.25rem` 锁三态同宽（禁 ready 突插 icon 横跳）                         |
| Settings 账户栏登录区 / 称呼 / 套餐 | 鉴权 / 称呼 / 订阅 | **已合规（DEF-03/04）**：本机快照首帧定拓扑（signed_out 挂登录行 / signed_in 不挂）；登录行 min-height 对齐 caption×relaxed；称呼/名/邮箱首帧定版；骨架线 rem 定宽；ready 无值显缺省符 `—`（禁永驻骨架）；套餐 chip `pending` 槽 |
| Settings 账户栏节头标题 + 退出      | 鉴权（退出钮）     | **已合规**：节头 `min-height` + `__action-slot` 恒在；按钮到达只填充；`scrollbar-gutter: stable` 防滚动条横移                                                                                                                    |
| Settings 套餐行档位名 / CTA         | 同上               | **已合规**：档位 pending 槽；hint 区两行定高；CTA 右侧 `min-height: 40px` 槽恒在（pending 空槽不猜档）                                                                                                                           |
| Settings 用量限额 / 金库计数        | hosted 配额、库存  | **已合规（DEF-06）**：配额 pending 进 `.settings-quota-meter` 同结构（条+主文案同行+副文案槽）；空重置行整行不挂载；金库计数 `value-slot`；失败字段级重试                                                                        |
| Settings 账户设备 / 注销卡          | 鉴权拓扑           | **已合规（DEF-05）**：本机快照定 signed_in 拓扑；`.settings-devices-body` 各态同最低几何；骨架线 `--short` 已定义                                                                                                                |
| Settings 同步卡                     | 订阅 / sync 状态   | **已合规（DEF-07/11）**：Pro 提示走开关外包 `title`（disabled 按钮自身常不触发悬停）；无卡内第二行状态条；**无**卸载前提示卡；清库空提示门控 `syncStatusKnown`（禁初值 0 猜空库）                                                |
| Settings 快捷键列表                 | commands           | **已合规（DEF-08）**：静态 7 行首帧渲染；异步只填键位；未绑定走缺省占位同几何                                                                                                                                                    |
| Settings Capture / 外观开关         | 偏好               | **已合规（DEF-02/10）**：分区顶错误槽无错误零高、有错误按内容顶开（`aria-live` 保留；无 `v-if=true`）；布尔开关本机快照首帧定拓扑（禁硬编码默认导致提示段/折叠块跳动）；loading 禁用开关，静态标签首帧定版                       |
| Settings 偏好 canonical / 了解卡    | 文本 / 笔记数      | **已合规（DEF-09）**：节头单列（副标题不进动作列）；textarea 固定 120px + `resize:vertical`（禁异步撑高）；了解卡定高 + 笔记数 null 骨架槽；状态行流内定高底栏                                                                   |
| Vault 列表行                        | 资产列表           | **已合规（DEF-19/20）**：骨架 `margin: 0` 与就绪滚动区顶距一致；树骨架 stride=`行高+间距`；导入横幅槽定高（禁异步插入下推）；加载更多骨架间距与真实列表一致（无额外 margin-top）；平铺仍 71+gap；静默刷新不闪骨架                |
| Vault 工具栏计数                    | N                  | **已合规**：§5.5 ready 恒占位；loading/error 同高 `--slot`；面板 `scrollbar-gutter: stable`                                                                                                                                      |
| Detail 字段                         | 条目               | **已合规（DEF-21/22/23）**：URL `type` 分流骨架；附注头 40px；**pageTitle 独立单行 ellipsis** + 类型/来源/域名/时间/提炼第二行；loading 同 `detail-meta-stack` 结构                                                              |
| Side Panel 横幅栈 / 离线提示        | 条件横幅           | **已合规（空槽清理 / DEF-16/17/18）**：0 横幅不挂载；review 入口 `div` 定高 32px；悬停预览有图才挂（无空截图槽）；冷启动门禁进度条下固定两行状态区；问候单行；vault `unknown` 同几何占位                                         |
| Review 节内容                       | 每日回顾           | **已合规（DEF-27）**：loading 镜像今日/分组/精选多节；同高槽 + 读屏 `review_loading` 视觉隐藏；框选空文本行定高（`visibility` 隐藏，禁 display:none 塌缩）                                                                       |
| Getting Started 摘录 / 书签 / 试听  | 库存与 CTA         | **已合规（DEF-24/25）**：书签本机快照定授权拓扑（禁 loading 猜未授权大卡）；CTA 槽与 actions 同 `margin-top`；摘录 loading 镜像 Passage 字号/导语/选文卡/按钮；样句槽补齐 oral-row 框体；失败诚实区；无 sync 建议卡（ADR-031）   |
| 划词 saved-echo / region thumb      | 回响 / 预览图      | **已合规（DEF-26）**：`.saved-echo` 状态专属——无回响 `is-slot-empty`→`display:none` 零占高（禁恒在 min-height / visibility 空行盒）；有回响按内容高。region thumb 仍固定 16:9 aspect 盒                                          |
| 结果卡悬停预览媒体                  | 图                 | **已合规（DEF-17）**：仅本机截图就绪才挂 aside（加载中 / missing / 失败零容器）；有图时固定 `aspect-ratio: 16/9` 截图槽 + meta；Vault 悬浮卡区域截图槽同口径（仅图就绪挂槽）；overlay 不防布局偏移，禁空框占位                   |
| 官网顶栏 AuthNav                    | 头像 + 名          | **已合规**：定宽 skel，避免 Sign in ↔ 头像跳变                                                                                                                                                                                   |
| 页头头像图形                        | 登录头像           | **backlog**：未就绪仍 `account_circle`（22px 同槽，不猜档位字）；可选同槽占位条                                                                                                                                                  |
| 页头鉴权失败                        | 胶囊               | **backlog**：失败停猜（空档位），无字段级重试（随 storage 再刷）；不本批加 header 错误条                                                                                                                                         |
| 官网 Account 套餐面板               | 计划 / 设备        | **backlog**：核 `account__plan-panel--loading` 是否仍有档位猜测                                                                                                                                                                  |
| Side Panel 邻域卡                   | Recall 结果        | **不本批**：会话路径；已有内容刷新走 §6.2.11                                                                                                                                                                                     |

**反例（骨架）：** Settings「使用情况」栏整页套与最终版式不镜像的通用列表/卡片骨架；把静态标题与说明也骨架化；数据到达后整页换成真版式导致重排移位。**= 违规，须改。**

**与其它条文关系：**

- §5.5（布局稳定）管显隐不抖；本条管**加载路径**不换脸。二者同时成立。
- §5.7（页面体验验收）是**指标门槛**；本条是**实现规则**。过本条仍须用 §5.7 测量证明（尤其 CLS）。
- §6.2.8（`AppSkeleton`）是**原语**；能否使用、用在哪，以本条规则 1–4 为门禁。
- §6.2.11（内容刷新等待）管**已有内容**的静默重刷；首屏/空区异步位优先走本条规则 2，不默认整区骨架。
- 诚实归因军规（ADR-026 / 产品文档）在加载失败场景下：落到字段 + 重试，不得用骨架或空态掩盖。

### 5.7 页面体验验收指标（Core Web Vitals · Normative · v1.54）

**定位：** Google [Core Web Vitals](https://web.dev/articles/vitals) 是**指标标准**（LCP 加载 / INP 交互 / CLS 视觉稳定）。[Lighthouse](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring) 是其**实验室测量实现**；[CrUX](https://developer.chrome.com/docs/crux) 是真实用户字段数据。本节 = **验收门槛**；§5.5 / §5.6 = **实现规则**——规则过了仍须用本节指标证明。

| 概念                   | 角色                                  | Yiveno 用法                                                     |
| ---------------------- | ------------------------------------- | --------------------------------------------------------------- |
| Core Web Vitals        | 指标定义（LCP / INP / CLS）           | 全产品共用口径                                                  |
| Lighthouse             | 实验室测量                            | **仅官网**上线前基线 + 大改版复跑；**不**进 CI 每批门禁         |
| CrUX                   | 字段真实用户                          | 官网有流量后可对照；非本机开发硬门槛                            |
| Layout Instability API | CLS 同源事件流（含 `hadRecentInput`） | **扩展表面**实测 CLS（`chrome-extension://` 跑不了 Lighthouse） |

#### 5.7.1 指标与阈值

对齐 Google **「良好」**线（[web.dev CWV thresholds](https://web.dev/articles/vitals)）：LCP ≤ 2.5s · INP ≤ 200ms · CLS ≤ 0.1。扩展**不**照搬 LCP/INP 硬套，理由见下表。

| 表面                                                       | LCP        | INP         | CLS            | 说明                                                |
| ---------------------------------------------------------- | ---------- | ----------- | -------------- | --------------------------------------------------- |
| **官网**（`yiveno.com` / 营销落地）                        | **≤ 2.5s** | **≤ 200ms** | **≤ 0.1**      | Google 良好线；Lighthouse（实验室）验收             |
| **扩展**（Side Panel / Settings / Vault / Detail / GS 等） | **不硬套** | **不硬套**  | **目标接近 0** | 见下「扩展不硬套 LCP/INP」；CLS **不**吃 0.1 容忍度 |

**扩展不硬套 LCP / INP 的理由（可判定）：**

1. **测量面缺失：** Lighthouse **无法**对 `chrome-extension://` 页跑通标准 Performance 审计；无实验室 LCP/INP 报告可对照官网同口径。
2. **LCP 产品语义不同：** 扩展主壳多为本机 IndexedDB / SW 填充；「最大内容绘制等待远端文档」不是主路径——硬套 ≤2.5s 无法区分「实现烂」与「本机瞬开」。加载体验以 §5.6「只填充不重排」约束，不以网络 LCP 当门槛。
3. **INP 仍须可感流畅，但不设 CWV 数字门：** 扩展交互受用户手势门（`permissions.request` / `sidePanel.open` 等）与 SW 消息往返约束；以无卡死、pending 收口（§5.6 规则 5）+ 人工抽检为准，**不**伪造 Lighthouse INP 数字。

**扩展 CLS 目标接近 0：** 本地/缓存数据到达只填充数值位（§5.6），**禁止**把官网的 0.1「良好线」当扩展容忍度。可接受的非零残差仅限：用户主动操作触发且 Layout Instability 记 `hadRecentInput === true` 的偏移（计入排除，见 §5.7.2）。

#### 5.7.2 测量方法

| 表面     | 工具                                                             | 何时跑                                                          | 标准动作 / 配置                                          | 不计分                                                      |
| -------- | ---------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------- |
| **官网** | Lighthouse Performance（桌面 + 移动各一）                        | **上线前基线**；**大改版**（首页 IA / 首屏 / 全局壳）复跑       | 生产或接近生产 URL；报告保留 LCP / INP / CLS 三项        | **不**进 CI 每批门禁；日常小改不强制                        |
| **扩展** | Layout Instability API（`PerformanceObserver` · `layout-shift`） | **新表面**合入前；**大改版**（页壳 / 工具栏 / 列表 chrome）复跑 | 固定序列见下；汇总 `hadRecentInput === false` 的 `value` | 用户主动操作触发且 `hadRecentInput === true` 的偏移**不计** |

**扩展标准动作序列（须按序测一遍，可脚本/DevTools 控制台）：**

1. 打开目标扩展页 → **刷新**
2. **切 tab** / 分区（若有，如 Vault 全部/摘录/书签、Settings 左栏）
3. **搜索 / 查找**（若有：Vault 查找入口；Side Panel 提交 clue 后邻域刷新）
4. **滚动**列表或长文（若有）
5. **开设置栏 / 侧栏**或等价 chrome 展开（若有）

每步后读取累计 CLS（仅 `hadRecentInput === false`）。目标：**接近 0**；若显著 > 0 → 对照 §5.5 / §5.6 修实现后再测。

**DEV 常驻探针（批 2 · 非生产）：** 扩展页（Vault / Settings / Side Panel / Detail / Review / GS）经 `bootstrap-extension-ui` 在 `import.meta.env.DEV` 下挂 `PerformanceObserver({ type: 'layout-shift' })`；条目写入 `chrome.storage.session`（`yiveno.dev.clsProbe.v1`），Probe Console 可查看累计分与清零。单条 `value > 0.01` 或计分累计 `> 0.05` → 页控制台 `warn`。生产 mode DCE 剔除（源码契约 `cls-probe-prod-strip`）；**不得**进 CWS 包。

#### 5.7.3 与 §5.6 的关系

| 层           | 条文                    | 管什么                                                      |
| ------------ | ----------------------- | ----------------------------------------------------------- |
| **实现规则** | §5.5 · §5.6（含规则 9） | 怎么写 UI：占位、定高、禁猜值、同排进出                     |
| **验收指标** | **本节 §5.7**           | 改完后用 Lighthouse / Layout Instability **证明**未抖、未拖 |

过 §5.6 自检仍须附 §5.7 测量结果（§9.6）。异步同排进出 / 条件增删节点 → §5.6 规则 9。

---

## 6. 分面应用指南

### 6.1 官网 / 营销（Persuade）

- 完整 Brand Core + Fraunces/Work Sans
- **首页信息架构（定稿 · 7 屏 · 2026-10-28 双店安装）：**
  1. **Hero** — 纯文案居中：epithet + H1（单行）+ 支持句（Chromium 扩展 · Edge / Chrome）；**无**产品 mock、**无** waitlist / 预约表单
  2. **Boundary** — GEO is / isn't（各 **≤2** 条；品类 + 反神谕，尽早；禁止再扩成双长清单）
  3. **Mechanism** — **Save → Forget → Recall 流程动画**（入视口循环；可点步进；`prefers-reduced-motion` 停循环）；**禁止** Before 七步清单散文
  4. **Capture** — 划存 mock + 附注（加重视觉）
  5. **Recall proof** — **Side Panel 静帧 mock**（clue composer + 非空邻域卡 ≥2）；外层旁白短；**禁止**四条例 + types 条当主证明
  6. **Install** — 按主机主推 Edge（`.cn`）或 Chrome（`.com`）；未上架诚实 Coming soon（ADR-020）；**禁止**侧载 ZIP 当主 CTA
  7. **Trust** — Privacy 要点（无预约收尾）
- **首页证明原则：** 重复说服段用产品 UI 静帧/流程动画替换；禁止空结果区、仪表盘拼贴、神谕百分比
- **Hero 文案层级（已采纳 · ADR-012）：**
  - **Epithet（小字，非 H1）：** _The one that finds things_ — 心智标签
  - **H1（最大字）：** _Find what you saved._ — 可验证履约
  - **禁止**把裸 _Find things._ 单独占最大标题（易读成通用搜）
  - **首页标题排版：** 禁止用 `<br>` 做装饰性断行；桌面尽量一行读完，**窄屏/平板按词自然折行**（`text-wrap: balance`），禁止 `nowrap` 撑出横向滚动
- 预发阶段：Nav 诚实（勿假装已上线完整账号体系）；营销 / 账号域顶栏均挂 **AuthNav**——未登录 **Sign in**（`/login`），已登录头像+展示名进 `/pricing`；Pricing 入口可仍隐藏；首页**不**挂邮箱预约 / Notify me；双店未上架时 Install 屏写 Coming soon（见 `EDGEADDONS.md` / `CHROMEWEBSTORE.md`）
- **语言切换（页脚）：** 触发器 = 地球标 + **当前语言本语种名**（`English` / `中文`）+ chevron → 浮层**向上**展开；标题 **LANGUAGE / 语言** + 选项列表。仅 en / zh_CN。首访默认 `system`；点选后持久化为 `en` / `zh_CN`，刷新后壳 + 首页 + FAQ 可见文案跟 locale（字典 `website/src/i18n`）。**不**再挂营销顶栏
- 产品证明放在屏 3–5（Mechanism 流程动画 + Capture / Recall mock）；若展示 Closest/邻域 mock，**禁止空结果区**
- 文案禁用用户可见的「搜索 / Search」产品名词（见产品文档）
- **禁止**把 Demo / Problem / Compounds / 三卡 Proof / Types 马赛克再拆成独立长段重复同一说服点

#### 6.1.1 官网响应式（Normative · 底座契约）

官网可在任意浏览器设备打开；布局范式 = **Responsive Design + 少量关键断点 + 内容驱动**。

| 原则          | 要求                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| CSS 优先      | Grid / Flex / `minmax()` / `clamp()` / 媒体查询完成布局；**禁止**为换版式用 JS 量宽切 DOM            |
| 移动优先      | **默认写窄屏合理布局**，再用 `min-width` **逐步增强**到平板/桌面；禁止「桌面定稿再往下砍」当默认路径 |
| 内容最大宽    | 主内容 `--max: 1120px`（与实现一致）；超宽屏不铺满全视口                                             |
| 流式字号/间距 | `clamp()` 设上下限；少写死每设备字号                                                                 |
| 同一组件      | **禁止**为手机维护第二套页面/组件，除非交互或内容确有实质差异                                        |
| 无横向滚动    | 表单、长 URL、卡片、首页 mock **必须**在窄屏抽测无横向溢出                                           |

**官网唯一断点闭集（禁止页面再发明魔法像素）：**

| Token 名（文档） | 字面量   | 用途                                               |
| ---------------- | -------- | -------------------------------------------------- |
| **md**           | `640px`  | 导航稍松；可开始考虑舒适双列密度                   |
| **lg**           | `960px`  | 营销多栏（Capture / Organize / Examples / GEO 等） |
| **xl**           | `1280px` | 可选；仅大气留白或极宽编排，**默认少用**           |

实现约定（`website/src/styles/site-critical.css` 注释同步）：

- `@media` **须写字面量**（`640px` / `960px` / `1280px`）；CSS 变量不能可靠用于 media query。
- 增强查询优先：`@media (min-width: 960px)`；避免新增 `max-width: 899px` 类桌面优先查询（存量迁移中）。
- 能内容驱动则先内容驱动：如 Pricing `auto-fit` + `minmax(min(100%, 260px), 1fr)`，少为「变两列」单独开断点。
- **验收（可执行，非像素级精修）：** 在 ~390 / ~768 / ~1280 视口：无横向滚动、主文可读、主路径可点、导航不挤爆。

### 6.2 Chrome 扩展（Operate）

- 色相跟 Brand Core；业务样式写 Roles；自研控件（`AppButton` / `AppButtonGroup` / `AppSwitch` / `AppModal` / `AppConfirmModal` / `AppInput` / `AppTextarea` / `AppCheckbox` / `AppRadioGroup` / `AppFieldRow` / `AppSectionTabs` / `AppSkeleton` / `AppAnimatedNumber` / `AppEmptyState` / `AppAccountIdentityChip` 等；`AppSelect` **暂缓**）
- 密度高于官网；图标优先（Lucide 内联）+ `title`/`aria-label`
- 术语：Filter / Recall，禁止 Search
- Closest / 邻域列表的视觉层级必须可读
- 不把营销大留白硬搬进 Side Panel；**不在扩展侧另开一套实验色**

#### 6.2.1 Modal Dialog（`AppModal`）

**何时用：** 需打断主流程的确认、表单、不可逆操作（删除记忆/账号、退出登录选项等）。

**何时不用：** 能用 inline 编辑、toast、侧栏说明解决的，不弹 Modal。

**结构（固定）：** 遮罩（`var(--overlay-scrim)`）→ 卡片（`--surface-card` + `--shadow-ink-md`）→ 标题行（标题 + **可选**右上角关闭 X）→ 可选说明 → 内容 slot → 错误 → actions（`AppButton`）。

**尺寸：** `sm` = 420px（默认）；`md` = 520px（多选项，如 Sign out）。

**交互（必须 · v1.29 裁决；关闭 X · 2026-12-11）：**

| 行为             | 默认                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Esc 关闭         | ✅（`loading` 时禁用）                                                                                                                     |
| Tab 焦点陷阱     | ✅                                                                                                                                         |
| 关闭后焦点还原   | ✅                                                                                                                                         |
| **点遮罩关闭**   | **默认 ❌**（须显式 Cancel / 操作按钮 / Esc / 可选 X）。**仅**纯只读浏览弹窗可**显式放行**（opt-in prop）；确认 / 表单 / 不可逆 **一律禁** |
| **右上角关闭 X** | **默认 ❌**（`showCloseButton` opt-in）；无页脚取消又需鼠标可见关闭时开启；`loading` 时禁用；`common_close` aria                           |
| 页脚按钮序       | **右对齐**：左 = 取消（`outlined` / `text`）；右 = 主操作（`filled`）。不可逆主操作 **必** `tone="danger"`                                 |
| 危险确认初焦     | 初始焦点落**取消**（防误触）                                                                                                               |

**禁止：**

- `window.confirm` / `window.alert` 作用户面向确认
- 业务层**手写** `role="dialog"`（一律走 `AppModal` / `AppConfirmModal`）
- 遮罩用 `--on-surface` / `--ink` 混透明或非 `--overlay-scrim` 色
- hover/focus 几何变换

**实现：** `extension/src/ui/AppModal.vue`；**Teleport → `body`**（避开滚动祖先 / transform 包含块）；遮罩 `position:fixed` 相对**视口**；面板竖向 **`align-items:start` + 固定顶偏移**（`max(--space-xl, 12vh)`），**禁止**按整页高度 `place-items:center` 垂直居中。业务页只填 slot，不复制 overlay CSS。

**确认类（`AppConfirmModal`）：** Cancel + Confirm 双按钮薄封装；确认默认 `filled`（含非 danger；可被 `confirmVariant` 覆盖）；`confirmTone="danger"` → `filled` + `tone=danger`，初焦落取消；取消默认 `outlined`。正文用 `body` prop 或 default slot；多按钮/表单仍直接用 `AppModal`。

**带输入草稿的弹窗（Normative · 设置页视觉批 S1）：** 一律走 `AppModal` 且**不得** `closeOnBackdrop=true`（默认已禁）；仅纯只读浏览可显式放行并写明理由。契约测试：`extension/src/ui/app-modal-draft-backdrop.contract.test.ts`。

#### 6.2.1a 用量剩余量指示器（Settings「使用情况」· Normative · S1）

**语义：** 电池式**剩余量**——条长 = `remaining / limit`；百分比文案 = 剩余占比（例：已用 8/60、剩余 52 → **87%**）。**禁止**再用「已用占比」驱动条长或主百分比。

**视觉：**

| 项   | 改前                                         | 改后                                                                                                      |
| ---- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 条高 | `AppLinearProgress` 默认 **4px**             | Settings 额度条 **8px**                                                                                   |
| 条长 | 卡内 **100%** 宽                             | 固定 **5.5rem**，与文案同行                                                                               |
| 布局 | 条在上、已用/剩余文案在下                    | **同行**：短粗条 + 已用/剩余/百分比                                                                       |
| 颜色 | 离散 accent / warning / danger（按已用阈值） | `spectrum=battery`：满额 accent 绿 → 随剩余减少 `color-mix` 向 `--danger`；近空 warning 阈值、耗尽 danger |

**四态（单测口径）：** 满额（剩余 100%）· 近满 · 近空（剩余 ≤20%）· 耗尽（剩余 0）。实现：`quota-meter-state.ts` + Settings `settings-quota-meter*`。

#### 6.2.2 页内分区 Tab（`AppSectionTabs`）

**何时用：** 同一整页内切换右侧面板（Settings 分区、Vault 类型 Tab 等）。

**何时不用：** 跨页跳转（`AppPageHeader` nav）；Modal 内分段；纯装饰分组标题。

**语义：** WAI-ARIA Tabs（`tablist` / `tab` / `tabpanel`）；**不叫 Nav**——Nav 保留给应用级跨页导航。

**布局：** `layout="responsive"`（默认）= 宽屏侧栏竖排、≤640px 顶栏横排 chips；`side` / `top` 固定方向。竖排轨道 `align-content: start`（项高随文案 + `--space-xs`/`--space-sm` padding）；父列 stretch 时**禁止**把 auto 行均分拉高。Settings 侧栏另 `align-self: start`，轨道盒子随内容收缩。

**选中态：** 轨道 `--surface-raised`；当前项字色 `--on-surface` + 字重 semibold。选中**底与左缘竖条**由独立指示层承担（`--surface-accent-soft` + accent 竖条宽 `--space-2xs`）；指示层 `transform` 在 tab 间平移（竖排上下 / 横排左右），**零布局跳位**；`prefers-reduced-motion` 取消过渡、直落新位。禁止纯 `#fff` 块（与纸色底反差过强）；右侧面板仍用 `--surface-white`。键盘方向键仍同步选中与焦点（既有 WAI-ARIA Tabs）。

**实现：** `extension/src/ui/AppSectionTabs.vue`；`items[].label` 由页面经 `t()` 解析；`panelId` + `idPrefix`（`useId()`）关联右侧 `role="tabpanel"`。

#### 6.2.3 轻提示 Toast（`AppToast` / `AppToastHost`）

**何时用：** 非阻断操作反馈（复制/下载完成、同步成功、可自动消失的失败提示等）。

**何时不用：** 需用户确认 → `AppModal`；持久错误区块 → 页内 `role="alert"`；Recall 结果 → 邻域卡面。

**结构：** 页面根挂载 `<AppToastHost />`（`Teleport` 到 `body`）→ 顶部居中浮层 → `AppToast`（语义图标 + 文案 + **手动关闭钮**）。

**语气：** `info` / `success` / `warning` / `error`；各态左侧 Lucide 图标（语义色）；文案经 `t()`；默认停留 success/info/warning **3200ms**、error **6000ms**（可覆盖）。

**尺寸：** 宽度随文案收缩（`fit-content`），`max-width` ≈ `min(420px, 100vw - 2×space-lg)`；长文案换行。关闭钮命中区 **40×40**。

**交互（v1.29）：**

| 项   | 要求                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------ |
| 入场 | 仅 opacity；**禁止** hover/focus/active 几何变换                                                 |
| 关闭 | **必须**有手动关闭钮；亦支持自动消失                                                             |
| 停表 | `pointerenter` 与 `focusin` **暂停**倒计时；离开 / `focusout` 按剩余毫秒续计（批 **2C** 已落地） |
| 指针 | Host 层可 `pointer-events: none`；**单条 Toast** 须 `pointer-events: auto` 以便关闭与停表        |
| 读屏 | **外层 Host 不重复** `aria-live`；由单条 Toast 承担 `status` / `alert`（error）                  |

**API：** `useAppToast().success(message)` / `.warning()` / `.error()` / `.info()`；同一扩展页单例队列（最多 3 条）。

**实现：** `AppToast.vue` · `AppToastHost.vue` · `use-app-toast.ts`。

**已接入（P0）：** Vault Detail export（copy & download）；Settings 导出/导入/同步/清库等操作完成反馈。**Side Panel 不接**结果导出 toast 路径。

#### 6.2.4 Detail export / Vault 批量选中（条目即选择器）

**共用交互（Vault）：** 进入编辑/多选后点**条目主体**切换选中；**禁止**左侧插入勾选列导致布局横跳。选中态 = 描边/浅底 + **圆形底对号**（Telegram 式；overlay，不占流式宽度；**Vault 卡锚定页脚来源 favicon 位（左下 · 14px 同位）**，不遮标题；页脚 favicon 操作模式仅视觉隐藏保槽；未选保留空圆占位 → 模式切换零跳位；选中圆底吃 accent、对号 on-accent）。主激活在编辑模式带 `role="checkbox"` + `aria-checked`；空格切换。退出编辑模式恢复「点即打开」。

**Vault（Normative · 批 V4）：**

- **显示状态**默认干净：卡片**无**悬浮操作项（附注/删除）；悬浮预览（600ms）只承载内容。
- 顶栏操作**纯 icon**（`AppIconButton` / `AppMenuButton` `iconOnly`；Lucide；`title` + `aria-label` 中英齐全；**无**可见文案），按 tab 分组：
  - **全部** tab：搜索 + 编辑（仅摘录可选；书签卡不可选）
  - **摘录** tab：搜索 + 新增 + 编辑
  - **书签** tab：搜索 + 展开/收起单 icon（紧挨搜索右侧）；**无**编辑入口
- **编辑状态整组替换：** 点编辑进入 → 隐藏搜索与显示组 icon，工具栏切换为退出（X）→ 删除 → 导出 → 复制 → 全选/取消全选；Esc / 点 X 恢复显示组。导出归编辑态（显示态无导出入口；范围为所选 N）；复制为单独 icon（所选 → 剪贴板，成功 toast）。全选/取消全选**同钮**切换 icon：未全选 `list_checks`、已全选 `list_x`；`title` / `aria-label` 同步切换。删除/导出/复制选中 ≥1 可用、0 禁用；tooltip/aria 语义统一为「导出」（不用「下载」）。页头「共 N 项」在编辑态同槽切为已选**纯数字**（`aria-live` 完整播报保留）；模式切换布局零跳位。选中范围 / 删除构成口径不变；导出范围 = 所选。
- Esc 退出编辑；切 tab / 改生效搜索词清空选中并轻提示；切到书签 tab 必退出编辑。
- 书签树：只读索引，不进编辑选中；文件夹亦不可选；与一键展开收起、树文本禁选协调。
- 删除确认写清数量与类型构成（摘录 X、书签 Y）；确认钮 danger、左取消右确认。

**Side Panel（定版 · 只找不导出）：** **无**顶栏导出图标、**无**结果多选、**无**底栏导出条；结果区高度不预留导出 chrome。卡片级打开 / 开源站保留。批量导出归 Vault；单条复制归详情。

**Side Panel 底栏 chrome（Normative）：** 底部 chrome 栈 = 可选离线 hint → composer（**不含**导出条）。须**预留完整高度**（`flex-shrink: 0`），禁止被父 flex 压矮裁切；与 composer 纵向间距 ≥ `--space-sm`。

**Side Panel 壳高 / composer 长高（Normative · Chromium 双店）：** `html`/`body`/`#app`/`.recall-shell` 锁在视口内（`height/max-height: 100%` + `overflow: hidden`），禁止文档被 focus 滚出。clue 输入为 **contenteditable**（非 textarea）；**不用** `field-sizing: content`（空态按长 placeholder 撑高 → 首字回落会在 Edge 窄栏触发整页下移）；空态固定单行 + `data-placeholder`，有字仅 JS `scrollHeight` 长高；`focus({ preventScroll: true })`。URL 原子芯片（favicon + 缩短 host/path，可异步换成库内/tab 标题）可内联于编辑器与用户气泡，**禁止**用几何 `transform` 做 hover；标题切换允许文案替换、不做位移动画。

**Side Panel composer 壳布局（Normative · 2026-11-02 · ChatGPT 式）：** 壳内**上下分行**——上行 = 线索编辑（或听写波形）；下行工具条 = 左 Recall settings（听写中为取消）· 右语音 + 发送。composer **浮在**会话滚动区底（四周留白；内容可滚到半透明壳下隐约透出）；壳底约 **62%** `surface-white` + `backdrop-filter: blur`；圆角 `--radius-xl`；**扁平**——无抬升投影，靠边框分区，焦点用 border / outline（非 soft glow 阴影环）。会话区底垫由浮底实测高度写入 `--recall-dock-clearance`。**禁止**在浮底外再铺实色/高不透明渐变遮罩（易在输入框上方留下白带）。会话区滚动条：细轨（约 5px）、低对比、贴面板右缘；track 透明。hover/focus 交互仍禁几何变换。

**全站 Icon 强调色（Normative · 批 V6）：** 产品面线性 `AppIcon` / 纯 icon 控件（`AppIconButton`、`AppMenuButton` `iconOnly`、页头导航、空状态井、工具栏、树展开 chevron、注入面关闭钮等）**常态 idle·enabled** 吃 accent 系 token（`color: var(--accent)`；hover/active `var(--accent-hover)` 或 filled 底 `var(--accent)` + `var(--on-accent)`），随 Appearance Accent 预设与深浅模式切换；**禁止**用 `--on-surface` / `--on-surface-muted` 冒充默认 icon 色。深浅两态：accent 对 `surface` / `surface-card` ≥3:1（图标门，与 §3.3.1 / §3.3.2 同尺）。**disabled** = 保留原色相 + `filter: var(--disabled-filter)`（批 **V5.1**）。

**豁免（须登记；豁免之外不许留中性色 icon）：**

| 豁免面                                                                             | 理由                                           |
| ---------------------------------------------------------------------------------- | ---------------------------------------------- |
| 语义色 icon（`tone=danger` 删除、Toast info/success/warning/error、划词 error 态） | 语义优先于强调色                               |
| 头像 / IdP 图 / 无头像品牌标回退                                                   | 身份识别，非工具 icon                          |
| favicon / Chrome 源站标                                                            | 来源识别                                       |
| 品牌 Logo（页头 / OG / 商店图）                                                    | 品牌资产                                       |
| 多选圆形底对号 / Accent 菜单选中对勾                                               | 选中态几何，对号吃 `on-accent` 或已登记 accent |
| 身份签（`AppAccountIdentityChip`）                                                 | 订阅身份文案/色，非工具 icon                   |
| 听写中取消钮（`.recall-voice-cancel`）                                             | 非强调 CTA；既有 V5 条文：idle 中性字色        |

**Side Panel composer 工具条 icon（Normative · 批 V5 / V5.1 / V6）：** 设置 / 麦克风 / 发送三枚遵守上表全站口径（设置与麦克风 `color: var(--accent)`，hover `var(--accent-hover)`；发送 filled `background: var(--accent)` + `color: var(--on-accent)`）；圆角 `--radius`；常态**无**可见描边。听写中取消钮见豁免表。发送 on-accent 对 accent ≥4.5:1（与 §3.3.2 同门）。

**Icon 按钮常态无边框（Normative · 批 V5 / V5.1 · 全站统一）：** `AppIconButton` / `AppMenuButton` `iconOnly` / 各面手写纯 icon 钮——常态**无**边框、**无**圆形/方形描边、**无**圆形底，**只显示 icon**；圆角 `--radius`（对齐常规按钮；**禁止** `--radius-full` 作按钮壳）。hover / focus-visible / active 保留可感知浅底或色变；热区尺寸不缩小；布局零跳位（可用透明边占位，但**禁止**常态可见描边）。**豁免（非按钮描边）：** 头像圆形裁切、多选**圆形底对号**、Chip / 划词工具条外壳 / Switch 轨道拇指 / 徽标圆点（仍走 §5.1 `--radius-full` 闭集）。

**Side Panel 会话滚动跳转（Normative · 2026-11-02 · 批 V5 去圈）：** composer 属底栏 chrome，**不**随会话内容滚走。可滚时在会话滚动区下缘中央浮出**同一枚**去圈图标钮（常态只显 icon；仅 icon + 随朝向切换的 `title`/`aria-label`）。箭头基态 ↓＝到底；贴底后 `rotate(180deg)` → ↑＝置顶（方向态过渡；**不是** hover 反馈）。hover/focus/active 只用背景 / opacity / outline（**禁止**在这些态上再加 translate/scale/rotate）。`prefers-reduced-motion`：取消旋转过渡（可瞬间切朝向）；滚动是否平滑由 UA/`scroll-behavior` 处理。

#### 6.2.5 Vault 列表 rhythm（摘录 + 书签）

**条目壳：** `AppVaultItemCard` 只承担**识别**（统一行高）；详情归悬浮卡。

1. **标题 + 标记 + 操作**（`space-between`；`#title` + `#actions`；可选 `#leading` **仅**书签树 favicon 等来源位）——主标识；已提炼 / 未同步徽标；**备注不以标题行 icon 表示**
2. **来源行**（`#footer`，可选）——左：有 `sourceUrl` → 源站 favicon（14px；失败回退 `globe`）+ 域名/来源说明；摘录无 URL/域名/说明 → `keyboard` icon（同 14px · muted）+「手动录入」占位；书签树浏览行域名在左、favicon 仍可在 `#leading`；右：创建/收藏时刻（`formatVaultSavedAt` · caption muted；摘录 = `createdAt`；书签 = Memory `savedAt` / `chromeCreatedAt` 优先，否则 Chrome `dateAdded`）。**禁止**平铺列表与书签树页脚再挂「备注」短标签。摘录恒显来源行（手动占位保等高）；平铺书签与**书签树叶子**有来源或时刻即显。

**下沉悬浮卡（Normative）：** 附注全文、摘录页面标题（`sourceTitle`）、「更新于」等不在列表卡上展开；**创建/收藏短标签已在平铺卡与书签树叶子页脚右侧**，悬浮卡仍可重复展示完整时刻组。时间经 `formatVaultSavedAt()`。悬浮卡描边 `--border-strong`、投影 `--shadow-ink-md`（比列表卡高一档）。

**注意力聚焦（Normative · 悬浮详情可见期间）：** 锚定卡边框 `--border-strong` + 底色 `--surface-chrome`；其余行 opacity ≈ 0.82（`--motion-duration-short` 过渡；`prefers-reduced-motion` 无过渡）。换卡时列表降对比态连续保持（不经熄灭）。**禁止**全屏蒙版。

**类型 vs 来源（Normative · 类型编码）：** favicon 回答「来自哪」→ 放在页脚来源行（书签树浏览行仍可把 favicon 放在 `#leading`）。类型回答「这是什么」→ **只用 paint**（颜色 / 底色 / ≤1px 左轨等；摘录 = accent 左轨 inset；书签 = 无轨同底）——经 `AppVaultItemCard` `itemKind`；**禁止**标题前 / 左栏类型 icon（`bookmark` / `highlighter`）。**全部 / 摘录 / 书签三 tab 卡片几何排版完全一致**（无混排专属 leading 列）。混排可访问名仍可前置类型标签（`type_label_*`）。标题行**禁止**挂类型 icon / 备注 Notebook icon。Recall 结果卡仍保持摘录角标 `format_quote`、书签角标 favicon（类型分工不变；与 Vault paint 口径分计）。

**插槽排版：** `vault-item-card-content.css` 内 `.lib-item-*`；页面禁止再写第二套 row 样式。

**主标识：** 书签标题与摘录正文均为**单行**（`nowrap` + ellipsis）；标题 `flex: 1 1 auto` + `min-width: 0`，其后已提炼等标记与操作项 `flex-shrink: 0`，与标题留 gap，标题不压标记。平铺列表与书签树叶子页脚右侧均为创建/收藏时刻；书签树有附注时仍在标题行尾、操作区之前挂「备注」短标签（不改树行高度；附注全文归悬浮卡）。

**行高 / 行间距：** 书签与摘录资产行统一 `BOOKMARK_VAULT_ROW_HEIGHT`（71；算式：26 + 14×1.4 + 8 + 16.8）；`--vault-list-row-gap` = `--space-xs`；虚拟列表 stride = 内容高 + gap。文件夹行仍 32。Vault 壳宽与设置页对齐（`max-width: 960px`；左栏 **176px**——批 **3E** 与 Settings 对齐；≤640px 单列）。

**书签树展开/收起（Normative · 批 V3）：** 面板头搜索右侧**单枚** `AppIconButton`（仅书签 tab 树浏览显示；摘录 tab 不显示）；按状态切换 icon——全开显示 `fold_vertical`（收起）、全收或**混合态**显示 `unfold_vertical`（展开；混合优先补全展开）。**移除**树上方单独一行双 icon。一键只改展开集并写 session，**不**改 detail export 选中、**不**主动挪树焦点；仍走既有虚拟列表投影。树节点文本 `user-select: none`；页头查找等树外可编辑区不受影响。

**卡片内边距：** 四向 `--space-sm`；操作钮在行内流式布局，**禁止**再预留 84px 右 padding。标题行右侧按**该行实际操作项**占位（钮 20px + gap；有几项占几项宽），标题/标记 `min-width: 0` 在操作区外省略；**禁止**绝对定位盖住标题。操作钮高度贴齐首行（20px），**禁止**溢出卡片。

**操作钮显隐：** 指针设备（`hover: hover`）`#actions` 占位仍在、内容默认隐；悬停条目或 `focus-within` 时从右向左滑入 + 淡入（约 160ms）；离场反向；`prefers-reduced-motion` 直接切换（无位移动画）。触屏无 hover 时保持常显。detail export 多选模式仍不渲染操作钮。标记与操作区不重叠。

**圆角/描边：** `--radius-lg` + `--border`；背景 `--surface`。文件夹行非 `AppVaultItemCard`。

**平铺无缝加载（Normative · 2026-12-03 · 对齐 §5.6；2026-12-11 切 tab 零遮罩）：** 摘录/全部平铺列表底部用 `IntersectionObserver` 哨兵预取（`root` = 列表滚动容器，`rootMargin` ≈ 600px），触发既有 `loadMore`；**禁止**「加载更多」按钮。底部异步态：`vault_loading` 等文案**视觉隐藏**（读屏 `role="status"` 可保留）；加载更多失败须**行内重试**（不自动重试、不用 indeterminate 进度条冒充）。已全部加载显示到底文案（`vault_list_end`）。工具栏 / 分区标题 / 导出钮等静态 chrome **首帧定版、不骨架化**（导出钮可 `disabled`，禁止整钮卸载）。**首屏真加载**用镜像终态行的 `AppSkeleton`：平铺/混排同 `BOOKMARK_VAULT_ROW_HEIGHT`（71）与 `--space-xs` 间距；骨架列表 `margin: 0`（与就绪滚动区顶距一致 · DEF-19）；**书签树浏览**骨架 stride=`行高+间距`（文件夹 40 / 隔行书签卡 79；`listShape: tree`）——**仅**异步列表区，非整页。**已 ready 切 tab / 换筛：** 保持当前列表可见，同步派生或静默原子替换；**禁止**进 `loadState=loading` 骨架，**禁止**置 `excerptListLoading` 叠模糊遮罩（零跳位）。`listRefreshing` 模糊遮罩（§6.2.11）仅留给调用方在 ready 下**显式**置位的长任务；现行切 tab / 查询重拉 / `refreshFlatListSilent` **不**置位。**禁止**用 `AppLinearProgress` 冒充刷新等待。`AppSkeleton` 生产引用白名单仅 Vault 平铺/树镜像 + 原语自身（防复发门禁 G-1）。

**资产面板查找入口（Normative · 2026-12-03 · 批 V5.1 无边框）：** 工具栏右侧、导出左侧；**单容器形变**——收起=纯 icon（无可见描边；透明边可占位防跳位；accent 图标；圆角 `--radius`）；展开=同容器向左加宽并显示**外框一层**描边（`border-strong`），查找图标留左，输入与清除钮淡入；**禁止**内层 `AppInput` 再画描边 / 焦点环（焦点态只走外框 `focus-within`）。宽/淡入约 **220ms** `--motion-easing-standard`；`prefers-reduced-motion` 直接切换。行为：空失焦收回、有字保持、Esc 清空收回、清除保焦；`aria-expanded` 反映状态。

**工具栏编辑入口（Normative）：** 浏览态进入编辑/操作模式用 `square_pen`（编辑语义）；**禁止**用 `list_checks` 冒充进入编辑（`list_checks` / `list_x` 仅编辑态内「全选 / 取消全选」）。`title` / `aria-label` 须表达切换操作状态。

**关键字检索气质（Normative · 2026-12-03）：** Vault 工具栏查找与 Omnibox 同属「知道明确关键字」路线——**键入什么、全字符命中什么**，结果应确定可复现；交互上表现为即时过滤/建议，**不是** Side Panel 自然语言 Recall 的听懂等待态。排序差异（Vault 不用行为信号；Omnibox 可叠打开/沉淀/近因）不改变「命中集合一致」的预期。产品契约见产品文档 §0.4 / §1。

**搜索结果高亮（Normative · 2026-12-03 · 仅全字符匹配线路）：** Vault 查找命中后，列表卡标题/域名与悬浮卡正文、备注、页面标题、链接文本对**入选同一词项集**（`tokenizeKeywordQuery`）做子串高亮。`mark`：accent 系低透明底纹、文字色/字重/行高不变、无额外 padding/margin；重叠词项合并区间；无查询或词项为空不高亮。**禁止**改变 `aria-label` 等可访问名内容；**禁止** `v-html`。Omnibox 建议由 Chrome 渲染，本口径不适用。实现：`splitTextByHighlightTerms` · `VaultHighlightText.vue`。

**工具栏布局稳定（Normative · 2026-12-03 · §5.5）：** ready 时总数行（含「共 0 项」）与导出钮恒占位；搜索无结果不卸载导出（改 disabled）。查找入口单容器形变不得连坐卸载邻钮。

**实现：** `AppVaultItemCard.vue` · `vault-item-card-content.css` · `bookmark-vault-index.ts` · `VaultItemHoverDetailCard.vue` · `VaultHighlightText.vue` · `AppSkeleton.vue` · `ExcerptVaultList.vue` · `VaultResultContent.vue`（刷新遮罩）· `Vault.vue`（工具栏查找 / 导出 / 总数）。

#### 6.2.6 Recall 邻域结果卡壳（类型区分）

**目标：** 列表先可扫可读可点；类型可辨，但不抢主阅读。

| 层          | Normative                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 卡壳        | 书签 / 摘录 **同** `--surface-white` 底、同 `--border`、**同 hover**（`--surface-chrome`）                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 类型        | 角标（quote / favicon）+ 内容形（引文正文 vs 页标题）；摘录可 **≤1px** 左侧 accent（`inset` 阴影，非整卡铺色）                                                                                                                                                                                                                                                                                                                                                                                                                |
| Top Pick    | 细 accent 描边 + 浅底 wash + 轻阴影；**禁止**左侧加粗轨；弱于键盘选中；无卡面判决文案                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 选中 / 键盘 | 共用 accent 描边 + `--surface-accent-soft`；不跟类型底色纠缠                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 悬停预览    | fixed 浮层；**仅本机截图就绪才挂**（无图 / 加载中 / 失败零容器，不回落卡摘要）；**与锚定列表项等宽**；高度至少**完全盖住上方或下方相邻子项**（首项偏下、末项偏上；两侧都紧时取较大侧并夹紧）；有图时锚定卡聚焦描边/底色；`position:fixed` **不**引发布局移位；指针悬停 **600ms** 后开始查图（`RECALL_CARD_PREVIEW_HOVER_DELAY_MS`）；移出取消计时；滚动即收起并重置计时，停稳且指针仍在卡上则再延迟出层；**仅指针路径**（键盘选中不高亮出预览）；Esc 单独关浮层（AUD-14）；**禁止**为预览锁会话滚动（详见产品文档 §7 形态表） |

**禁止：** 用整卡分色区分书签/摘录（易成斑马纹 + 双套 hover）。

**实现：** `RecallResultCard.vue` / `RecallCardHoverPreview.vue`。

#### 6.2.7 Recall 快速反馈条（追问芯片 × None of these）

**目标：** 结果短名单下方，把「还能怎么收窄」与「这批都不对」收成一条可扫的快速反馈，但不混成同一种控件。

| 项         | Normative                                                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同区       | 白名单追问芯片与可点 **None of these** 共处同一 `flex-wrap` 反馈条（结果卡 / Show more 之下、composer 之上的会话气泡内）                                                   |
| 顺序       | 芯片在前；**None of these** 在末                                                                                                                                           |
| 异形       | 芯片 = bordered pill；否定 = **无边框幽灵文字钮**（`AppButton` `text`；`--on-surface-muted`；**禁止** outlined / 同款 pill；视觉权重**低于**结果卡「打开原文」有边框热区） |
| 仅否定     | 无芯片时，否定控件仍可单独出现在该条（含邻域 N≤1 已门禁掉芯片时）                                                                                                          |
| 何时有芯片 | 产品 §7.0 交互 1a：互异组 ≥2 且芯片有切割力；设计层不另造触发                                                                                                              |

**实现：** `RecallConversation.vue`（`.assistant-turn-quick-feedback`）。

#### 6.2.8 骨架占位（`AppSkeleton`）

> **门禁以 §5.6 为准。** 本条只定义原语与合法组合；不得用本条绕过「静态不骨架 / 须镜像终态 / 否则只用数值位占位」。

**何时用：** 异步**内容区**尚无终态行、且能拼出与最终版式**镜像**的轮廓时（如 Vault 平铺列表内容区首屏行骨架，§6.2.5）。

**何时不用：**

- 静态标题 / 字段名 / 说明 / 按钮（§5.6 规则 1）
- 与最终版式无关的通用列表/卡片/整页骨架（§5.6 规则 4；Settings 使用情况栏整页通用骨架 = 反例）
- 单个异步数字/短文本位 → **数值位同几何占位**，不必上骨架组合（§5.6 规则 2）
- 静默刷新 / 列表内容刷新等待（§6.2.11）；按钮 busy（`AppButton` busy）；**有确定百分比的长任务**进度条（`AppLinearProgress`，如书签同步首次全量）

**原语：** 单块占位——`width` / `height` / `radius` 可配（默认宽 `100%`、高 `1rem`、圆角 `--radius-sm`）。微光扫过；`prefers-reduced-motion: reduce` 时取消动画，保留静态底。`aria-hidden`（可访问名由外层视觉隐藏的 `role="status"` 文案承担；**禁止**可见「加载中」）。

**组合：** 仅在异步内容区用多块拼**镜像终态**轮廓；Vault 骨架卡 = 图标方块 + 标题条 + 域名条，行高对齐 `BOOKMARK_VAULT_ROW_HEIGHT`。**禁止**把页面 chrome 与静态文案包进骨架列。

**实现：** `extension/src/ui/AppSkeleton.vue`。

#### 6.2.9 滚动数字（`AppAnimatedNumber`）

**何时用：** 页头/状态行等**整数计数**变化时需要轻反馈（如 Vault「共 N 项」），又不值得上图表。

**行为：** `value`（整数）变化 → `requestAnimationFrame` 约 **300ms** ease-out 从**当前显示值**滚到终值；滚动中途新值到达则从当前显示续滚。**首次挂载**直接终值、不滚动。`prefers-reduced-motion: reduce` → 直切终值。卸载取消未完成 rAF。

**排版：** `font-variant-numeric: tabular-nums`，减轻位数变化时的宽度抖动。

**无障碍：** 组件 `aria-hidden`；调用方用终值拼完整 `aria-label` / `role="status"` 文案，**禁止**让读屏播报中间帧。

**实现：** `extension/src/ui/AppAnimatedNumber.vue` · `app-animated-number.ts`。

#### 6.2.10 空状态（`AppEmptyState`）

**何时用：** 列表/面板**无内容**或**关键字检索无命中**等终态说明（空库、查找无结果等）。

**硬规则：** 空状态**一律**走 `AppEmptyState`；**禁止**页面自拼标题+描述空态布局（导入等待/失败等带进度或主按钮的专用面除外，可继续自有结构）。

**结构：** 居中纵向——柔和圆形底（accent 低透明合成底 + `--border`）内 **48px** 线性 `AppIcon`（默认 `inbox`；查找无结果用 `search_x`；**icon 色 = `--accent`**，批 **V6**）→ **semibold** 标题 → 可选 muted 描述（`max-width` ≈ 320px / `20rem`）→ 可选 `#action` 插槽。上下留白充足，**禁止**把空态 flex 撑满整块面板。

**开关未启 / 未登录类空态（v1.29）：** 必须在 `#action`（actions 区）给出**直达设置或登录**的按钮（`AppButton`）；禁止只写说明、无下一步。

**无障碍：** 默认 `role="status"`；调用方可覆盖。图标井 `aria-hidden`；标题/描述为可读文本。

**已接线：** Vault 空库（`importSurface empty` / 平铺 rows=0）· 查找无结果 · Detail 异常/空终态 · Review 关/零命题/加载失败 · Getting Started 书签空库与试找无命中。

**实现：** `extension/src/ui/AppEmptyState.vue`。

#### 6.2.11 内容刷新等待（模糊遮罩 + loading 图标）

**何时用：** 列表/面板**已有内容**、且调用方在 ready 下**显式**置 `listRefreshing`（长任务需挡住交互又不拆布局）。**不是**切 tab / 换筛的默认态。

**何时不用 / 分工：**

| 场景                                  | 控件                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| 有确定进度的长任务（导入百分比等）    | `AppLinearProgress`                                                          |
| 异步内容区尚无终态行且能镜像版式      | `AppSkeleton`（须过 §5.6 门禁；非整页、不骨架化静态文案）                    |
| 单个异步数值 / 短文本位               | **同几何数值位占位**（§5.6 规则 2；优先于骨架）                              |
| **已 ready 切 tab / 换筛 / 查询重拉** | **保持列表可见**；同步派生或静默原子替换；**禁止**本条遮罩 / 首屏骨架        |
| 内容已在、确需挡住的显式长任务        | **本条**：半透明 surface + `backdrop-filter` 模糊遮罩 + 居中 `loader_circle` |

**Vault 同类等待面枚举（2026-12-11）：**

| 入口                                                                | 处置                                                                                                                        |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `VaultResultContent` 模糊遮罩 + `loader_circle`（`listRefreshing`） | **保留组件能力**；切 tab / 查询 / `refreshFlatListSilent` **不**置 `excerptListLoading`；仅未来 ready 下显式长任务可 opt-in |
| 首屏 `loadState=loading` 列表骨架                                   | **保留**：镜像终态平铺卡 / 树行                                                                                             |
| 平铺底部 `loadingMoreExcerpts`                                      | **保留**：行内读屏 status，非遮罩                                                                                           |
| 书签同步首次全量 `AppLinearProgress`                                | **保留**：确定进度长任务（Settings / GS；ADR-031）                                                                          |
| 批量删除 `AppConfirmModal` `:loading`                               | **保留**：确认框 busy，非列表遮罩                                                                                           |
| 手动摘录弹窗 `saving`                                               | **保留**：表单提交 busy                                                                                                     |

**硬规则：** **禁止**用不确定进度条冒充内容刷新等待；遮罩**恒占位**（`position: absolute; inset: 0`），显隐只走 **opacity ≈ 120ms**，零布局位移；刷新持续不足 **150ms** 不显现（延迟防闪）；遮罩可见时 `pointer-events` 拦截点击；`role="status"` 文案视觉隐藏保留（**禁止**可见「加载中」）。图标 CSS 旋转；`prefers-reduced-motion: reduce` 时取消旋转与 opacity 过渡（直接显隐）。

**已接线：** Vault `VaultResultContent` 刷新遮罩组件（现行切 tab 路径不触发）。

**实现：** `extension/src/pages/vault/VaultResultContent.vue` · 图标 `loader_circle`（Lucide LoaderCircle）；门禁 `shouldSetExcerptListLoadingOnFlatReload` / `resolveReadyTabSwitchLoadingFlags`。

#### 6.2.12 账号身份签 / 身份胶囊（`AppAccountIdentityChip` · `AppPageHeader`）

**用途：** 中性展示账号档位（Trial / Free / Pro）；**不是** CTA、**不是** Pro 营销角标。行为契约见产品文档 §2.5.1。

**驻留面（v1.29 → 全页顶栏统一批）：** 档位文案驻留 **有导航的扩展页顶栏最右侧**（`AppPageHeader` `showIdentityChip` 默认开）：**Side Panel / Vault / Settings / Detail / Review** 同口径。**废止**「Settings 账号区四处 pill」——Settings **不再**挂区内独立身份签 pill。关 `showIdentityChip` 时回退独立账号头像入口（无档位字）。

| 变体 / 形态             | 外观                                                                                     | 用在哪                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **身份胶囊（现行）**    | 头像 + 档位字合并为**单个**全圆角胶囊（高 40px）；弹性宽，**禁止**定宽 + `overflow` 裁字 | 全页 `AppPageHeader` 工具行最右侧；可点进账号；读屏名挂胶囊按钮 |
| **`pill` + `embedded`** | 嵌进胶囊：透明底、只留档位字；档位 icon 省略（头像已在胶囊内）                           | 胶囊内 `AppAccountIdentityChip`                                 |
| **`pill`**              | 全圆角；高 22px；`min-width: 3.5rem`                                                     | 组件仍保留；**产品面默认不新挂独立签**                          |
| **`tab`**               | 左圆右方贴边页签（遗留）                                                                 | **不再**作 Side Panel 生产默认；组件保留以免误删                |

**页头（身份胶囊）硬规则：**

- 与导航捆在同一行；有会话标题时**禁止**胶囊跟标题换到上一行。
- 顶栏左右 gutter **对称**（壳 `--space-md`）；**禁止** `--app-header-edge-bleed` 贴边出血（易裁切档位字）。
- 图标按组：操作（新找 / 导出）与导航（金库 / 设置 / DEV）分组；身份胶囊独立于导航组。
- 鉴权 / 订阅未 settle → **同几何加载占位**（无档位文案、`aria-busy`）；settle 后的 `unknown`（未登录或不足判定）**不得**用 Trial / Free / Pro 冒充，只保留档位槽几何。就绪且判定为 trial / free / pro 后只换该三档文字。
- **状态信息中性同权重不变**（试用 / Free / Pro 签文案、配额、同步事实）；Free / 试用不降格、不做负面对比。

**Pro 身份装饰（克制 · 2026-12-09）：** 仅 `resolveAccountIdentityState` === `pro` 时启用；`unknown` / trial / Free **无**环无渐变签（不猜）。

| 装饰       | 口径                                                                                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **头像环** | `AppPageHeader` 头像外包一层约 2px **静态**渐变环（`var(--pro-gradient)`）；伪元素外扩 + mask，**不改盒模型** → Pro / 非 Pro 切换零布局偏移；有图 / 品牌标 fallback 均成立             |
| **胶囊底** | 身份胶囊在 confirmed Pro 时浅渐变底（`var(--pro-gradient-soft)`）+ 深色字（`var(--pro-on-soft)` / Ink）；文案 / 位置不变；对比度 ≥4.5:1（Ink `#192420` 对 soft 两端实测约 **11.0:1**） |
| **禁**     | 动画流光；组件层硬编码渐变 hex；trial / Free / unknown 外观相对改前偏移；贴边半圆签裁字                                                                                                |

#### 6.2.13 外跳示意（Normative · 2026-12-15）

**何时须示意：** 可见控件会离开当前扩展面，打开浏览器原生页（`chrome://` / `edge://`）、Yiveno 官网信息/计费浏览面，或第三方 portal（如 Dodo）时，须有外跳示意，避免用户以为仍在扩展内。

| 控件形态                              | 图标                                 | 位置                                         |
| ------------------------------------- | ------------------------------------ | -------------------------------------------- |
| 按钮 / 短链（文案 CTA）               | `open_in_new`（Lucide ExternalLink） | **文字后**，小尺寸（约 14px）；`aria-hidden` |
| 整行导航链（Help / Legal 等左文右箭） | `arrow_up_right`                     | 行尾 trailing（约 18px）                     |

**须加：** Settings「打开浏览器快捷键设置」、查看套餐（官网 Pricing）、管理套餐（Dodo portal）、隐私横幅「了解更多」、Help/Legal 整行外链等。

**豁免（须能说清理由）：**

| 豁免                                                          | 理由                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------- |
| 打开用户已存 MemoryItem 原文 / 书签 URL                       | 内容主操作（「打开这条」），非离开产品去外站设置                    |
| Detail / Recall「打开原文」已挂 `open_in_new` 的入口          | 已满足；主点卡打开条目本身仍按上条豁免                              |
| 扩展页互跳（Vault / Settings / Side Panel / Detail / Review） | 仍在扩展内                                                          |
| 句中内联链（如同步同意勾选文案内的隐私政策）                  | 中文句内插 icon 破坏阅读；依赖下划线/accent                         |
| 摘录 Markdown / 远程图上的正文链                              | 内容体链接，非 chrome 控件                                          |
| 官网同源内导（footer、登录→定价）                             | 不离站                                                              |
| 登录 / Connect 主 CTA                                         | 产品鉴权流程入口；打开官网登录壳属步骤，与「去外站浏览/管套餐」分计 |
| 无独立控件的隐式打开（如麦授权失败兜底开站点详情）            | 无可见外跳钮可挂示意                                                |
| 错误区「重试」                                                | 文案是恢复动作；外跳示意落在主 CTA（如「管理套餐」）                |

**禁止：** 用内容别名/特例表冒充「哪些外跳要 icon」；新增外跳控件时先对照本表，缺示意或缺豁免理由不得合入。

### 6.3 页面壳模板（Normative · v1.46）

数值凡标明「**现状**」者取自现行代码实测；标明「**目标**」者为本标准裁决、对齐归后续批。副标题字号：双栏壳 `--text-meta`；单栏阅读壳 `--text-body`。

#### 6.3.0 跨页页头两行与左栏对齐轴（Normative · 批骨架）

| 项                 | 口径                                                                                                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **页头两行**       | 整页壳（Vault / Settings / Detail / Review）页名区 = **主标题 `h1` + 副标题**上下折行；**禁止**主副同行用圆点 `·`（或其它分隔符）拼成一行。                                                                                                                                                                          |
| **对齐轴（双栏）** | 左导航**胶囊（tab 按钮）左缘**与**页标题左缘**同竖线；**左栏**分组标题文字左缘与菜单**图标左缘**同竖线（`AppSectionTabs` 轨道水平 padding `0`；tab 水平内边距 `--space-sm`）。**内容区**描边分区嵌边框 label（`AppOutlinedGroupLabel`）左缘近组框外缘（呼吸 `--space-2xs`；**禁止**再缩进到卡内字段 `--space-md`）。 |
| **可机械判定**     | 契约测试锁：Vault 无 `vault-title-sep` / 同行圆点；`AppSectionTabs` plain/card 水平 padding `0`；Settings 左栏 `position: sticky`；描边组间距 / overhang / 右栏同源 label 见 `settings-outlined-group.contract.test.ts`。                                                                                            |

#### 6.3.1 整页双栏壳（Vault / Settings）

| 项                          | 口径                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 内容最大宽                  | **现状** `max-width: 960px`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 顶栏                        | **目标**零跳动（§5.5 / §5.6）；静态 chrome 首帧定版                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 水平/顶内边距               | **现状** Settings / Vault 均用 `--page-shell-padding-top` + `--page-shell-padding-x` + `--page-shell-padding-bottom-compact`（批 **3E**）。token（`extension-ui.css`）：`top = calc(space-lg + space-2xs)`（28px）、`x = space-lg`（24px）、`bottom-compact = space-lg`（24px）                                                                                                                                                                                              |
| 左栏宽                      | **现状** Settings / Vault 统一 **176px**（批 **3E**）                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 副标题字号                  | **现状** `--text-meta`（批 **3E** Vault 已对齐 Settings）                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Settings 描边分组**       | **现状** 左栏 plain 三组 + 右栏有标题分区共用 Material outlined：组框 `1px solid var(--border)` + `--radius-lg`；label 嵌上边框（`AppOutlinedGroupLabel`），遮断底严格 `--surface`、左右最小呼吸 `2px`，字阶 `--text-body` / semibold / muted / 微字距（§4.5 同档可区分）；组间距 `--app-outlined-group-gap`（=`--space-lg`，左右同吃）；overhang 防裁切；**右栏抬升底挂组框**（卡透明），禁卡直角 opaque 裁组框圆角；卡去外框、行分隔保留。实现：`app-outlined-group.css`。 |
| **Settings 左栏一屏**       | **现状** 13 项分区 + 3 组标题须在常见桌面视口一屏完整呈现：项 `min-height: 36px`（触达）、组距 `--app-outlined-group-gap`、组内项间 `--space-2xs`；左栏 `position: sticky; top: 0` + `max-height: min(100%, calc(100dvh − page-shell padding))` + 独立 `overflow-y` 滚动（矮屏兜底）。                                                                                                                                                                                       |
| **Settings / Vault 导航态** | hover = `--surface-chrome`；选中底 + 左缘 accent 竖条（宽 `--space-2xs`）由 `AppSectionTabs` **指示层**承担，`transform` 在 tab 间平移（减动效直落）；**禁止** `border-left` / `inset` 阴影做选中条（圆角弯钩裁切）；**禁止**在 tab 自身用 scale/translate 区分选中。                                                                                                                                                                                                        |
| 窄窗                        | **现状** ≤640px 切 `AppSectionTabs` `layout="responsive"` 横向条；禁止第二套页面                                                                                                                                                                                                                                                                                                                                                                                             |

#### 6.3.2 整页单栏阅读壳（Detail / Review / Getting Started）

| 项              | 口径                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 外层壳宽        | **现状** Detail 外层与双栏壳对齐 `max-width: 960px`（顶栏 Logo / 右上图标切页零横跳）；Review 仍 `720px` 单栏                                                             |
| 阅读栏宽        | **现状** Detail `.detail-reading` `max-width: 720px` + `margin: 0 auto`（返回链 / 标题 / 阅读卡居中；禁内容栏贴左）                                                       |
| 内边距          | **现状** Detail / Review 用 `--page-shell-padding-top`/`x`/`bottom`（批 **3E** Review 已收口）。Getting Started 仍有 `space-lg` 直写路径——**归属**薄维护 / 非 3E 四页范围 |
| 副标题字号      | **现状** Detail / Review `--text-body`（单栏阅读壳模板）                                                                                                                  |
| **Detail 返回** | **现状** 阅读栏主标题上方轻量 `text` 钮 + 左箭头图标（`arrow_left`）「返回金库 / Back to vault」（`detail_back_to_vault`）；异常空态仍保留「打开金库」CTA。               |
| 附注标题栏      | **已合规（DEF-21）**：`.detail-note-head` `min-height: 40px`；loading 同步渲染禁用编辑钮；异步图标钮不得改变行高                                                          |
| 底栏删除        | **目标**删除钮右缘锚定（与内容栏右缘对齐）；不可逆走 `AppConfirmModal` + `tone="danger"`                                                                                  |

#### 6.3.3 Side Panel 窄宽壳

| 项       | 口径                                                                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 宽度心智 | **基准 360px**（Chromium Side Panel 默认窄宽量级）。**现状：** 壳 `width/max-width: 100%`，**禁止**再锁死 360px 魔法数（旧 Action Popup 约束已废） |
| 结构     | **三段式**：顶栏 chrome → 可滚会话 → 底栏 composer / 导出栈（见 §6.2.4）                                                                           |
| 滚动     | **零横向滚动**；`html`/`body`/`#app`/`.recall-shell` 锁视口高度 + `overflow: hidden`（文档层）                                                     |

#### 6.3.4 浮层与注入壳

| 面                                       | 口径                                                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 网页注入（划词工具条 / 语音横幅 / 框选） | **一律** Shadow DOM；`:host { all: initial; }`；token 注入**单点**（与扩展 `data-color-scheme` / `data-accent` 同源覆盖层）；框选操作提示 `aria-live` 播报开始/取消/完成 |
| 扩展页浮层（Toast / 悬停详情 / 菜单）    | `Teleport` + `position: fixed` + **视口钳制**（不得溢出视口外不可达）；悬停详情卡支持 Esc 单独关闭（§6.4）                                                               |

### 6.4 无障碍 DOM 红线（可判定 · v1.29）

| #   | 红线                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------ |
| 1   | 交互元素 **100%** 原生 `button` / `a`（含 `AppButton` 渲染结果）；**禁止** `div` / `span` 挂点击当按钮 |
| 2   | 按钮 / 卡片内 **禁止**再嵌套子 `button` / `a` / `input`（一层交互一控件）                              |
| 3   | `p` 内 **禁止**嵌套块级或菜单组件；`p` 上 **禁止**挂 `aria-label`                                      |
| 4   | 带可见文字的控件：`aria-label` **必须完整包含**可见文字；卡片 `aria-label` **≤ 120** 字符              |
| 5   | 文本输入 Enter 提交：**必须**判定 `isComposing === false`（中文输入法确认不误提交）                    |
| 6   | 自动消失浮层：悬停 / 聚焦须**停表**（与 §6.2.3 一致）                                                  |
| 7   | 悬停详情卡支持 **Esc 单独关闭**（不连带关整页）                                                        |

### 6.5 组件 × 状态标准矩阵（Normative · v1.29）

**铁律：** 业务页面**禁止**裸 `button` / `input` / `textarea` / `select`，以及手写 `role="dialog"` / `menu` / `switch` / `radio`；一律走下表 App 原语（**纯文本内联链接**除外）。数值以**代码实测**为准；与裁决冲突者标「目标」，对齐归后续批。

| 组件                                       | 默认                                                                                                                                                                                                                 | 空                            | 加载                                                              | 错误                                                   | 禁用                                                                     | 悬停                                | 聚焦                      | 选中                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------- | ------------------------- | ----------------------------- |
| **AppButton**                              | `min-height 40px`；字 `--text-body` / weight 500；圆角 `--radius` 10px（批 **2C**）；`outlined` 字色 `--on-surface`                                                                                                  | —                             | `busy`：禁用 + `aria-busy`；可选 `busyLabel` 替换文案（几何不变） | `tone=danger` 着色                                     | disabled/busy → `--disabled-filter`（保留变体色相；**取代**中性 chrome） | 仅背景/字色；禁几何变换             | `outline: 2px focus-ring` | —                             |
| **AppIconButton**                          | **40×40**；圆角 `--radius`（批 **V5.1**；常态无边框/无圆底）；默认 `color: var(--accent)`（批 **V6**）；无可见字时必 `title`+`aria-label`                                                                            | —                             | 由父用 disabled 占位（§5.6 规则 7）                               | `tone=danger`                                          | `--disabled-filter`（**取代**裸 opacity）                                | accent-hover + state layer          | focus-ring                | —                             |
| **AppButtonGroup**（本批间距标准）         | 相邻按钮**唯一**容器；`display:flex`；`gap: var(--space-xs)`；默认 `wrap`；`align`/`justify` 最小集（start/center/end）；`role=group`；`AppModal` 页脚内嵌本原语                                                     | 无子不挂                      | —                                                                 | —                                                      | —                                                                        | —                                   | —                         | —                             |
| **AppInput**（批 **2A** 已落地）           | 高 **36px**（批 2A 提示词口径；矩阵原「对齐 40」为按钮触达高）；圆角 `--radius`；空闲边 `--border-control`                                                                                                           | placeholder = muted           | —                                                                 | 错误描边 `--danger` + 字段级说明（`aria-describedby`） | disabled → `--disabled-filter`（**取代** chrome / muted）                | border-strong                       | focus-ring                | —                             |
| **AppTextarea**（批 **2A** 已对齐）        | padding `space-sm`；边 `--border-control`；圆角 `--radius`；焦点/错误/禁用与 AppInput 同口径                                                                                                                         | placeholder muted             | —                                                                 | 字段级错误（父或内置 `error`）                         | disabled → `--disabled-filter`                                           | border-strong                       | focus-ring                | —                             |
| **AppSwitch**                              | 轨道 **52×32**、拇指 24；轨道/拇指 `--radius-full`；外钮 `min-height 40`；`role=switch`                                                                                                                              | 关态轨道 `on-surface` 18% mix | `busy`：阻切换 + thumb 呼吸                                       | —                                                      | disabled → `--disabled-filter`（保留开/关色相；**取代**弱化底换色）      | —                                   | track focus-ring          | `aria-checked`                |
| **AppCheckbox**（批 **2B** 已落地）        | 原生 `input[type=checkbox]`；框 **18×18**、边 `1.5px --border-control`、圆角 **4px**；热区 `min-height 36`；选中底 `--accent` / 勾 `--on-accent`                                                                     | 未勾                          | —                                                                 | —                                                      | disabled → `--disabled-filter`（**取代** chrome / muted）                | —                                   | box focus-ring            | checked                       |
| **AppRadioGroup**（批 **2B** 已落地）      | 原生 radio 同 `name` + 自绘圆点；方向键切换并同步 focus；禁业务手写 `role=radio`（ColorMode 卡面归 3A）                                                                                                              | 未选                          | —                                                                 | —                                                      | 组/项 disabled → `--disabled-filter`                                     | —                                   | dot focus-ring            | checked                       |
| **AppSelect**（**暂缓** · 批 **2B** 裁决） | **暂缓理由：** 现行下拉消费方为 `AppMenuButton`（命令菜单）与 `SettingsAccentPicker`（色点 listbox），**无**表单「选一个值」语义的真实消费方；待出现再建模，与菜单分责                                               | 无值占位                      | —                                                                 | 字段错误                                               | disabled → `--disabled-filter`                                           | —                                   | focus-ring                | 展开/选中项                   |
| **AppMenuButton**                          | 触发器圆角 `--radius`（批 **2C**）；`filled` / `tonal` / `outlined` / `text`；菜单项 `--radius-sm`；面板 `--radius`                                                                                                  | 无项不挂                      | —                                                                 | —                                                      | disabled → `--disabled-filter`（对齐 AppButton；**取代**中性 chrome）    | **点击 / 键盘**展开（禁悬停预展开） | 键盘箭头/Esc              | `aria-expanded`               |
| **AppFieldRow**（批 **2B** 已落地）        | 左 copy（标题+说明）/ 右 value；可选 `infoTip`→label 后 `AppInfoTip`（§7.1 B 档）；`variant=nav` **整行** button 热区 + 可选右侧 value + `chevron_right`；类名兼容 `settings-field-row*`                             | 无控件值                      | 数值位占位                                                        | 行内错误文案                                           | 控件 disabled                                                            | nav：整行 hover                     | nav：整行 focus-ring      | —                             |
| **AppInfoTip**（v1.73）                    | Lucide `info` 14px；常态 muted / hover·focus accent；无圆底；Teleport overlay tooltip；hover 短延迟 + focus + 点击切换；Esc 关；`aria-describedby`                                                                   | 无 `text` 不挂                | —                                                                 | —                                                      | —                                                                        | 显 tip                              | 显 tip                    | 点击钉住                      |
| **AppVaultItemCard / RecallResultCard**    | Vault：行高 71、圆角 `--radius-lg`、边 `--border`；Recall：底 `--surface-white`/`card`、同 hover chrome                                                                                                              | 列表空走 `AppEmptyState`      | 镜像骨架 / 刷新遮罩（§6.2.5/11）                                  | —                                                      | Vault 多选时行操作隐藏；Recall 无多选                                    | 列表卡 attention / 结果卡 chrome    | 键盘选中 accent 描边      | Top Pick wash；Vault 多选角标 |
| **AppModal / AppConfirmModal**             | 遮罩 `--overlay-scrim`；Teleport→`body`；顶偏移固定定位（禁整页垂直居中）；面板 `--surface-card`、圆角 `--radius-lg`；sm 420 / md 520；`closeOnBackdrop` 默认 false；`showCloseButton` 默认 false（opt-in 右上角 X） | —                             | `loading` 禁关（含 X）                                            | `#error` `role=alert`                                  | —                                                                        | —                                   | 焦点陷阱；危险初焦取消    | —                             |
| **AppToast**                               | raised 底、圆角 `--radius-lg`、图标 18、关钮 40×40、`pointer-events: auto`；Host **不**重复 `aria-live`                                                                                                              | —                             | —                                                                 | tone=error → `role=alert`                              | —                                                                        | pointerenter 停表（批 **2C**）      | focusin 停表（批 **2C**） | —                             |

### 6.6 交互模式表（Normative · v1.29）

| 模式            | 标准动作                                                                        | 焦点                         | 组件变体                            | 文案口径 / 禁用词                                                                              |
| --------------- | ------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| **保存 / 提交** | 主按钮 `filled`；进行中 `busy` 防重复；成功可用 Toast；失败字段级或 Toast error | 提交后保焦或落到结果区首控件 | `AppButton` busy                    | en：**Find**（禁整词 Search）；zh：**找**（禁「搜索」）；库称 **Vault / 金库**（禁「资料库」） |
| **不可逆删除**  | `AppConfirmModal`；主操作 `filled` + `tone=danger`；取消 outlined/text          | **初焦取消**                 | Confirm + danger                    | 诚实写清后果；禁软化成「整理」                                                                 |
| **撤销**        | 短窗 Toast / 行内撤销（若产品有）；过窗则不可假撤销                             | 还原到触发控件               | Toast 或行内 `AppButton text`       | 说清撤销什么；禁假装永久可逆                                                                   |
| **错误重试**    | 字段/区块内重试钮；禁整页唯一「重试」掩盖归因（ADR-026）                        | 重试钮可键盘达               | `AppButton outlined`                | 归因具体；禁「出错了」空话                                                                     |
| **三类空状态**  | ①真无内容 ②查找无命中 ③开关未启/未登录——③**必须** `#action` 直达设置或登录      | 空态行动钮可聚焦             | `AppEmptyState` + action            | 禁「搜索无结果」作产品句；用「没找到 / No matches」类                                          |
| **异步加载**    | §5.6：静态定版、数值位占位、无可见「加载中」、标题栏锁高                        | 不抢焦；忙控件 `aria-busy`   | Skeleton 仅白名单；刷新遮罩 §6.2.11 | 读屏 status 可视觉隐藏                                                                         |

### 6.7 Logo 与图标物料

- 主色：Ink / Sage；浅底用 Ink 或 Sage；深底用 Sage On / Paper 系浅色
- 透明底 PNG/SVG；小尺寸可简化路径
- **theme-color / OG 深底：Ink `#192420`**
- 禁止再用旧文档中的 navy `#1E2640`、蓝 `#3B82F6`、紫渐变作为品牌默认

#### 6.7.1 账户头像 fallback（Normative）

无第三方头像 URL 时（Email OTP、OAuth 未给图、图加载失败）：

| 优先级 | 展示                                                                        |
| ------ | --------------------------------------------------------------------------- |
| 1      | 用户 / IdP `avatarUrl`（圆形裁切）                                          |
| 2      | **Yiveno 品牌标**（`logo-mark.svg`；浅底圆 + 内边距 `object-fit: contain`） |
| —      | **禁止**用邮箱 / 展示名**首字符**作默认（数字、符号无识别价值）             |

- 官网：顶栏 `AuthNav`（已登录 → `/pricing`；`/account` 已下线）
- 扩展：已登录顶栏账户钮；**未登录**仍可用 Lucide `account_circle` 作「去登录」入口暗示
- 现阶段**不**另开专用「默认头像」插画；复用现有 mark。专用画风物料须先过品牌评审再替换本条

### 6.8 邮件 / 商店图 / 幻灯 / 印刷

- 同一色核与字体对
- 一张图只打一个信息：找东西 / Capture / 信任，勿堆功能宫格
- 商店截图优先真实产品 UI（扩展），色相须已跟新 token

### 6.9 未来 App / 其他客户端

- 先继承 Brand Core + 官网已验证的产品角色
- 再按平台密度增减角色，不得另立第三套主色

---

## 7. 文案与视觉的交叉约束

视觉与文案必须一起守线：

| 宜                                     | 不宜                        |
| -------------------------------------- | --------------------------- |
| Find what you saved.（Hero H1）        | AI-powered bookmark manager |
| The one that finds things（Hero 小字） | 裸 Find things. 占最大标题  |
| find things（宽语义 · 勿说死成文件搜） | 「又一个 AI 找相册/网盘」   |
| What do you remember?                  | Search your bookmarks       |
| Closest matches — you pick             | 99% confidence / 神谕单答   |
| Save first. Organize later — or never. | 自动整理一切                |
| Your memories are yours.               | 企业级安全徽章墙（无依据）  |

### 7.1 控件说明三档（Normative · v1.73）

**目标：** 页面简洁与机制细节共存。适用范围 = Settings / Getting Started / Side Panel / Vault / Detail 等处**控件 label 下的静态说明小字**（开关行、字段行、分组说明）。**不**覆盖：动态状态/错误、空状态、弹窗后果文案、定价页、onboarding 主叙事、按钮自身 tooltip。

**判定顺序（先到先得）：**

1. **A 必须可见** — 影响决策的后果：隐私/数据去向、不可逆、开关开或关会发生什么、付费/配额后果。压缩为**一行**可见小字（窄宽自然换行可接受，不写两句以上）。**禁止**把 A 档藏进 tooltip。
2. **B 进 tooltip** — 机制细节：如何工作、频率、边界、例外。label 后挂 **info icon**，由 `AppInfoTip` 承载；**不**与 A 档可见小字重复。
3. **C 直接删** — 标题已说清、与相邻文案重复、或无信息量的提醒。删文案并清死 i18n 键。

拿不准 A/B → **按 A**（后果可见优先）。

**AppInfoTip / info icon（Normative）：**

| 项   | 要求                                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| 组件 | 共享原语 `AppInfoTip`（`ui/`）；禁止各页自造气泡                                                                                 |
| 位置 | **紧跟 label 后**（`AppFieldRow` / `AppRadioGroup` option 等）                                                                   |
| 图标 | Lucide `info`；小尺寸（约 14px）；常态 muted，hover/focus → accent；**无圆形底**（对齐 icon 去圆标准）；不与开关等主控件抢注意力 |
| 可达 | 三路：hover（短延迟防误触）· 键盘 focus · 点击切换；**Esc** 关闭；`aria-describedby` 关联；icon 有 `aria-label`                  |
| 浮层 | 纯文本、限宽换行；视口边缘自动翻转不溢出；**overlay**（Teleport/fixed），出现/消失不引起布局偏移                                 |

同一行可同时有 A 可见小字与 B tooltip；info icon 仍在 label 后。

**预留翻牌句（未启用 · 后手 · ADR-012）：** _Why should things just be things?_ ——视发展再定；不得升为当前官网/物料主句，直至产品文档明确启用。可以 ≠ 必须。

开发期叙事（越用越好用）**不得**在视觉或文案上暗示「第一天是坏产品」。

---

## 8. 无障碍与诚实

- 目标：WCAG 2.2 AA 常用项（对比、焦点、键盘、减少动效）
- 主按钮 Sage on Ink/Paper 组合须抽检对比
- DOM / 键盘硬红线见 **§6.4**；人工抽检见 **§9.6**
- 只展示已上线或诚实标注的能力（coming soon / at launch）
- 隐私与训练相关声明须可与真实政策核对后再上物料

---

## 9. 实施清单（换皮 / 新建物料自检）

### 9.1 品牌核

- [ ] 仅使用 §2 色板或其合法派生
- [ ] 无紫/电蓝/霓虹品牌强调
- [ ] theme-color / 关键色块为 Ink 或 Paper

### 9.2 字体

- [ ] 营销面为 Fraunces + Work Sans
- [ ] 扩展面可读性优先，未滥用小字号衬线

### 9.3 产品 UI token

- [x] Roles v1 已在官网冻结（§3.3），并迁入 `@yiveno/design-tokens/css/brand.css`
- [x] 扩展业务 CSS 写 Roles；自研控件；Lucide 内联图标
- [x] 间距/形状自研；`semantic-colors.css` 直连 Roles
- [x] §4.5 字号阶梯语义档已冻结；`--text-*` / `--font-weight-*` / `--leading-*` 已进 brand
- [x] §3.3.1 扩展颜色模式：`system`/`light`/`dark` + `data-color-scheme`；`dark.css` 覆盖层；官网不跟随；新增主题敏感语义 token 须同批补 dark 值
- [x] §3.3.2 扩展 Accent 闭集八预设 + `data-accent` / `accent.css`；Pro 渐变钉死 Sage；官网不跟随
- [ ] 新角色仍先在官网验证，再写入 §3.3 / `brand.css` 再外推

### 9.4 营销 / 证明

- [ ] 存在线索 → Closest 证明，且非空
- [ ] 无 Search 主隐喻（含放大镜当英雄图标）
- [ ] Waitlist 诚实

### 9.5 物料

- [ ] Logo/OG/邮件与 §2 一致
- [ ] 未引用旧蓝紫实验色

### 9.6 人工验收清单（附录 · 机械门禁无法判定 · v1.29；v1.54 增 CLS/Lighthouse）

以下原文写入；合入 UI 改动后由真人 / 阿黄抽检，**不**由 Cursor MCP 冒充通过（官网 Lighthouse 报告可由维护者本机跑，仍**不**冒充扩展页通过）：

1. **新增 i18n key 后 Reload 扩展确认零裸 key**（界面无 `settings_…` / `vault_…` 等未解析 key 字面）。
2. **loading 到 ready 零位移**（标题栏、工具栏、列表 chrome 高度与邻区位置不变）。
3. **深色加非 Sage 强调色交叉抽查**（`dark` × Accent 非 sage 预设：正文/图标/焦点环对比抽检）。
4. **360px 窄宽与长中英混排**（Side Panel 心智宽与整页窄窗：无横向滚动、主路径可点、混排不挤爆）。
5. **纯键盘闭环**（含中文输入法 Enter 不误提交、Esc 焦点还原；Modal / 菜单 / 悬停卡）。
6. **自动消失浮层停表**（Toast 等：悬停与聚焦暂停倒计时，离开后继续）。
7. **新表面 / 大改版附 CLS 实测**（§5.7.2：扩展 Layout Instability 标准动作序列；汇总 `hadRecentInput === false`；目标接近 0）。
8. **官网改版附 Lighthouse 报告**（§5.7.2：Performance 桌面+移动；LCP ≤2.5s / INP ≤200ms / CLS ≤0.1；上线前基线或大改版复跑，非每批 CI）。

---

## 10. 版本与变更

| 版本   | 日期       | 说明                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.74  | 2026-12-17 | **悬停预览无图零容器（DEF-17）：** Recall 浮层仅本机截图就绪才挂 aside；加载中 / missing / 失败不挂空框、不回落卡摘要；Vault 悬浮卡区域截图槽同口径；§5.6.1 / §6.2.6 同步                                                                                                                                                                                                                                                                                |
| v1.73  | 2026-12-16 | **控件说明三档：** 新增 §7.1（A 可见后果 / B `AppInfoTip` 机制 / C 删除）；判定顺序；info icon + tooltip 可达与 overlay 规范；A 档不得藏进 tooltip                                                                                                                                                                                                                                                                                                       |
| v1.72  | 2026-12-15 | **外跳示意：** 新增 §6.2.13；扩展离开本面开 `chrome://` / 官网信息计费 / Dodo portal 须 `open_in_new`（文后）或整行 `arrow_up_right`；豁免内容主打开、扩展互跳、句中内联、登录主 CTA、隐式打开、错误重试等                                                                                                                                                                                                                                               |
| v1.71  | 2026-12-15 | **错误/失败提示不预留恒高槽：** §5.6 规则 5 补句；Settings 分区顶 `.settings-section-error-slot` 无错误零高、有错误按内容顶开（`aria-live` 保留）；§5.6.1 DEF-02 + CLS 契约同步                                                                                                                                                                                                                                                                          |
| v1.70  | 2026-12-15 | **Settings 同步卡 Pro 提示：** 去掉卡内第二行 `.settings-sync-status-line`；已登录非 Pro 时提示改挂开关外包 `title`（兼 `aria-label`）；§5.6.1 DEF-07 + CLS 契约同步                                                                                                                                                                                                                                                                                     |
| v1.69  | 2026-12-14 | **Settings 描边组间距：** `--app-outlined-group-gap` `space-md`→`space-lg`（左栏导航组 / 右栏内容分区同吃；嵌边 label 半高后仍有组间呼吸）；§6.3.1 + 契约断言同步                                                                                                                                                                                                                                                                                        |
| v1.65  | 2026-12-14 | **Vault 书签树页脚右：** 叶子卡与平铺同口径显示创建/收藏时刻（`formatVaultSavedAt` · `savedAt`）；域名左、时刻右；无域名仅有时刻仍显页脚；标题行「备注」短标签保留；§6.2.5 / 产品文档 Bookmark 展示同步                                                                                                                                                                                                                                                  |
| v1.64  | 2026-12-14 | **CLS 批 5 应修（DEF-01/02/10/11/16/17/18/20/23/27）：** 身份芯片图标槽同宽；Settings 错误定高 + 布尔本机快照 + 空库门控；Side Panel 入口合法容器/悬停同构/冷启动状态区；Vault 横幅槽 + 加载更多间距；Detail pageTitle 单行；Review 多节骨架 + 框选空文本定高；§5.6.1 同步                                                                                                                                                                               |
| v1.62  | 2026-12-14 | **Vault 平铺卡页脚右：** 去掉「备注」短标签，改为创建/收藏时刻（`formatVaultSavedAt`）；附注全文仍只在悬浮卡；书签树标题行「备注」短标签保留；§6.2.5 / 产品文档 TextExcerpt 展示同步                                                                                                                                                                                                                                                                     |
| v1.68  | 2026-12-14 | **Settings 描边分组标题回调：** label 字号 `--text-body`（同档靠字重/色）；遮断 padding 收紧 2px；§4.5 单调措辞「同档可区分、不要求大一档」                                                                                                                                                                                                                                                                                                              |
| v1.67  | 2026-12-14 | **Settings 描边分组圆角/字阶：** 右栏抬升底挂组框修底角裁切；分组标题升 `--text-title`（≥ 行 label）；§4.5 层级单调准则 + 契约断言                                                                                                                                                                                                                                                                                                                       |
| v1.66  | 2026-12-14 | **Settings 描边分组三修：** §6.3.0/§6.3.1 — 组间距 `--app-outlined-group-gap`；首组 label overhang 不裁；右栏分区标题同源 `AppOutlinedGroupLabel`；卡去外框留行分隔；深色 `--surface` 同构                                                                                                                                                                                                                                                               |
| v1.61  | 2026-12-14 | **Vault 手动录入来源行：** 无 URL/域名/说明时页脚 `keyboard` icon（14px · muted）+「手动录入」；与 favicon 同位；多选模式同槽隐藏；§6.2.5 / 产品文档 TextExcerpt 展示同步                                                                                                                                                                                                                                                                                |
| v1.60  | 2026-12-14 | **CLS 批 4 Vault/Detail/GS（DEF-19/21/22/24/25）：** Vault 骨架顶距 0 + 树 stride 含间距/书签卡；Detail 附注头 40px + URL `type` 分流书签/摘录骨架 + 附注槽对齐缺省行；GS 书签本机拓扑定授权壳 + CTA 同 margin；摘录 loading 镜像 Passage、样句槽补框体；§5.6.1 / §6.2.5 / §6.3.2 同步                                                                                                                                                                   |
| v1.59  | 2026-12-14 | **CLS 批 3 Settings（DEF-03~09）：** 本机快照定账户拓扑；骨架 rem 定宽 + ready 缺省符；设备卡同几何；配额 meter 同结构 + 空重置行不挂；sync 固定第二行 / 无动作空槽；快捷键静态 7 行；personalization 单列节头 / 固定 textarea / 笔记数禁猜 0 / 状态行流内；§5.6.1 表更新                                                                                                                                                                                |
| v1.58  | 2026-12-14 | **DEF-26 注入面回响零占高：** `.saved-echo` 取消恒在 min-height / visibility 空行盒；无回响 `display:none`，有回响按内容高（§5.6.1 行更新）                                                                                                                                                                                                                                                                                                              |
| v1.57  | 2026-12-14 | **Vault 书签只读：** §6.2.4 书签 tab 无编辑入口；全部 tab 编辑仅摘录可选；切到书签退出编辑                                                                                                                                                                                                                                                                                                                                                               |
| v1.56  | 2026-12-13 | **CLS 批 2（低项 + DEV 探针）：** GS sync 建议收入授权态同槽；划词 saved-echo 定高 + region thumb aspect 盒；身份胶囊 tabular/sizer 定宽；§5.7 DEV Layout Instability 常驻探针（Probe Console 查看/清零；生产 DCE）；防复发契约 + 聚合单测                                                                                                                                                                                                               |
| v1.55  | 2026-12-13 | **CLS 批 1（条件挂载）：** §5.6.1 同步 Side Panel 横幅栈定高、账户主卡/套餐 CTA·hint 槽、Vault 计数 error 同高、Detail loading 镜像工具条、scrollbar-gutter；防复发 `cls-slot-contract` + loading-contract 挂载探针                                                                                                                                                                                                                                      |
| v1.54  | 2026-12-13 | **页面体验 / Core Web Vitals：** 新增 §5.7（官网 LCP/INP/CLS 良好线；扩展 CLS≈0、LCP/INP 不硬套；官网 Lighthouse / 扩展 Layout Instability；与 §5.6 实现 vs 验收分工）；§5.6 规则 9（同排进出·条件节点占位）；§9.6 增 CLS/Lighthouse 验收两条；`DESIGN.md` 摘要同步                                                                                                                                                                                      |
| v1.53  | 2026-12-12 | **间距标准收敛：** 新增 `AppButtonGroup`（相邻按钮唯一容器 · `gap: --space-xs`）；§5.1 可判定条款——按钮组唯一容器 + 原语禁借 `settings-field-row*` 等布局类；§6.5 矩阵入表；契约扫描防复发                                                                                                                                                                                                                                                               |
| v1.52  | 2026-12-12 | **Settings 账户栏节头锁高：** 标题行 `min-height` + `__action-slot` 恒在；退出钮到达只填充；面板 `scrollbar-gutter: stable`                                                                                                                                                                                                                                                                                                                              |
| v1.51  | 2026-12-12 | **Settings 账户栏身份未定：** §5.6.1 补账户栏登录区/称呼/套餐；`authStateKnown` 前禁未登录文案与登录按钮；套餐 chip 始终 pending 同几何；用量配额区身份未定用 value-slot 禁「登录后配额」猜文案                                                                                                                                                                                                                                                          |
| v1.50  | 2026-12-11 | **Vault 切 tab 零 loading：** §6.2.5 / §6.2.11 — ready 切 tab/换筛/查询重拉禁止骨架与模糊遮罩；遮罩仅显式长任务；枚举 Vault 等待面处置；门禁 `shouldSetExcerptListLoadingOnFlatReload` / `resolveReadyTabSwitchLoadingFlags`                                                                                                                                                                                                                             |
| v1.49  | 2026-12-11 | **Vault 三处 UI**：§6.2.4 多选圆点锚定页脚 favicon 位；全选/取消全选 `list_checks`↔`list_x`；§6.2.2 / §6.3.1 `AppSectionTabs` 选中框 transform 滑动（减动效直落）                                                                                                                                                                                                                                                                                        |
| v1.48  | 2026-12-11 | **异步占位 / 身份胶囊**：§5.6 规则 8（先占位、禁猜测值）+ §5.6.1 展示面枚举；§6.2.12 废除 unknown→trial，未获取用同几何加载槽                                                                                                                                                                                                                                                                                                                            |
| v1.47  | 2026-12-11 | **用户五条建议批**：§6.2.6 悬停预览等宽盖邻项；§6.2.5 类型改 paint（去 leading icon，三 tab 几何同构）+ 查找外框单层描边 + `square_pen` 进编辑；§6.2.12 身份胶囊全页顶栏最右侧统一                                                                                                                                                                                                                                                                       |
| v1.46  | 2026-12-11 | **骨架修正批（Gemini 看图）**：Detail 外层 960 同宽顶栏 + 阅读栏 720；返回金库补 `arrow_left`；`AppSectionTabs` 选中条改伪元素竖条；Settings 左栏 sticky `max-height` 矮屏滚动；导入书签/选择文件统一 `outlined`；第三方区间距归 card-stack、「尚未导入」并入导入行；金库手动摘录补元信息行对称；详情排版分段与复制钮同高                                                                                                                                |
| v1.45  | 2026-12-11 | **侧边面板修正批**：§6.2.12 身份胶囊（头像+档位合并、禁贴边出血、操作/导航分组）；§6.2.7「都不是」无边框幽灵文字钮（弱于卡内有边框热区；对照现为「打开原文」）                                                                                                                                                                                                                                                                                           |
| v1.44  | 2026-12-11 | **批全站骨架**：§6.3.0 页头两行（禁同行圆点）+ 左栏对齐轴；Settings 左栏压缩一屏 + sticky；导航 hover/选中对比（chrome vs accent-soft+左缘条）；Detail 宽屏居中 + 轻量返回金库；契约测试锁可机械项                                                                                                                                                                                                                                                       |
| v1.43  | 2026-12-11 | **批 V6 全站 icon 强调色**：线性 icon / 纯 icon 控件常态吃 `--accent`（hover `--accent-hover`），随 Accent 预设与深浅切换；豁免语义色/头像/favicon/品牌标/多选对号/身份签/听写取消；§6.2 composer·空态·矩阵同步；防复发契约测试                                                                                                                                                                                                                          |
| v1.42  | 2026-12-11 | **批 V5.1 disabled 蒙版滤镜**：disabled = 保留原色相 + `--disabled-filter`（opacity 0.55×saturate 0.65，以旧 icon 裸 opacity 校准）；**取代**统一中性灰 / 裸透明度口径；§2.4 / token 表 / 组件矩阵 / composer 条文同步；防复发契约测试                                                                                                                                                                                                                   |
| v1.41  | 2026-12-11 | **批 V5.1 icon 去边框**：订正 V5「去圈变方框」——icon 钮常态无可见描边；Vault 工具栏 / `iconOnly` outlined / 查找收起态去边；展开查找仍可显示输入壳描边                                                                                                                                                                                                                                                                                                   |
| v1.40  | 2026-12-10 | **批 V5 icon 去圈**：`AppIconButton` / `iconOnly` / 各面纯 icon 钮常态不带圈（圆角 `--radius`）；composer 强调色条文并入；Vault 查找入口与会话滚动跳转去圈；豁免头像与多选圆形底对号                                                                                                                                                                                                                                                                     |
| v1.39  | 2026-12-10 | **Vault 批量选中批 V2**：§6.2.4 拆 Vault 浏览/操作模式（批量入口、角标勾 checkbox、Esc、视图切换清选中、删除构成确认、导出范围随模式）；浏览模式卡片无悬浮操作项；Side Panel 底栏多选口径不变                                                                                                                                                                                                                                                            |
| v1.38  | 2026-12-10 | **视觉清单批 V1**：§6.2.6 结果卡悬停预览延迟钉 **600ms**；书签树节点文本禁选 + 工具区全部展开/收起（实现见 `BookmarkVaultTree`）                                                                                                                                                                                                                                                                                                                         |
| v1.37  | 2026-12-10 | **Queue 2B-2**：机械门禁 ES-1（pages 模板 AST 红线）/ G-2+（加载文案 key 自动提取）/ G-5（遮罩禁 `--on-surface`，须 `--overlay-scrim`）/ G-7（input Enter + `isComposing`）                                                                                                                                                                                                                                                                              |
| v1.36  | 2026-12-10 | **Queue 2B-1b**：Stylelint SL-2 启用；间距增补 `--space-indent` / `--space-section*` / `--space-hero*`；流体字号边界 `--text-fluid-*`；官网 stylelint glob 扩至 css                                                                                                                                                                                                                                                                                      |
| v1.35  | 2026-12-10 | **设置页视觉批 S2**：左栏 plain 分组间距 `--space-sm`→`--space-lg`、标题更小更淡；颜色模式选中框 transform 滑动 + `prefers-reduced-motion` 直落；颜色切换 View Transitions 圆形扩散（不支持/减动效直切，FOUC 不回退）；Accent 色相拉大并新增 `teal` / `terracotta`（闭集八；对比度门禁）；Pro 渐变仍钉死 Sage                                                                                                                                            |
| v1.34  | 2026-12-10 | **设置页视觉批 S1**：§6.2.1 补草稿弹窗禁遮罩关闭契约；新增 §6.2.1a 用量**剩余量**指示器（条长/百分比=剩余占比；条高 4→8px、条长 100%→5.5rem；电池色谱）；提醒栏删 intro /「始终提醒」呈现块、开关 hint 压到一行                                                                                                                                                                                                                                          |
| v1.33  | 2026-12-10 | **批 3E**：§6.3 Vault/Review 页壳 padding·侧栏 176·副标题字号对齐；官网 `.ui-btn` / `account__sign-out` 圆角 `--radius`；落地 `--text-reading-*` 并收口摘录 Markdown / Detail 原文裸 px；版本头与组件清单对齐批 2A–2C 已落地项（`AppInput`/`AppCheckbox`/`AppRadioGroup`/`AppFieldRow`；`AppSelect` 暂缓；Modal 默认禁点遮罩；框选 Shadow）                                                                                                              |
| v1.32  | 2026-12-10 | **批 2C**：`AppModal` `closeOnBackdrop` 默认 false；`AppButton`/`AppMenuButton` 圆角 `--radius`、outlined 字色 on-surface、菜单补 tonal/text、禁悬停预展开、disabled 对齐 chrome；`AppConfirmModal` 非 danger 确认默认 filled、危险初焦取消；Toast 停表续计 + Host 去重复 aria-live；右对齐双按钮左取消右主操作收口                                                                                                                                      |
| v1.31  | 2026-12-10 | **批 2B**：落地 `AppCheckbox` / `AppRadioGroup` / `AppFieldRow`；Settings 裸 checkbox/radio 与可无损 field-row 收口；`AppSelect` 矩阵标暂缓（无表单选择消费方）；figma-index 登记三原语                                                                                                                                                                                                                                                                  |
| v1.30  | 2026-12-10 | **批 2A**：落地 `AppInput`（高 36px、`--border-control` / `--radius`、错误 aria 关联、search 藏原生清除）；`AppTextarea` 边框/圆角/焦点/错误/禁用对齐同口径；pages 裸 text 输入收口；figma-index 登记 `AppInput`                                                                                                                                                                                                                                         |
| v1.29  | 2026-12-10 | **全面 UI/UX 审计裁决沉淀**：零裸色/系统色；遮罩 `--overlay-scrim`；`--border-control`（浅 `#7d8c82` / 深 `#6e7f74`，批 1B 已落地）；间距圆角字阶 100% token；常规按钮圆角统一 `--radius` 10px；§5.6 加载细则；AppModal 默认禁点遮罩关闭；Toast/空态/身份签修订；新增 §6.3 页面壳 / §6.4 a11y DOM / §6.5 组件态矩阵 / §6.6 交互模式；§3.4 明确不做；§9.6 人工验收六条。用户确认取向：① AppModal 默认禁点遮罩关闭 ② 常规按钮圆角统一 `var(--radius)` 10px |
| v1.28  | 2026-12-09 | §6.2.5 Vault：书签树 32px 骨架、导出钮恒显、加载更多行内重试；AppSkeleton 白名单（G-1）                                                                                                                                                                                                                                                                                                                                                                  |
| v1.27  | 2026-12-09 | §5.6 加载与占位交互契约定版（五条）；§5.5 / §6.2.5 / §6.2.8 / §6.2.11 对齐；禁通用整页骨架与可见「加载中」                                                                                                                                                                                                                                                                                                                                               |
| v1.26  | 2026-12-09 | §3.3.2 Appearance Accent 闭集六预设（sage 默认）；`data-accent` + `accent.css`；Pro 渐变不随 Accent；禁 Custom/字号                                                                                                                                                                                                                                                                                                                                      |
| v1.25  | 2026-12-09 | §3.3.1 Appearance 颜色模式三档（system/light/dark）；`data-color-scheme` 单点驱动；禁字号/背景前景自选                                                                                                                                                                                                                                                                                                                                                   |
| v1.24  | 2026-12-09 | §3.3.1 扩展跟随系统深色：`dark.css` 覆盖层；官网不跟随；新增语义色须补 dark 值                                                                                                                                                                                                                                                                                                                                                                           |
| v1.23  | 2026-12-03 | §6.2.5 搜索结果高亮：全字符匹配词项 + `mark` 底纹；与入选词项一致                                                                                                                                                                                                                                                                                                                                                                                        |
| v1.22  | 2026-12-03 | §6.2.11 内容刷新模糊遮罩 + `loader_circle`；进度条仅确定进度长任务                                                                                                                                                                                                                                                                                                                                                                                       |
| v1.21  | 2026-12-03 | §6.2.10 `AppEmptyState`；Vault 空库/搜索无结果接线；`inbox`/`search_x` 图标                                                                                                                                                                                                                                                                                                                                                                              |
| v1.20  | 2026-12-03 | §5.5 布局稳定硬原则；§6.2.5 Vault 工具栏总数/导出 ready 恒占位                                                                                                                                                                                                                                                                                                                                                                                           |
| v1.19  | 2026-12-03 | §6.2.5 关键字检索气质：Vault/Omnibox 全字符匹配、与 Side Panel Recall 分轨                                                                                                                                                                                                                                                                                                                                                                               |
| v1.18  | 2026-12-03 | §6.2.9 `AppAnimatedNumber`（Vault 总数等整数滚动；reduced-motion / a11y）                                                                                                                                                                                                                                                                                                                                                                                |
| v1.17  | 2026-12-03 | §6.2.5 资产面板查找入口单容器形变（圆→输入框）                                                                                                                                                                                                                                                                                                                                                                                                           |
| v1.16  | 2026-12-03 | §6.2.8 `AppSkeleton`；§6.2.5 Vault 平铺无缝加载 + loading 骨架（刷新不闪）                                                                                                                                                                                                                                                                                                                                                                               |
| v1.15  | 2026-11-21 | §4.5 扩展 UI 字号阶梯语义档冻结；§3.3 增补 `--text-*` / `--font-weight-*` / `--leading-*`                                                                                                                                                                                                                                                                                                                                                                |
| v1.14  | 2026-11-02 | §6.2.6 Top Pick：细描边+浅底 wash，禁左侧加粗轨                                                                                                                                                                                                                                                                                                                                                                                                          |
| v1.13  | 2026-11-02 | §5.4 Side Panel 结果卡 opacity stagger / sibling 淡入（已接线）                                                                                                                                                                                                                                                                                                                                                                                          |
| v1.12  | 2026-10-29 | §6.2.7 Recall 快速反馈条：同区异形 + 芯片触发对齐产品交互 1a（N≥2）                                                                                                                                                                                                                                                                                                                                                                                      |
| v1.0   | 2026-08-15 | 以官网敲定 Brand Core；宣告旧实验色非标准                                                                                                                                                                                                                                                                                                                                                                                                                |
| v1.1   | 2026-08-16 | 废弃旧色板路径；官网为色系试验场，角色层在官网补全后再外推                                                                                                                                                                                                                                                                                                                                                                                               |
| v1.2   | 2026-08-20 | Roles v1 冻结可外推；权威实现先落官网 `site-critical.css`；消散落业务 hex                                                                                                                                                                                                                                                                                                                                                                                |
| v1.2.1 | 2026-08-20 | Brand Core + Roles 迁入 `@yiveno/design-tokens/css/brand.css`；官网消费该包                                                                                                                                                                                                                                                                                                                                                                              |
| v1.3   | 2026-08-20 | 扩展接入 Brand Roles；停用多预设色板运行时                                                                                                                                                                                                                                                                                                                                                                                                               |
| v1.4   | 2026-08-20 | 扩展业务 CSS 改写 Roles；删除旧 presets / theme 运行时                                                                                                                                                                                                                                                                                                                                                                                                   |
| v1.5   | 2026-08-20 | `--space-*` / `--radius-*` 进 brand；semantic 直连 Roles；variables 瘦身                                                                                                                                                                                                                                                                                                                                                                                 |
| v1.11  | 2026-10-27 | §6.1 Mechanism：Save→Forget→Recall 流程动画（循环/步进/reduced-motion）                                                                                                                                                                                                                                                                                                                                                                                  |
| v1.10  | 2026-10-27 | §6.1 首页：Mechanism 三步分镜 + Recall Side Panel mock；Boundary 短列表                                                                                                                                                                                                                                                                                                                                                                                  |
| v1.9   | 2026-10-27 | §6.7.1（原 §6.3.1）账户头像 fallback = 品牌标；禁止邮箱/昵称首字符默认                                                                                                                                                                                                                                                                                                                                                                                   |
| v1.8   | 2026-10-15 | Modal 一律禁止点遮罩关闭（移除 `closeOnBackdrop`；须显式按钮 / Esc）                                                                                                                                                                                                                                                                                                                                                                                     |
| v1.7   | 2026-08-23 | 扩展 `AppModal` Modal Dialog 规范（§6.2.1）；禁止 `window.confirm` 作用户确认                                                                                                                                                                                                                                                                                                                                                                            |
| v1.6   | 2026-08-22 | 扩展自研 App\* 控件；图标统一 Lucide 按需内联                                                                                                                                                                                                                                                                                                                                                                                                            |

**变更规则：**

- 改 Brand Core hex = **品牌变更**，须显式评审，并同步：`docs/design/DESIGN.md`、官网 CSS、Logo/OG 指引；外推面随后跟进。
- 增补产品角色别名 / 阴影 / 透明度 = 先在官网验证，再写入 §3.3，升补丁说明。
- 与产品文档冲突时，先改产品文档再改本标准。

---

## 11. 相关文件

| 文件                                                 | 角色                                                |
| ---------------------------------------------------- | --------------------------------------------------- |
| [`DESIGN.md`](./DESIGN.md)                           | Agent / 工具可读摘要 + YAML tokens                  |
| `packages/design-tokens/css/brand.css`               | **Brand Core + Product Roles 权威实现（:root）**    |
| `packages/design-tokens/css/motion.css`              | 扩展：精简 `--motion-*` 时长/缓动                   |
| `packages/design-tokens/src/brand.ts`                | Brand Core hex（TS）                                |
| `website/src/styles/site-critical.css`               | 官网壳：字体 / 布局 / Nav（消费 brand，无重复 hex） |
| `extension/src/styles/extension-ui.css`              | 扩展入口：brand + variables + semantic              |
| `docs/design/Yiveno-logo-asset-generation-prompt.md` | Logo 导出流程（色值须服从本标准）                   |
| `docs/product/Yiveno-产品文档-v4.0.md` §0            | 产品定位 / 性格（Normative）                        |
| `docs/product/Yiveno-术语表.md`                      | 术语唯一权威（Glossary）                            |
| 产品文档 v4.0 §0                                     | 产品行为/契约 Normative                             |
