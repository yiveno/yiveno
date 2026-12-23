import { describe, expect, it } from 'vitest'

import { UiBridgeEnvelopeSchema, wrapUiBridgeMessage } from '@/core/identity/ui-bridge-messages'

describe('ui-bridge-messages', () => {
  it('wrap + parse bridge_hello', () => {
    const envelope = wrapUiBridgeMessage({
      type: 'bridge_hello',
      payload: { role: 'website' }
    })
    expect(UiBridgeEnvelopeSchema.parse(envelope)).toMatchObject({
      msg: { type: 'bridge_hello', payload: { role: 'website' } }
    })
  })

  it('wrap + parse website_turnstile_token', () => {
    const envelope = wrapUiBridgeMessage({
      type: 'website_turnstile_token',
      payload: { token: 'tok-abc' }
    })
    expect(UiBridgeEnvelopeSchema.parse(envelope).msg).toEqual({
      type: 'website_turnstile_token',
      payload: { token: 'tok-abc' }
    })
  })

  it('拒绝已拆除的 Connect / 登录态消息', () => {
    expect(
      UiBridgeEnvelopeSchema.safeParse({
        channel: 'yiveno_ui_bridge',
        v: 1,
        msg: { type: 'website_auth_changed', payload: { signedIn: true } }
      }).success
    ).toBe(false)
    expect(
      UiBridgeEnvelopeSchema.safeParse({
        channel: 'yiveno_ui_bridge',
        v: 1,
        msg: { type: 'request_extension_connect', payload: { extensionId: 'x' } }
      }).success
    ).toBe(false)
    expect(
      UiBridgeEnvelopeSchema.safeParse({
        channel: 'yiveno_ui_bridge',
        v: 1,
        msg: { type: 'website_connect_ack', payload: {} }
      }).success
    ).toBe(false)
  })
})
