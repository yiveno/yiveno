/**
 * 手动摘录弹窗：内容防抖自动命题标题（纯控制逻辑，供 UI 与单测共用）。
 * 护栏：信号 ≥4 字、同规范化内容不重复、序号丢弃过期响应、用户编辑后永不覆盖、
 * 清空标题后须等内容再变才重新武装。
 */

export const MANUAL_EXCERPT_TITLE_MIN_SIGNAL = 4 as const
export const MANUAL_EXCERPT_TITLE_DEBOUNCE_MS = 1000 as const

/** 规范化正文信号：trim + 折叠空白（同内容判定用）。 */
export function normalizeManualExcerptTitleSignal(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

/** 信号是否足以触发自动生成。 */
export function hasManualExcerptTitleSignal(normalized: string): boolean {
  return normalized.length >= MANUAL_EXCERPT_TITLE_MIN_SIGNAL
}

export type ManualExcerptAutoTitleRequestInput = {
  text: string
  /** 来源说明或 URL 原文（可选；不传附注）。 */
  source?: string
  signal: AbortSignal
}

export type ManualExcerptAutoTitleRequester = (
  input: ManualExcerptAutoTitleRequestInput
) => Promise<{ title: string }>

export type ManualExcerptAutoTitleHooks = {
  /** 生成中态变化（spinner / 标题框禁用）。 */
  onGeneratingChange: (generating: boolean) => void
  /** 成功写入标题（仅非用户锁定且序号仍有效时）。 */
  onTitleApplied: (title: string) => void
}

/**
 * 弹窗会话级自动标题控制器。
 * 调用方负责在卸载 / 关弹窗时 `dispose()`。
 */
export class ManualExcerptAutoTitleController {
  private readonly requestTitle: ManualExcerptAutoTitleRequester
  private readonly hooks: ManualExcerptAutoTitleHooks
  private readonly debounceMs: number

  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private seq = 0
  private lastTriggeredNormalized = ''
  private userLocked = false
  private awaitingBodyChangeAfterClear = false
  private lastBodyNormalized = ''
  private lastSource = ''
  private abort: AbortController | null = null
  private generating = false
  private disposed = false

  constructor(
    requestTitle: ManualExcerptAutoTitleRequester,
    hooks: ManualExcerptAutoTitleHooks,
    options?: { debounceMs?: number }
  ) {
    this.requestTitle = requestTitle
    this.hooks = hooks
    this.debounceMs = options?.debounceMs ?? MANUAL_EXCERPT_TITLE_DEBOUNCE_MS
  }

  /** 当前是否在生成中。 */
  isGenerating(): boolean {
    return this.generating
  }

  /** 用户是否已手动编辑过标题（保存口径 = user）。 */
  isUserLocked(): boolean {
    return this.userLocked
  }

  /** 标题框输入：标记用户来源，取消在途与防抖。 */
  notifyUserEditedTitle(): void {
    if (this.disposed) {
      return
    }
    this.userLocked = true
    this.awaitingBodyChangeAfterClear = false
    this.cancelPending('user_edit')
  }

  /**
   * 清空标题按钮：不立即重生成；须等内容再变才重新武装。
   * 清空视为放弃当前标题（含用户锁），回到可自动路径。
   */
  notifyTitleCleared(): void {
    if (this.disposed) {
      return
    }
    this.userLocked = false
    this.awaitingBodyChangeAfterClear = true
    this.lastTriggeredNormalized = ''
    this.cancelPending('title_cleared')
  }

  /** 内容或来源变化：防抖后可能触发。 */
  notifyBodyOrSourceChanged(body: string, source: string): void {
    if (this.disposed) {
      return
    }
    const normalized = normalizeManualExcerptTitleSignal(body)
    const sourceTrimmed = source.trim()
    const bodyChanged = normalized !== this.lastBodyNormalized
    this.lastBodyNormalized = normalized
    this.lastSource = sourceTrimmed

    if (this.userLocked) {
      return
    }

    if (this.awaitingBodyChangeAfterClear) {
      if (!bodyChanged) {
        return
      }
      this.awaitingBodyChangeAfterClear = false
    }

    if (!hasManualExcerptTitleSignal(normalized)) {
      this.cancelPending('signal_too_short')
      return
    }

    if (normalized === this.lastTriggeredNormalized) {
      return
    }

    this.schedule(normalized, sourceTrimmed)
  }

  /**
   * 点击 sparkles：立即生成（绕过防抖与同内容护栏；显式意图可覆盖用户锁）。
   */
  requestGenerateNow(body: string, source: string): void {
    if (this.disposed) {
      return
    }
    const normalized = normalizeManualExcerptTitleSignal(body)
    if (!hasManualExcerptTitleSignal(normalized)) {
      return
    }
    this.userLocked = false
    this.awaitingBodyChangeAfterClear = false
    this.lastBodyNormalized = normalized
    this.lastSource = source.trim()
    this.lastTriggeredNormalized = ''
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    void this.fire(normalized, this.lastSource)
  }

  /**
   * 用户点终止：作废在途序号、复位 generating；不改 userLocked。
   * 可再次 requestGenerateNow（同内容也允许）。
   */
  cancelGenerate(): void {
    if (this.disposed) {
      return
    }
    this.lastTriggeredNormalized = ''
    this.cancelPending('user_cancel')
  }

  /** 关弹窗 / 卸载：取消一切在途。 */
  dispose(): void {
    this.disposed = true
    this.cancelPending('dispose')
  }

  private schedule(normalized: string, source: string): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.fire(normalized, source)
    }, this.debounceMs)
  }

  private async fire(normalized: string, source: string): Promise<void> {
    if (this.disposed || this.userLocked) {
      return
    }
    if (!hasManualExcerptTitleSignal(normalized)) {
      return
    }
    if (normalized === this.lastTriggeredNormalized) {
      return
    }

    // 取消旧在途
    if (this.abort) {
      this.abort.abort()
      this.abort = null
    }

    const mySeq = ++this.seq
    const abort = new AbortController()
    this.abort = abort
    this.lastTriggeredNormalized = normalized
    this.setGenerating(true)

    try {
      const result = await this.requestTitle({
        text: normalized,
        ...(source ? { source } : {}),
        signal: abort.signal
      })
      if (this.disposed || this.userLocked || mySeq !== this.seq) {
        return
      }
      const title = result.title.trim()
      if (!title) {
        return
      }
      this.hooks.onTitleApplied(title)
    } catch {
      // 静默降级：失败不弹错、不改标题
    } finally {
      if (mySeq === this.seq) {
        this.abort = null
        this.setGenerating(false)
      }
    }
  }

  private cancelPending(_reason: string): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    if (this.abort) {
      this.abort.abort()
      this.abort = null
    }
    if (this.generating) {
      this.setGenerating(false)
    }
    // 递增序号，使晚到响应一律丢弃
    this.seq += 1
  }

  private setGenerating(next: boolean): void {
    if (this.generating === next) {
      return
    }
    this.generating = next
    this.hooks.onGeneratingChange(next)
  }
}
