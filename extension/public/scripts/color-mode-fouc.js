/**
 * 扩展页首帧防闪：同步读 localStorage 镜像，写 data-color-scheme + colorScheme。
 * 须在 CSS 之前以经典（非 module）脚本加载；MV3 CSP 仅允许 self 外链，禁止内联。
 */
;(function () {
  try {
    var key = 'yiveno.colorModePreference'
    var preference = localStorage.getItem(key) || 'system'
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    var dark = preference === 'dark' || (preference !== 'light' && prefersDark)
    var scheme = dark ? 'dark' : 'light'
    document.documentElement.setAttribute('data-color-scheme', scheme)
    document.documentElement.style.colorScheme = scheme
  } catch (_error) {
    // 隐私模式等：保持未设属性；installExtensionColorMode 稍后对齐
  }
})()
