# DEV 调试 API（Probe Console + Service Worker）

> **权威 UI（最终形态）：** 开发构建打开  
> `chrome-extension://<扩展id>/probe-console.html`  
> **语料 / Console UI：** monorepo 包 `@yiveno/probe`（`packages/yiveno-probe`，见 [ADR-009](../architecture/decisions/ADR-009-yiveno-probe-package.md)）。  
> **挂载壳：** `extension/src/dev/probe-console/`（仅入口 + 扩展样式；**物理隔离**于产品 `pages/`；**不进** `manifest` / CWS `build:prod`）。  
> **Chrome / IDB 桥：** `extension/src/dev/probe/`（seed / purge / snapshot / DEV handler）。  
> **定位：** 测试工作台——**写入测试数据 + 清理 + 批量探针跑分**（预设写入 / 按选项批量删 / 数据驱动 runner + 运行历史 diff）。

> **辅入口：** Service Worker `globalThis.yiveno.*`（MCP / 无 UI 脚本；盘点 / 夹具仍可走消息或 SW）。  
> **非范围：** 生产用户能力、`recall-eval` / `omnibox-eval` CI 夹具（保留 core，勿并进工作台主路径）。  
> **禁止：** 用本工具对外宣称 §5.9 Beta / 种子 TTE 达标。维护者本机即测试场（书签已自备备份）；种库/清空按用户点名执行，不做沙盒式「防污染」护栏。  
> **文案：** Console 用「手写精选 / 半仿真 / 无关干扰 / 随机种子」；勿再对维护者展示 bm、ex、noise/div、filler seed 等缩写。API 字段名可保留英文。  
> **「种子」四义（勿混）：** ① §5.9 **种子用户/验证**（真人真库）≠ ② **种库**（`seedRecallProbe` 写入测试数据）≠ ③ **随机种子**（`fillerSeed`，仅半仿真/干扰）≠ ④ **主题 seed**（禁止灰名单）。权威消歧见术语表 §8.1。  
> **Chrome 布局：** 种库写入**真实主题文件夹**（Research / Dev docs / Later 等）+ 少量书签栏散落；**不再**创建「Yiveno Probe」沙盒夹。`removeProbeFolder` = 删除这些主题夹（兼清历史沙盒夹）。`chromeBookmarkSync: 'curated_only'` 仅为 **~20k 压力性能**（半仿真/干扰直写 Memory），不是防污染。

---

## 0. Probe Console（推荐）

1. `cd extension && bun run build`（`--mode development`；含 `probe-console.html`）
2. `chrome://extensions` → 重新加载 Yiveno
3. **入口（推荐）：** 任意产品页顶栏（Side Panel / Memory / Settings）右侧 **「Test workbench (DEV)」**（包裹盒图标）→ 打开或聚焦 `probe-console.html`  
   **辅：** 地址栏 `chrome-extension://<id>/probe-console.html`（扩展 id 见详情页；SW 启动日志也会打印完整 URL）

| 能力             | 说明                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **写入测试数据** | 选预设 → `DEV_SEED_RECALL_PROBE`；参数可调（含**半仿真/干扰随机种子** `fillerSeed`：本地过程随机、可复现）；本机预设保存 + JSON 导入导出；种库持久化全量 probe key→MemoryItem id 映射 |
| **运行探针**     | `DEV_RUN_PROBE_BATCH`：精选全部 suggestedClues + 已种库 diversity 带线索条目；`entry=omnibox`；`judgeProbeNeighborhood(k=3)`；历史与两次运行指标 diff                                 |
| **清理**         | 一键：清除半仿真与干扰 · 清除全部测试条目 · 清空整库；选项可组合范围 / 类型 / Chrome → `DEV_PROBE_CLEANUP`（同步剪枝 key→id 映射）                                                    |

盘点（`DEV_PROBE_VAULT_SNAPSHOT`）/ 夹具列表（`DEV_LIST_PROBE_FIXTURES`）/ 回溯等仍在 DEV 消息与 SW 辅入口；**不在 Console UI**。11 条 Omnibox smoke（`runProbeOmniboxSmoke`）保留作手测对齐，**不是**数据驱动 runner。

`DEV_PURGE_PROBE_NOISE` 仍可用（等价于清除半仿真与无关干扰 + 移除 Probe 文件夹）。

**隔离约定：** 见 `extension/src/dev/README.md`。挂载壳只许 `src/dev/**`；语料 / Console Vue 落在 `@yiveno/probe`。

---

## 1. 怎么调用（SW 辅入口）

1. `cd extension && bun run build`（或 `build:watch` 已产出最新 `dist/`）
2. `chrome://extensions` → 重新加载 Yiveno
3. 点 **Service Worker**「检查」→ Console
4. 输入下文 API（多数须 `await`）

启动时 SW 会打印 Probe Console URL 与 `yiveno.*` 摘要。

---

## 2. 代码维护入口

| 层级                  | 路径                                                 | 职责                                                                                  |
| --------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **语料 / Console UI** | `packages/yiveno-probe`（`@yiveno/probe`）           | 画像语料、预设、配方、邻域 helpers、用例展开/聚合/diff、Probe Console（造数+跑分 UI） |
| **Chrome / IDB 桥**   | `extension/src/dev/probe/`                           | seed / purge / batch runner / 映射与运行历史 / snapshot / SW expose / `DEV_*` handler |
| **挂载壳**            | `extension/src/dev/probe-console/`                   | `probe-console.html` 入口 + 扩展样式；`open-probe-console-page.ts`（顶栏打开）        |
| **消息 schema**       | `extension/src/core/messaging/debug-messages.ts`     | Zod；`DEV_*`（契约面，非语料）                                                        |
| **登记册**            | `docs/engineering/background-message-types.registry` | `bun run doc:check`                                                                   |
| **构建隔离**          | `vite/build-options.ts` + `scripts/clean-dist.cjs`   | 仅 development 产出 `probe-console.html`                                              |

### 新增能力清单（维护者）

1. 纯语料 / Console UI → `@yiveno/probe`；Chrome 执行面 → `extension/src/dev/probe/`（**禁止**再写入 `infrastructure/`）
2. 消息：`debug-messages.ts` → `src/dev/probe/debug-dev-handler.ts` → registry → **Probe Console 接线**
3. 可选：仍挂 `yiveno.*`（辅）
4. **更新本文**；产品顶栏允许 **仅 `import.meta.env.DEV`** 的「Test workbench」入口（生产 / CWS 不渲染、不打入 `probe-console.html`）；**禁止**把工作台做成 Settings 常驻区块或生产用户导航

---

## 3. `globalThis.yiveno` API 总表

| API                                           | 类型                | 干什么                   | 实现                                                             | 专题文档                                                                             |
| --------------------------------------------- | ------------------- | ------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `yiveno.seedRecallProbe(payload?)`            | `async`             | 种入召回探针语料         | `src/dev/probe/expose-recall-probe-seed-debug.ts` → seed-service | 产品文档 §5.11.1a；[Omnibox-手测步骤](./Omnibox-手测步骤.md) §2                      |
| `yiveno.cleanupProbe(payload)`                | `async`             | 按选项批量清理           | 同上 → cleanup-service                                           | 本文 §0                                                                              |
| `yiveno.purgeProbeNoise()`                    | `async`             | 清除噪声/多样性层        | 同上 → purge-service                                             | [TTE checklist](./TTE-种子用户研究-checklist.md)                                     |
| `yiveno.backdateMemorySavedAt(input)`         | `async`             | 回溯保存时刻             | `infrastructure/debug/expose-memory-dev-debug.ts`                | 冷却手测；禁冒充 Beta                                                                |
| `yiveno.runProbeOmniboxSmoke()`               | `async`             | Omnibox 11 条冒烟        | `src/dev/probe/recall-probe-omnibox-smoke.ts`                    | Omnibox 手测 §2.1                                                                    |
| `yiveno.runProbeBatch(payload?)`              | `async`             | 数据驱动批量探针         | `src/dev/probe/probe-batch-runner.ts`                            | 本文 §0；≠ smoke                                                                     |
| `yiveno.probeOmniboxCopyPaste`                | `readonly string[]` | 地址栏复制块             | 同上                                                             | 同上 §4.1–4.2                                                                        |
| `yiveno.listRecallTelemetryEvents()`          | `async`             | TTE + 体验遥测缓冲       | `expose-recall-telemetry-debug.ts`                               | R4-Phase-E；产品文档 §5.9 / §7.0                                                     |
| `yiveno.summarizeVisibleProgressTelemetry()`  | `async`             | 可见进展放弃率等汇总     | 同上（`summarize-visible-progress-telemetry`）                   | §7.0 体验；**禁**冒充 §5.9                                                           |
| `yiveno.getLastSaneFusionDecision()`          | `async`             | 最近一次 SANE 融合判定   | 同上 → `sane-fusion-dev-decision-store`                          | 区分 A0 直出 vs A1 补位；UI 接受/丢弃；**不**记 clue                                 |
| `yiveno.getLastBridgeCorroborationDecision()` | `async`             | 最近一次 bridge 佐证判定 | 同上 → `bridge-corroboration-dev-decision-store`                 | DEV 本机可读 `bridgeTerms`/`contentTerms` 与票数；telemetry 只报聚合计数；生产零上报 |
| `yiveno.exportDualThreadAggregateSketch()`    | `async`             | 暗线匿名汇总草图         | `expose-dual-thread-debug.ts`                                    | [暗线基建](./暗线基建-失败归因与受控适应.md)；无 clue/原文                           |
| `yiveno.assessKnownGoldRecallGap(input)`      | sync                | 已知金标漏召阶段         | 同上                                                             | 区分未存/候选漏/排序；研究用                                                         |
| `yiveno.checkClueGateway(clue)`               | sync                | 噪音网关试跑             | `expose-clue-gateway-debug.ts`                                   | —                                                                                    |
| `checkClueGateway(clue)`                      | sync                | 同上（历史兼容）         | 同上                                                             | —                                                                                    |

**门禁：** 上表全部仅 DEV；`vite build --mode production` 不挂载、不产出 Probe Console。

**消息（Console / sendMessage）：** `DEV_SEED_RECALL_PROBE` · `DEV_PROBE_CLEANUP` · `DEV_PURGE_PROBE_NOISE` · `DEV_RUN_PROBE_BATCH` · `DEV_GET_PROBE_BATCH_PROGRESS` · `DEV_LIST_PROBE_RUNS` · `DEV_GET_PROBE_RUN` · `DEV_DIFF_PROBE_RUNS` · `DEV_BACKDATE_MEMORY_SAVED_AT` · `DEV_PROBE_VAULT_SNAPSHOT` · `DEV_LIST_PROBE_FIXTURES`

**SW 硬约束：** Service Worker 禁止动态 `import()`。bootstrap 门闩在 `bootstrap-ready.ts`；listeners / DEV handler 须**静态** import（勿再为「破环」写 `await import(...)`）。

---

## 4. API 说明

### 4.1 `yiveno.seedRecallProbe`

**作用：** 写入探针测试库，供 Recall / Omnibox MCP 手测。

**默认（约千条完整测试库）：**

```js
await yiveno.seedRecallProbe({ replace: true })
```

**常用参数：**

| 字段                     | 默认                                   | 说明（Console 文案）                                                  |
| ------------------------ | -------------------------------------- | --------------------------------------------------------------------- |
| `replace`                | `true`                                 | 先清空当前库再写入                                                    |
| `personas`               | `['researcher','creator','developer']` | 手写精选主题包；可加 `'student'` / `'knowledge_worker'`（须显式传入） |
| `diversityBookmarkCount` | `350`                                  | 半仿真书签数量                                                        |
| `diversityExcerptCount`  | （默认见 seeder）                      | 半仿真摘录数量                                                        |
| `noiseBookmarkCount`     | `400`                                  | 无关干扰书签数量                                                      |
| `noiseExcerptCount`      | （默认见 seeder）                      | 无关干扰摘录数量                                                      |
| `fillerSeed`             | `20260906`                             | 半仿真/干扰随机种子（可复现；不影响手写精选）                         |
| `chromeBookmarkSync`     | `'all'`                                | `'curated_only'` = 仅手写精选写 Chrome（半仿真/干扰可只进 Memory）    |
| `enrichCurated`          | `true`                                 | 用手写精选调 LLM 充实（耗配额）                                       |

**学生 / 知识工作者主题包（工程覆盖 · 非 §5.9）：**

```js
// 仅写入学生 + 知识工作者主题包（工程覆盖；非 §5.9）
await yiveno.seedRecallProbe({
  replace: true,
  personas: ['student', 'knowledge_worker'],
  diversityBookmarkCount: 120,
  diversityExcerptCount: 60,
  noiseBookmarkCount: 80,
  noiseExcerptCount: 40
})
```

| 主题包             | 精选侧重                       | 语料文件（`@yiveno/probe`）                            |
| ------------------ | ------------------------------ | ------------------------------------------------------ |
| `student`          | 课程 / 教材 / 引用 / 抽认卡    | `packages/yiveno-probe/src/corpus/student.ts`          |
| `knowledge_worker` | 政策 wiki / 会议 / 报销 / RACI | `packages/yiveno-probe/src/corpus/knowledge-worker.ts` |

**禁止：** 用扩展种库对外宣称 §5.9 Beta / 种子 TTE 达标；合成包只做回归与库形态覆盖。

**抽测线索（邻域含目标即过；非 Omnibox smoke 表）：**

| 画像             | clue（口语）                                            | 期望精选 key            |
| ---------------- | ------------------------------------------------------- | ----------------------- |
| student          | `purdue owl apa formatting guide I bookmarked`          | `owl-apa`               |
| student          | `untitled doc where I noted office hours Thu 2pm`       | `ex-pure-note-syllabus` |
| knowledge_worker | `notion page about expense policy for meals and travel` | `notion-expense`        |
| knowledge_worker | `notes doc where I wrote wait on vendor SSO reply`      | `ex-pure-note-standup`  |

**返回关注：** `bookmarkCount`（精选）、`indexRebuilt: true`、`probeKeys`（精选稳定键）、`mappedCount`（精选+半仿真+干扰全量 key→id 映射条数；存 `chrome.storage.local` `yiveno.dev.probeKeyIdMap.v1`）。

**语料源：** `@yiveno/probe` → `packages/yiveno-probe/src/corpus/`。

**等价消息：** `{ scope: 'background', type: 'DEV_SEED_RECALL_PROBE', payload: { ... } }`

---

### 4.2 `yiveno.runProbeOmniboxSmoke`

**作用：** 不改库；用真实 Omnibox 召回路径（`entry: 'omnibox'`）验证手测文档 §4.1–4.2 的 11 条线索。

```js
const report = await yiveno.runProbeOmniboxSmoke()
// report.passed === report.total → 与探针库 + 手测文档对齐
```

**推荐顺序：** `seedRecallProbe` → `runProbeOmniboxSmoke` → 地址栏手动测 UI。

**单测：** `cd extension && bun run test:run -- recall-probe-omnibox-smoke`

**注意：** 与 `omnibox-eval`（eval 内存夹具、`Manifest V3` / `i18n:check` 等）**线索表不同**。

---

### 4.3 `yiveno.listRecallTelemetryEvents`

**作用：** 读取 `chrome.storage.local` 键 `yiveno.recallTelemetry`（最多 500 条）。

```js
const events = await yiveno.listRecallTelemetryEvents()
```

Side Panel 走一条 Recall 后应含 `clue_submitted`、`result_rendered`（含 `pipelineTiming`；可选 `waitProgress`）等。等待中关 Panel / 新找 / 改发 clue 应见 `wait_abandoned`（体验 · 与 TTE 分计）。详见 [TTE-种子用户研究-checklist](./TTE-种子用户研究-checklist.md) §2.2 · 产品文档 §7.0。

### 4.3a `yiveno.summarizeVisibleProgressTelemetry`

**作用：** 对本机缓冲做 §7.0 可见进展体验汇总（放弃率、改写次数等）。**禁止**当 §5.9 达标证据。

```js
const summary = await yiveno.summarizeVisibleProgressTelemetry()
// 或导出 JSON 后：bun run progress:summarize -- path/to/export.json
```

### 4.3a2 `yiveno.getLastSaneFusionDecision`

**作用：** 读最近一次 SANE synopsis 融合判定（`chrome.storage.session` 键 `yiveno.dev.lastSaneFusionDecision`；跨 SW / Side Panel）。**不**记 clue / 查询原文。

**真机判定 A0 直出 vs A1 补位：**

```js
const d = await yiveno.getLastSaneFusionDecision()
// A1 异步补位成功并被 UI 接受：
//   d.triggered === true && d.status === 'applied' && d.uiPush === 'accepted'
// A0 直出（强 top_pick 等未触发）：
//   d.triggered === false && d.status === 'skipped' && d.uiPush === 'not_applicable'
// 推送被守卫丢弃：
//   d.uiPush === 'discarded_guard'
```

关注字段：`triggerReason` · `a1SelectedCount` · `latencyMs` · `mode` · `uiPush`。

### 4.3a3 `yiveno.getLastBridgeCorroborationDecision`

**作用：** 读最近一次 Hybrid/关键词交付的 bridge / content 佐证判定（`chrome.storage.session` 键 `yiveno.dev.lastBridgeCorroborationDecision`）。**DEV 本机可见词集**；**telemetry / 中继只报聚合计数**；**生产零上报**。权威 UI：Probe Console「bridge 佐证判定」区块（刷新即可，勿依赖 DevTools）。

```js
const d = await yiveno.getLastBridgeCorroborationDecision()
// d.bridgeTerms / d.contentTerms · d.candidates[].{contentHitCount,bridgeHitCount,strongSemantic,corroborated,deliveryPath,cosine,title}
```

---

### 4.3b `yiveno.exportDualThreadAggregateSketch`

**作用：** 读取本机 TTE 缓冲，生成**匿名**暗线汇总草图（outcome / confirm 计数、`pipelineTiming` 分位草图）；**不含** clue 原文、memoryItemId、URL。

```js
const sketch = await yiveno.exportDualThreadAggregateSketch()
// 可粘贴进 dual-thread-notes「数据来源」；不得宣称人脑定律

const gap = yiveno.assessKnownGoldRecallGap({
  goldId: '…',
  goldInVault: true,
  candidateIds: ['…'], // 可选
  neighborhoodIds: ['…'],
  firstScreenSize: 5
})
// gap.stage → not_captured | candidate_miss | rank_wrong | unknown
```

### 4.4 `yiveno.checkClueGateway` / `checkClueGateway`

**作用：** 快速看线索是否被噪音网关拒绝，以及放行后的理解模式。

```js
yiveno.checkClueGateway('play some songs I like')
// → disposition: 'reject_noise'

yiveno.checkClueGateway('chrome extension migration')
// → disposition: 'proceed', understandingMode: 'lexical' | 'semantic'
```

---

### 4.5 `yiveno.backdateMemorySavedAt`

**作用：** 将指定 MemoryItem 的**保存时刻**回溯（摘录改 `createdAt`；书签同时改 `chromeCreatedAt`）。用于 TTE **冷却 / 时间窗**手测，避免真等 14 天。

```js
// 单条：回溯 21 天
await yiveno.backdateMemorySavedAt({
  ids: ['16e2db0d-0cb2-4018-8b9c-2cbf09cfb63a'],
  daysAgo: 21
})

// 批量 + 绝对时间
await yiveno.backdateMemorySavedAt({
  ids: ['uuid-a', 'uuid-b'],
  savedAtIso: '2026-08-01T12:00:00.000Z'
})
```

| 字段         | 说明                                            |
| ------------ | ----------------------------------------------- |
| `ids`        | 1–100 条 UUID                                   |
| `daysAgo`    | 相对今天 UTC 正午回溯（与 `savedAtIso` 二选一） |
| `savedAtIso` | 绝对 ISO datetime                               |

**边界：**

- 仅 DEV；生产构建不挂载。
- **禁止**用回溯后的库对外宣称 §5.9 Beta 达标；报告须标 `savedAt dev-adjusted`。
- 不改 `updatedAt`；不重建倒排（Recall 时间窗读运行时字段）。

**等价消息：** `{ scope: 'background', type: 'DEV_BACKDATE_MEMORY_SAVED_AT', payload: { ids, daysAgo } }`

---

## 5. Background 消息（DEV）

| type                           | payload                           | 响应                               | 说明                                              |
| ------------------------------ | --------------------------------- | ---------------------------------- | ------------------------------------------------- |
| `DEV_SEED_RECALL_PROBE`        | `Partial<SeedRecallProbePayload>` | `DevSeedRecallProbeResponse`       | 与 `yiveno.seedRecallProbe` 同实现；写全量 key→id |
| `DEV_PROBE_CLEANUP`            | `ProbeCleanupPayload`             | `DevProbeCleanupResponse`          | 按层/类型/Chrome 选项批量清理；剪枝映射           |
| `DEV_PURGE_PROBE_NOISE`        | —                                 | `DevPurgeProbeNoiseResponse`       | 与 `yiveno.purgeProbeNoise` 同实现（噪声层快捷）  |
| `DEV_RUN_PROBE_BATCH`          | `RunProbeBatchPayload?`           | `DevRunProbeBatchResponse`         | 数据驱动批量跑分；持久化运行记录                  |
| `DEV_GET_PROBE_BATCH_PROGRESS` | —                                 | `DevGetProbeBatchProgressResponse` | Console 轮询进度                                  |
| `DEV_LIST_PROBE_RUNS`          | —                                 | `DevListProbeRunsResponse`         | 运行历史摘要                                      |
| `DEV_GET_PROBE_RUN`            | `{ runId }`                       | `DevGetProbeRunResponse`           | 单次完整报告                                      |
| `DEV_DIFF_PROBE_RUNS`          | `{ beforeRunId, afterRunId }`     | `DevDiffProbeRunsResponse`         | 两次聚合指标 diff                                 |
| `DEV_BACKDATE_MEMORY_SAVED_AT` | `BackdateMemorySavedAtPayload`    | `DevBackdateMemorySavedAtResponse` | 与 `yiveno.backdateMemorySavedAt` 同实现          |
| `DEV_PROBE_VAULT_SNAPSHOT`     | —                                 | `DevProbeVaultSnapshotResponse`    | Probe Console 库盘点                              |
| `DEV_LIST_PROBE_FIXTURES`      | `{ personas? }`                   | `DevListProbeFixturesResponse`     | 精选夹具目录（不写库）                            |
| `DEV_PROBE_SAMPLE`             | 白名单样本字段                    | `DevProbeSampleResponse`           | 原始样本 → SW 共享聚合器（双 sink）               |
| `DEV_PROBE_SET_WRITE_TOKEN`    | `{ token }`                       | `DevProbeSetWriteTokenResponse`    | 录入中继写令牌（仅 SW `storage.local`，不回显）   |
| `DEV_PROBE_CLEAR_WRITE_TOKEN`  | —                                 | `DevProbeClearWriteTokenResponse`  | 清除写令牌                                        |
| `DEV_PROBE_HAS_WRITE_TOKEN`    | —                                 | `DevProbeHasWriteTokenResponse`    | 是否已配置写令牌（布尔，不回显）                  |
| `DEV_PROBE_TRIGGER_SYNTHETIC`  | —                                 | `DevProbeTriggerSyntheticResponse` | synthetic：无令牌拒发；触发后**立即 flush**       |
| `DEV_PROBE_GET_FLUSH_STATUS`   | —                                 | `DevProbeGetFlushStatusResponse`   | 队列待发 / 上次 flush 成败归因 / 上次成功时间     |
| `DEV_PROBE_RESET_BASELINE`     | —                                 | `DevProbeResetBaselineResponse`    | 重置验收基线（清聚合计数与 buildId 基线）         |

生产构建：`errorCode: 'DEV_ONLY'`。

**探针中继（DEV · B2/B3a/B3b）：** 扩展页 CLS 等探针只 `DEV_PROBE_SAMPLE` 送原始样本；SW 单写者聚合 → `console.warn` + 上报队列。**首报 / synthetic 立即 flush**（不等 alarm；`ingest` **静态** import `reporter`，禁止 SW 动态 `import()`）。窗末汇总可等 alarm / 周期兜底。禁止上报 clue / 标题 / URL / note / 账号标识。写令牌键 `yiveno.dev.metricProbe.writeToken.v1` **仅 SW 读**（保存后回读确认）。状态行暴露队列待发 / 上次 flush 成败归因；分发失败细分 `UNKNOWN_MESSAGE_TYPE` / `MESSAGE_HANDLER_FAILED` / `MESSAGE_NO_RESPONSE` / `MESSAGE_SEND_FAILED`（旧码 `MESSAGE_DISPATCH_FAILED` 兼容）。生产包 vite alias 空桩，零上报。**bridge-corroboration（P2 · data）：** Hybrid 交付后本机判定写 session（词集仅 Probe Console / `getLastBridgeCorroborationDecision`）；telemetry 只报 `bridgeTermCount` / 同文种锚计数 / 票数分布 / 交付路径计数等聚合字段，**禁止**上报词集原文。

**error/warn 指纹（DEV · B3a）：** 登记 `error-fingerprint`（P1）/ `warn-fingerprint`（P2，低一档）；category=`error`。结构化模板白名单命中只报 `templateId`+槽值（如 HTTP 状态码）；未知只报 `level`+`scope`+`errorName`+`stackTopFrame`（剥扩展 id / 本机路径），**绝不**上报动态 message 原文。logger warn/error → 环形缓冲照旧 + 指纹样本进同一聚合双 sink；SW/扩展页/offscreen 挂全局 `error`/`unhandledrejection`；content 只 `sendMessage` 样本。IndexedDB 事务失败 / `chrome.storage.local.set` 失败接入（scope 区分 idb/storage；报错误名与操作枚举，不报 key/内容）。环境族例：`auth.device_probe_timeout.localhost` 绑 `host=localhost`（复核 2026-12-19），severity=P2，禁裸 cause 永久静默。content-channel：`content.receiving_end` / `content.context_invalidated`（P2；扩展 reload 后 60s 内 `context_invalidated` 归预期不报）。

**链路失败率（DEV · B3b）：** 登记 `link-failure-rate`（P1）/ `sync-backlog`（P2）；category=`link`。每链路最近 10 次有效结果滚动窗（成功/失败+cause 枚举）；失败≥3 且占比≥40%，或连败 3 → 一条 P1（首报立即 flush）；同 buildId 不重复，连续成功 2 次后可再报。预期族剔除（不进分子分母）：`offline` / `aborted` / `quota` / `auth` / `localhost_down`（用既有 cause/状态码 + 前置，不新造字符串匹配）。接入：hosted 理解、embed（仅真实网络，缓存命中不计）、云同步 push/pull、摘录/书签本机保存。积压：同步已开且已登录且在线时 pending 最老年龄>30 分钟 → P2 一条（年龄分钟数+条数）。payload 只许注册表字段；探针内部 scope 免采集。窗态键 `yiveno.dev.metricProbe.linkFailureRate.v1`（SW 单写者）。

---

## 6. 相关专题文档

| 主题                                           | 文档                                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| Omnibox 手测复制块 / 负例                      | [Omnibox-手测步骤](./Omnibox-手测步骤.md)                                           |
| 探针语料 Normative（量级、压力轮）             | 产品文档 §5.11.1a                                                                   |
| TTE 埋点与验收                                 | `yiveno-docs` `archive/repo-archive/engineering/R4-Phase-E-验收与eval.md`（已归档） |
| `recall-eval` / `omnibox-eval`（CI，非探针库） | `extension/tests/eval/`                                                             |
| Background 全量 message type                   | [background-message-types.registry](./background-message-types.registry)            |

---

## 7. 附录：易混的 `yiveno.*` storage 键（非 SW API）

以下为 `chrome.storage.local` / `session` 持久化键，**不是**控制台脚本；勿与 §3 混用。

| 键                                           | 用途                              | 配置方式                                                                           |
| -------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------- |
| `yiveno.recallTelemetry`                     | TTE 本机环形缓冲                  | 自动写入；DEV 用 `listRecallTelemetryEvents` 读                                    |
| `yiveno.dev.lastSaneFusionDecision`          | session：最近一次 SANE 融合判定   | DEV；`getLastSaneFusionDecision`；**不**记 clue                                    |
| `yiveno.dev.lastBridgeCorroborationDecision` | session：最近一次 bridge 佐证判定 | DEV 本机可读词集；Probe Console「bridge 佐证判定」；telemetry 只报计数；生产零上报 |
| `yiveno.dev.clueLlm`                         | 开发用线索 LLM（OpenAI 兼容）     | DevTools → Application → Storage 手填 JSON                                         |
| `yiveno.dev.metricProbe.writeToken.v1`       | 探针中继写令牌（仅 SW）           | Probe Console 录入；**禁止**打日志 / 进产物                                        |
| `yiveno.dev.metricProbe.linkFailureRate.v1`  | 链路失败率滚动窗态（SW）          | B3b 自动写入；禁含用户内容                                                         |
| `yiveno.dev.metricProbe.extensionBootAt.v1`  | 扩展 SW 启动时刻                  | content-channel 60s 宽限                                                           |
| `yiveno.dev.metricProbe.aggregator.v1`       | 共享聚合器持久态                  | SW；防回收丢失                                                                     |
| `yiveno.dev.metricProbe.reportQueue.v1`      | 上报暂存队列                      | SW；失败补报 `replayed=true`                                                       |
| `yiveno.dev.metricProbe.flushStatus.v1`      | 上次 flush 诚实状态               | 队列深度 / 成败归因；Probe Console 状态行                                          |
| `yiveno.userSettings`                        | 用户设置                          | Settings UI                                                                        |
| `yiveno.recallPrefill`                       | Side Panel 预填 clue              | `OPEN_RECALL_SHELL` 等                                                             |

完整行为以产品文档与 `extension/src/infrastructure/storage/`、`core/settings/` 为准。
