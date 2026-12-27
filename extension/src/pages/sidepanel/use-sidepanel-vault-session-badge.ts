/**
 * Side Panel 展开会话：划选保存成功 → 金库入口 +N 角标。
 * 仅本展开期累加；进金库 / 关面板清零；失败与非法推送不加。
 */
import { ref } from 'vue'

import { parseExcerptCaptureSucceededMessage } from '@/core/messaging/ui-messages'

/** Side Panel 金库会话角标状态与消息处理。 */
export function useSidepanelVaultSessionBadge() {
  /** 本次面板展开期间新增保存条数；0 = 不展示角标 */
  const vaultSessionSaveCount = ref(0)

  /** SW → UI：EXCERPT_CAPTURE_SUCCEEDED → +1 */
  function handleExcerptCaptureSucceededPush(message: unknown): void {
    if (!parseExcerptCaptureSucceededMessage(message)) {
      return
    }
    vaultSessionSaveCount.value += 1
  }

  /** 点击金库入口或面板卸载：清零，不跨会话攒数 */
  function clearVaultSessionSaveCount(): void {
    vaultSessionSaveCount.value = 0
  }

  return {
    vaultSessionSaveCount,
    handleExcerptCaptureSucceededPush,
    clearVaultSessionSaveCount
  }
}
