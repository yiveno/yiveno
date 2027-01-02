/**
 * AppScrollJump 全覆盖契约：主表面各挂一处；禁 absolute；弹窗/嵌套豁免防双胶囊。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(root, 'src', rel), 'utf8')
}

/** 产品页入口（options_ui=settings.html；无独立 popup） */
const REQUIRED_MOUNTS = [
  ['pages/sidepanel/SidePanel.vue', 'Side Panel 会话主滚'],
  ['pages/settings/Settings.vue', 'Settings 右栏主滚'],
  ['pages/vault/ExcerptVaultList.vue', 'Vault 摘录列表主滚'],
  ['pages/vault/BookmarkVaultTree.vue', 'Vault 书签树主滚'],
  ['pages/vault/Vault.vue', 'Vault panel-body 非内滚兜底'],
  ['pages/detail/Detail.vue', 'Detail document'],
  ['pages/review/ReviewPage.vue', 'Review document'],
  ['pages/getting-started/GettingStarted.vue', 'Getting Started document']
] as const

/**
 * 豁免面不得挂 AppScrollJump（与页面级胶囊同屏双挂；或非主阅读层）。
 * 理由见用例名 / 枚举汇报。
 */
const EXEMPT_NO_MOUNT = [
  ['ui/AppModal.vue', '弹窗壳主体滚动；与页级不得双胶囊'],
  ['ui/AppConfirmModal.vue', '短确认弹层'],
  ['pages/detail/DetailNoteFormModal.vue', '附注表单弹窗；页已挂 document'],
  ['pages/detail/DetailNoteTimeline.vue', '页内次级嵌套滚；主阅读层已挂'],
  ['pages/vault/ManualExcerptCaptureModal.vue', '短表单弹窗'],
  ['pages/settings/SettingsPageDialogs.vue', 'Settings 弹窗叠层'],
  ['pages/shared/LoginMigrationDialog.vue', '登录迁移短弹窗'],
  ['pages/sidepanel/components/RecallComposer.vue', 'composer 内部滚'],
  ['pages/sidepanel/RecallResultCard.vue', '卡内摘要滚'],
  ['pages/sidepanel/components/RecallConversation.vue', '菜单/quick-feedback 非本组件'],
  ['pages/settings/SettingsPersonalizationPanel.vue', 'textarea/短预览内部滚']
] as const

describe('AppScrollJump 全覆盖契约', () => {
  it.each(REQUIRED_MOUNTS)('%s（%s）挂载 AppScrollJump', (rel, _label) => {
    const source = readSrc(rel)
    expect(source).toMatch(/<AppScrollJump\b/)
    expect(source).not.toMatch(/<AppScrollJump[^>]*\bposition=/)
  })

  it.each(EXEMPT_NO_MOUNT)('%s 豁免不挂（%s）', (rel, _reason) => {
    expect(readSrc(rel)).not.toMatch(/AppScrollJump/)
  })

  it('Vault 非内滚兜底与列表/树并存：内滚态 panel overflow hidden 且卸载外层胶囊防双挂拦截', () => {
    const vault = readSrc('pages/vault/Vault.vue')
    expect(vault).toMatch(/vaultPanelUsesInnerScroll/)
    expect(vault).toMatch(/\.vault-panel-body--inner-scroll\s*\{[\s\S]*?overflow:\s*hidden/)
    expect(vault).toMatch(
      /<AppScrollJump\s+v-if="!vaultPanelUsesInnerScroll"\s+:target="vaultPanelBodyRef"/
    )
  })

  it('scroll-jump.css：隐身态 .scroll-jump__capsule 默认禁命中，仅可见态开启 pointer-events:auto', () => {
    const css = readFileSync(resolve(root, '../packages/design-tokens/css/scroll-jump.css'), 'utf8')
    expect(css).toMatch(/\.scroll-jump__capsule\s*\{[\s\S]*?pointer-events:\s*none;/)
    expect(css).toMatch(
      /\.scroll-jump--visible\s+\.scroll-jump__capsule\s*\{[\s\S]*?pointer-events:\s*auto;/
    )
    expect(css).toMatch(
      /@container\s+scroll-jump\s+scroll-state\(scrollable:\s*y\)\s*\{[\s\S]*?\.app-scroll-jump\.scroll-jump\s+\.scroll-jump__capsule\s*\{[\s\S]*?pointer-events:\s*auto;/
    )
  })

  it('组件硬编码 fixed；无 absolute 定位分支', () => {
    const vue = readSrc('ui/AppScrollJump.vue')
    expect(vue).toMatch(/position:\s*'fixed'/)
    expect(vue).not.toMatch(/position\?:\s*'fixed'\s*\|\s*'absolute'/)
  })

  it('页面入口清单闭集：仅 6 个产品 html（无 popup；options=settings）', () => {
    const pages = [
      'pages/sidepanel/index.html',
      'pages/settings/index.html',
      'pages/vault/index.html',
      'pages/detail/index.html',
      'pages/review/index.html',
      'pages/getting-started/index.html'
    ]
    for (const rel of pages) {
      expect(readFileSync(resolve(root, 'src', rel), 'utf8').length).toBeGreaterThan(0)
    }
    const manifest = readFileSync(resolve(root, 'public/manifest.json'), 'utf8')
    expect(manifest).toMatch(/"page":\s*"settings\.html"/)
    expect(manifest).not.toMatch(/"default_popup"/)
  })
})
