/**
 * 登录邮箱事前提示：仅失焦或提交后、且已输入非空时才报 invalid。
 * 空框首屏不得出现 invalidEmail。
 */

export function shouldShowEmailInvalidHint(input: {
  emailRaw: string
  fieldTouched: boolean
  submitAttempted: boolean
  isValid: boolean
}): boolean {
  if (!input.fieldTouched && !input.submitAttempted) return false
  if (!input.emailRaw.trim()) return false
  return !input.isValid
}
