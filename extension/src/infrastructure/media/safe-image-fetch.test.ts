import { describe, expect, it, vi } from 'vitest'

import { safeFetchImageBytes } from '@/infrastructure/media/safe-image-fetch'
import { makeTinyPngBytes } from '@/infrastructure/media/image-fixtures'

describe('safeFetchImageBytes', () => {
  it('拒绝 127.0.0.1（不发请求）', async () => {
    const fetchImpl = vi.fn()
    const result = await safeFetchImageBytes('https://127.0.0.1/a.png', { fetchImpl })
    expect(result).toEqual({ ok: false, failureCode: 'private_host' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('http 在抓取层默认拒绝', async () => {
    const fetchImpl = vi.fn()
    const result = await safeFetchImageBytes('http://cdn.example.com/a.png', { fetchImpl })
    expect(result).toEqual({ ok: false, failureCode: 'unsupported_protocol' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('allowHttp 时放行 http 并抓取', async () => {
    const bytes = Uint8Array.from(makeTinyPngBytes())
    const fetchImpl = vi.fn(async () => new Response(new Blob([bytes]), { status: 200 }))
    const result = await safeFetchImageBytes('http://cdn.example.com/a.png', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      allowHttp: true
    })
    expect(result.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalled()
  })

  it('流式累计超 15MB → size_exceeded', async () => {
    const chunk = new Uint8Array(1024 * 1024) // 1MB
    let reads = 0
    const fetchImpl = vi.fn(async () => {
      return new Response(
        new ReadableStream({
          pull(controller) {
            reads += 1
            if (reads <= 16) {
              controller.enqueue(chunk)
            } else {
              controller.close()
            }
          }
        }),
        { status: 200 }
      )
    })
    const result = await safeFetchImageBytes('https://cdn.example.com/big.png', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      maxBytes: 15 * 1024 * 1024
    })
    expect(result).toEqual({ ok: false, failureCode: 'size_exceeded' })
  })

  it('401 → auth_required；404 → gone', async () => {
    const r401 = await safeFetchImageBytes('https://cdn.example.com/a.png', {
      fetchImpl: (async () => new Response('', { status: 401 })) as unknown as typeof fetch
    })
    expect(r401).toEqual({ ok: false, failureCode: 'auth_required' })

    const r404 = await safeFetchImageBytes('https://cdn.example.com/a.png', {
      fetchImpl: (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    })
    expect(r404).toEqual({ ok: false, failureCode: 'gone' })
  })

  it('成功抓取小 PNG', async () => {
    const bytes = Uint8Array.from(makeTinyPngBytes())
    const result = await safeFetchImageBytes('https://cdn.example.com/a.png', {
      fetchImpl: (async () =>
        new Response(new Blob([bytes]), { status: 200 })) as unknown as typeof fetch
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.bytes.byteLength).toBe(bytes.byteLength)
    }
  })
})
