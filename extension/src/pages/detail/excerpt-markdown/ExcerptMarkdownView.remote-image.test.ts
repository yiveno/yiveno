/**
 * 摘录排版：远程图片未入库占位（无 img、无第三方请求属性）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'
import ExcerptMarkdownView from '@/pages/detail/excerpt-markdown/ExcerptMarkdownView.vue'

type MountResult = { app: App; root: HTMLElement }

const mounts: MountResult[] = []
const here = dirname(fileURLToPath(import.meta.url))

function mountView(source: string): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(ExcerptMarkdownView, { source })
  app.mount(root)
  mounts.push({ app, root })
  return { app, root }
}

beforeEach(() => {
  setUiLocaleCatalogForTests('en', {
    detail_excerpt_image_not_saved: { message: 'Image not saved yet' },
    detail_excerpt_view_original_image: { message: 'View original image' },
    detail_excerpt_open_image_source: { message: 'Open source' },
    detail_excerpt_untitled_image: { message: 'Untitled image' }
  })
})

afterEach(() => {
  for (const m of mounts.splice(0)) {
    m.app.unmount()
    m.root.remove()
  }
  setUiLocaleCatalogForTests('en', null)
})

describe('ExcerptMarkdownView · 远程图片占位', () => {
  it('独立远程图片渲染为块级占位：状态 / alt / 主机 / 查看原图；无 img', async () => {
    const { root } = mountView('![diagram of cats](https://cdn.example.com/a.png)')
    await nextTick()

    expect(root.querySelectorAll('img')).toHaveLength(0)
    expect(root.querySelector('.ex-md-img-ph--block')).toBeTruthy()
    expect(root.textContent).toContain('Image not saved yet')
    expect(root.textContent).toContain('diagram of cats')
    expect(root.textContent).toContain('cdn.example.com')
    expect(root.textContent).toContain('View original image')
    expect(root.textContent).not.toContain('Open source')

    const action = root.querySelector<HTMLAnchorElement>('.ex-md-img-ph__action')
    expect(action?.getAttribute('href')).toBe('https://cdn.example.com/a.png')
    expect(root.innerHTML).not.toMatch(/\ssrc=["']https?:/i)
  })

  it('外层链接不同地址 → 两个动作', async () => {
    const { root } = mountView(
      '[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/post)'
    )
    await nextTick()
    const hrefs = [...root.querySelectorAll<HTMLAnchorElement>('.ex-md-img-ph__action')].map(a =>
      a.getAttribute('href')
    )
    expect(hrefs).toEqual(['https://cdn.example.com/a.png', 'https://cdn.example.com/post'])
    expect(root.textContent).toContain('View original image')
    expect(root.textContent).toContain('Open source')
  })

  it('相邻同主机来源行合并，不再单独出现重复域名段落', async () => {
    const src = [
      '![chart](https://files.oaiusercontent.com/img.png)',
      '',
      '[files.oaiusercontent.com](https://files.oaiusercontent.com/img.png)'
    ].join('\n')
    const { root } = mountView(src)
    await nextTick()
    expect(root.querySelectorAll('.ex-md-img-ph--block')).toHaveLength(1)
    expect(root.querySelectorAll('.ex-md-p')).toHaveLength(0)
    expect(root.querySelectorAll('img')).toHaveLength(0)
  })

  it('行内图片为紧凑占位，不生成块级占位', async () => {
    const { root } = mountView('See ![tiny](https://cdn.example.com/t.png) here.')
    await nextTick()
    expect(root.querySelector('.ex-md-img-ph--block')).toBeNull()
    expect(root.querySelector('.ex-md-img-ph--inline')).toBeTruthy()
    expect(root.querySelector('p.ex-md-p')).toBeTruthy()
    expect(root.textContent).toContain('See')
    expect(root.textContent).toContain('here.')
    expect(root.querySelectorAll('img')).toHaveLength(0)
  })

  it('空 alt / 超长 alt / 不安全协议', async () => {
    const empty = mountView('![](https://cdn.example.com/a.png)')
    await nextTick()
    expect(empty.root.textContent).toContain('Untitled image')

    const longAlt = 'A'.repeat(240)
    const long = mountView(`![${longAlt}](https://cdn.example.com/a.png)`)
    await nextTick()
    const altEl = long.root.querySelector('.ex-md-img-ph__alt')
    expect(altEl).toBeTruthy()
    expect(altEl!.textContent).toBe(longAlt)
    const frame = long.root.querySelector('.ex-md-img-ph__frame')
    expect(frame?.getAttribute('aria-label') || frame?.getAttribute('title') || '').toContain(
      longAlt
    )
    const css = readFileSync(resolve(here, 'excerpt-markdown.css'), 'utf8')
    expect(css).toMatch(/\.ex-md-img-ph__alt\s*\{[\s\S]*line-clamp:\s*2/)

    const unsafe = mountView('![bad](javascript:alert(1))')
    await nextTick()
    expect(unsafe.root.querySelectorAll('img')).toHaveLength(0)
    expect(unsafe.root.querySelectorAll('a.ex-md-img-ph__action')).toHaveLength(0)
    expect(unsafe.root.innerHTML).not.toMatch(/href=["']javascript:/i)
  })

  it('原文视图与复制原文不经占位投影（PlainView / Detail 仍绑 selectedText）', () => {
    const plain = readFileSync(resolve(here, 'ExcerptPlainView.vue'), 'utf8')
    expect(plain).not.toContain('projectRemoteImages')
    expect(plain).not.toContain('ex-md-img-ph')
    expect(plain).toContain('props.source')

    const detail = readFileSync(resolve(here, '../Detail.vue'), 'utf8')
    expect(detail).toContain('copySelectedTextOriginal')
    expect(detail).toContain('excerpt.payload.selectedText')
    expect(detail).toContain("excerptViewMode === 'original'")
  })
})
