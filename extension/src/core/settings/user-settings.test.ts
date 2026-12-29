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
    expect(DEFAULT_USER_SETTINGS.selectionToolbarEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.selectionAutoTitleEnabled).toBe(true)
    expect(DEFAULT_USER_SETTINGS.selectionToolbarActions).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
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

  it('mergeUserSettings：旧总开关 false → 全取消保序并派生 enabled', () => {
    const merged = mergeUserSettings(DEFAULT_USER_SETTINGS, { selectionToolbarEnabled: false })
    expect(merged.selectionToolbarEnabled).toBe(false)
    expect(merged.selectionToolbarActions).toEqual([
      { id: 'save', visible: false },
      { id: 'find', visible: false },
      { id: 'note', visible: false }
    ])
  })

  it('parseUserSettings：旧总开关 false → 全取消保序；非法 enabled 回落默认', () => {
    expect(parseUserSettings({ selectionToolbarEnabled: false })).toMatchObject({
      selectionToolbarEnabled: false,
      selectionToolbarActions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
    expect(parseUserSettings({ selectionToolbarEnabled: 'yes' })).toEqual(DEFAULT_USER_SETTINGS)
    expect(parseUserSettings({ uiLocalePreference: 'zh_CN' }).uiLocalePreference).toBe('zh_CN')
  })

  it('parseUserSettings 容错划选动作：未知丢弃、缺 find 插第二位、全关保留、顺序可配', () => {
    expect(
      parseUserSettings({
        selectionToolbarActions: [
          { id: 'note', visible: true },
          { id: 'copy', visible: true },
          { id: 'save', visible: false }
        ]
      }).selectionToolbarActions
    ).toEqual([
      { id: 'note', visible: true },
      { id: 'find', visible: true },
      { id: 'save', visible: false }
    ])
    expect(
      parseUserSettings({
        selectionToolbarActions: [
          { id: 'save', visible: false },
          { id: 'find', visible: false },
          { id: 'note', visible: false }
        ]
      })
    ).toMatchObject({
      selectionToolbarEnabled: false,
      selectionToolbarActions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
  })

  it('旧本机 preferredName 键剥离；不进 UserSettings（称呼跟账号）', () => {
    expect(normalizePreferredName('  Ada  ')).toBe('Ada')
    expect(normalizePreferredName('a'.repeat(PREFERRED_NAME_MAX_LENGTH + 5))).toHaveLength(
      PREFERRED_NAME_MAX_LENGTH
    )
    const parsed = parseUserSettings({
      selectionToolbarEnabled: true,
      preferredName: 'Qiwen'
    })
    expect(parsed).not.toHaveProperty('preferredName')
    expect(parsed.selectionToolbarEnabled).toBe(true)
  })

  it('旧数据缺划词自动标题字段时按默认开', () => {
    expect(parseUserSettings({}).selectionAutoTitleEnabled).toBe(true)
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { selectionAutoTitleEnabled: false })
        .selectionAutoTitleEnabled
    ).toBe(false)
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

  it('旧数据缺 interfaceAnimationPreference 时按 system', () => {
    expect(parseUserSettings({}).interfaceAnimationPreference).toBe('system')
    expect(DEFAULT_USER_SETTINGS.interfaceAnimationPreference).toBe('system')
  })

  it('mergeUserSettings 可写界面动画三档', () => {
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { interfaceAnimationPreference: 'off' })
        .interfaceAnimationPreference
    ).toBe('off')
    expect(
      mergeUserSettings(DEFAULT_USER_SETTINGS, { interfaceAnimationPreference: 'on' })
        .interfaceAnimationPreference
    ).toBe('on')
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

  it('存量已有 sync=true 时不被 ingest 覆盖', () => {
    expect(
      parseUserSettings({
        chromeBookmarkIngestEnabled: false,
        chromeBookmarkSyncEnabled: true
      }).chromeBookmarkSyncEnabled
    ).toBe(true)
  })

  it('ADR-031 只导入（ingest 开 + sync 关）→ 映射为关', () => {
    const parsed = parseUserSettings({
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: false
    })
    expect(parsed.chromeBookmarkSyncEnabled).toBe(false)
    expect(parsed.chromeBookmarkIngestEnabled).toBe(false)
  })

  it('ADR-031 同步开保持 ingest/sync 同开', () => {
    const parsed = parseUserSettings({
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: true
    })
    expect(parsed.chromeBookmarkSyncEnabled).toBe(true)
    expect(parsed.chromeBookmarkIngestEnabled).toBe(true)
  })

  it('批4 双关：ingest/sync 均 false', () => {
    const parsed = parseUserSettings({
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })
    expect(parsed.chromeBookmarkSyncEnabled).toBe(false)
    expect(parsed.chromeBookmarkIngestEnabled).toBe(false)
  })

  it('批4 读路径强制 ingest=sync（sync 开 + 残留 ingest 关 → ingest 派生真）', () => {
    const parsed = parseUserSettings({
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: true
    })
    expect(parsed.chromeBookmarkSyncEnabled).toBe(true)
    expect(parsed.chromeBookmarkIngestEnabled).toBe(true)
  })
})
