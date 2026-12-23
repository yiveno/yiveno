/**
 * 官网产品面英文文案（美式英语；与 `zh.ts` 键对称）。
 * 新增键：先写本表与 zh，再在组件用 `t('…')` / `data-yiveno-i18n` / `tFormat`；禁止写死用户可见句。
 * 覆盖：卸载、壳导航/页脚、Pricing/Account/Support、法律页壳键、`/login`、营销首页、FAQ（JSON-LD `FAQ_ENTRIES` 由本表组装）。
 * Privacy/Terms 长文：同页双语 prose（`data-yiveno-legal-locale`），不进本字典。
 */
export const en = {
  'login.meta.title': 'Sign in · Yiveno',
  'login.meta.description':
    "Sign in to Yiveno for your account and billing. What you've saved stays on this device unless you turn sync on.",

  /** 扩展匿名 signup：/auth/turnstile 最小页（无登录要求） */
  'turnstile.meta.title': 'Bot check · Yiveno',
  'turnstile.meta.description': 'Complete a quick bot check so the Yiveno extension can continue.',
  'checkout.meta.title': 'Checkout · Yiveno',
  'checkout.meta.description': 'Start checkout from Yiveno pricing.',
  'auth.callback.meta.title': 'Signing in · Yiveno',
  'auth.callback.meta.description': 'Completing Yiveno sign-in.',
  'turnstile.status.loading': 'Preparing a quick check…',
  'turnstile.status.ready':
    'Yiveno is running a quick check so its cloud features can work. This tab closes on its own when the check finishes.',
  'turnstile.status.done': 'Done — you can go back to Yiveno. This tab is closing.',
  'turnstile.status.timeout':
    "The check didn't finish. You can close this tab — Yiveno keeps working on this device, and cloud features will wait until the check passes. You can try again from Yiveno's settings.",
  'turnstile.status.unavailable':
    "The check couldn't run. You can close this tab — Yiveno keeps working on this device, and cloud features will wait until the check passes. You can try again from Yiveno's settings.",

  'login.title': 'Sign in to Yiveno',
  'login.hint.redirecting': 'Continuing…',
  'login.hint.subscribe':
    "Sign in to continue checkout. We'll bring you back to pricing to finish.",
  'login.hint.portal':
    "Sign in once to open the billing portal. We won't keep you signed in on this site.",
  'login.hint.extension':
    "Connect this extension to your account. What you've saved stays on this device — sync is optional.",
  'login.connect_done.title': 'Extension connected',
  'login.connect_done.lede':
    'This browser’s extension is connected to your account. You can close this tab and go back to Yiveno.',
  'login.connect_done.guide':
    'Manage account, devices, and your plan in the extension: Settings → Account.',
  'login.connect_done.pricing': 'View pricing',
  'login.hint.default':
    "For account and billing. What you've saved stays on this device — sync is optional.",
  /** 无 Connect / Subscribe 意图直访 /login：只出引导，不出表单 */
  'login.tool_guide.title': 'Sign-in is for Connect, checkout, or billing',
  'login.tool_guide.lede':
    'This site doesn’t keep you signed in. Open Connect from the extension, start checkout from Pricing, or manage billing from the Pricing link if you don’t have the extension yet.',
  'login.tool_guide.connect':
    'In Yiveno: Settings → Account → Connect (or Sign in). That opens this page with the right link.',
  'login.tool_guide.pricing': 'View pricing',
  'login.tool_guide.home': 'Back to home',

  'login.email.label': 'Email',
  'login.email.placeholder': 'you@example.com',
  'login.otp.label': 'Code',
  'login.turnstile.aria': 'Bot check',
  'login.resend.aria': 'Resend sign-in code',
  /** UI：`Resend in {seconds}s` — 秒数单独包 span 做跳动，见 LoginForm */
  'login.resend.beforeSeconds': 'Resend in',
  'login.resend.afterSeconds': 's',
  'login.resend.idle': 'Resend',
  'login.resend.preparing': 'Preparing…',
  'login.useDifferentEmail': 'Use a different email',

  'login.cta.send': 'Email me a code',
  'login.cta.sending': 'Sending…',
  'login.cta.verify': 'Verify and continue',
  'login.cta.verifying': 'Verifying…',

  'login.divider.or': 'or',
  'login.oauth.groupAria': 'Sign in with a provider',
  'login.oauth.google': 'Sign in with Google',
  'login.oauth.microsoft': 'Sign in with Microsoft',
  'login.oauth.redirecting': 'Redirecting…',

  'login.toast.connectingExtension': 'Connecting to the extension…',
  'login.toast.extensionConnected': 'Extension connected',
  'login.toast.codeSent': 'Code sent to {email}',
  'login.toast.newCodeSent': 'New code sent to {email}',
  'login.toast.resendWait': 'Please wait {seconds}s before requesting another code.',

  /** 笼统交接失败（非「未安装」） */
  'login.error.connectFailed':
    'Could not finish connecting. Try again from the extension: Settings → Account → Sign in.',
  /** 探测不可达：多半未装扩展或 extension_id 不对 */
  'login.error.connectUnreachable':
    "Yiveno doesn't seem installed in this browser. Install it, then open Sign in from the extension.",
  /** device-register 等网络失败（本机 Worker 未就绪 / 断网）；≠ 未装扩展 */
  'login.error.connectApiUnreachable':
    "Couldn't reach Yiveno's servers. Check your connection, make sure the local API is running, then try again.",
  /** OAuth 回跳丢了 connect pending */
  'login.error.connectExpired':
    'This Connect session expired. Open Sign in from the extension and try again.',
  /** 兼容旧键：与 connectFailed 同文案 */
  'login.error.connectExtension':
    'Could not finish connecting. Try again from the extension: Settings → Account → Sign in.',
  'login.error.connectAccountMismatch':
    'This browser’s extension is already signed in with a different account. Sign out of the extension first, then Connect again.',
  'login.status.signingIn': 'Signing in…',
  'login.status.connectingExtension': 'Connecting to the extension…',
  'login.status.openingPortal': 'Opening billing…',
  'login.status.connectFailed':
    'Signed in on the website, but the extension did not connect. Use Connect in the side panel, or Settings → Sign in.',
  'login.status.connectAccountMismatch':
    'Signed in on the website, but this browser’s extension is already signed in with a different account. Sign out of the extension first, then Connect again.',
  'login.error.noToken': "Sign-in didn't finish. Please try again.",
  'login.error.sessionError': 'Could not save your sign-in session',
  'login.error.authError': 'Sign-in failed unexpectedly. Please try again.',
  'login.error.oauthError':
    "We couldn't finish sign-in with that provider. Try again or use email.",
  'login.error.generic': 'Sign-in failed. Please try again.',
  'login.error.turnstileNotConfigured':
    'Email sign-in bot check is not configured. Use Google / Microsoft, or ask the site owner to finish setup.',
  'login.error.turnstileLoadFailed': 'Bot check failed to load. Try Google / Microsoft.',
  'login.error.checkSession': 'Could not check sign-in status. Refresh and try again.',
  'login.error.invalidEmail': 'Enter a valid email address.',
  'login.error.botCheckPending': 'Bot check is still running. Wait a moment and try again.',
  'login.error.sendFailed': "We couldn't send a code. Check the address and try again.",
  'login.error.resendFailed': "We couldn't resend the code. Try again in a minute.",
  'login.error.otpIncomplete': 'Enter the {digits}-digit code from your email.',
  'login.error.captcha': 'Bot check failed. Refresh and try again, or use Google / Microsoft.',
  'login.error.sendEmailFailed':
    "We couldn't send the email right now. Try again in a minute, or use Google / Microsoft.",
  'login.error.rateLimited': 'Too many attempts. Wait a minute and try again.',
  'login.error.otpInvalid': 'That code is invalid or expired. Request a new one.',

  'uninstall.meta.title': 'Quick note · Yiveno',
  'uninstall.meta.description':
    'Optional note after removing the Yiveno extension. Website login and your vault stay put.',

  'uninstall.feedback.title': 'What made you leave?',
  'uninstall.feedback.lede':
    'Totally optional. A quick note helps us get better at finding what you saved — your website login and vault stay put.',
  'uninstall.feedback.supportHintBefore': 'Bug or account snag?',
  'uninstall.feedback.supportHintLink': 'Email support@yiveno.com',
  'uninstall.feedback.supportHintAfter': '— we write back there.',
  'uninstall.feedback.reasonsLegend': 'Why you left (pick any that apply)',
  'uninstall.feedback.reasonsAria': 'Why you left — pick any that apply',
  'uninstall.feedback.noteLabel': 'Anything else?',
  'uninstall.feedback.optional': '(optional)',
  'uninstall.feedback.notePlaceholder': 'A sentence is plenty.',
  'uninstall.feedback.submit': 'Send it',
  'uninstall.feedback.submitting': 'Sending…',
  'uninstall.feedback.honeypotLabel': 'Website',

  'uninstall.feedback.reason.didnt_find': "Couldn't find what I'd saved",
  'uninstall.feedback.reason.too_hard': 'Felt confusing or hard to use',
  'uninstall.feedback.reason.missing_feature': 'Missing something I needed',
  'uninstall.feedback.reason.privacy': 'Privacy or permissions felt off',
  'uninstall.feedback.reason.bugs_or_slow': 'Bugs, or it felt slow',
  'uninstall.feedback.reason.just_trying': 'Just trying it out',
  'uninstall.feedback.reason.other': "None of these — I'll write my own",
  'uninstall.feedback.customLabel': 'Your reason',
  'uninstall.feedback.customPlaceholder': 'A few words is enough.',

  'uninstall.feedback.error.rateLimited':
    'Too many tries from this network. Try again a bit later.',
  'uninstall.feedback.error.sendFailed': "Couldn't send that — try once more?",

  'uninstall.feedback.revokeFailed':
    "Couldn't finish a quiet sign-out in the background. Your website login and vault are unchanged.",

  'uninstall.done.title': 'Thanks — that helps',
  'uninstall.done.lede': "We'll use it to make finding things better.",
  'uninstall.done.closeHint': 'You can close this tab now.',

  'nav.language': 'Language',
  'nav.aria_primary': 'Primary',
  'footer.pricing': 'Pricing',
  'footer.faq': 'FAQ',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.tagline': '· Find what you saved.',
  'a11y.skip_to_content': 'Skip to content',
  /** 长页滚动跳转胶囊（与扩展 ui_scroll_* 同义） */
  ui_scroll_jump_group: 'Scroll jump',
  ui_scroll_to_top: 'Jump to top',
  ui_scroll_to_bottom: 'Jump to bottom',

  /** `.cn` 定价页：诚实说明换汇，非独立人民币套餐价 */
  'pricing.fx_note':
    'Listed prices are in USD. At checkout, your total may show in a local currency converted from this price.',
  'pricing.meta.title': 'Pricing · Yiveno',
  'pricing.meta.description':
    'Yiveno Free and Pro: same find quality on your device. Pro adds vault sync and more room for cloud help with your clues. Prices in USD.',
  'pricing.title': 'Pricing',
  'pricing.lede':
    'Find what you saved: capture lightly, get a short list of closest fits — you pick. Free and Pro find just as well on your device; Pro syncs your vault and gives you more room for cloud help with your clues.',
  'pricing.cycle.aria': 'Pro billing period',
  'pricing.cycle.month': 'Monthly',
  'pricing.cycle.year': 'Yearly',
  'pricing.interval.month': '/mo',
  'pricing.interval.year': '/yr',
  'pricing.free.tier': 'Free',
  'pricing.free.desc': 'Find from what you saved — on your device. No cloud sync.',
  'pricing.free.f1': 'Capture excerpts & bookmarks',
  'pricing.free.f2': 'Find closest fits on your device',
  'pricing.free.f3': 'Local vault, notes, export',
  'pricing.free.f4': 'Sign in: a little cloud clue help each month',
  'pricing.pro.tier': 'Pro',
  'pricing.pro.desc':
    'Same find quality as Free, plus sync across devices and a higher limit for cloud help with your clues.',
  'pricing.pro.f1': 'Same find quality as Free',
  'pricing.pro.f2': 'Cloud sync across devices',
  'pricing.pro.f3': 'Higher limit for cloud clue help',
  'pricing.pro.f4': 'Higher daily limit for smarter matching in the cloud',
  'pricing.pro.subscribe': 'Upgrade to Pro',
  'pricing.pro.sign_in_subscribe': 'Sign in to upgrade to Pro',
  'pricing.pro.opening': 'Opening…',
  'pricing.pro.confirming': 'Confirming your subscription…',
  'pricing.plan.retry': 'Retry',
  'pricing.checkout.pending':
    'Checking your checkout. If you paid, Pro usually shows in the extension within a few seconds.',
  'pricing.checkout.failed': "Payment didn't go through. You can try Subscribe again.",
  'pricing.checkout.need_session':
    'Checkout returned without a website session. Sign in briefly from Pricing if you need to confirm Pro — we won’t keep you signed in.',
  'pricing.checkout.dismiss': 'Dismiss',
  'pricing.error.already_pro': 'This account already has Pro. Manage it from your subscription.',
  'pricing.error.checkout_failed': 'Could not start checkout. Try again.',
  'pricing.error.portal_failed':
    "We couldn't open billing. If you have Pro, try again — or manage it from the extension Settings → Account.",
  'pricing.error.portal_not_pro':
    "This account isn't on Pro yet. Subscribe above, or manage billing after you're on Pro.",
  'pricing.error.portal_no_customer':
    "We couldn't find a billing customer for this account. Write support@yiveno.com if you already paid.",
  'pricing.portal_return':
    'Billing portal closed. Prefer the extension when you can: Settings → Account → Manage subscription.',
  'pricing.portal_entry': 'Already subscribed but haven’t installed the extension? Manage billing',

  'pricing.footnote':
    'Roadmap only (not for sale): Power User, Team. Displayed totals are list prices before tax. Checkout happens on our secure checkout page after you sign in.',

  'account.loading': 'Loading…',

  'privacy.meta.title': 'Privacy Policy · Yiveno',
  'privacy.meta.description':
    'How Yiveno handles personal data for the Chromium extension (Edge and Chrome) and website: on-device storage with minimal upload, optional cloud sync, account, and AI.',
  'privacy.title': 'Privacy Policy',
  'privacy.translation_note':
    'Convenience translation. If anything conflicts with the English text, the English version controls.',

  'terms.meta.title': 'Terms of Service · Yiveno',
  'terms.meta.description':
    'Terms of Service for the Yiveno Chromium extension (Microsoft Edge and Google Chrome) and website.',
  'terms.title': 'Terms of Service',
  'terms.translation_note':
    'Convenience translation. If anything conflicts with the English text, the English version controls.',

  'home.meta.title': 'Yiveno — Find what you saved',
  'home.meta.description':
    'Yiveno finds what you saved from what you remember. Closest fits — you pick. Chromium extension for Edge and Chrome.',
  'home.hero.epithet': 'The one that finds things',
  'home.hero.title': 'Find what you saved.',
  'home.hero.sub':
    "You don't need the title. Say what you remember — closest fits, you pick. We're building the browser extension for Edge and Chrome.",

  'home.geo.title_html':
    'Yiveno is the thing <em class="home-kicker-em">that finds what you saved.</em>',
  'home.geo.lede': 'Closest fits on top — not one guaranteed answer. You decide.',
  'home.geo.is_label': 'What it is',
  'home.geo.is_1': 'The finder for your own saved things',
  'home.geo.is_2': 'Find by saying what you remember',
  'home.geo.not_label': "What it isn't",
  'home.geo.not_1': 'Not a bookmark manager or notes app',
  'home.geo.not_2': 'Not a chatbot that always picks one link',

  'home.org.title': "You don't have to organize everything.",
  'home.org.lede': 'Watch the loop: capture lightly, let time pass, find in your own words.',

  'home.flow.aria': 'How Yiveno feels: save, forget, then find',
  'home.flow.steps_aria': 'Flow steps',
  'home.flow.tab_save': 'Save',
  'home.flow.tab_save_hint': 'Capture lightly',
  'home.flow.tab_forget': 'Forget',
  'home.flow.tab_forget_hint': 'Life moves on',
  'home.flow.tab_recall': 'Find',
  'home.flow.tab_recall_hint': 'Say what you remember',
  'home.flow.live_save': 'Save — capture lightly, optional note.',
  'home.flow.live_forget': 'Forget — months can pass; it stays yours.',
  'home.flow.live_recall': 'Find — say a clue; closest fits rise.',
  'home.flow.toast_kicker': 'Saved to Yiveno',
  'home.flow.toast_quote':
    '"Cold weather quietly drains lithium-ion cells — range drops before the pack looks empty."',
  'home.flow.toast_note_html': '<em>Note</em> · winter range, for later',
  'home.flow.time_later': '8 months later',
  'home.flow.time_caption': 'No folders. No perfect title. Still yours.',
  'home.flow.panel_chip': 'Side Panel',
  'home.flow.clue_label': 'Clue',
  'home.flow.clue_text': 'that article about batteries in winter',
  'home.flow.hit_closest': 'Closest',
  'home.flow.hit_nearby': 'Nearby',
  'home.flow.hit_title_1': 'Why lithium-ion batteries lose capacity in the cold',
  'home.flow.hit_title_2': 'Winter range tips for EVs — notes I kept',

  'home.capture.title': 'Save anything worth remembering.',
  'home.capture.body':
    'A page. A passage. A thread. Add a personal note if you want — the kind of context only you would write. No folders. No tags. No titles required.',
  'home.capture.tag': 'Save first. Organize later — or never.',
  'home.capture.toast_kicker': 'Saved to Yiveno',
  'home.capture.toast_quote': '"The sea doesn\'t keep track of the things it\'s swallowed."',
  'home.capture.toast_note_label': 'Note:',
  'home.capture.toast_note_body': 'remind me of this for the intro',

  'home.examples.title_html': 'Remember the idea. <em class="home-kicker-em">That\'s enough.</em>',
  'home.examples.body':
    'You find the way you remember — in plain, imprecise, everyday language. Closest fits show up in the Side Panel.',
  'home.examples.panel_aria': 'Example of finding a saved article with a spoken clue',
  'home.examples.panel_chip': 'Side Panel',
  'home.examples.clue_label': 'Clue',
  'home.examples.clue_text': 'that article about why batteries degrade faster in winter',
  'home.examples.rank_closest': 'Closest',
  'home.examples.rank_nearby': 'Nearby',
  'home.examples.card_1_title': 'Why lithium-ion batteries lose capacity in the cold',
  'home.examples.card_1_meta': 'Saved 8 months ago · excerpt',
  'home.examples.card_2_title': 'Winter range tips for EVs — notes I kept',
  'home.examples.card_2_meta': 'Saved last winter · note',
  'home.examples.card_3_title': 'Battery chemistry explainer (bookmarked)',
  'home.examples.card_3_meta': 'Saved a year ago · bookmark',
  'home.examples.caption': "You don't need the exact title — closest fits on top, you decide.",

  'home.install.title': 'Get Yiveno for your browser',
  'home.install.lede':
    'Chromium extension for Microsoft Edge and Chrome — same find-what-you-saved experience. Mainland desktop: Edge Add-ons is the primary path when listed.',
  'home.install.chrome': 'Get for Chrome',
  'home.install.chrome_soon': 'Get for Chrome — coming soon',
  'home.install.edge': 'Get for Microsoft Edge',
  'home.install.edge_soon': 'Get for Microsoft Edge — coming soon',
  'home.install.edge_secondary': 'Microsoft Edge',
  'home.install.edge_secondary_soon': 'Microsoft Edge — coming soon',
  'home.install.cws_secondary': 'Chrome Web Store',
  'home.install.cws_secondary_soon': 'Chrome Web Store — coming soon',
  'home.install.note':
    'Not listed on the public stores yet. We will not ask you to sideload a ZIP as the main install path.',

  'home.trust.title': 'Your memories are yours.',
  'home.trust.1': 'Your saved things stay yours — private by default, visible to no one else.',
  'home.trust.2': 'You can delete what you saved, completely and at any time.',
  'home.trust.3': "We don't sell your collection or share it with third parties.",
  'home.trust.4': "We don't use your saved content to train public models.",

  'faq.meta.title': 'FAQ · Yiveno',
  'faq.meta.description':
    "What Yiveno is and isn't, how Find works, privacy defaults, Free vs Pro, store listing status, and how to contact us.",
  'faq.title': 'FAQ',
  'faq.lede_before': 'Short answers about finding what you saved. For bugs or account help, see',
  'faq.lede_contact': 'Contact',
  'faq.lede_after': '.',
  'faq.contact.title': 'Contact',
  'faq.contact.lede_before':
    'Need a reply? Email us. For product ideas that don’t need a reply, use',
  'faq.contact.lede_after': 'or the optional form if you remove the extension.',
  'faq.contact.bugs.title': 'Bugs & account help',
  'faq.contact.bugs.body_before':
    'Something broken, can’t sign in, sync issues, or billing questions:',
  'faq.contact.bugs.hint':
    'Include what you tried, your browser (Edge or Chrome) and version, and the extension version if you can — one clear note helps us reply once.',
  'faq.contact.install.title': 'Install availability',
  'faq.contact.install.body_before':
    'Yiveno is not listed on the public Chrome Web Store or Microsoft Edge Add-ons yet. If you want a notice when a public listing is available, email',
  'faq.contact.install.body_after': 'with the subject "Install notify".',
  'faq.contact.ideas.title': 'Product ideas',
  'faq.contact.ideas.body_before': 'Feature ideas or “why I left” style notes (no reply expected):',
  'faq.contact.privacy.title': 'Privacy',
  'faq.contact.privacy.body_before': 'Privacy questions:',
  'faq.contact.privacy.policy': 'Privacy Policy',
  'faq.what_is.q': 'What is Yiveno?',
  'faq.what_is.a':
    'Yiveno is the thing that finds what you saved. Capture pages or passages with low friction, then Find by saying what you remember. It returns a short list of closest fits — you pick. It is a Chromium browser extension for Microsoft Edge and Google Chrome.',
  'faq.what_isnt.q': "What isn't Yiveno?",
  'faq.what_isnt.a':
    'Yiveno is not a bookmark manager, notes app, chatbot, or AI organizer as its primary promise. It does not claim one guaranteed correct link; closest fits are suggestions, not an oracle.',
  'faq.recall.q': 'How does Find work?',
  'faq.recall.a':
    'You type a clue in everyday language — you do not need the exact title. Yiveno shows closely related saved things that best match what you remember. Top pick is a suggestion; you decide which item is right.',
  'faq.data.q': 'Where is my data stored?',
  'faq.data.a':
    'By default, what you Capture stays on your device (stored locally in your browser). Signing in does not by itself upload your vault. Cloud sync of text excerpts is optional and account-scoped. We do not sell your collection or use your saved content to train public models.',
  'faq.pricing.q': 'What is Free vs Pro?',
  'faq.pricing.a':
    'Find quality on your device is the same on Free and Pro. Free is $0. Pro is $7.99/month or $59.99/year (USD) and adds excerpt sync across devices plus higher limits for cloud help with your clues. Checkout prices are in USD; local currency on your receipt may differ.',
  'faq.install.q': 'Can I install Yiveno today?',
  'faq.install.a':
    'Not from the public Chrome Web Store or Microsoft Edge Add-ons yet. When listed, mainland desktop prefers Edge Add-ons. We will not ask you to sideload a ZIP as the main install path.'
} as const

export type WebsiteMessageKey = keyof typeof en
