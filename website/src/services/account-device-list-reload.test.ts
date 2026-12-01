import { describe, expect, it } from 'vitest'

import {
  DEVICE_LIST_RELOAD_DEBOUNCE_MS,
  decideDeviceListReload,
  decideProbedDevicePresence,
  shouldReloadDevicesOnExtensionAuth
} from './account-device-list-reload'

describe('account-device-list-reload', () => {
  describe('decideDeviceListReload', () => {
    const base = {
      signedIn: true,
      devicesLoading: false,
      deviceActionId: null as string | null,
      msSinceLastReload: null as number | null,
      hasPendingTrailing: false
    }

    it('已登录且空闲 → reload', () => {
      expect(decideDeviceListReload(base)).toEqual({ action: 'reload' })
    })

    it('未登录 → skip not_signed_in', () => {
      expect(decideDeviceListReload({ ...base, signedIn: false })).toEqual({
        action: 'skip',
        reason: 'not_signed_in'
      })
    })

    it('列表加载中 → skip loading（不排尾随）', () => {
      expect(
        decideDeviceListReload({ ...base, devicesLoading: true, msSinceLastReload: 0 })
      ).toEqual({
        action: 'skip',
        reason: 'loading'
      })
    })

    it('改名/撤销进行中 → skip action_in_progress（不排尾随）', () => {
      expect(
        decideDeviceListReload({ ...base, deviceActionId: 'dev-1', msSinceLastReload: 0 })
      ).toEqual({
        action: 'skip',
        reason: 'action_in_progress'
      })
      expect(decideDeviceListReload({ ...base, deviceActionId: '  ' })).toEqual({
        action: 'reload'
      })
    })

    it('窗口内事件 → schedule_trailing（剩余 delay）', () => {
      expect(decideDeviceListReload({ ...base, msSinceLastReload: null })).toEqual({
        action: 'reload'
      })
      expect(decideDeviceListReload({ ...base, msSinceLastReload: 0 })).toEqual({
        action: 'schedule_trailing',
        delayMs: DEVICE_LIST_RELOAD_DEBOUNCE_MS
      })
      expect(
        decideDeviceListReload({
          ...base,
          msSinceLastReload: 200
        })
      ).toEqual({ action: 'schedule_trailing', delayMs: DEVICE_LIST_RELOAD_DEBOUNCE_MS - 200 })
      expect(
        decideDeviceListReload({
          ...base,
          msSinceLastReload: DEVICE_LIST_RELOAD_DEBOUNCE_MS - 1
        })
      ).toEqual({ action: 'schedule_trailing', delayMs: 1 })
    })

    it('尾随到期（窗口已过）→ reload', () => {
      expect(
        decideDeviceListReload({
          ...base,
          msSinceLastReload: DEVICE_LIST_RELOAD_DEBOUNCE_MS,
          hasPendingTrailing: false
        })
      ).toEqual({ action: 'reload' })
    })

    it('多次事件只排一个尾随 → 已有待重试则 trailing_pending', () => {
      expect(
        decideDeviceListReload({
          ...base,
          msSinceLastReload: 100,
          hasPendingTrailing: true
        })
      ).toEqual({ action: 'skip', reason: 'trailing_pending' })
    })

    it('操作中优先于尾随', () => {
      expect(
        decideDeviceListReload({
          ...base,
          deviceActionId: 'x',
          msSinceLastReload: 0,
          hasPendingTrailing: false
        })
      ).toEqual({ action: 'skip', reason: 'action_in_progress' })
    })
  })

  describe('shouldReloadDevicesOnExtensionAuth', () => {
    it('仅 signedIn 为真时触发', () => {
      expect(shouldReloadDevicesOnExtensionAuth({ signedIn: true })).toBe(true)
      expect(shouldReloadDevicesOnExtensionAuth({ signedIn: false })).toBe(false)
    })
  })

  describe('decideProbedDevicePresence', () => {
    it('探到且在列表 → present', () => {
      expect(
        decideProbedDevicePresence({
          probedDeviceId: 'a',
          listedDeviceIds: ['b', 'a'],
          alreadyReloadedForMissingDeviceId: null
        })
      ).toEqual({ kind: 'present', deviceId: 'a' })
    })

    it('探到但不在列表 → 首次 missing_reload', () => {
      expect(
        decideProbedDevicePresence({
          probedDeviceId: ' missing-1 ',
          listedDeviceIds: ['a'],
          alreadyReloadedForMissingDeviceId: null
        })
      ).toEqual({ kind: 'missing_reload', deviceId: 'missing-1' })
    })

    it('探测不在列表只重试一次 → 已重载过则 missing_give_up', () => {
      expect(
        decideProbedDevicePresence({
          probedDeviceId: 'missing-1',
          listedDeviceIds: ['a'],
          alreadyReloadedForMissingDeviceId: 'missing-1'
        })
      ).toEqual({ kind: 'missing_give_up', deviceId: 'missing-1' })
    })

    it('空探测 → null', () => {
      expect(
        decideProbedDevicePresence({
          probedDeviceId: '  ',
          listedDeviceIds: ['a'],
          alreadyReloadedForMissingDeviceId: null
        })
      ).toBeNull()
    })
  })
})
