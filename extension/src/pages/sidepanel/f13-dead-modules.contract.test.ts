/**
 * F-13：零消费死模块×3 已删（knip 绿靠删文件；本契约防回潮）。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const EXT_SRC = resolve(import.meta.dirname, '../..')

const DEAD_MODULES = [
  'core/identity/auth-user-profile.ts',
  'pages/detail/detail-subtitle.ts',
  'pages/settings/hidden-file-input-a11y.ts'
] as const

describe('F-13 零消费死模块已删', () => {
  it.each(DEAD_MODULES)('%s 不存在', rel => {
    expect(existsSync(resolve(EXT_SRC, rel))).toBe(false)
  })
})
