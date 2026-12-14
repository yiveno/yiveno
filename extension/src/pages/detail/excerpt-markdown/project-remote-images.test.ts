import { describe, expect, it } from 'vitest'

import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'
import type { MdProjectedBlock } from '@/pages/detail/excerpt-markdown/types'

function placeholders(blocks: readonly MdProjectedBlock[]) {
  return blocks.filter(b => b.type === 'remote_image_placeholder')
}

describe('projectRemoteImages', () => {
  it('独立远程图片 → 块级占位（状态字段齐全，无 img）', () => {
    const blocks = projectRemoteImages(
      parseMarkdown('![diagram of cats](https://cdn.example.com/a.png)')
    )
    expect(blocks).toHaveLength(1)
    const ph = blocks[0]
    expect(ph?.type).toBe('remote_image_placeholder')
    if (ph?.type !== 'remote_image_placeholder') {
      return
    }
    expect(ph.alt).toBe('diagram of cats')
    expect(ph.domain).toBe('cdn.example.com')
    expect(ph.imageHref).toBe('https://cdn.example.com/a.png')
    expect(ph.sourceHref).toBeNull()
  })

  it('外层链接包裹图片：地址不同 → 两个动作；相同 → 不重复', () => {
    const different = projectRemoteImages(
      parseMarkdown('[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/post)')
    )
    const phDiff = placeholders(different)[0]
    expect(phDiff?.type).toBe('remote_image_placeholder')
    if (phDiff?.type === 'remote_image_placeholder') {
      expect(phDiff.imageHref).toBe('https://cdn.example.com/a.png')
      expect(phDiff.sourceHref).toBe('https://cdn.example.com/post')
    }

    const same = projectRemoteImages(
      parseMarkdown('[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/a.png)')
    )
    const phSame = placeholders(same)[0]
    expect(phSame?.type).toBe('remote_image_placeholder')
    if (phSame?.type === 'remote_image_placeholder') {
      expect(phSame.imageHref).toBe('https://cdn.example.com/a.png')
      expect(phSame.sourceHref).toBeNull()
    }
  })

  it('独立图片后紧跟同主机来源链接 → 合并为一个占位，吞掉重复域名行', () => {
    const src = [
      '![long descriptive alt text about the chart](https://files.oaiusercontent.com/img.png)',
      '',
      '[files.oaiusercontent.com](https://files.oaiusercontent.com/img.png)'
    ].join('\n')
    const blocks = projectRemoteImages(parseMarkdown(src))
    expect(placeholders(blocks)).toHaveLength(1)
    expect(blocks.every(b => b.type !== 'paragraph')).toBe(true)
    const ph = placeholders(blocks)[0]
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.domain).toBe('files.oaiusercontent.com')
      expect(ph.imageHref).toBe('https://files.oaiusercontent.com/img.png')
      expect(ph.sourceHref).toBeNull()
    }
  })

  it('同段内图片后仅空白+同主机链接 → 合并', () => {
    const blocks = projectRemoteImages(
      parseMarkdown(
        '![x](https://cdn.example.com/a.png) [cdn.example.com](https://cdn.example.com/page)'
      )
    )
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('remote_image_placeholder')
    if (blocks[0]?.type === 'remote_image_placeholder') {
      expect(blocks[0].sourceHref).toBe('https://cdn.example.com/page')
    }
  })

  it('相邻链接主机不同或正文链接 → 不吞掉', () => {
    const otherHost = projectRemoteImages(
      parseMarkdown(
        [
          '![x](https://cdn.example.com/a.png)',
          '',
          '[other docs](https://docs.example.org/guide)'
        ].join('\n')
      )
    )
    expect(placeholders(otherHost)).toHaveLength(1)
    expect(otherHost.some(b => b.type === 'paragraph')).toBe(true)
    const para = otherHost.find(b => b.type === 'paragraph')
    if (para?.type === 'paragraph') {
      expect(para.children.some(c => c.type === 'link')).toBe(true)
    }

    const proseLink = projectRemoteImages(
      parseMarkdown(
        [
          '![x](https://cdn.example.com/a.png)',
          '',
          '[Read the write-up](https://cdn.example.com/article)'
        ].join('\n')
      )
    )
    expect(placeholders(proseLink)).toHaveLength(1)
    expect(proseLink.some(b => b.type === 'paragraph')).toBe(true)
  })

  it('行内图片保留在段落内（不升块级占位）', () => {
    const blocks = projectRemoteImages(
      parseMarkdown('See ![tiny](https://cdn.example.com/t.png) here.')
    )
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('paragraph')
    if (blocks[0]?.type === 'paragraph') {
      expect(blocks[0].children.some(c => c.type === 'image_chip')).toBe(true)
      expect(blocks[0].children.some(c => c.type === 'text')).toBe(true)
    }
  })

  it('空 alt / 不安全协议：确定性字段', () => {
    const emptyAlt = projectRemoteImages(parseMarkdown('![](https://cdn.example.com/a.png)'))
    const phEmpty = placeholders(emptyAlt)[0]
    expect(phEmpty?.type).toBe('remote_image_placeholder')
    if (phEmpty?.type === 'remote_image_placeholder') {
      expect(phEmpty.alt).toBe('')
      expect(phEmpty.imageHref).toBe('https://cdn.example.com/a.png')
    }

    const unsafe = projectRemoteImages(parseMarkdown('![x](javascript:alert(1))'))
    // javascript 链接在解析期已按字面；图片语法仍产出 chip，href=null
    const phUnsafe = placeholders(unsafe)[0]
    if (phUnsafe?.type === 'remote_image_placeholder') {
      expect(phUnsafe.imageHref).toBeNull()
      expect(phUnsafe.sourceHref).toBeNull()
    } else {
      // 若未投影（极少），段落内 chip.href 仍须为 null
      const para = unsafe[0]
      expect(para?.type).toBe('paragraph')
      if (para?.type === 'paragraph') {
        const chip = para.children.find(c => c.type === 'image_chip')
        expect(chip && chip.type === 'image_chip' ? chip.href : 'missing').toBeNull()
      }
    }
  })

  it('裸 URL 来源行与图片同主机可合并', () => {
    const blocks = projectRemoteImages(
      parseMarkdown(
        ['![chart](https://cdn.example.com/a.png)', '', 'https://cdn.example.com/a.png'].join('\n')
      )
    )
    expect(placeholders(blocks)).toHaveLength(1)
    expect(blocks.some(b => b.type === 'paragraph')).toBe(false)
  })

  it('独立成段链接图 → 块级占位；句中链接图不升块', () => {
    // 下一段用标题文案，避免被来源归因吸收，专测「句中不升块」对照
    const solo = projectRemoteImages(
      parseMarkdown(
        '[Chart](https://images.openai.com/static-rsc/a?purpose=inline)\n\n[Regional story](https://publinews.gt/x)'
      )
    )
    expect(placeholders(solo)).toHaveLength(1)
    expect(solo.some(b => b.type === 'paragraph')).toBe(true)

    const inline = projectRemoteImages(
      parseMarkdown('See [Chart](https://images.openai.com/static-rsc/a?purpose=inline) here.')
    )
    expect(placeholders(inline)).toHaveLength(0)
    expect(inline[0]?.type).toBe('paragraph')
  })

  it('扩展名链接独立成段判图；svg 链接不投影为图', () => {
    const png = projectRemoteImages(parseMarkdown('[shot](https://cdn.example.com/a.png)'))
    expect(placeholders(png)).toHaveLength(1)

    const svg = projectRemoteImages(parseMarkdown('[icon](https://cdn.example.com/a.svg)'))
    expect(placeholders(svg)).toHaveLength(0)
  })

  it('金样本两图 + 跨域来源链：投影两处 remote_image_placeholder 并吸收下一段来源', () => {
    const gold = [
      '[Chart of regional coverage](https://images.openai.com/static-rsc/img-aaa?purpose=inline&sig=1)',
      '',
      '[publinews.gt](https://publinews.gt/story/regional-coverage)',
      '',
      '[Second figure](https://images.openai.com/static-rsc/img-bbb?purpose=inline)',
      '',
      '[publinews.gt](https://publinews.gt/story/regional-coverage#fig2)'
    ].join('\n')
    const blocks = projectRemoteImages(parseMarkdown(gold))
    expect(placeholders(blocks)).toHaveLength(2)
    expect(blocks.every(b => b.type === 'remote_image_placeholder')).toBe(true)
    expect(placeholders(blocks)[0]).toMatchObject({
      imageHref: 'https://images.openai.com/static-rsc/img-aaa?purpose=inline&sig=1',
      sourceHref: 'https://publinews.gt/story/regional-coverage'
    })
    expect(placeholders(blocks)[1]).toMatchObject({
      imageHref: 'https://images.openai.com/static-rsc/img-bbb?purpose=inline',
      sourceHref: 'https://publinews.gt/story/regional-coverage#fig2'
    })
  })

  it('金样本链接图 + 下一段 medium.com 来源：吸收为 sourceHref，不单独渲染下一段', () => {
    const src = [
      '[Medium](https://images.openai.com/static-rsc/img?purpose=inline&sig=1)',
      '',
      '[medium.com](https://medium.com/@author/post-title)'
    ].join('\n')
    const blocks = projectRemoteImages(parseMarkdown(src))
    expect(blocks).toHaveLength(1)
    const ph = blocks[0]
    expect(ph?.type).toBe('remote_image_placeholder')
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.alt).toBe('Medium')
      expect(ph.imageHref).toBe('https://images.openai.com/static-rsc/img?purpose=inline&sig=1')
      expect(ph.sourceHref).toBe('https://medium.com/@author/post-title')
    }
  })

  it('语法图下一段跨域来源归因链 → 不吸收', () => {
    const blocks = projectRemoteImages(
      parseMarkdown(
        [
          '![Medium](https://images.openai.com/static-rsc/img?purpose=inline)',
          '',
          '[medium.com](https://medium.com/@author/post-title)'
        ].join('\n')
      )
    )
    expect(placeholders(blocks)).toHaveLength(1)
    const ph = placeholders(blocks)[0]
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.sourceHref).toBeNull()
    }
    expect(blocks.some(b => b.type === 'paragraph')).toBe(true)
    const para = blocks.find(b => b.type === 'paragraph')
    if (para?.type === 'paragraph') {
      expect(para.children.some(c => c.type === 'link')).toBe(true)
    }
  })

  it('链接图下一段标题文案跨域链接 → 不吸收', () => {
    const blocks = projectRemoteImages(
      parseMarkdown(
        [
          '[Medium](https://images.openai.com/static-rsc/img?purpose=inline)',
          '',
          '[A thoughtful essay on design](https://medium.com/@author/post-title)'
        ].join('\n')
      )
    )
    expect(placeholders(blocks)).toHaveLength(1)
    const ph = placeholders(blocks)[0]
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.sourceHref).toBeNull()
    }
    expect(blocks.some(b => b.type === 'paragraph')).toBe(true)
  })

  it('链接图下一段同 host 来源 → 仍合并', () => {
    const blocks = projectRemoteImages(
      parseMarkdown(
        [
          '[shot](https://cdn.example.com/a.png)',
          '',
          '[cdn.example.com](https://cdn.example.com/page)'
        ].join('\n')
      )
    )
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('remote_image_placeholder')
    if (blocks[0]?.type === 'remote_image_placeholder') {
      expect(blocks[0].sourceHref).toBe('https://cdn.example.com/page')
    }
  })
})
