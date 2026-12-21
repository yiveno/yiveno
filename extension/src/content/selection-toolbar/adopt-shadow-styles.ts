/**
 * Content Shadow：Constructable Stylesheets（Chrome 73+）+ popover Top Layer 辅助。
 * 样式字符串由调用方传入，避免与 voice/region 模块循环依赖。
 */

const sheetByCss = new Map<string, CSSStyleSheet>()

function sheetFor(cssText: string): CSSStyleSheet {
  const cached = sheetByCss.get(cssText)
  if (cached) {
    return cached
  }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(cssText)
  sheetByCss.set(cssText, sheet)
  return sheet
}

/** 优先 adoptedStyleSheets；无能力 / 抛错时回退 `<style>`（勿用 `in` 收窄，TS DOM 恒有该字段）。 */
export function adoptShadowCss(
  shadow: ShadowRoot,
  cssText: string,
  doc: Document = document
): void {
  try {
    if (
      typeof CSSStyleSheet === 'function' &&
      typeof CSSStyleSheet.prototype.replaceSync === 'function'
    ) {
      shadow.adoptedStyleSheets = [sheetFor(cssText)]
      return
    }
  } catch {
    // happy-dom / 旧 stub
  }
  const style = doc.createElement('style')
  style.textContent = cssText
  shadow.appendChild(style)
}

/**
 * 注入浮层升 Top Layer：`popover=manual` + showPopover。
 * 失败静默（单测 stub / 策略禁用）。
 */
export function openContentPopoverHost(host: HTMLElement): void {
  try {
    host.setAttribute('popover', 'manual')
    if (typeof host.showPopover === 'function' && !host.matches(':popover-open')) {
      host.showPopover()
    }
  } catch {
    // 保留普通 fixed 层
  }
}

/** 卸挂载前关闭 Top Layer。 */
export function closeContentPopoverHost(host: HTMLElement | null | undefined): void {
  if (!host) {
    return
  }
  try {
    if (typeof host.hidePopover === 'function' && host.matches(':popover-open')) {
      host.hidePopover()
    }
  } catch {
    // ignore
  }
}
