import { describe, expect, test } from 'bun:test'

import type { Env } from '../../types/env'
import { resolveAiChatProvider } from './ai-chat-provider'
import { AiProviderError } from './ai-provider-error'

function env(overrides: Record<string, unknown> = {}): Env {
  return {
    DEEPINFRA_API_KEY: 'deepinfra-test-key',
    CF_AIG_RUN_TOKEN: 'cf-aig-test-token',
    AI_GATEWAY_ACCOUNT_ID: 'acc-test',
    AI_GATEWAY_ID: 'yiveno',
    ...overrides
  } as unknown as Env
}

describe('resolveAiChatProvider', () => {
  test('默认 / 空 / deepinfra → deepinfra adapter', () => {
    expect(resolveAiChatProvider(env()).id).toBe('deepinfra')
    expect(resolveAiChatProvider(env({ AI_PROVIDER: '' })).id).toBe('deepinfra')
    expect(resolveAiChatProvider(env({ AI_PROVIDER: 'DeepInfra' })).id).toBe('deepinfra')
  })

  test('deepseek → deepseek adapter（回滚）', () => {
    expect(resolveAiChatProvider(env({ AI_PROVIDER: 'deepseek' })).id).toBe('deepseek')
    expect(resolveAiChatProvider(env({ AI_PROVIDER: 'DeepSeek' })).id).toBe('deepseek')
  })

  test('gateway-compat → gateway compat adapter', () => {
    expect(resolveAiChatProvider(env({ AI_PROVIDER: 'gateway-compat' })).id).toBe('gateway-compat')
    expect(resolveAiChatProvider(env({ AI_PROVIDER: 'Gateway-Compat' })).id).toBe('gateway-compat')
  })

  test('未知 provider 抛 AiProviderError(misconfigured)', () => {
    try {
      resolveAiChatProvider(env({ AI_PROVIDER: 'openai' }))
      expect.unreachable('应抛错')
    } catch (err) {
      expect(err).toBeInstanceOf(AiProviderError)
      const e = err as AiProviderError
      expect(e.kind).toBe('misconfigured')
      expect(e.message).toBe('ai_provider_unsupported:openai')
    }
  })
})
