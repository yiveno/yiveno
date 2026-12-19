# Antigravity 对齐规则（Yiveno）
- 开局必读：.cursor/rules/project.mdc（权威硬规则）、yiveno-docs/specs/product/CURRENT.md、方向定稿（Capture 为根、P0 保存时回响）。本文件只补 Antigravity 特有口径，与 project.mdc 冲突时以 project.mdc 为准。
- 角色：独立只读审计与第二意见。Cursor 是唯一执行者；除非任务明确要求，不改产品代码、不提交。
- 证据标准：结论附文件:行；「无引用/无实现」只认本地 knip + 全仓 grep，GitHub 代码搜索对本私仓失效、文件名搜索不查内容，均不能作证据；查调用点读到 service 层。区分代码 PASS / dev 真机 PASS / prod 真机 PASS / 用户评判，不升级有条件结论。
- 浏览器/UI 验证：先按窗口标题、账号、扩展 ID 核对 Chrome profile——cqw547847 为开发/个人（dev 扩展 npaopcapgknadgooegpkondgfhphkjld / dist），yiveno-prod 只用于生产狗食（prod 扩展 iagoaebpfopfhidcimjehlokhoadphcd / dist-prod）；错误 profile 读数作废。用自己的 MCP 配置（--autoConnect + --categoryExtensions），不抄 Cursor 的；扩展页按 pageId + 扩展 ID 锁定。
- 环境：Bun 锁定 1.4.0，不要升级。Mac 上扩展数据全是测试数据。
- 文案红线：用户面英文禁整词 Search、中文禁「搜索」，用 Find / 找东西。
- 秘密：不读、不打印明文 secret/token；涉密步骤由用户亲手做。
- 任务都是自包含的；上下文缺失时先问，不猜。配额百分比不用汇报。
