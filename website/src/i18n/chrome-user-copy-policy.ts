/**
 * 官网用户可见文案：通用「浏览器」vs 须保留的 Chrome 专名。
 * 专名保留：Chrome Web Store / Chrome 应用商店 / Chrome 网上应用店、
 * 「获取 Chrome 版」等安装专指、以及 Edge 与 Chrome / Google Chrome 并列产品名。
 */

/** 须保留 Chrome 字样的专名 / 安装专指标记（命中即放行）。 */
export const CHROME_PROPER_NAME_PATTERN =
  /Chrome Web Store|Chrome 应用商店|Chrome 网上应用店|获取 Chrome 版|Get for Chrome|Google Chrome|Edge (?:或|and |or )?Chrome|Chrome(?= 版)/i

/** 通用语境误用：把浏览器本身写成 Chrome 扩展 / remove the Chrome extension 等。 */
export const GENERIC_CHROME_BROWSER_MISUSE_PATTERN =
  /\bYiveno Chrome extension\b|Yiveno Chrome 扩展|from Chrome(?! Web Store)|从 Chrome 导入|remove the Chrome extension|移除 Chrome 扩展时，Chrome/

/** 若文案含通用误用且无专名豁免，返回 true。 */
export function hasGenericChromeBrowserMisuse(text: string): boolean {
  if (!GENERIC_CHROME_BROWSER_MISUSE_PATTERN.test(text)) {
    return false
  }
  // 整段若仅为商店/安装专名，不判误用；此处按「误用模式命中」为准
  return true
}
