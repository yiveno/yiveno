import { describe, expect, it } from 'vitest'

import {
  DEFAULT_INTERFACE_ANIMATION_PREFERENCE,
  parseInterfaceAnimationPreference,
  resolveInterfaceAnimationEnabled
} from '@/core/settings/interface-animation'

describe('interface-animation', () => {
  it('parse：合法三档；非法 / 缺省回落 system', () => {
    expect(parseInterfaceAnimationPreference('system')).toBe('system')
    expect(parseInterfaceAnimationPreference('on')).toBe('on')
    expect(parseInterfaceAnimationPreference('off')).toBe('off')
    expect(parseInterfaceAnimationPreference(undefined)).toBe(
      DEFAULT_INTERFACE_ANIMATION_PREFERENCE
    )
    expect(parseInterfaceAnimationPreference(null)).toBe('system')
    expect(parseInterfaceAnimationPreference('yes')).toBe('system')
    expect(parseInterfaceAnimationPreference(1)).toBe('system')
  })

  it('判定矩阵：system/on/off × 减动效开/关', () => {
    expect(resolveInterfaceAnimationEnabled('system', false)).toBe(true)
    expect(resolveInterfaceAnimationEnabled('system', true)).toBe(false)
    expect(resolveInterfaceAnimationEnabled('on', false)).toBe(true)
    expect(resolveInterfaceAnimationEnabled('on', true)).toBe(true)
    expect(resolveInterfaceAnimationEnabled('off', false)).toBe(false)
    expect(resolveInterfaceAnimationEnabled('off', true)).toBe(false)
  })
})
