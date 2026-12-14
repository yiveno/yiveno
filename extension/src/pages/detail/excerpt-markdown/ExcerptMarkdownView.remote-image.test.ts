/**
 * 摘录排版：远程图片直接渲染；失败 / 不安全协议回退占位。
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

async function triggerImgError(root: HTMLElement): Promise<void> {
  const img = root.querySelector('img')
  expect(img).toBeTruthy()
  img!.dispatchEvent(new Event('error'))
  await nextTick()
}

beforeEach(() => {
  setUiLocaleCatalogForTests('en', {
    detail_excerpt_image_not_saved: { message: 'Image not saved yet' },
    detail_excerpt_image_load_failed: { message: "Couldn't load image" },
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

describe('ExcerptMarkdownView · 远程图片渲染', () => {
  it('独立远程图片渲染 img：src / alt / lazy / async / no-referrer；无未入库文案', async () => {
    const { root } = mountView('![diagram of cats](https://cdn.example.com/a.png)')
    await nextTick()

    const img = root.querySelector<HTMLImageElement>('img.ex-md-remote-img__img')
    expect(img).toBeTruthy()
    expect(img!.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(img!.getAttribute('alt')).toBe('diagram of cats')
    expect(img!.getAttribute('loading')).toBe('lazy')
    expect(img!.getAttribute('decoding')).toBe('async')
    expect(img!.getAttribute('referrerpolicy')).toBe('no-referrer')

    expect(root.querySelector('.ex-md-remote-img')).toBeTruthy()
    expect(root.querySelector('.ex-md-img-ph--block')).toBeNull()
    expect(root.textContent).not.toContain('Image not saved yet')
    expect(root.textContent).not.toContain("Couldn't load image")
    expect(root.textContent).toContain('diagram of cats')
    // 成功态图注：不把图片/CDN hostname 当独立行
    expect(root.querySelector('.ex-md-remote-img__host')).toBeNull()
    expect(root.querySelector('.ex-md-remote-img__action')).toBeNull()
    expect(root.textContent).not.toContain('View original image')
    expect(root.textContent).not.toContain('Open source')

    const mediaLink = root.querySelector<HTMLAnchorElement>('a.ex-md-remote-img__media-link')
    expect(mediaLink?.getAttribute('href')).toBe('https://cdn.example.com/a.png')
  })

  it('带 title 与尖括号地址：img href 为真实地址，title 不进 href', async () => {
    const { root } = mountView('![diagram](<https://cdn.example.com/a.png> "caption title")')
    await nextTick()

    const img = root.querySelector<HTMLImageElement>('img.ex-md-remote-img__img')
    expect(img).toBeTruthy()
    expect(img!.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(img!.getAttribute('alt')).toBe('diagram')
    const mediaLink = root.querySelector<HTMLAnchorElement>('a.ex-md-remote-img__media-link')
    expect(mediaLink?.getAttribute('href')).toBe('https://cdn.example.com/a.png')
    expect(mediaLink?.getAttribute('href')).not.toContain('caption')
    expect(root.innerHTML).not.toContain('caption title')
  })

  it('独立图片 error 后回退占位：加载失败状态 / alt / 主机 / 动作齐全', async () => {
    const { root } = mountView('![diagram of cats](https://cdn.example.com/a.png)')
    await nextTick()
    await triggerImgError(root)

    expect(root.querySelectorAll('img')).toHaveLength(0)
    expect(root.querySelector('.ex-md-img-ph--block')).toBeTruthy()
    expect(root.textContent).toContain("Couldn't load image")
    expect(root.textContent).not.toContain('Image not saved yet')
    expect(root.textContent).toContain('diagram of cats')
    expect(root.textContent).toContain('cdn.example.com')
    expect(root.textContent).toContain('View original image')

    const action = root.querySelector<HTMLAnchorElement>('.ex-md-img-ph__action')
    expect(action?.getAttribute('href')).toBe('https://cdn.example.com/a.png')
  })

  it('外层链接不同地址 → 成功时来源行显示可点 hostname；失败时两个动作', async () => {
    const { root } = mountView(
      '[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/post)'
    )
    await nextTick()

    const mediaLink = root.querySelector<HTMLAnchorElement>('a.ex-md-remote-img__media-link')
    expect(mediaLink?.getAttribute('href')).toBe('https://cdn.example.com/a.png')
    expect(root.textContent).not.toContain('View original image')
    const sourceAction = root.querySelector<HTMLAnchorElement>('.ex-md-remote-img__action')
    expect(sourceAction?.getAttribute('href')).toBe('https://cdn.example.com/post')
    expect(sourceAction?.textContent?.trim()).toBe('cdn.example.com')
    expect(sourceAction?.getAttribute('aria-label')).toContain('Open source')
    expect(sourceAction?.getAttribute('aria-label')).toContain('cdn.example.com')
    // 可见文案是域名，不再另写「打开来源」
    expect(root.textContent).not.toContain('Open source')

    await triggerImgError(root)
    const failHrefs = [...root.querySelectorAll<HTMLAnchorElement>('.ex-md-img-ph__action')].map(
      a => a.getAttribute('href')
    )
    expect(failHrefs).toEqual(['https://cdn.example.com/a.png', 'https://cdn.example.com/post'])
    expect(root.textContent).toContain('View original image')
    expect(root.textContent).toContain('Open source')
  })

  it('外层链接与图片地址相同 → 不重复来源动作', async () => {
    const { root } = mountView(
      '[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/a.png)'
    )
    await nextTick()
    expect(root.querySelectorAll('.ex-md-remote-img__action')).toHaveLength(0)
    expect(root.textContent).not.toContain('Open source')
  })

  it('金样本形态：alt=Medium + CDN 图 + 外链 medium.com → 图注仅 medium.com 可点', async () => {
    const { root } = mountView(
      '[![Medium](https://images.openai.com/shot.png)](https://medium.com/@author/post)'
    )
    await nextTick()
    const caption = root.querySelector('.ex-md-remote-img__caption')
    expect(caption).toBeTruthy()
    expect(root.querySelector('.ex-md-remote-img__alt')).toBeNull()
    expect(root.querySelector('.ex-md-remote-img__host')).toBeNull()
    expect(root.textContent).not.toContain('images.openai.com')
    const sourceAction = root.querySelector<HTMLAnchorElement>('.ex-md-remote-img__action')
    expect(sourceAction?.textContent?.trim()).toBe('medium.com')
    expect(sourceAction?.getAttribute('href')).toBe('https://medium.com/@author/post')
    expect(caption!.querySelectorAll('p, a')).toHaveLength(1)
  })

  it('金样本两段：链接图 alt=Medium + 下一段 medium.com → 图注仅来源域名可点', async () => {
    const src = [
      '[Medium](https://images.openai.com/static-rsc/img?purpose=inline&sig=1)',
      '',
      '[medium.com](https://medium.com/@author/post-title)'
    ].join('\n')
    const { root } = mountView(src)
    await nextTick()
    expect(root.querySelectorAll('.ex-md-remote-img')).toHaveLength(1)
    expect(root.querySelector('.ex-md-remote-img__alt')).toBeNull()
    expect(root.textContent).not.toContain('images.openai.com')
    // 下一段来源已吸收，不再单独成段渲染
    expect(root.querySelectorAll('p a')).toHaveLength(0)
    const sourceAction = root.querySelector<HTMLAnchorElement>('.ex-md-remote-img__action')
    expect(sourceAction?.textContent?.trim()).toBe('medium.com')
    expect(sourceAction?.getAttribute('href')).toBe('https://medium.com/@author/post-title')
    const caption = root.querySelector('.ex-md-remote-img__caption')
    expect(caption).toBeTruthy()
    expect(caption!.querySelectorAll('p, a')).toHaveLength(1)
  })

  it('描述性 alt + 来源 → 图注两行（alt + 可点域名）', async () => {
    const { root } = mountView(
      '[![A cat on a windowsill](https://cdn.example.com/a.png)](https://example.com/post)'
    )
    await nextTick()
    expect(root.querySelector('.ex-md-remote-img__alt')?.textContent).toBe('A cat on a windowsill')
    const sourceAction = root.querySelector<HTMLAnchorElement>('.ex-md-remote-img__action')
    expect(sourceAction?.textContent?.trim()).toBe('example.com')
    expect(root.textContent).not.toContain('cdn.example.com')
  })

  it('无来源且 alt 等于图片 hostname 主标签 → 不显示 CDN host、不渲染空图注', async () => {
    const { root } = mountView('![cdn.example.com](https://cdn.example.com/a.png)')
    await nextTick()
    expect(root.querySelector('.ex-md-remote-img__caption')).toBeNull()
    expect(root.textContent).not.toContain('cdn.example.com')
    // img 无障碍 alt 仍保留原文
    expect(root.querySelector('img')?.getAttribute('alt')).toBe('cdn.example.com')
  })

  it('相邻同主机来源行合并，不再单独出现重复域名段落', async () => {
    const src = [
      '![chart](https://files.oaiusercontent.com/img.png)',
      '',
      '[files.oaiusercontent.com](https://files.oaiusercontent.com/img.png)'
    ].join('\n')
    const { root } = mountView(src)
    await nextTick()
    expect(root.querySelectorAll('.ex-md-remote-img')).toHaveLength(1)
    expect(root.querySelectorAll('.ex-md-p')).toHaveLength(0)
    expect(root.querySelectorAll('img.ex-md-remote-img__img')).toHaveLength(1)
  })

  it('行内图片渲染行内 img，不生成块级 figure；error 回退紧凑占位', async () => {
    const { root } = mountView('See ![tiny](https://cdn.example.com/t.png) here.')
    await nextTick()
    expect(root.querySelector('.ex-md-remote-img')).toBeNull()
    expect(root.querySelector('.ex-md-img-ph--block')).toBeNull()
    expect(root.querySelector('p.ex-md-p')).toBeTruthy()
    expect(root.textContent).toContain('See')
    expect(root.textContent).toContain('here.')

    const inlineImg = root.querySelector<HTMLImageElement>('img.ex-md-remote-img-inline')
    expect(inlineImg).toBeTruthy()
    expect(inlineImg!.getAttribute('src')).toBe('https://cdn.example.com/t.png')
    expect(inlineImg!.getAttribute('alt')).toBe('tiny')
    expect(inlineImg!.getAttribute('loading')).toBe('lazy')
    expect(inlineImg!.getAttribute('decoding')).toBe('async')
    expect(inlineImg!.getAttribute('referrerpolicy')).toBe('no-referrer')

    const inlineLink = root.querySelector<HTMLAnchorElement>('a.ex-md-remote-img-inline-link')
    expect(inlineLink?.getAttribute('href')).toBe('https://cdn.example.com/t.png')

    await triggerImgError(root)
    expect(root.querySelectorAll('img')).toHaveLength(0)
    expect(root.querySelector('.ex-md-img-ph--inline')).toBeTruthy()
    expect(root.textContent).toContain("Couldn't load image")
  })

  it('行内地址不安全但来源安全时，紧凑占位可点击打开来源', async () => {
    // 混入正文，避免独立段被投影成块级占位
    const { root } = mountView(
      'See [![x](javascript:alert(1))](https://cdn.example.com/post) here.'
    )
    await nextTick()
    expect(root.querySelectorAll('img')).toHaveLength(0)
    expect(root.querySelector('.ex-md-img-ph--inline')).toBeTruthy()
    expect(root.querySelector('.ex-md-img-ph--block')).toBeNull()
    const link = root.querySelector<HTMLAnchorElement>('a.ex-md-img-ph__status-link')
    expect(link?.getAttribute('href')).toBe('https://cdn.example.com/post')
    expect(root.innerHTML).not.toMatch(/href=["']javascript:/i)
    expect(root.textContent).toContain('Image not saved yet')
    // 可点击链接不在 role=img 包裹内：role=img 仅无链接时出现在 status 上
    expect(root.querySelector('.ex-md-img-ph--inline[role="img"]')).toBeNull()
    expect(link?.closest('[role="img"]')).toBeNull()
  })

  it('独立段不安全图 + 安全来源 → 块级占位带来源动作（无 img / 无 javascript href）', async () => {
    const { root } = mountView('[![x](javascript:alert(1))](https://cdn.example.com/post)')
    await nextTick()
    expect(root.querySelectorAll('img')).toHaveLength(0)
    expect(root.querySelector('.ex-md-img-ph--block')).toBeTruthy()
    const hrefs = [...root.querySelectorAll<HTMLAnchorElement>('.ex-md-img-ph__action')].map(a =>
      a.getAttribute('href')
    )
    expect(hrefs).toEqual(['https://cdn.example.com/post'])
    expect(root.innerHTML).not.toMatch(/href=["']javascript:/i)
    // figure/frame：role=img 在无链接的 frame 上，动作链接在外侧
    const frame = root.querySelector('.ex-md-img-ph__frame')
    expect(frame?.getAttribute('role')).toBe('img')
    expect(frame?.querySelector('a')).toBeNull()
  })

  it('空 alt / 超长 alt / 不安全协议', async () => {
    const empty = mountView('![](https://cdn.example.com/a.png)')
    await nextTick()
    const emptyImg = empty.root.querySelector<HTMLImageElement>('img.ex-md-remote-img__img')
    expect(emptyImg?.getAttribute('alt')).toBe('Untitled image')
    expect(empty.root.querySelector('.ex-md-remote-img__alt')).toBeNull()

    const longAlt = 'A'.repeat(240)
    const long = mountView(`![${longAlt}](https://cdn.example.com/a.png)`)
    await nextTick()
    const altEl = long.root.querySelector('.ex-md-remote-img__alt')
    expect(altEl).toBeTruthy()
    expect(altEl!.textContent).toBe(longAlt)
    expect(altEl!.getAttribute('title')).toBe(longAlt)
    const longImg = long.root.querySelector<HTMLImageElement>('img.ex-md-remote-img__img')
    expect(longImg?.getAttribute('alt')).toBe(longAlt)
    const css = readFileSync(resolve(here, 'excerpt-markdown.css'), 'utf8')
    expect(css).toMatch(/\.ex-md-remote-img__alt\s*\{[\s\S]*line-clamp:\s*2/)

    const unsafe = mountView('![bad](javascript:alert(1))')
    await nextTick()
    expect(unsafe.root.querySelectorAll('img')).toHaveLength(0)
    expect(unsafe.root.querySelectorAll('a.ex-md-img-ph__action')).toHaveLength(0)
    expect(unsafe.root.querySelectorAll('a.ex-md-img-ph__status-link')).toHaveLength(0)
    expect(unsafe.root.innerHTML).not.toMatch(/href=["']javascript:/i)
    expect(unsafe.root.textContent).toContain('Image not saved yet')
    const frame = unsafe.root.querySelector('.ex-md-img-ph__frame')
    expect(frame?.getAttribute('role')).toBe('img')
    expect(frame?.querySelector('a')).toBeNull()
  })

  it('原文视图与复制原文不经占位投影（PlainView / Detail 仍绑 selectedText）', () => {
    const plain = readFileSync(resolve(here, 'ExcerptPlainView.vue'), 'utf8')
    expect(plain).not.toContain('projectRemoteImages')
    expect(plain).not.toContain('ex-md-img-ph')
    expect(plain).not.toContain('ex-md-remote-img')
    expect(plain).toContain('props.source')

    const detail = readFileSync(resolve(here, '../Detail.vue'), 'utf8')
    expect(detail).toContain('copySelectedTextOriginal')
    expect(detail).toContain('excerpt.payload.selectedText')
    expect(detail).toContain("excerptViewMode === 'original'")
  })
})
