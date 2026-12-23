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

  test('首页 / FAQ / 页脚键中英齐全且不用「找回」默认译', () => {
    expect(t('home.hero.title', 'zh_CN')).toBe('找到你存过的。')
    expect(t('home.hero.title', 'zh_CN')).not.toMatch(/找回/)
    expect(t('footer.tagline', 'zh_CN')).toBe('· 找到你存过的。')
    expect(t('footer.faq', 'zh_CN')).toBe('常见问题')
    expect(t('faq.what_is.q', 'zh_CN')).toContain('Yiveno')
    expect(t('home.geo.title_html', 'zh_CN')).toContain('home-kicker-em')
  })

  test('pricing / login connect_done / legal 壳键中英齐全', () => {
    const keys = [
      'pricing.title',
      'pricing.current_plan',
      'pricing.free.cta',
      'pricing.free.current_status',
      'pricing.free.included_in_pro',
      'pricing.pro.subscribe',
      'pricing.pro.sign_in_subscribe',
      'pricing.pro.confirming',
      'pricing.pro.until_free',
      'pricing.pro.manage_in_extension',
      'pricing.plan.unknown',
      'pricing.plan.retry',
      'pricing.checkout.pending',
      'pricing.checkout.failed',
      'pricing.checkout.dismiss',
      'pricing.fx_note',
      'login.connect_done.title',
      'login.connect_done.lede',
      'login.connect_done.guide',
      'login.connect_done.pricing',
      'account.loading',
      'nav.account',
      'nav.sign_out',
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
    expect(t('login.connect_done.title', 'zh_CN')).toBe('扩展已接通')
    expect(t('faq.contact.title', 'zh_CN')).toBe('联系')
    expect(t('privacy.translation_note', 'zh_CN')).toMatch(/英文/)
  })

  test('login.toast.codeSent 占位替换', () => {
    expect(tFormat('login.toast.codeSent', { email: 'a@b.co' }, 'en')).toBe('Code sent to a@b.co')
    expect(tFormat('login.toast.codeSent', { email: 'a@b.co' }, 'zh_CN')).toBe(
      '验证码已发到 a@b.co'
    )
  })
})
