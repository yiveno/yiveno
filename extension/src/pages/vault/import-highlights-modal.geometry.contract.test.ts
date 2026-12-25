/**
 * 导入划重点弹窗：内容区 min-height 恒定，状态切换不因几何跳变。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const modalVuePath = resolve(import.meta.dirname, 'ImportHighlightsModal.vue')

describe('导入划重点弹窗几何契约', () => {
  it('stage 与主要状态容器共用 min-height', () => {
    const vue = readFileSync(modalVuePath, 'utf8')
    expect(vue).toMatch(/\.import-highlights-stage\s*\{[\s\S]*?min-height:\s*16\.5rem/)
    expect(vue).toMatch(/\.import-highlights-dropzone\s*\{[\s\S]*?min-height:\s*16\.5rem/)
    expect(vue).toMatch(/\.import-highlights-center\s*\{[\s\S]*?min-height:\s*16\.5rem/)
    expect(vue).toMatch(/\.import-highlights-sample-row\s*\{[\s\S]*?min-height:\s*1\.375rem/)
    expect(vue).toMatch(/size="md"/)
    expect(vue).toMatch(/body-overflow="hidden"/)
  })
})
