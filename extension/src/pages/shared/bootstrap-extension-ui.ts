/**
 * 扩展页 UI 引导：全局样式 + 滚动条「滚动中显示」绑定。
 * 各 pages 下 main.ts 统一从此入口引入（勿只引 CSS 漏绑 JS）。
 * NLG 门禁存储动态加载，避免 Side Panel 首帧静态拖入 Zod。
 */

import '@/styles/extension-ui.css'
import { bindScrollingScrollbarIndicator } from '@/ui/bind-scrolling-scrollbar'
import { installExtensionColorMode } from '@/ui/color-mode/install-extension-color-mode'

// 颜色模式：对齐 storage + 媒体变化；首帧防闪靠各页 HTML 内联脚本
installExtensionColorMode()
bindScrollingScrollbarIndicator()
// 画像叙事 / 聚类等在扩展页跑 LLM 门禁；预热本地度量落盘（惰性，不进首帧 Zod）
void import('@/infrastructure/storage/nlg-gate-metrics-storage')
  .then(({ installNlgGateMetricsChromeStorage }) => installNlgGateMetricsChromeStorage())
  .catch(() => {
    // 静默
  })

/*
 * DEV-only CLS 探针（§5.7 Layout Instability）+ error/warn 指纹探针：
 * 动态 import + import.meta.env.DEV；生产 mode DCE，产物不含上述 install。
 */
if (import.meta.env.DEV) {
  void import('@/infrastructure/debug/cls-probe/install-cls-probe')
    .then(({ installClsProbe }) => {
      installClsProbe()
    })
    .catch(() => {
      // 静默：探针失败不影响产品页
    })
  void import('@/infrastructure/debug/error-fingerprint/install-error-fingerprint-probe')
    .then(({ installErrorFingerprintProbe }) => {
      // hostScope 由探针按 pathname 解析；禁止写死 SidePanel
      installErrorFingerprintProbe()
    })
    .catch(() => {
      // 静默：探针失败不影响产品页
    })
}
