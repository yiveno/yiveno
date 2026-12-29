/**
 * 官网 JSON-LD 构建（GEO / 常规 SEO）。
 * 事实须与可见文案、yiveno-docs/specs/billing/pricing.md、Install CTA 一致；禁止 InStock 冒充可装。
 * FAQ 英文答案与 `i18n/en.ts` 单源（FAQ_ENTRIES 由 en 键组装）。
 */

import { en } from '../i18n/en'

export const CANONICAL_ORIGIN = 'https://yiveno.com'

export const ORG_ID = `${CANONICAL_ORIGIN}/#organization`
export const WEBSITE_ID = `${CANONICAL_ORIGIN}/#website`
export const SOFTWARE_ID = `${CANONICAL_ORIGIN}/#software`

/** 产品一句话（与首页 Highlight 定版 / GEO 事实面对齐） */
export const PRODUCT_DESCRIPTION =
  'Highlight a line, add why it mattered, and later describe it in your own words. Yiveno helps surface the match—with your note and the original page attached, so you can verify it instead of trusting a summary. Browser extension for Microsoft Edge and Google Chrome. Currently private testing for the United States and Canada (excluding Quebec); Mainland China not supported.'

export type FaqEntry = {
  question: string
  answer: string
}

/** Organization + WebSite + SoftwareApplication（首页 @graph） */
export function buildHomeJsonLdGraph(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': ORG_ID,
        name: 'Yiveno',
        url: CANONICAL_ORIGIN,
        logo: `${CANONICAL_ORIGIN}/images/logo-mark.png`,
        sameAs: ['https://github.com/yiveno'],
        email: 'support@yiveno.com'
      },
      {
        '@type': 'WebSite',
        '@id': WEBSITE_ID,
        name: 'Yiveno',
        url: CANONICAL_ORIGIN,
        description: PRODUCT_DESCRIPTION,
        publisher: { '@id': ORG_ID },
        inLanguage: ['en', 'zh-CN']
      },
      {
        '@type': 'SoftwareApplication',
        '@id': SOFTWARE_ID,
        name: 'Yiveno',
        applicationCategory: 'BrowserApplication',
        operatingSystem: 'Google Chrome, Microsoft Edge',
        url: CANONICAL_ORIGIN,
        description: PRODUCT_DESCRIPTION,
        author: { '@id': ORG_ID },
        offers: [
          {
            '@type': 'Offer',
            name: 'Free',
            price: '0',
            priceCurrency: 'USD',
            availability: 'https://schema.org/LimitedAvailability',
            description:
              'Full highlight, note, Vault, export, and bring-back loop on your device. Same matching capability as Pro. AI on by default (can turn off in Settings). Currently private testing (Private trusted testers) for the United States and Canada (excluding Quebec); Free is $0 when available.'
          },
          {
            '@type': 'Offer',
            name: 'Pro',
            price: '7.99',
            priceCurrency: 'USD',
            availability: 'https://schema.org/LimitedAvailability',
            description:
              '$7.99/month or $59.99/year (USD). Adds cloud hosting, sync across devices, cloud backup, and more room for your Vault — not a smarter Find. Same matching capability as Free. Currently private testing for the United States and Canada (excluding Quebec).'
          }
        ]
      }
    ]
  }
}

/** FAQPage（须与页面可见 Q&A 一一对应） */
export function buildFaqPageJsonLd(entries: FaqEntry[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entries.map(entry => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: entry.answer
      }
    }))
  }
}

/** FAQ 键序：与 faq.astro 可见区一致；文案权威 = en.ts */
const FAQ_I18N_KEYS = [
  { q: 'faq.what_is.q', a: 'faq.what_is.a' },
  { q: 'faq.what_isnt.q', a: 'faq.what_isnt.a' },
  { q: 'faq.recall.q', a: 'faq.recall.a' },
  { q: 'faq.data.q', a: 'faq.data.a' },
  { q: 'faq.pricing.q', a: 'faq.pricing.a' },
  { q: 'faq.install.q', a: 'faq.install.a' }
] as const

/** 官网 FAQ 可见条目（单一权威；页面与 JSON-LD 共用英文） */
export const FAQ_ENTRIES: FaqEntry[] = FAQ_I18N_KEYS.map(({ q, a }) => ({
  question: en[q],
  answer: en[a]
}))
