/**
 * Getting Started 出口互斥：footer 恒显弱/强出口；授权卡旁 skip 不同时双显。
 * 无库种 settle 后仍保留 footer 弱出口（不再收起）。
 */
export function resolveGettingStartedExitVisibility(): {
  showFooterContinue: boolean
  showAuthCardSkipContinue: boolean
} {
  return {
    showFooterContinue: true,
    showAuthCardSkipContinue: false
  }
}
