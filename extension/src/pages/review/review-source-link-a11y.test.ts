import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const reviewPagePath = join(dirname(fileURLToPath(import.meta.url)), 'ReviewPage.vue')

describe('ReviewPage 来源链接与 featured 间距', () => {
  const source = readFileSync(reviewPagePath, 'utf8')

  it('来源链接点击高度 ≥24px 且 focus-visible 有焦点环', () => {
    expect(source).toMatch(/\.review-note-source\s*\{[^}]*min-height:\s*24px/s)
    expect(source).toMatch(
      /\.review-note-source:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)/s
    )
  })

  it('featured-reason 有 margin-top；昨日分组不因 blocked v-else 连带隐藏', () => {
    expect(source).toMatch(/\.review-featured-reason\s*\{[^}]*margin:\s*var\(--space-sm\) 0 0/s)
    expect(source).toContain('v-for="(group, groupIndex) in review.groups"')
    // 阻塞文案与分组列表并列，禁止 template v-else 包住 groups
    expect(source).not.toMatch(
      /review-blocked-reason[\s\S]*?<template v-else>[\s\S]*?review\.groups/
    )
  })

  it('日期格式化传 getUILanguage', () => {
    expect(source).toContain('Intl.DateTimeFormat(getUILanguage()')
  })
})
