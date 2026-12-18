# 认证系统使用指南

> **最后更新：** 2026-12-13  
> **状态：** 身份**两态** = **未登录试用令牌**（`ytt_`） / **已登录 device token**（`ydt_`）。  
> 主路径 = **官网 Supabase Auth**（Email OTP + Google / Microsoft OAuth）→ Worker **`device-register`**（仅 `website_connect`）签发 **device token** → **交接写入扩展**（`YIVENO_AUTH_DEVICE_HANDOFF`）。  
> 旧 `POST /api/auth/extension-session`（Supabase 会话 mint + 单活跃租约）→ **410**；设计见 [`docs/device-token-design.md`](./device-token-design.md)。  
> **批 D：** 扩展 **不再**持 `yiveno:auth_session`；`session_exchange` / 双栈 `deviceAuthOrSupabaseAuth*` **已删**；扩展 API 只走 `deviceAuth`（+ AI 三端点 `deviceAuthOrTrialAuth`）。官网账户页 JWT 仍可走 `supabaseAuth`（billing verify 等）。  
> **登录迁移门闸：** §「登录迁移门闸」· registry `auth.login-migration-gate`。  
> **已退役（C2/D）：** GoTrue 匿名账号、扩展内 bind OTP / promote / claim（原 ADR-028/029 试用转正）。历史原文保留在 ADR；现行契约以本节 + 产品文档 §登录态对齐为准。  
> **用词：** 业内词可直用；本仓专有步骤须白话+释义（与 `.cursor/rules/dev-chinese-plain.mdc` 一致）。

## 概述

1. **用户在官网 `/login` 登录**（扩展 Settings / 头像「Sign in」只打开该页，**不**弹本机 OAuth / 密码 / OTP）。
2. 登录方式（并列）：Email OTP / Google / Microsoft（细节同下表）。
3. 若本次带接通参数 `connect_extension=1`：官网用当前 access 调 Worker `POST /api/auth/device-register`（`mode=website_connect`）签发 device token → **交接**（`YIVENO_AUTH_DEVICE_HANDOFF`）。多设备可并存（软上限 20）；**无** 409 / 挤掉弹窗。
4. 纯官网登录（无接通参数）**不**改扩展设备；扩展靠 Connect / UI 桥接通（ADR-018 / ADR-019）。
5. ~~反向接通~~（批 B 已下线）：不再提供 `POST /api/auth/website-session` / `/auth/from-extension`；账户管理在扩展 Settings。历史 `/account` 仅为分流页 → `/login` 或 `/pricing`。
6. **安装级试用令牌（默认未登录云 AI）：** 扩展持 `yiveno:extension_install_id` → Turnstile（既有官网桥）→ Worker `POST /api/auth/trial-token` 签发 opaque **`ytt_`**；本机存 `yiveno:trial_token_session`。**不是账号**：无 userId、无同步、无 owner 桶；只放行 `hosted/complete` · `hosted/quota` · `embed`（终身 LLM **500** / embed **1000**；**开发期临时放大 2026-12-19**，上线前恢复 **15** / **30**）。同步 / MCP / Dreaming / 删号 / 设备等遇 `ytt_` → **403** `trial_token_not_allowed`。同 installId 幂等重取；重装（新 installId）重置额度（接受，不做 IP 指纹）。
7. **已登录：** 仅 `yiveno:device_session`（`ydt_`）。启动清残留 `yiveno:auth_session` 与匿名 `device_session`。身份签：`trial`（有安装试用令牌）/ `free` / `pro` / `unknown`（**无** anonymous 档）。
8. 设备列表 / 改名 / 撤销：扩展 Settings（正式 device Bearer）；试用令牌与残留匿名 device → 拒绝。
9. **存量** GoTrue `is_anonymous` 用户：周日 UTC 03:00 cron（默认 dry-run）清理（ADR-028 清理条款仍有效；**不**再创建新匿名号）。**安装级试用令牌不进此清理**（无 Auth 用户行）。

权威行为契约：产品文档 **§登录态对齐**；身份隔离见 ADR-018；UI 桥见 ADR-019；设备 token 规格见 `docs/device-token-design.md`。

---

## 登录方式（用户向）

| 方式                 | UI                                                                   | 技术                                             | 大陆可达性                                                      |
| -------------------- | -------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| **Email OTP**        | `/login` 顶部                                                        | `signInWithOtp` + `verifyOtp({ type: 'email' })` | 高（依赖邮箱可达）                                              |
| Magic link（同邮件） | 邮件内链接                                                           | 回跳 `/auth/callback`（hash / PKCE）             | 同左；部分邮件客户端内嵌浏览器可能丢会话，故 UI **以 OTP 为主** |
| Google OAuth         | 仅 logo 按钮（与 Microsoft **并排**；`title`/`aria-label` 保留文案） | Supabase `provider: google`                      | 大陆常需翻墙                                                    |
| Microsoft OAuth      | 同上                                                                 | Supabase `provider: azure` + scopes 含 `email`   | 大陆常需翻墙                                                    |

**未上线：** 手机号短信、微信、邮箱密码。

---

## 运维清单（Email 必须）

在 **Supabase Dashboard → Authentication** 确认：

1. **Email** provider **Enabled**（允许注册 / 登录）。
2. 邮件模板（Magic Link / OTP）：Dashboard **Authentication → Emails**；权威 HTML 见 [`docs/engineering/supabase-auth-email-magic-link.html`](./engineering/supabase-auth-email-magic-link.html)（须含 **`{{ .Token }}`** + **`{{ .ConfirmationURL }}`**）。Subject 建议：`Your Yiveno sign-in code`。正文写明有效期（当前 **1 hour**），须与 Providers → Email → **Email OTP expiration**（默认 3600s）一致；改秒数时同步改模板文案。**Email OTP length**（当前 **6**）须与 `EMAIL_OTP_LENGTH` 同改。
3. Redirect URLs 含官网 `/auth/callback`（含生产与本地 `localhost`）。
4. **自定义 SMTP**：**阿里云邮件推送（DirectMail）**（按封计费，非企业邮箱席位）。发信地址须已验证域名 + 已设 SMTP 密码；Supabase **Emails → SMTP Settings** 填 DirectMail 主机（见下表）。发件显示名用 `Yiveno`（勿留 `AcuityBookmarks`）。旧 Zoho SMTP 可废弃。
5. **Captcha（必开 · Email OTP 防刷）**：Dashboard **Authentication → Attack Protection** → Enable Captcha → Provider **Turnstile** → 填 Secret。官网 `LoginForm` 渲染 Turnstile，`signInWithOtp` 传 `captchaToken`（见 `website/src/services/turnstile.ts`）。环境变量：`PUBLIC_TURNSTILE_SITE_KEY`（仅公钥，进官网 / Pages）；**Secret 只配 Supabase，禁止进 git / 官网 bundle**。Cloudflare 小组件（当前 **`yiveno-login` · region=`world`**）域名须含 `localhost`、`yiveno.com`、`yiveno.cn`（及 www）。**生命周期 / 流程图 / 国内 china 区域：** [`docs/engineering/Turnstile-Email-OTP-防刷生命周期.md`](./engineering/Turnstile-Email-OTP-防刷生命周期.md)。大陆可达性：`world` 在部分运营商下可能慢或失败 → UI 提示 Google / Microsoft 或刷新。**`region: china` 需账号 entitlement**（本仓 2026-10-27 实测创建返回 `not entitled to create widgets with this region`）；且 china/world **各有独立 secret**，而 Supabase 只收 **一个** Captcha secret → 双区域须另做 Worker 双 Siteverify，不能只换 Dashboard 里那一个 secret。

### Supabase ← 阿里云 DirectMail SMTP（标准填法）

| Supabase 字段    | 填什么                                                                      |
| ---------------- | --------------------------------------------------------------------------- |
| Sender email     | `noreply@yiveno.com`（须与控制台「发信地址」完全一致）                      |
| Sender name      | `Yiveno`                                                                    |
| Host             | `smtpdm.aliyun.com`（若控制台发信地址页写了区域专属主机，以控制台为准）     |
| Port             | `465`（SSL）                                                                |
| Username         | 完整发信地址，如 `noreply@yiveno.com`（**必须与发件人一致**）               |
| Password         | 控制台「发信地址 → 设置 SMTP 密码」里设的那串（**不是**阿里云账号登录密码） |
| Minimum interval | 可先 `60`（秒）；与 Auth rate limit、官网 UI 冷却一并调                     |

**官网重发冷却（UX）：** `LoginForm` 发码成功后将截止时间写入 **`sessionStorage`**（键 `yiveno.otpResendCooldown`，默认 **60s**，与上表对齐）。同标签**刷新 / 后退**恢复剩余秒数与 Code 区，**不**再自动发信；关标签丢弃。**换邮箱：** 码区下 **换邮箱** 链接（en：_Use a different email_；或手动改成另一地址）须 **清冷却键** 并收起码区，避免刷新又拉回旧邮箱。刷新绕不开服务端限流。实现：`website/src/services/otp-resend-cooldown.ts`。

控制台入口：[邮件推送](https://dm.console.aliyun.com/) → 开通 → **发信域名**（DNS 验证）→ **发信地址** → **设置 SMTP 密码**。

**与 Pro 欢迎信的关系：** OTP 走本表 SMTP（Supabase 代发 `noreply@`）；欢迎信由 Worker 调 DirectMail **API**（`hello@`，Secrets `ALIYUN_DM_*`）。同属 DirectMail 产品/配额，**不是**同一条发送链路。详见产品文档 §A.3 / `docs/billing.md`。

**域名建议：** 根域 `yiveno.com` 若已挂企业邮箱 / 其它 MX，优先用子域发信（如 `mail.yiveno.com` → 发件人 `noreply@mail.yiveno.com`），避免 MX/SPF 冲突；若根域仅作品牌发信且无收信邮箱冲突，可用 `yiveno.com`。DNS 以控制台「配置」页给出的 TXT/MX/DKIM/DMARC 为准。

**noreply 与回复：** DirectMail 发信地址**通常无收件能力**（用户点 Reply 往往投递失败或无人看）。OTP 模板页脚须写明 _automated / don’t reply_，并引导 **`support@yiveno.com`**（见 magic-link HTML 草稿）。不要把用户支持期望绑在 `noreply@…` 上。

未配好 Email/SMTP 时，邮箱发码主按钮（en：_Email me a code_）会失败；Google / Microsoft 不受影响。

---

## 关键代码路径

| 面                    | 路径                                                    | 职责                                                           |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
| 官网登录 UI           | `website/src/components/LoginForm.vue`                  | Email OTP + OAuth；connect 收尾                                |
| 官网 Auth API         | `website/src/services/auth.ts`                          | `signInWithOAuth` / `signInWithEmailOtp` / `verifyEmailOtp`    |
| 邮箱格式              | `website/src/services/auth-email.ts`                    | 校验 / 规范化                                                  |
| OAuth·magic link 回调 | `website/src/components/AuthCallback.vue`               | setSession / exchangeCode → 设备注册并交接                     |
| 设备注册              | `worker/src/services/auth/device-register.ts`           | 签发 `ydt_` device token；软上限 20                            |
| 安装级试用令牌        | `worker/.../issue-trial-token.ts` + `trial-token-kv.ts` | `POST /api/auth/trial-token`；`ytt_`；仅 AI hosted/embed/quota |
| ~~统一绑定 OTP~~      | —（C2 删除）                                            | 登录改走官网 `/login` Connect                                  |
| ~~匿名转正 promote~~  | —（C2 删除）                                            | —                                                              |
| 存量匿名超期清理      | `worker/.../anonymous-cleanup.ts` + scheduled handler   | 周日 cron；90 天；默认 dry-run；每轮 ≤500（ADR-028 清理条款）  |
| 设备列表/改名/撤销    | `worker/.../device-token-kv.ts` + `/api/auth/devices*`  | 扩展 Settings：`deviceAuth`；官网 JWT 仅非扩展面               |
| 官网 register+handoff | `website/.../register-device-from-website.ts` + handoff | `registerAndHandoffDeviceToExtension`                          |
| 扩展接收并写入        | `extension/.../external-auth-handoff.ts`                | 写入 `yiveno:device_session`；**不**发起 OAuth                 |

---

## 环境变量（相关）

见 `docs/ENVIRONMENT.md`。

- 官网：`PUBLIC_SUPABASE_URL` / `PUBLIC_SUPABASE_ANON_KEY`
- 遗留 Worker OAuth（非主路径）：`AUTH_GOOGLE_*` / `AUTH_MICROSOFT_*` / `JWT_SECRET` / `REDIRECT_URI_ALLOWLIST`

---

## 常见问题

### Q: 为什么不在扩展里弹 Google 登录？

A: 产品规定官网为唯一用户向登录壳；扩展只接收**交接写入**的 device token（避免 chrome.identity 主路径与双会话契约冲突）。

### Q: 中国用户怎么登录？

A: 用 **Email OTP**（可达邮箱）。Google / Microsoft 在大陆常不可用，仍保留给海外用户。

### Q: 同一邮箱先 Google 再 Email 会怎样？

A: **自动关联（Automatic linking）默认始终开启，Dashboard 没有开关可关**（官方文档 + 社区确认）。同一**已验证**邮箱的 Google / Email OTP / Microsoft 会落到**同一个** `auth.users` 行。Dashboard 里能看到的是 **Allow manual linking**（`GOTRUE_SECURITY_MANUAL_LINKING_ENABLED` / 本地 `enable_manual_linking`）——那是给**不同邮箱**在已登录态用 `linkIdentity()` 手动绑身份用的，与「同邮箱自动合并」无关；本仓默认关、产品面也不做跨 provider 人工合并 UI。

### Q: 设备注册 / 反向接通为什么有时要求 email？

A: **官网→扩展** `device-register`（`website_connect`）要求已登录官网会话（正式账号）。**扩展→官网反铸已下线**（批 B）。未登录云 AI 走安装级试用令牌，不经 website-session。

---

## 设备注册并交接（官网 → 扩展）

> **范围：** 已有**官网**登录会话之后，如何签发 **device token** 并写入扩展本机。  
> **不含：** Turnstile / OTP / OAuth 建官网会话；登录迁移门闸；Pro 云同步；官网退出踢扩展（新产品路径**不**踢）。  
> **安全铁律：** **禁止**把官网 refresh 塞进扩展；Connect ≠ Sign in；device token / 作废票 / 官网 access **勿混**；UI 桥 **禁止**传 token（ADR-019）。  
> **已退役：** 单活跃租约 / 409 挤掉 / `YIVENO_AUTH_SESSION_HANDOFF` 传 Supabase 会话；旧 `POST /api/auth/extension-session` → **410**。

### 读图名词（业内通用 vs 本仓专有）

| 说法                     | 归类                                   | 含义                                                                  |
| ------------------------ | -------------------------------------- | --------------------------------------------------------------------- |
| **OTP / OAuth / Bearer** | 业内                                   | 邮箱一次性码；第三方登录；HTTP `Authorization: Bearer …`              |
| **幂等**                 | 业内                                   | 扩展已是同一用户则不再注册                                            |
| **Turnstile**            | **产品名**（Cloudflare）               | 官网发码前人机验证；**不是**鉴权步骤名                                |
| **设备注册**             | **本仓步骤**                           | Worker `POST /api/auth/device-register` 签发 `ydt_` opaque token      |
| **交接（handoff）**      | **本仓协议步骤**                       | 官网把 device 载荷交给扩展（`YIVENO_AUTH_DEVICE_HANDOFF`）            |
| **探测登录态**           | **本仓消息**（`STATUS_PROBE`）         | 官网问扩展是否已登录 / 哪位用户；兼唤醒 SW                            |
| **作废票**               | **本仓字段**（`uninstallRevokeToken`） | payload=`{userId,deviceId}`；卸载或 handoff 失败时撤该设备；≠ refresh |
| **静默并库**             | **本仓禁语**（旧 absorb）              | 登录后偷偷并入本机摘录——**已禁止**                                    |
| **接通参数**             | **本仓 URL**（`connect_extension=1`）  | 标记「这次登录是为了接通扩展」                                        |
| **UI 桥**                | **本仓**（ADR-019）                    | 同浏览器官网页↔扩展编排；**禁止**传 token                             |

凭证分工：

| 凭证                          | 谁持有                       | 用途                                            |
| ----------------------------- | ---------------------------- | ----------------------------------------------- |
| 官网 `access_token`           | 官网 Supabase 会话           | Worker `device-register` Bearer；**不**写入扩展 |
| 扩展 `deviceToken`（`ydt_`）  | 扩展 `yiveno:device_session` | 调 Worker `deviceAuth`；多设备可并存（上限 20） |
| 作废票 `uninstallRevokeToken` | 注册响应 → 卸载 URL / 回滚   | 一次性撤该 `deviceId`；**不是** refresh         |
| UI 桥 Port 消息               | 同浏览器编排                 | **禁止**传任何 token（ADR-019）                 |

<!-- diagram: id=auth.extension-session-mint-handoff kind=flowchart status=implemented -->

```mermaid
flowchart TD
  Start([需要把官网账号接到扩展]) --> Entry{入口?}

  Entry -->|扩展 Sign in| OpenLogin[打开登录页<br/>带接通扩展参数]
  OpenLogin --> WebLogin[用户 OTP/OAuth → 官网已登录]
  WebLogin --> RegGate

  Entry -->|扩展 Connect<br/>官网已登录| ExtSess{扩展本地是否已有设备会话?}
  ExtSess -->|是同用户| IdemOk[直接成功 · 幂等 · 不再注册]
  ExtSess -->|否| PortQ{同浏览器 UI 桥有应答?}
  PortQ -->|有| Bridge[桥消息请官网页发起接通<br/>不传 token]
  PortQ -->|无| OpenAcct[打开账户页<br/>带接通扩展参数]
  Bridge --> RegGate
  OpenAcct --> RegGate

  RegGate{{进入设备注册并交接<br/>须临时接通标记}}
  RegGate --> Probe[探测扩展登录态]
  Probe --> SameUser{扩展已是同一用户?}
  SameUser -->|是| SkipReg[跳过注册 · 清临时标记]
  SameUser -->|否| RegReq[POST device-register<br/>官网 access 作 Bearer]
  RegReq --> RegRes{结果?}
  RegRes -->|失败 / 达上限 20| NoHandoff[不交接]
  RegRes -->|成功| Tokens[得到 deviceToken + deviceId<br/>及可选作废票]
  Tokens --> Handoff[YIVENO_AUTH_DEVICE_HANDOFF]
  Handoff --> HofOk{成功且用户一致?}
  HofOk -->|是| Write[写入 yiveno:device_session<br/>禁止静默并库]
  HofOk -->|否| Rollback[device-revoke-self / 作废票回滚]

  NotePure[纯官网登录<br/>无接通参数 → 不进本图]
  Start -.-> NotePure
```

**入口对照（勿混）：**

| 入口       | 代码路径                                                      | 何时用                                     |
| ---------- | ------------------------------------------------------------- | ------------------------------------------ |
| Sign in    | `AUTH_SIGN_IN` → `/login?connect_extension=1`                 | 扩展**未**登录；须用户在官网完成 OTP/OAuth |
| Connect    | `AUTH_CONNECT_WEBSITE` → UI 桥或 `/login?connect_extension=1` | 官网**已**登录；**禁止**先开登录壳         |
| 纯官网登录 | `/login` 无接通参数                                           | **不**注册、**不**改扩展设备               |

**故意不画：** 登录迁移三选一；卸载落地页全时序。（扩展→官网 website-session / 官网账户页 Devices：批 B 已删，勿再画）

---

## 登录迁移门闸（无主摘录 · ADR-018）

> **范围：** 扩展**已**绑定账号之后，如何识别「未登录期间写在本地档的摘录」，以及用户 Import / Export / Delete 对归属的后果。  
> **不含：** 上节「设备注册并交接」；**静默并库**（旧称 absorb，**已拆除**）；外账号脏数据清理（Settings 旁路）；云同步对齐（ADR-017 · `sync.excerpt-cloud-pro-gate`）。  
> **无主定义（代码 = Normative）：** 仅本地档 `localProfileId` 上的 `text_excerpt`（盘点看未软删；Export/Delete 可含软删）；**不**扫描其它账号桶。

**读图小词：**

| 说法       | 含义                                                             |
| ---------- | ---------------------------------------------------------------- |
| **本地档** | 未登录身份桶 `localProfileId`                                    |
| **账号桶** | 当前登录 `accountId`                                             |
| **改归属** | 把条目的 `ownerId` 从本地档改到账号（代码 `remapOwnerIdByType`） |
| **待处理** | 门闸 `pending=true`（仍有无主摘录）                              |

**触发：** Side Panel / Settings 在已登录时查询迁移状态（`GET_LOGIN_MIGRATION_STATUS`）。**不是**交接写入扩展时内联弹窗。无账号绑定、或本地档无未软删摘录 → 不弹窗。

**主弹窗关闭策略：** 不能 Esc、无关闭钮、点遮罩不关——必须三选一。**不存在**「取消 = 拒绝迁移」主按钮。

<!-- diagram: id=auth.login-migration-gate kind=flowchart status=implemented -->

```mermaid
flowchart TD
  Start[扩展已登录<br/>Side Panel / Settings 刷新] --> StatusCall[查询是否需迁移门闸]
  StatusCall -->|失败 / 异常| Silent[不弹窗 · 不阻断主界面]
  StatusCall -->|成功| Bind{已绑定账号?}
  Bind -->|否| NoGate[不弹窗]
  Bind -->|是| Scan[读取本地档条目<br/>不含已软删]
  Scan --> Exc{未软删摘录数 > 0?}
  Exc -->|否| NoGate
  Exc -->|是| Gate[强制门闸弹窗<br/>禁 Esc / 遮罩关闭<br/>展示摘录数 + 本地档书签数]

  Gate --> Imp[导入到当前账号]
  Gate --> Exp[导出备份]
  Gate --> Del[删除]

  Imp -->|成功| RemapE[摘录改归属 → 当前账号]
  Imp -->|执行失败| Err[显示错误 · 主窗不关]
  RemapE --> RemapB[同档书签一并改归属<br/>本机连续 · 不上云]
  RemapB --> DoneImp[关主窗 · 不再待处理]

  Exp -->|成功| Dump[下载 JSON<br/>含软删摘录 · 不改归属]
  Exp -->|执行失败| Err
  Dump --> Ask{删除未导入的本地副本?}
  Ask -->|保留副本| Stay[关二次确认 · 主门闸仍开<br/>仍待处理]
  Ask -->|确认删除| DelPath

  Del -->|成功| DelPath[清掉本地档全部摘录含软删<br/>保留书签]
  Del -->|执行失败| Err
  DelPath --> DoneDel[关主窗与二次确认]
  Err -.->|主窗仍开| Gate

  NoteOrphan[其它账号残留数据<br/>不进本门闸]
  Scan -.-> NoteOrphan
  NoteCloud[导入 ≠ 上云<br/>上云仍须 Pro + 同步开关]
  RemapB -.-> NoteCloud
```

**三选一后果（勿合并）：**

| 用户动作                            | 摘录归属                                   | 本地档书签                               | 弹窗                          |
| ----------------------------------- | ------------------------------------------ | ---------------------------------------- | ----------------------------- |
| **导入**                            | 本地档 → 当前账号（含软删一并改归属）      | 一并改到账号桶（本机可召回；**不上云**） | 成功关主窗                    |
| **导出**                            | **不变**；下载备份 JSON                    | 不动                                     | 主窗仍开；再问是否删除        |
| **导出 → 保留副本**                 | 仍无主                                     | 不动                                     | 主窗继续挡（仍待处理）        |
| **导出 → 确认删除** 或直接 **删除** | 本地档摘录清除（含软删）；**不做内容去重** | 保留                                     | 关窗                          |
| **失败**                            | 不变                                       | 不变                                     | 主窗不关 + 错误文案           |
| **「取消主窗」**                    | —                                          | —                                        | **未实现**（无 Esc/无关闭钮） |

账号交接成功路径只强调「禁止静默并库」；**真正弹窗**靠上述界面刷新，与上节「设备注册并交接」**分图**。
---

## 安装级试用令牌（默认未登录云 AI）

> **不是账号。** 无 userId、无同步、无 owner 桶。GoTrue 匿名账号路径已退役（C2）；额度数字不变。

| 项         | 口径                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| **签发**   | `POST /api/auth/trial-token` + `{ installId, turnstileToken }`；首次须 Turnstile；同 installId 幂等                       |
| **本机键** | `yiveno:extension_install_id`（签出不清）· `yiveno:trial_token_session`                                                   |
| **Bearer** | `ytt_` + 64 hex；扩展 `getWorkerApiAccessToken` 在无 device 时回落至此                                                    |
| **允许**   | `GET /api/ai/hosted/quota` · `POST /api/ai/hosted/complete` · `POST /api/ai/embed`（终身 500 / 1000；上线前恢复 15 / 30） |
| **拒绝**   | 同步 / MCP / Dreaming / extract / 设备 / 删号 / portal 等 → **403** `trial_token_not_allowed`                             |
| **触发**   | 云 AI 需求默认 `ensureTrialToken`                                                                                         |
| **呈现**   | Settings 使用情况：`tier=trial`；令牌失效 / 额度耗尽诚实文案 + 登录引导                                                   |

---

## 存量匿名清理（服务端残行 · 不新建）

> **清理条款仍有效**（[ADR-028](./architecture/decisions/ADR-028-anonymous-device-auth.md)）；**创建 / 试用 / 绑定**已由 C2/D 取代为安装级试用令牌 + 官网登录。  
> ~~统一绑定 OTP / promote / claim~~（原 ADR-029）**已删代码**；登录只走官网 `/login` Connect。

| 阶段     | 现行                                                            | 备注                                        |
| -------- | --------------------------------------------------------------- | ------------------------------------------- |
| **注册** | **禁止**新建 GoTrue 匿名号；`session_exchange` **已删**（批 D） | 只持久化 `yiveno:device_session`            |
| **试用** | 安装级试用令牌（上节）；额度 15 / 30 不变                       | 无 userId                                   |
| **登录** | 官网 Email OTP / OAuth → `website_connect` → device handoff     | 扩展无凭证输入面                            |
| **清理** | 周日 UTC `0 3 * * SUN`：存量 `is_anonymous` 且不活跃 ≥90 天     | 先撤 KV 再 `deleteUser`；默认 dry-run；≤500 |

**运维：** `ANON_CLEANUP_DRY_RUN` 未设或非 `'false'` = 只记日志；显式 `'false'` 才真删。

### Turnstile（现行）

| 路径             | 策略                                                              |
| ---------------- | ----------------------------------------------------------------- |
| **试用令牌签发** | Worker `TURNSTILE_SECRET_KEY` siteverify；拿不到 captcha → 不签发 |
| **官网登录 OTP** | Supabase Attack Protection 持 secret；官网只出 site token         |

---

## 相关文档

- [Yiveno 产品文档 v4.0](./product/Yiveno-产品文档-v4.0.md) §登录态对齐
- [ADR-018](./architecture/decisions/ADR-018-account-profile-data-isolation.md)
- [ADR-019](./architecture/decisions/ADR-019-website-extension-ui-bridge.md)
- [ADR-028](./architecture/decisions/ADR-028-anonymous-device-auth.md)（**部分取代**：device + 清理仍有效；GoTrue 匿名试用已退役）
- [ADR-029](./architecture/decisions/ADR-029-unified-bind-otp.md)（**已取代**：统一绑定 OTP 已删；登录走官网）
- [ENVIRONMENT](./ENVIRONMENT.md)
- [图表 registry](./diagrams/registry.json) · `auth.login-migration-gate`（旧 `auth.extension-session-mint-handoff` 图语义已过时；以本节「设备注册并交接」为准）
- 设备 token 规格：[`docs/device-token-design.md`](./device-token-design.md)
