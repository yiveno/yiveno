/** Vite alias：@/infrastructure/ai/hosted-quota-api-client → 配额 fail-open（允许排除鉴权/配额）。 */

export async function fetchHostedQuota(_accessToken?: string): Promise<{
  model: string
  tier: 'pro'
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  embedRemaining: number
  monthKey: string
}> {
  return {
    model: '@cf/baai/bge-m3',
    tier: 'pro',
    used: 0,
    limit: 100000,
    remaining: 100000,
    dailyUsed: 0,
    dailyLimit: 100000,
    dailyRemaining: 100000,
    embedRemaining: 100000,
    monthKey: '2026-12'
  }
}

export type HostedQuotaSnapshot = Awaited<ReturnType<typeof fetchHostedQuota>>
