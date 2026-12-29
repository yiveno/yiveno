/**
 * 测试辅助：恢复真实 `require-pro-user` 导出。
 *
 * Bun 的 `mock.module` 会跨文件/随机顺序残留；`mock.restore()` 不能还原该模块。
 * 用 query 旁路 mock 注册表加载真实实现，再挂回同一模块路径。
 */

import { mock } from 'bun:test'

/** 与 handlers/routes 测试里 mock.module 使用的相对路径解析到同一绝对模块 */
const REQUIRE_PRO_USER_SPEC = '../services/ai/require-pro-user'

/**
 * 用例级恢复 Pro 门禁真实实现，避免其它文件 `mock.module(... => true)` 污染 MCP 等门禁断言。
 */
export async function restoreRequireProUserModule(): Promise<void> {
  const real = await import(
    `../services/ai/require-pro-user.ts?yiveno_restore=${Date.now()}-${Math.random()}`
  )
  // mock.module 同步返回 void；显式 void 满足 no-floating-promises 类型
  void mock.module(REQUIRE_PRO_USER_SPEC, () => ({
    isActiveProUser: real.isActiveProUser,
    resolveActiveProAccess: real.resolveActiveProAccess,
    isProFromSubscriptionProjection: real.isProFromSubscriptionProjection
  }))
}
