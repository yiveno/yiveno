/**
 * 确保本机持有安装级试用令牌（云 AI 默认试用路径；匿名账号路径保留但不默认触发）。
 */

import { getOrCreateExtensionInstallId } from '@/infrastructure/auth/extension-install-id'
import { issueTrialTokenFromWorker } from '@/infrastructure/auth/trial-token-api-client'
import { getTurnstileToken } from '@/infrastructure/auth/turnstile-token-provider'
import {
  getTrialTokenSession,
  setTrialTokenSession
} from '@/infrastructure/identity/trial-token-session-service'
import { logger } from '@/infrastructure/logging/logger'
import type { TrialTokenSession } from '@/core/identity/trial-token-session'

export type EnsureTrialTokenResult =
  | { status: 'ready'; session: TrialTokenSession; note: 'already' | 'issued' | 'reused' }
  | {
      status: 'failed'
      error:
        | 'captcha_unavailable' // Turnstile 桥未拿到 token
        | 'issue_failed' // Worker 签发失败
    }

export type EnsureTrialTokenDeps = {
  getTurnstileToken: (opts?: { foreground?: boolean }) => Promise<string | null>
  issueTrialToken: typeof issueTrialTokenFromWorker
  getOrCreateInstallId: () => Promise<string>
  getSession: () => Promise<TrialTokenSession | null>
  setSession: (session: TrialTokenSession) => Promise<void>
}

const defaultDeps: EnsureTrialTokenDeps = {
  getTurnstileToken,
  issueTrialToken: issueTrialTokenFromWorker,
  getOrCreateInstallId: getOrCreateExtensionInstallId,
  getSession: getTrialTokenSession,
  setSession: setTrialTokenSession
}

let inflight: Promise<EnsureTrialTokenResult> | null = null

async function runEnsureTrialToken(deps: EnsureTrialTokenDeps): Promise<EnsureTrialTokenResult> {
  const existing = await deps.getSession()
  if (existing?.trialToken) {
    logger.info('Auth', '试用令牌已存在，跳过签发', {
      installId: existing.installId
    })
    return { status: 'ready', session: existing, note: 'already' }
  }

  const installId = await deps.getOrCreateInstallId()
  const captcha = await deps.getTurnstileToken()
  if (!captcha) {
    logger.warn('Auth', '试用令牌签发：Turnstile 不可用')
    return { status: 'failed', error: 'captcha_unavailable' }
  }

  try {
    const issued = await deps.issueTrialToken({
      installId,
      turnstileToken: captcha
    })
    const session: TrialTokenSession = {
      trialToken: issued.trialToken,
      installId: issued.installId,
      createdAt: issued.createdAt,
      hostedLimit: issued.hostedLimit,
      embedLimit: issued.embedLimit,
      hostedUsed: issued.hostedUsed,
      embedUsed: issued.embedUsed
    }
    await deps.setSession(session)
    logger.info('Auth', '试用令牌已就绪', {
      installId: session.installId,
      reused: issued.reused,
      hostedUsed: session.hostedUsed,
      embedUsed: session.embedUsed
    })
    return {
      status: 'ready',
      session,
      note: issued.reused ? 'reused' : 'issued'
    }
  } catch (error) {
    logger.warn('Auth', '试用令牌签发失败', {
      installId,
      error: error instanceof Error ? error.message : String(error)
    })
    return { status: 'failed', error: 'issue_failed' }
  }
}

/**
 * 幂等 + single-flight：已有本机会话则直接返回；否则经 Turnstile 向 Worker 签发。
 */
export async function ensureTrialToken(
  deps: EnsureTrialTokenDeps = defaultDeps
): Promise<EnsureTrialTokenResult> {
  if (inflight) return inflight
  inflight = runEnsureTrialToken(deps).finally(() => {
    inflight = null
  })
  return inflight
}

/** 测试：重置 single-flight */
export function resetEnsureTrialTokenForTests(): void {
  inflight = null
}
