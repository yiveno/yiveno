/**
 * 官网 ↔ 扩展 externally_connectable 桥消息 type 名单点。
 * Zod literal / sendMessage type 须引用本常量；禁止两侧手写裸字符串副本。
 */

export const BRIDGE_MESSAGE_TYPES = {
  /** 官网 Connect 回传 device token */
  AUTH_DEVICE_HANDOFF: 'YIVENO_AUTH_DEVICE_HANDOFF',
  /** 官网问扩展登录态（Connect 前短路） */
  EXTENSION_AUTH_STATUS_PROBE: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE'
} as const

export type BridgeMessageType = (typeof BRIDGE_MESSAGE_TYPES)[keyof typeof BRIDGE_MESSAGE_TYPES]

/** 兼容旧名：与历史字面量一一对应 */
export const YIVENO_AUTH_DEVICE_HANDOFF = BRIDGE_MESSAGE_TYPES.AUTH_DEVICE_HANDOFF
export const YIVENO_EXTENSION_AUTH_STATUS_PROBE = BRIDGE_MESSAGE_TYPES.EXTENSION_AUTH_STATUS_PROBE

export const BRIDGE_MESSAGE_TYPE_VALUES: readonly BridgeMessageType[] = Object.freeze(
  Object.values(BRIDGE_MESSAGE_TYPES)
)
