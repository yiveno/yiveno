/** 可聚焦元素选择器（Modal 焦点陷阱） */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** 嵌套 Modal：每层 bind 入栈，cleanup 出栈还原对应层打开前焦点 */
const previousFocusStack: Array<HTMLElement | null> = []

/**
 * 记录对话框外最近一次非 body 焦点。
 * 异步打开 / 触发钮 busy 失焦后 activeElement 常已落 body，关闭时仍须还原到触发钮。
 */
let lastFocusOutsideDialog: HTMLElement | null = null
let focusTrackingInstalled = false

function isDialogSurface(element: HTMLElement): boolean {
  return Boolean(element.closest('[role="dialog"], .app-modal-backdrop'))
}

function trackFocusOutsideDialog(event: FocusEvent): void {
  const target = event.target
  if (!(target instanceof HTMLElement)) {
    return
  }
  if (target === document.body || target === document.documentElement) {
    return
  }
  if (isDialogSurface(target)) {
    return
  }
  lastFocusOutsideDialog = target
}

/** 安装文档级焦点跟踪（幂等）；Modal 打开前捕获触发元素。 */
export function ensureModalFocusRestoreTracking(): void {
  if (focusTrackingInstalled || typeof document === 'undefined') {
    return
  }
  document.addEventListener('focusin', trackFocusOutsideDialog, true)
  focusTrackingInstalled = true
}

/** 解析本层应还原的焦点：优先当前非 body 焦点，否则用对话框外最近一次。 */
export function resolveModalRestoreFocus(preferred?: HTMLElement | null): HTMLElement | null {
  if (preferred) {
    return preferred
  }
  const active = document.activeElement
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement &&
    !isDialogSurface(active)
  ) {
    return active
  }
  return lastFocusOutsideDialog
}

/** 元素是否应参与 Modal 焦点陷阱。 */
export function isElementFocusableVisible(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') {
    return false
  }
  if (element.hasAttribute('disabled') || element.tabIndex === -1) {
    return false
  }
  return true
}

/** 收集容器内可见且可聚焦的元素 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isElementFocusableVisible
  )
}

/** 聚焦容器内第一个可聚焦元素 */
export function focusFirstElement(container: HTMLElement): void {
  getFocusableElements(container)[0]?.focus()
}

/** Tab / Shift+Tab 在容器内循环；焦点在容器外时拉回首/末项 */
export function handleTabTrap(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== 'Tab') {
    return
  }

  const focusable = getFocusableElements(container)
  if (focusable.length === 0) {
    event.preventDefault()
    return
  }

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) {
    return
  }
  const active = document.activeElement
  const outside = !(active instanceof Node) || !container.contains(active)

  if (event.shiftKey) {
    if (active === first || outside) {
      event.preventDefault()
      last.focus()
    }
    return
  }

  if (active === last || outside) {
    event.preventDefault()
    first.focus()
  }
}

/** 绑定 Modal 焦点陷阱；返回清理函数 */
export function bindModalFocusTrap(
  container: HTMLElement,
  options?: { restoreFocusTo?: HTMLElement | null }
): () => void {
  ensureModalFocusRestoreTracking()
  previousFocusStack.push(resolveModalRestoreFocus(options?.restoreFocusTo))

  const onKeyDown = (event: KeyboardEvent) => {
    handleTabTrap(event, container)
  }

  // 绑 document：焦点逃出容器时仍能拦截 Tab 拉回
  document.addEventListener('keydown', onKeyDown)
  focusFirstElement(container)

  return () => {
    document.removeEventListener('keydown', onKeyDown)
    restoreFocus()
  }
}

/** 关闭 Modal 后将焦点还原到本层打开前的元素（出栈） */
export function restoreFocus(): void {
  const previous = previousFocusStack.pop() ?? null
  previous?.focus()
}

/** 测试用：清空焦点还原栈与对话框外焦点跟踪 */
export function resetModalFocusStateForTest(): void {
  previousFocusStack.length = 0
  lastFocusOutsideDialog = null
}

// 模块加载即跟踪：异步打开前触发钮 busy 失焦时仍留有还原目标
ensureModalFocusRestoreTracking()
