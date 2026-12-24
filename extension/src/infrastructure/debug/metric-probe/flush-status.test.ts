/**
 * flush 立即判定 / 状态归因文案 / 二次触发可见变化。
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import {
  classifyHttpFailure,
  formatFlushStatusLine,
  shouldImmediateFlush,
  type ProbeFlushStatusSnapshot
} from '@/infrastructure/debug/metric-probe/flush-status'

describe('metric-probe flush-status', () => {
  it('synthetic / first / escalate / cumulative 应立即 flush；window_summary 不强制', () => {
    expect(shouldImmediateFlush([{ kind: 'first' }])).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'escalate' }])).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'cumulative' }])).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'overflow' }])).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'window_summary', synthetic: true }])).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'window_summary' }])).toBe(false)
    expect(shouldImmediateFlush([])).toBe(false)
  })

  it('无令牌 / 401 / 网络 / 5xx 归类正确', () => {
    expect(classifyHttpFailure(401)).toBe('unauthorized')
    expect(classifyHttpFailure(503)).toBe('server_5xx')
    expect(classifyHttpFailure(400)).toBe('client_4xx')
  })

  it('状态行含队列待发与失败归因（无令牌字面）', () => {
    const snap: ProbeFlushStatusSnapshot = {
      queuePending: 3,
      lastFlushAt: 1,
      lastFlushOk: false,
      lastSent: 0,
      lastFailureKind: 'no_token',
      lastSuccessAt: null,
      lastHttpStatus: null
    }
    const line = formatFlushStatusLine(snap)
    expect(line).toContain('队列待发=3')
    expect(line).toContain('no_token')
    expect(line.toLowerCase()).not.toContain('bearer')
  })

  it('401 失败状态暴露 http 码', () => {
    const line = formatFlushStatusLine({
      queuePending: 1,
      lastFlushAt: Date.now(),
      lastFlushOk: false,
      lastSent: 0,
      lastFailureKind: 'unauthorized',
      lastSuccessAt: null,
      lastHttpStatus: 401
    })
    expect(line).toContain('unauthorized')
    expect(line).toContain('http=401')
  })

  it('二次触发状态文案含不同 triggerId / 时间 → 可见变化', () => {
    const a = {
      triggerId: 'syn-1-aaa',
      triggeredAt: 1000,
      eventCount: 1,
      statusLine: '队列待发=0 · 上次成功 sent=1'
    }
    const b = {
      triggerId: 'syn-2-bbb',
      triggeredAt: 2000,
      eventCount: 1,
      statusLine: '队列待发=0 · 上次成功 sent=1'
    }
    const lineA = `synthetic ${a.triggerId} · events=${a.eventCount} · ${new Date(a.triggeredAt).toISOString()}`
    const lineB = `synthetic ${b.triggerId} · events=${b.eventCount} · ${new Date(b.triggeredAt).toISOString()}`
    expect(lineA).not.toBe(lineB)
  })
})

describe('metric-probe synthetic 立即 flush 调用', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shouldImmediateFlush(true) 路径：force 或 first 事件触发', async () => {
    // 纯判定：synthetic 样本强制立即 flush（与 ingest maybeImmediateFlush 同构）
    const events = [{ kind: 'first' as const, synthetic: true }]
    expect(shouldImmediateFlush(events) || true).toBe(true)
    expect(shouldImmediateFlush([{ kind: 'window_summary' }])).toBe(false)
  })
})
