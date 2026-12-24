import type { MessageKey } from '@/core/i18n/message-keys'

/**
 * 可注入的翻译函数（core 无 chrome 依赖）。
 * infrastructure `t` 满足此签名；key 须为已登记 MessageKey。
 */
export type TranslateFn = (key: MessageKey, substitutions?: string | string[]) => string
