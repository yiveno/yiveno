import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  prefersReducedMotion,
  resolveScrollBehavior
} from '@/infrastructure/ui/prefers-reduced-motion'

describe('prefers-reduced-motion', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reduce 时 JS scroll behavior 改 auto', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    expect(prefersReducedMotion()).toBe(true)
    expect(resolveScrollBehavior('smooth')).toBe('auto')
  })

  it('未减动效时保留 smooth', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    expect(prefersReducedMotion()).toBe(false)
    expect(resolveScrollBehavior('smooth')).toBe('smooth')
  })
})
