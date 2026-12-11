import { describe, expect, it } from 'vitest'

import {
  DEFAULT_USER_SETTINGS,
  mergeUserSettings,
  normalizePreferredName,
  parseUserSettings,
  PREFERRED_NAME_MAX_LENGTH
} from '@/core/settings/user-settings'

describe('user-settings', () => {
  it('默认开启划词浮层与 AI；内容提炼默认关；书签导入与同步默认关；浏览习惯默认关', () => {
    expect(DEFAULT_USER_SETTINGS.preferredName).toBe('')
    expect(DEFAULT_USER_SETTINGS.selectionToolbarEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.aiFeaturesEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.contentExtractEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.linkStatusSweepEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.chromeBookmarkIngestEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.chromeBookmarkSyncEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.recallOutcomePairSoftAdjustEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.dualThreadLocalLearningEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.dualThreadContributeAggregatesEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.behaviorHistoryEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.voiceRecallOpenEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.captureEchoEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.voiceResultNotificationEnabled).toBe(true)
  })

  it('mergeUserSettings 合并局部更新', () => {
    expect(mergeUserSettings(DEFAULT_USER_SETTINGS, { selectionToolbarEnabled: false })).toEqual({
      preferredName: '',
      selectionToolbarEnabled: false,
      aiFeaturesEnabled: true,
      contentExtractEnabled: false,
      linkStatusSweepEnabled: true,
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false,
      mcpReadOnlyEnabled: false,
      recallOutcomePairSoftAdjustEnabled: true,
      dualThreadLocalLearningEnabled: false,
      dualThreadContributeAggregatesEnabled: false,
      behaviorHistoryEnabled: false,
      uiLocalePreference: 'system',
      colorModePreference: 'system',
      accentPreference: 'sage',
      voiceRecallOpenEnabled: true,
      captureEchoEnabled: true,
      voiceResultNotificationEnabled: true
    })
  })

  it('parseUserSettings 损坏数据回退默认；缺字段补默认', () => {
    expect(parseUserSettings({ selectionToolbarEnabled: false })).toEqual({
      preferredName: '',
      selectionToolbarEnabled: false,
      aiFeaturesEnabled: true,
      contentExtractEnabled: false,
      linkStatusSweepEnabled: true,
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false,
      mcpReadOnlyEnabled: false,
      recallOutcomePairSoftAdjustEnabled: true,
      dualThreadLocalLearningEnabled: false,
      dualThreadContributeAggregatesEnabled: false,
      behaviorHistoryEnabled: false,
      uiLocalePreference: 'system',
      colorModePreference: 'system',
      accentPreference: 'sage',
      voiceRecallOpenEnabled: true,
      captureEchoEnabled: true,
      voiceResultNotificationEnabled: true
    })
    expect(parseUserSettings({ selectionToolbarEnabled: 'yes' })).toEqual(DEFAULT_USER_SETTINGS)
    expect(parseUserSettings({ uiLocalePreference: 'zh_CN' }).uiLocalePreference).toBe('zh_CN')
  })

  it('称呼三态：空 / 有值 / 纯空白；超长截断；持久化往返归一化', () => {
    expect(normalizePreferredName('')).toBe('')
    expect(normalizePreferredName('Alex')).toBe('Alex')
    expect(normalizePreferredName('   ')).toBe('')
    expect(normalizePreferredName('  Ada  ')).toBe('Ada')
    expect(normalizePreferredName('a'.repeat(PREFERRED_NAME_MAX_LENGTH + 5))).toHaveLength(
      PREFERRED_NAME_MAX_LENGTH
    )

    expect(parseUserSettings({}).preferredName).toBe('')
    expect(parseUserSettings({ preferredName: 'Qiwen' }).preferredName).toBe('Qiwen')
    expect(parseUserSettings({ preferredName: '   ' }).preferredName).toBe('')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { preferredName: '  Ada  ' }).preferredName
    ).toBe('Ada')
    expect(mergeUserSettings(DEFAULT_USER_SETTINGS, { preferredName: '   ' }).preferredName).toBe(
      ''
    )
  })

  it('旧数据缺回响/语音通知字段时按默认开（与现状一致）', () => {
    expect(parseUserSettings({ selectionToolbarEnabled: true }).captureEchoEnabled).toBe(true)
    expect(parseUserSettings({}).voiceResultNotificationEnabled).toBe(true)
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { captureEchoEnabled: false }).captureEchoEnabled
    ).toBe(false)
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { voiceResultNotificationEnabled: false })
        .voiceResultNotificationEnabled
    ).toBe(false)
  })

  it('旧数据缺 colorModePreference 时按 system', () => {
    expect(parseUserSettings({}).colorModePreference).toBe('system')
    expect(DEFAULT_USER_SETTINGS.colorModePreference).toBe('system')
  })

  it('旧数据缺 accentPreference 时按 sage', () => {
    expect(parseUserSettings({}).accentPreference).toBe('sage')
    expect(DEFAULT_USER_SETTINGS.accentPreference).toBe('sage')
  })

  it('mergeUserSettings 可写颜色模式三档', () => {
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { colorModePreference: 'dark' }).colorModePreference
    ).toBe('dark')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { colorModePreference: 'light' }).colorModePreference
    ).toBe('light')
  })

  it('mergeUserSettings 可写 Accent 八预设', () => {
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { accentPreference: 'blue' }).accentPreference
    ).toBe('blue')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { accentPreference: 'graphite' }).accentPreference
    ).toBe('graphite')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { accentPreference: 'teal' }).accentPreference
    ).toBe('teal')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { accentPreference: 'terracotta' }).accentPreference
    ).toBe('terracotta')
  })

  it('暗线同意 flag 与内容提炼、浏览习惯缺省为 false', () => {
    expect(parseUserSettings({}).dualThreadLocalLearningEnabled).toBe(false)
    expect(parseUserSettings({}).dualThreadContributeAggregatesEnabled).toBe(false)
    expect(parseUserSettings({}).contentExtractEnabled).toBe(false)
    expect(parseUserSettings({}).behaviorHistoryEnabled).toBe(false)
  })

  it('mergeUserSettings 可打开浏览习惯开关', () => {
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { behaviorHistoryEnabled: true })
        .behaviorHistoryEnabled
    ).toBe(true)
  })

  it('存量缺 sync 且 ingest 开 → sync 真', () => {
    expect(parseUserSettings({ chromeBookmarkIngestEnabled: true }).chromeBookmarkSyncEnabled).toBe(
      true
    )
  })

  it('存量缺 sync 且 ingest 关 → sync 假', () => {
    expect(
      parseUserSettings({ chromeBookmarkIngestEnabled: false }).chromeBookmarkSyncEnabled
    ).toBe(false)
  })

  it('存量已有 sync 值时不被 ingest 覆盖', () => {
    expect(
      parseUserSettings({
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: false
      }).chromeBookmarkSyncEnabled
    ).toBe(false)
    expect(
      parseUserSettings({
        chromeBookmarkIngestEnabled: false,
        chromeBookmarkSyncEnabled: true
      }).chromeBookmarkSyncEnabled
    ).toBe(true)
  })
})
