/**
 * 界面动画总开关：偏好解析与有效判定（无 Zod；content 与扩展页共用）。
 * 用户显式 on/off 优先；system 才跟 prefers-reduced-motion。
 */

/** 用户可选界面动画偏好。 */
export type InterfaceAnimationPreference =
  | 'system' // 跟随系统减动效
  | 'on' // 强制开（仪式可播）
  | 'off' // 强制关（仪式直达）

/** 默认：跟随系统（无减动效时 = 开）。 */
export const DEFAULT_INTERFACE_ANIMATION_PREFERENCE: InterfaceAnimationPreference = 'system'

/** 解析未知值为偏好；非法 / 缺省 → system。 */
export function parseInterfaceAnimationPreference(value: unknown): InterfaceAnimationPreference {
  if (value === 'on' || value === 'off' || value === 'system') {
    return value
  }
  return DEFAULT_INTERFACE_ANIMATION_PREFERENCE
}

/**
 * 单点判定：on 强制开；off 强制关；system → !prefersReducedMotion。
 * @param prefersReducedMotion `matchMedia('(prefers-reduced-motion: reduce)').matches`
 */
export function resolveInterfaceAnimationEnabled(
  preference: InterfaceAnimationPreference,
  prefersReducedMotion: boolean
): boolean {
  if (preference === 'on') {
    return true
  }
  if (preference === 'off') {
    return false
  }
  return !prefersReducedMotion
}
