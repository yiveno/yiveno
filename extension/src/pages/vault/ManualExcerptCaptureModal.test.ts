/**
 * ManualExcerptCaptureModal（方案 B · 暖纸留档卡）：
 * - 标题与内容双必填：缺任一项存好禁用不可提交；用户可手填标题（user）或点 AI 生成（llm）
 * - 常态底栏与卡底零多余引导文案；仅 duplicate / failed / limit 原地报错
 * - 粘贴含 http(s) 链接自动识别填来源 + 可撤销 + 不覆盖手填来源；含图 HTML 粘贴保持 Markdown 转换
 * - 批注单行一句话；抛弃确认；duplicate/失败保留草稿；成功 emit saved
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const captureManualTextExcerptMock = vi.fn()
const completeManualExcerptTitleMock = vi.fn()
const fetchUserSettingsMock = vi.fn()

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  captureManualTextExcerpt: (...args: unknown[]) => captureManualTextExcerptMock(...args),
  completeManualExcerptTitle: (...args: unknown[]) => completeManualExcerptTitleMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args)
}))

import ManualExcerptCaptureModal from '@/pages/vault/ManualExcerptCaptureModal.vue'

type MountResult = {
  app: App
  root: HTMLElement
  onClose: ReturnType<typeof vi.fn>
  onSaved: ReturnType<typeof vi.fn>
}

async function mountModal(): Promise<MountResult> {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const app = createApp({
    render() {
      return h(ManualExcerptCaptureModal, {
        open: true,
        onClose,
        onSaved
      })
    }
  })
  app.mount(root)
  // 等 watch(open) 内 fetchUserSettings settle
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  return { app, root, onClose, onSaved }
}

/** AppModal Teleport → body。 */
function modalRoot(): HTMLElement {
  return document.body
}

function findButtonByLabel(label: string): HTMLButtonElement {
  const buttons = [...modalRoot().querySelectorAll('button')]
  const match = buttons.find(button => button.textContent?.trim() === label)
  expect(match, `button ${label}`).toBeTruthy()
  return match as HTMLButtonElement
}

function findSaveButton(): HTMLButtonElement {
  return findButtonByLabel('manual_excerpt_save')
}

/** 关闭入口只留右上 X（aria-label=common_close） */
function findCloseButton(): HTMLButtonElement {
  const match = [...modalRoot().querySelectorAll('button')].find(
    button => button.getAttribute('aria-label') === 'common_close'
  )
  expect(match, 'close button').toBeTruthy()
  return match as HTMLButtonElement
}

function findBody(): HTMLTextAreaElement {
  const area = modalRoot().querySelector('#manual-excerpt-body')
  expect(area).toBeTruthy()
  return area as HTMLTextAreaElement
}

function findTitle(): HTMLInputElement {
  const input = modalRoot().querySelector('.manual-excerpt-title-input input.app-input__control')
  expect(input).toBeTruthy()
  return input as HTMLInputElement
}

function findSource(): HTMLInputElement {
  const input = modalRoot().querySelector('.manual-excerpt-source-input input.app-input__control')
  expect(input).toBeTruthy()
  return input as HTMLInputElement
}

function findNote(): HTMLInputElement {
  const input = modalRoot().querySelector('#manual-excerpt-note')
  expect(input).toBeTruthy()
  return input as HTMLInputElement
}

function findGenButton(): HTMLButtonElement {
  const btn = modalRoot().querySelector('.manual-excerpt-gen-btn')
  expect(btn, 'generate title button').toBeTruthy()
  return btn as HTMLButtonElement
}

function findFooterStatus(): HTMLElement {
  const status = modalRoot().querySelector('.manual-excerpt-footer-status')
  expect(status, 'footer status').toBeTruthy()
  return status as HTMLElement
}

function findAriaButton(ariaKey: string): HTMLButtonElement | undefined {
  return [...modalRoot().querySelectorAll('button')].find(
    button => button.getAttribute('aria-label') === ariaKey
  ) as HTMLButtonElement | undefined
}

/** 确认层是否可见：原生 dialog.open（基座禁 display；勿再用 style.display / v-show）。 */
function discardConfirmVisible(): boolean {
  const confirmBtn = [...modalRoot().querySelectorAll('button')].find(
    button => button.textContent?.trim() === 'manual_excerpt_discard_confirm'
  )
  if (!confirmBtn) {
    return false
  }
  const dialog = confirmBtn.closest('dialog')
  if (!(dialog instanceof HTMLDialogElement)) {
    return false
  }
  return dialog.open
}

async function setFieldValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): Promise<void> {
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

async function clickClose(): Promise<void> {
  findCloseButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await nextTick()
}

describe('ManualExcerptCaptureModal', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    captureManualTextExcerptMock.mockReset()
    completeManualExcerptTitleMock.mockReset()
    fetchUserSettingsMock.mockReset()
    completeManualExcerptTitleMock.mockResolvedValue({ ok: true, title: 'Auto proposition' })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { aiFeaturesEnabled: true }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('标题与内容均必填：缺任一项保存禁用、不可提交，且常态底栏无多余引导文案', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    expect(findSaveButton().disabled).toBe(true)
    expect(findFooterStatus().getAttribute('data-has-error')).toBe('false')
    expect(findFooterStatus().textContent?.trim()).toBe('')
    expect(modalRoot().querySelector('.manual-excerpt-sub-cue')).toBeNull()

    // 只填标题不填正文 → 禁保存
    await setFieldValue(findTitle(), 'Only title')
    await setFieldValue(findBody(), '   \n\t  ')
    expect(findSaveButton().disabled).toBe(true)

    // 只填正文不填标题 → 仍禁保存（标题必选）
    await setFieldValue(findTitle(), '   ')
    await setFieldValue(findBody(), 'body without title')
    expect(findSaveButton().disabled).toBe(true)
    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(captureManualTextExcerptMock).not.toHaveBeenCalled()

    // 标题与正文均非空 → 可保存
    await setFieldValue(findTitle(), 'Valid title')
    expect(findSaveButton().disabled).toBe(false)
  })

  it('空表单点取消直接 emit close，不出现确认弹窗', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await clickClose()

    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(discardConfirmVisible()).toBe(false)
  })

  it('纯空白不算草稿，直接关闭', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), '   \n  ')
    await setFieldValue(findTitle(), '  ')
    await setFieldValue(findSource(), '  ')
    await setFieldValue(findNote(), '\t  ')
    await clickClose()

    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(discardConfirmVisible()).toBe(false)
  })

  it('正文有内容时点取消先确认且不 emit close', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'draft body')
    await clickClose()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)
    expect(findBody().value).toBe('draft body')
  })

  it('来源有内容时点取消先确认', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findSource(), 'meeting notes')
    await clickClose()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)
    expect(findSource().value).toBe('meeting notes')
  })

  it('批注有内容时点取消先确认', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findNote(), 'later note')
    await clickClose()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)
    expect(findNote().value).toBe('later note')
  })

  it('有草稿先确认；继续编辑只关确认层并保留草稿', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'esc draft')
    await setFieldValue(findNote(), 'esc note')
    await clickClose()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)

    findButtonByLabel('manual_excerpt_discard_keep').dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()
    await nextTick()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(false)
    expect(findBody().value).toBe('esc draft')
    expect(findNote().value).toBe('esc note')
  })

  it('点继续编辑保留全部草稿；点抛弃内容才 emit close', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findTitle(), 'keep title')
    await setFieldValue(findBody(), 'keep body')
    await setFieldValue(findSource(), 'keep source')
    await setFieldValue(findNote(), 'keep note')
    await clickClose()
    expect(discardConfirmVisible()).toBe(true)

    findButtonByLabel('manual_excerpt_discard_keep').dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()
    await nextTick()

    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(false)
    expect(findTitle().value).toBe('keep title')
    expect(findBody().value).toBe('keep body')
    expect(findSource().value).toBe('keep source')
    expect(findNote().value).toBe('keep note')

    await clickClose()
    findButtonByLabel('manual_excerpt_discard_confirm').dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()

    expect(m.onClose).toHaveBeenCalledTimes(1)
  })

  it('有批注：单行输入 trim 后进 payload', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    const noteEl = findNote()
    expect(noteEl.tagName).toBe('INPUT')
    await setFieldValue(findTitle(), 'Fresh title')
    await setFieldValue(findBody(), 'fresh text')
    await setFieldValue(noteEl, '  keep this  ')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'fresh text',
      title: 'Fresh title',
      titleSource: 'user',
      note: 'keep this'
    })
    expect(m.onSaved).toHaveBeenCalledTimes(1)
  })

  it('无批注 / 纯空白：payload 不带 note 且仍可保存', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findTitle(), 'Title ok')
    await setFieldValue(findBody(), 'body only')
    await setFieldValue(findNote(), '   \n  ')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'body only',
      title: 'Title ok',
      titleSource: 'user'
    })
    expect(m.onSaved).toHaveBeenCalledTimes(1)
  })

  it('duplicate 后底栏原地报红且保留草稿，取消仍弹确认', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'x' },
      duplicate: true
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findTitle(), 'Dup title')
    await setFieldValue(findBody(), 'same text')
    await setFieldValue(findSource(), 'meeting')
    await setFieldValue(findNote(), 'kept note')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).not.toHaveBeenCalled()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(findFooterStatus().getAttribute('data-has-error')).toBe('true')
    expect(findFooterStatus().textContent).toContain('manual_excerpt_duplicate')

    await clickClose()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)
    expect(findBody().value).toBe('same text')
    expect(findSource().value).toBe('meeting')
    expect(findNote().value).toBe('kept note')
  })

  it('失败后底栏原地报红且保留草稿，取消仍弹确认', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: false,
      errorCode: 'MEMORY_OPERATION_FAILED'
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findTitle(), 'Fail title')
    await setFieldValue(findBody(), 'keep me')
    await setFieldValue(findNote(), 'keep note')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(findFooterStatus().getAttribute('data-has-error')).toBe('true')
    expect(findFooterStatus().textContent).toContain('manual_excerpt_failed')

    await clickClose()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(true)
    expect(findBody().value).toBe('keep me')
    expect(findNote().value).toBe('keep note')
  })

  it('成功非 duplicate：emit saved 并关闭，不弹确认', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findTitle(), 'Saved title')
    await setFieldValue(findBody(), 'fresh text')

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(m.onSaved).toHaveBeenCalledTimes(1)
    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(discardConfirmVisible()).toBe(false)
  })

  it('有草稿时默认禁遮罩关闭、不丢正文', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'keep draft')

    expect(modalRoot().querySelector('.app-modal-backdrop')).toBeNull()
    expect(m.onClose).not.toHaveBeenCalled()
    expect(discardConfirmVisible()).toBe(false)
    expect(findBody().value).toBe('keep draft')
  })

  it('显性生成按钮空正文禁用；输入正文可点 AI 生成并解锁存好（titleSource=llm）', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    const genBtn = findGenButton()
    expect(genBtn.disabled).toBe(true)
    expect(genBtn.getAttribute('aria-label')).toBe('manual_excerpt_generate_title_need_body')

    await setFieldValue(findBody(), 'enough body for sparkles title')
    await nextTick()
    expect(completeManualExcerptTitleMock).not.toHaveBeenCalled()
    expect(genBtn.disabled).toBe(false)
    expect(findSaveButton().disabled).toBe(true)

    genBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()

    expect(completeManualExcerptTitleMock).toHaveBeenCalledTimes(1)
    expect(findTitle().value).toBe('Auto proposition')
    expect(findSaveButton().disabled).toBe(false)

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'enough body for sparkles title',
      title: 'Auto proposition',
      titleSource: 'llm'
    })
  })

  it('AI 关闭时生成按钮禁用并提示原因，用户手动输入标题后可正常保存', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { aiFeaturesEnabled: false }
    })
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'body while ai is off')
    const genBtn = findGenButton()
    expect(genBtn.disabled).toBe(true)
    expect(genBtn.getAttribute('aria-label')).toBe('manual_excerpt_generate_title_ai_off')
    expect(findSaveButton().disabled).toBe(true)

    await setFieldValue(findTitle(), 'Manual title with AI off')
    expect(findSaveButton().disabled).toBe(false)

    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'body while ai is off',
      title: 'Manual title with AI off',
      titleSource: 'user'
    })
    expect(m.onSaved).toHaveBeenCalledTimes(1)
  })

  it('手填标题优先（titleSource=user）；生成中修改或点停止不写入晚到响应', async () => {
    captureManualTextExcerptMock.mockResolvedValue({
      ok: true,
      item: { id: 'new' },
      duplicate: false
    })
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'enough body for user title')
    await setFieldValue(findTitle(), 'My own title')
    findSaveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(captureManualTextExcerptMock).toHaveBeenCalledWith({
      text: 'enough body for user title',
      title: 'My own title',
      titleSource: 'user'
    })

    m.app.unmount()
    m.root.remove()
    mounts.pop()

    let resolvePending!: (value: { ok: true; title: string }) => void
    const pendingPromise = new Promise<{ ok: true; title: string }>(resolve => {
      resolvePending = resolve
    })
    completeManualExcerptTitleMock.mockImplementationOnce(() => pendingPromise)
    completeManualExcerptTitleMock.mockResolvedValueOnce({ ok: true, title: 'Second title' })

    const m2 = await mountModal()
    mounts.push(m2)
    await nextTick()

    await setFieldValue(findBody(), 'enough body for cancel')
    await nextTick()
    findGenButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    const stopBtn = findAriaButton('manual_excerpt_cancel_title')
    expect(stopBtn).toBeTruthy()
    stopBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(findTitle().value).toBe('')
    expect(findGenButton().getAttribute('data-generating')).toBe('false')

    resolvePending({ ok: true, title: 'Late after cancel' })
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    expect(findTitle().value).toBe('')

    findGenButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    expect(findTitle().value).toBe('Second title')
  })

  it('body 清空：llm 标题清掉且生成按钮回禁用；user 手写保留', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    await setFieldValue(findBody(), 'enough body for llm clear')
    await nextTick()
    findGenButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    expect(findTitle().value).toBe('Auto proposition')

    await setFieldValue(findBody(), '')
    await nextTick()
    expect(findTitle().value).toBe('')
    expect(findGenButton().disabled).toBe(true)

    m.app.unmount()
    m.root.remove()
    mounts.pop()

    const m2 = await mountModal()
    mounts.push(m2)
    await nextTick()
    await setFieldValue(findBody(), 'enough body for user keep')
    await setFieldValue(findTitle(), 'Keep my title')
    await setFieldValue(findBody(), '')
    await nextTick()
    expect(findTitle().value).toBe('Keep my title')
  })

  it('清空标题按钮：有标题才出现；清空后不自动重生成', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    expect(findAriaButton('manual_excerpt_clear_title')).toBeUndefined()

    await setFieldValue(findBody(), 'enough body for clear title')
    await nextTick()
    findGenButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    expect(completeManualExcerptTitleMock).toHaveBeenCalledTimes(1)
    expect(findTitle().value).toBe('Auto proposition')
    expect(findAriaButton('manual_excerpt_clear_title')).toBeTruthy()

    findAriaButton('manual_excerpt_clear_title')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    await nextTick()
    expect(findTitle().value).toBe('')
    expect(findAriaButton('manual_excerpt_clear_title')).toBeUndefined()
    expect(completeManualExcerptTitleMock).toHaveBeenCalledTimes(1)
  })

  it('粘贴含链接文本自动识别填来源并支持撤销；已有来源时不覆盖', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    const body = findBody()
    dispatchPlainPaste(body, '先留档，再重逢。\nhttps://yiveno.com/notes/capture')
    await nextTick()

    expect(findSource().value).toBe('https://yiveno.com/notes/capture')
    expect(modalRoot().querySelector('.manual-excerpt-auto-src-pill')).toBeTruthy()

    const undoBtn = modalRoot().querySelector('.manual-excerpt-undo-btn') as HTMLButtonElement
    expect(undoBtn).toBeTruthy()
    undoBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(findSource().value).toBe('')
    expect(modalRoot().querySelector('.manual-excerpt-auto-src-pill')).toBeNull()

    // 已有手填来源时不覆盖
    await setFieldValue(findSource(), '设计评审纪要')
    dispatchPlainPaste(body, '另一段带链接 https://example.com/should-not-overwrite')
    await nextTick()
    expect(findSource().value).toBe('设计评审纪要')
    expect(modalRoot().querySelector('.manual-excerpt-auto-src-pill')).toBeNull()
  })

  it('含图 html 粘贴后正文含图片语法', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    const body = findBody()
    const html = '<p>Before</p><img src="https://cdn.example.com/a.png" alt="chart" /><p>After</p>'
    const prevented = dispatchHtmlPaste(body, html)
    await nextTick()

    expect(prevented).toBe(true)
    expect(body.value).toContain('![chart](https://cdn.example.com/a.png)')
    expect(body.value).toContain('Before')
    expect(body.value).toContain('After')
  })

  it('无图 html 粘贴不拦截', async () => {
    const m = await mountModal()
    mounts.push(m)
    await nextTick()

    const body = findBody()
    await setFieldValue(body, 'seed')
    const html = '<p>Hello <strong>world</strong></p>'
    const prevented = dispatchHtmlPaste(body, html)
    await nextTick()

    expect(prevented).toBe(false)
    expect(body.value).toBe('seed')
  })
})

/** 构造带 text/html 的 paste 事件；返回 defaultPrevented。 */
function dispatchHtmlPaste(target: HTMLTextAreaElement, html: string): boolean {
  const transfer = new DataTransfer()
  transfer.setData('text/html', html)
  const event = new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: transfer
  })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

/** 构造带 text/plain 的 paste 事件。 */
function dispatchPlainPaste(target: HTMLTextAreaElement, text: string): boolean {
  const transfer = new DataTransfer()
  transfer.setData('text/plain', text)
  const event = new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: transfer
  })
  target.dispatchEvent(event)
  return event.defaultPrevented
}
