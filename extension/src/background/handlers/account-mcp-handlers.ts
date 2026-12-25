/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import type { SetMcpReadOnlyResponse } from '@/core/messaging/account-sync-messages'
import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import { putMcpReadOnlyRemote } from '@/infrastructure/mcp/mcp-api-client'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { requireAccessToken } from '@/background/handlers/account-sync-shared'

export async function handleSetMcpReadOnly(enabled: boolean): Promise<SetMcpReadOnlyResponse> {
  const startedAt = flowStart('Mcp', 'SET_MCP_READ_ONLY', { enabled })
  try {
    // 与其它账户 handler 一致：优先 device token，迁移窗回退 Supabase access
    const token = await requireAccessToken()
    if (!token) {
      flowOk('Mcp', 'SET_MCP_READ_ONLY', startedAt, { reason: 'not_signed_in', enabled })
      // 真未登录仅本机门禁；云端 MCP 不可用
      return { ok: true, enabled }
    }
    const remote = await putMcpReadOnlyRemote({
      accessToken: token.accessToken,
      enabled
    })
    if (!remote.ok) {
      flowFail('Mcp', 'SET_MCP_READ_ONLY', startedAt, new Error(remote.error))
      return { ok: false, errorCode: 'MCP_REMOTE_UPDATE_FAILED', error: remote.error }
    }
    flowOk('Mcp', 'SET_MCP_READ_ONLY', startedAt, { enabled })
    return { ok: true, enabled }
  } catch (error) {
    // 401 → 既有 device_invalid 串行回迁；网络不确定不清登录
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('Mcp', 'SET_MCP_READ_ONLY', startedAt, error)
    return {
      ok: false,
      errorCode: 'MCP_REMOTE_UPDATE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 写同步进度到 runtime（失败只 warn，不拖垮同步主路径）。
 * 计数字段为本阶段原始 processed/total，禁止 continuum 折算。
 */
