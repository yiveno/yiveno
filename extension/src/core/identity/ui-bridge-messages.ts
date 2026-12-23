/**
 * 同浏览器官网 ↔ 扩展 UI 状态桥（ADR-019 子集）。
 * 仅保留握手 + Turnstile 试用令牌；常驻登录态 / Connect ack 已拆除。
 * 禁止经本通道传 access/refresh token。
 */
import { z } from 'zod'

/** Port.name；官网 connect / SW onConnectExternal 必须一致。 */
export const UI_BRIDGE_PORT_NAME = 'yiveno-ui-bridge' as const

/** 信封 channel 字面量。 */
export const UI_BRIDGE_CHANNEL = 'yiveno_ui_bridge' as const

/** 握手（连接后各方可推当前快照）。 */
export const BridgeHelloSchema = z.object({
  type: z.literal('bridge_hello'), // 握手
  payload: z.object({
    role: z.enum(['website', 'extension']) // 发送方角色
  })
})

/**
 * 官网 → 扩展：Turnstile captcha token（一次性凭证，非 access/refresh）。
 * 仅匿名 signup 消费；不得转发其它通道、不得持久化。
 */
export const WebsiteTurnstileTokenSchema = z.object({
  type: z.literal('website_turnstile_token'), // Turnstile captcha 回传
  payload: z.object({
    token: z.string().min(1).max(4096) // captcha token 字面量
  })
})

export const UiBridgeInnerMessageSchema = z.union([BridgeHelloSchema, WebsiteTurnstileTokenSchema])

/** Port 上传输的完整信封。 */
export const UiBridgeEnvelopeSchema = z.object({
  channel: z.literal(UI_BRIDGE_CHANNEL),
  v: z.literal(1),
  msg: UiBridgeInnerMessageSchema
})

export type UiBridgeInnerMessage = z.infer<typeof UiBridgeInnerMessageSchema>
export type UiBridgeEnvelope = z.infer<typeof UiBridgeEnvelopeSchema>

/** 构造信封。 */
export function wrapUiBridgeMessage(msg: UiBridgeInnerMessage): UiBridgeEnvelope {
  return { channel: UI_BRIDGE_CHANNEL, v: 1, msg }
}
