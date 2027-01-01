/**
 * 按钮四状态批 · P0 两缺陷契约锁：
 * 1) 设备吊销失败：专用 revokeDeviceError，禁透传 accountDevicesError；弹窗 :error + 确认钮重试态
 * 2) savePreferredName 失败：保留编辑态与草稿、行内贴因、保存钮重试；禁 toast 双报
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const settingsDir = resolve(import.meta.dirname)
const uiDir = resolve(import.meta.dirname, '../../ui')

function readSettings(name: string): string {
  return readFileSync(resolve(settingsDir, name), 'utf8')
}

function readUi(name: string): string {
  return readFileSync(resolve(uiDir, name), 'utf8')
}

describe('P0 · 设备吊销弹窗错误通道', () => {
  it('失败写 revokeDeviceError，不写 accountDevicesError', () => {
    const account = readSettings('use-settings-page-account.ts')
    const confirmFn = account.slice(
      account.indexOf('async function confirmRevokeAccountDevice'),
      account.indexOf('async function openManagePlanPortal')
    )
    expect(confirmFn).toContain('revokeDeviceError.value = formatAccountDevicesError')
    expect(confirmFn).not.toContain('accountDevicesError.value')
  })

  it('SettingsPageDialogs 吊销弹窗绑 :error=revokeDeviceError，不透传 accountDevicesError', () => {
    const dialogs = readSettings('SettingsPageDialogs.vue')
    const revokeBlock = dialogs.slice(
      dialogs.indexOf(':open="revokeDeviceDialogOpen"'),
      dialogs.indexOf(':open="confirmDialogOpen"')
    )
    expect(revokeBlock).toMatch(/:error="revokeDeviceError/)
    expect(revokeBlock).not.toContain('accountDevicesError')
  })
})

describe('P0 · savePreferredName 失败保留编辑态', () => {
  it('失败路径不退出编辑、不回滚草稿、不 showToastError', () => {
    const account = readSettings('use-settings-page-account.ts')
    const saveFn = account.slice(
      account.indexOf('async function savePreferredName'),
      account.indexOf('function onPreferredNameBlur')
    )
    expect(saveFn).not.toContain('showToastError')
    expect(saveFn).toContain('preferredNameError.value = tAccountSyncError')
    expect(saveFn).toContain("preferredNameError.value = t('settings_error_update')")
    // 失败分支不得回滚草稿
    expect(saveFn).not.toMatch(/preferredNameDraft\.value\s*=\s*previous/)
    // !response.ok 分支块（到 return）不得退出编辑
    const failOk = saveFn.match(/if\s*\(\s*!response\.ok\s*\)\s*\{([\s\S]*?)\n\s*return\n\s*\}/)
    expect(failOk?.[1]).toBeTruthy()
    expect(failOk?.[1]).not.toMatch(/preferredNameEditing\.value\s*=\s*false/)
  })

  it('编辑态接入 AppInlineEditable：原地红边 + 浮文承载失败原因', () => {
    const panels = readSettings('SettingsSectionPanels.vue')
    expect(panels).toContain('AppInlineEditable')
    expect(panels).toContain('display-test-id="settings-preferred-name-trigger"')
    expect(panels).toContain('editor-test-id="settings-preferred-name-editor"')
    expect(panels).toContain('error-test-id="settings-preferred-name-error"')
    expect(panels).toContain(':error="preferredNameError"')
    expect(panels).toContain(':invalid="Boolean(preferredNameError)"')
  })
})

describe('P0 · AppConfirmModal error→重试+红叉', () => {
  it('error 非空确认钮切 action_retry 并触发微确认红叉通道', () => {
    const modal = readUi('AppConfirmModal.vue')
    expect(modal).toContain("t('action_retry')")
    expect(modal).toContain('isRetryState')
    expect(modal).toContain('app-confirm-modal:confirm')
    expect(modal).toContain("triggerMicroConfirm(CONFIRM_MICRO_CHANNEL, 'error'")
    expect(modal).toContain("return 'refresh'")
  })
})
