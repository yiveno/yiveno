import { describe, expect, test } from 'vitest'

import { en } from './en'
import { zh } from './zh'
import { t, tFormat } from './t'

describe('website i18n', () => {
  test('en / zh_CN 键集合一致', () => {
    const enKeys = Object.keys(en).sort()
    const zhKeys = Object.keys(zh).sort()
    expect(zhKeys).toEqual(enKeys)
  })

  test('首页 / FAQ / 页脚键中英齐全（Highlight 定版）', () => {
    expect(t('home.hero.title', 'zh_CN')).toBe('带回你存下的那一行，还能对回原文核对。')
    expect(t('home.hero.title', 'en')).toBe(
      'Bring back the line you saved. Check it against the source.'
    )
    expect(t('footer.tagline', 'zh_CN')).toBe('带回那一行，对回原文核对。')
    expect(t('footer.tagline', 'en')).toBe('Bring back the line. Check it against the source.')
    expect(t('footer.faq', 'zh_CN')).toBe('常见问题')
    expect(t('faq.what_is.q', 'zh_CN')).toContain('Yiveno')
    expect(t('home.geo.title_html', 'zh_CN')).toContain('home-kicker-em')
    expect(t('home.hero.cta.chrome', 'en')).toBe('Add to Chrome — free')
    expect(t('home.hero.cta.chrome', 'zh_CN')).toBe('免费添加到 Chrome')
    expect(t('home.hero.cta.edge', 'en')).toBe('Add to Microsoft Edge — free')
    expect(t('home.hero.cta.note', 'en')).toBe(
      'Free to start. Install, highlight your first line, done — no account needed to try.'
    )
    expect(t('home.notebook.title', 'zh_CN')).toBe('个人重点本')
    expect(t('home.notebook.card_2_quote', 'en')).toContain('lithium-ion')
  })

  test('pricing / login tool_guide / legal 壳键中英齐全', () => {
    const keys = [
      'pricing.title',
      'pricing.pro.subscribe',
      'pricing.pro.sign_in_subscribe',
      'pricing.pro.confirming',
      'pricing.plan.retry',
      'pricing.checkout.pending',
      'pricing.checkout.failed',
      'pricing.checkout.need_session',
      'pricing.checkout.dismiss',
      'pricing.region',
      'checkout.title',
      'checkout.lede',
      'checkout.cta',
      'pricing.pro.f5',
      'login.connect_done.title',
      'login.connect_done.lede',
      'login.connect_done.guide',
      'login.connect_done.pricing',
      'login.tool_guide.title',
      'login.tool_guide.lede',
      'login.tool_guide.connect',
      'login.tool_guide.install',
      'login.tool_guide.install_soon',
      'login.tool_guide.portal',
      'login.tool_guide.pricing',
      'login.tool_guide.home',
      'login.hint.portal',
      'login.status.openingPortal',
      'login.error.connectFailed',
      'login.error.connectUnreachable',
      'login.error.connectApiUnreachable',
      'login.error.connectExpired',
      'login.error.connectParamsIncomplete',
      'login.error.intentExpired',
      'login.toast.botCheckPending',
      'toast.dismiss',
      'login.cta.checking',
      'login.error.botCheckExhausted',
      'pricing.portal_entry',
      'pricing.portal_return',
      'pricing.error.portal_failed',
      'account.loading',
      'faq.contact.title',
      'faq.contact.bugs.title',
      'privacy.title',
      'privacy.translation_note',
      'terms.title',
      'terms.translation_note'
    ] as const
    for (const key of keys) {
      expect(t(key, 'en').length).toBeGreaterThan(0)
      expect(t(key, 'zh_CN').length).toBeGreaterThan(0)
    }
    expect(t('pricing.title', 'zh_CN')).toBe('定价')
    expect(t('login.connect_done.title', 'zh_CN')).toBe('扩展已连接')
    expect(t('login.tool_guide.title', 'zh_CN')).toContain('连接')
    expect(t('home.notebook.title', 'en')).toBe('Your Vault')
    expect(t('pricing.lede', 'en')).toContain('not a smarter Find')
    expect(t('pricing.region', 'en')).toContain('excluding Quebec')
    expect(t('faq.contact.title', 'zh_CN')).toBe('联系')
    expect(t('privacy.translation_note', 'zh_CN')).toMatch(/英文/)
    // 已去常驻登录顶栏：这些键不得残留
    expect(Object.keys(en)).not.toContain('nav.sign_in')
    expect(Object.keys(en)).not.toContain('nav.account')
    expect(Object.keys(en)).not.toContain('pricing.current_plan')
  })

  test('login.toast.codeSent 占位替换', () => {
    expect(tFormat('login.toast.codeSent', { email: 'a@b.co' }, 'en')).toBe('Code sent to a@b.co')
    expect(tFormat('login.toast.codeSent', { email: 'a@b.co' }, 'zh_CN')).toBe(
      '验证码已发到 a@b.co'
    )
  })
})
