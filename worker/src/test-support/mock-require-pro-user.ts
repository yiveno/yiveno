/**
 * 测试辅助：统一 mock require-pro-user（含 resolveActiveProAccess）。
 * Bun mock.module 替换整模块，只导出 isActiveProUser 会导致额度路径缺 resolve。
 */

export type MockProAccess = {
  isPro: boolean
  currentPeriodStart?: string | null
  currentPeriodEnd?: string | null
}

/** 供 mock.module('../services/ai/require-pro-user', () => mockRequireProUser(...)) */
export function mockRequireProUser(access: boolean | MockProAccess): {
  isActiveProUser: () => Promise<boolean>
  resolveActiveProAccess: () => Promise<{
    isPro: boolean
    currentPeriodStart: string | null
    currentPeriodEnd: string | null
  }>
  isProFromSubscriptionProjection: () => boolean
} {
  const resolved: MockProAccess = typeof access === 'boolean' ? { isPro: access } : access
  const isPro = resolved.isPro
  const currentPeriodStart = isPro ? (resolved.currentPeriodStart ?? null) : null
  const currentPeriodEnd = isPro ? (resolved.currentPeriodEnd ?? null) : null
  return {
    isActiveProUser: async () => isPro,
    resolveActiveProAccess: async () => ({
      isPro,
      currentPeriodStart,
      currentPeriodEnd
    }),
    isProFromSubscriptionProjection: () => isPro
  }
}
