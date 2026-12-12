/**
 * 扩展 vs 官网账号是否「真实异账号」冲突（UI 提示用）。
 * C2/D：身份两态（未登录试用令牌 / 已登录 device）；不再有匿名占位豁免。
 */

export function isWebsiteAccountMismatch(input: {
  /** 扩展侧已有 binding + device 凭证 */
  extensionSignedIn: boolean
  /** 扩展 AccountBinding.accountId */
  extensionAccountId: string | null | undefined
  /** 官网 UI 桥 userId；未登录则为空 */
  websiteUserId: string | null | undefined
}): boolean {
  if (!input.extensionSignedIn) {
    return false
  }
  const extensionId = input.extensionAccountId?.trim()
  if (!extensionId) {
    return false
  }
  const websiteId = input.websiteUserId?.trim()
  if (!websiteId) {
    return false
  }
  return websiteId !== extensionId
}
