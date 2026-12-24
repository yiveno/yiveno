import { handleOffscreenRuntimeMessage } from '@/offscreen/offscreen-message'

/** v4 Offscreen Document 入口，供未来本地 embedding 等无 DOM 安全任务使用。 */
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  return handleOffscreenRuntimeMessage(message, sendResponse)
})

/*
 * DEV-only：error/warn 指纹全局捕获 → sendMessage 给 SW。
 * 生产 mode DCE。
 */
if (import.meta.env.DEV) {
  void import('@/infrastructure/debug/error-fingerprint/install-error-fingerprint-probe')
    .then(({ installErrorFingerprintProbe }) => {
      installErrorFingerprintProbe({ hostScope: 'VoiceRecall' })
    })
    .catch(() => {
      // 静默
    })
}
