import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

describe('useVoiceInputMeter', () => {
  it('无共享流：氛围态 ambientOnly，且不调用 getUserMedia', async () => {
    const getUserMedia = vi.fn()
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia }
    })
    vi.stubGlobal(
      'requestAnimationFrame',
      (cb: FrameRequestCallback) =>
        window.setTimeout(() => cb(performance.now()), 16) as unknown as number
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      window.clearTimeout(id)
    })

    const { useVoiceInputMeter } = await import('@/pages/sidepanel/use-voice-input-meter')
    const active = ref(true)
    const shared = ref<MediaStream | null>(null)
    const meter = useVoiceInputMeter(active, shared)
    await nextTick()
    await new Promise(resolve => {
      setTimeout(resolve, 50)
    })

    expect(getUserMedia).not.toHaveBeenCalled()
    expect(meter.ambientOnly.value).toBe(true)
    expect(meter.barLevels.value).toHaveLength(9)

    active.value = false
  })

  it('共享流就绪：挂上分析器后 ambientOnly=false', async () => {
    const track = { stop: vi.fn() }
    const stream = {
      getAudioTracks: () => [track],
      getTracks: () => [track]
    } as unknown as MediaStream

    class FakeAnalyser {
      fftSize = 512
      smoothingTimeConstant = 0
      disconnect = vi.fn()
      getByteTimeDomainData = (data: Uint8Array) => {
        data.fill(128)
      }
    }
    class FakeAudioContext {
      state = 'running'
      resume = vi.fn(async () => undefined)
      close = vi.fn(async () => undefined)
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }))
      createAnalyser = vi.fn(() => new FakeAnalyser())
    }

    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal(
      'requestAnimationFrame',
      (cb: FrameRequestCallback) =>
        window.setTimeout(() => cb(performance.now()), 16) as unknown as number
    )
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      window.clearTimeout(id)
    })

    const { useVoiceInputMeter } = await import('@/pages/sidepanel/use-voice-input-meter')
    const active = ref(true)
    const shared = ref<MediaStream | null>(stream)
    const meter = useVoiceInputMeter(active, shared)
    await nextTick()
    await new Promise(resolve => {
      setTimeout(resolve, 40)
    })

    expect(meter.ambientOnly.value).toBe(false)
    active.value = false
    await nextTick()
    // 释放分析器时不 stop 共享流轨道（由听写会话持有）
    expect(track.stop).not.toHaveBeenCalled()
  })
})
