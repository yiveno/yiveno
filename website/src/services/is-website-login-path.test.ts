import { describe, expect, it } from 'vitest'

import { isWebsiteLoginPath } from './is-website-login-path'

describe('isWebsiteLoginPath', () => {
  it('识别 /login 与子路径', () => {
    expect(isWebsiteLoginPath('/login')).toBe(true)
    expect(isWebsiteLoginPath('/login/')).toBe(true)
    expect(isWebsiteLoginPath('/login/extra')).toBe(true)
  })

  it('其它路径为 false', () => {
    expect(isWebsiteLoginPath('/')).toBe(false)
    expect(isWebsiteLoginPath('/account')).toBe(false)
    expect(isWebsiteLoginPath('/login-now')).toBe(false)
    expect(isWebsiteLoginPath('')).toBe(false)
  })
})
