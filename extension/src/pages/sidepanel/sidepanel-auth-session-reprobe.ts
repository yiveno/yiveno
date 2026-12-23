/**
 * Side Panel：device / binding storage 变更后立刻重探身份 + 金库 + 空库云同步分流。
 * 信号源：官网 handoff → applyIncomingDeviceSession 写 `yiveno:device_session`
 *（及换号时的 `yiveno:account_binding`）→ watchAuthSessionStorage；禁止轮询猜态。
 */

export type SidePanelAuthSessionReprobeDeps = {
  clearClueUrlChipTitleCache: () => void
  loadGreetingIdentity: () => Promise<void>
  loadPreferredName: () => void
  probeMemoryVault: () => void | Promise<void>
  refreshEmptyVaultCloudSync: () => void | Promise<void>
}

/**
 * 调度会话变更后的 UI 重探（同步触发，异步收口）。
 * 调用方挂在 watchAuthSessionStorage 回调内。
 */
export function scheduleSidePanelAuthSessionReprobe(deps: SidePanelAuthSessionReprobeDeps): void {
  // 换号 / 退登：清 URL 芯片会话标题缓存，避免旧账号标题串到新会话
  deps.clearClueUrlChipTitleCache()
  void (async () => {
    await deps.loadGreetingIdentity()
    deps.loadPreferredName()
  })()
  // 登录 / 退登后重探本机库，避免持续打开的 Panel 卡在旧空态
  void deps.probeMemoryVault()
  // 空库云同步分流依赖 GET_SYNC_STATUS.signedIn；须随会话重刷
  void deps.refreshEmptyVaultCloudSync()
}
