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
  'checkout.title': 'Checkout',
  'checkout.lede':
    'Subscriptions start from the pricing page after you sign in. We never open checkout without linking it to your Yiveno account.',
  'checkout.cta': 'Go to pricing',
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
    'This site doesn’t keep you signed in. Install the extension and open Connect, start checkout from Pricing, or open billing once below if you already subscribe without the extension.',
  'login.tool_guide.connect':
    'In Yiveno: Settings → Account → Sign in. That opens this page with the right link.',
  'login.tool_guide.install': 'Install the extension',
  'login.tool_guide.install_soon': 'Install the extension — coming soon',
  'login.tool_guide.portal': 'Manage billing',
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
  'login.cta.checking': 'Checking…',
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
  'login.toast.botCheckPending': 'Running bot check…',
  'toast.dismiss': 'Dismiss',

  /** 笼统交接失败（非「未安装」） */
  'login.error.connectFailed':
    'Could not finish connecting. Try again from the extension: Settings → Account → Sign in.',
  /** 探测不可达：多半未装扩展或 extension_id 不对 */
  'login.error.connectUnreachable':
    "Yiveno doesn't seem installed in this browser. Install it, then open Sign in from the extension.",
  /** device-register 等网络失败；≠ 未装扩展 */
  'login.error.connectApiUnreachable':
    "Couldn't reach Yiveno's servers. Check your connection and try again.",
  /** OAuth 回跳丢了 connect pending */
  'login.error.connectExpired':
    'This Connect session expired. Open Sign in from the extension and try again.',
  /** URL 接通参数残缺（有旗标无 id 或反之） */
  'login.error.connectParamsIncomplete':
    'This sign-in link is missing details. Open Sign in from the extension and try again.',
  /** sessionStorage 意图 / Connect pending 过 TTL */
  'login.error.intentExpired':
    'This sign-in session expired. Open Sign in from the extension, or start again from Pricing.',
  /** 兼容旧键：与 connectFailed 同文案 */
  'login.error.connectExtension':
    'Could not finish connecting. Try again from the extension: Settings → Account → Sign in.',
  'login.error.connectAccountMismatch':
    'This browser’s extension is already signed in with a different account. Sign out of the extension first, then Connect again.',
  'login.status.signingIn': 'Signing in…',
  'login.status.connectingExtension': 'Connecting to the extension…',
  'login.status.openingPortal': 'Opening billing…',
  'login.status.connectFailed':
    'Signed in on the website, but the extension did not connect. Use Connect in the side panel, or Settings → Account → Sign in.',
  'login.status.connectAccountMismatch':
    'Signed in on the website, but this browser’s extension is already signed in with a different account. Sign out of the extension first, then Connect again.',
  'login.error.noToken': "Sign-in didn't finish. Please try again.",
  'login.error.sessionError': 'Could not save your sign-in session',
  'login.error.authError': 'Sign-in failed unexpectedly. Please try again.',
  'login.error.oauthError':
    "We couldn't finish sign-in with that provider. Try again or use email.",
  'login.error.oauthRedirectBlocked':
    "We couldn't open the sign-in page. Check your connection and try again, or use email.",
  'login.error.generic': 'Sign-in failed. Please try again.',
  'login.error.supabaseNotConfigured':
    "Sign-in isn't ready on this site yet. Try again later, or open Sign in from the extension after setup.",
  'login.error.networkUnreachable':
    "Couldn't reach the sign-in service. Check your connection and try again.",
  'login.error.turnstileNotConfigured':
    'Email sign-in bot check is not ready. Try again later or use Google / Microsoft.',
  'login.error.turnstileLoadFailed':
    'Bot check failed to load. Try Google / Microsoft, or retry below.',
  'login.error.turnstileRetry': 'Retry bot check',
  'login.error.botCheckExhausted':
    'Bot check kept failing. Use Google / Microsoft, or refresh and try email again.',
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
    'Optional note after removing the Yiveno extension. Your account and any synced Vault stay put.',

  'uninstall.feedback.title': 'What made you leave?',
  'uninstall.feedback.lede':
    'Totally optional. A quick note helps us make highlighting and bringing notes back better — your account and any synced Vault stay put.',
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

  'uninstall.feedback.reason.didnt_find': "Couldn't find my highlights when I needed them",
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
    "Couldn't finish a quiet sign-out in the background. Your account and any synced Vault are unchanged.",

  'uninstall.done.title': 'Thanks — that helps',
  'uninstall.done.lede': "We'll use it to make Yiveno better.",
  'uninstall.done.closeHint': 'You can close this tab now.',

  'nav.language': 'Language',
  'nav.aria_primary': 'Primary',
  'footer.pricing': 'Pricing',
  'footer.faq': 'FAQ',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.tagline': 'Bring back the line. Check it against the source.',
  'a11y.skip_to_content': 'Skip to content',
  /** 长页滚动跳转胶囊（与扩展 ui_scroll_* 同义） */
  ui_scroll_jump_group: 'Scroll jump',
  ui_scroll_to_top: 'Jump to top',
  ui_scroll_to_bottom: 'Jump to bottom',

  'pricing.meta.title': 'Pricing · Yiveno',
  'pricing.meta.description':
    'Yiveno Free includes the full highlight-and-note loop on your device. Pro adds cloud hosting, sync across devices, backup, and more room for your Vault. Prices in USD.',
  'pricing.title': 'Pricing',
  'pricing.lede':
    'Free proves the whole loop on this device. Pro adds cloud sync, backups, and more room for your Vault — not a smarter Find.',
  'pricing.region':
    'Available in the United States and Canada (excluding Quebec); not available in Mainland China. Prices are in USD; Canadian checkout may convert to CAD.',
  'pricing.cycle.aria': 'Pro billing period',
  'pricing.cycle.month': 'Monthly',
  'pricing.cycle.year': 'Yearly',
  'pricing.interval.month': '/mo',
  'pricing.interval.year': '/yr',
  'pricing.free.tier': 'Free',
  'pricing.free.desc':
    'The complete highlight loop on your device. No cloud sync. AI is on by default and can be turned off in Settings.',
  'pricing.free.f1': 'Highlight passages & add your notes',
  'pricing.free.f2': 'Revisit your Vault & surface related highlights',
  'pricing.free.f3': 'Local Vault & full export anytime',
  'pricing.free.f4': 'Same matching capability as Pro',
  'pricing.pro.tier': 'Pro',
  'pricing.pro.desc':
    'Same highlight and bring-back loop as Free—plus cloud hosting, sync across devices, and long-term safekeeping.',
  'pricing.pro.f1': 'Same matching capability as Free',
  'pricing.pro.f2': 'Cloud hosting & sync across devices',
  'pricing.pro.f3': 'Cloud backup snapshots for safekeeping',
  'pricing.pro.f4': 'More room for your Vault',
  'pricing.pro.f5': 'Downgrade anytime—your Vault stays yours, no lock-in',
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
    "We couldn't find a subscription or billing record for this account. Write support@yiveno.com if you already paid.",
  'pricing.portal_return':
    'Billing portal closed. Prefer the extension when you can: Settings → Account → Manage subscription.',
  'pricing.portal_entry': 'Already subscribed but haven’t installed the extension? Manage billing',

  'pricing.footnote':
    'Currently private testing (Private trusted testers)—paid plans are not offered to the general public; any checkout during private testing is limited to invited Private trusted testers. Available in the United States and Canada (excluding Quebec); not available in Mainland China. Prices are pre-tax USD list prices; checkout is hosted by Dodo Payments after you sign in. Subscriptions renew automatically until you cancel. If you downgrade, your on-device Vault stays complete and exportable.',

  'account.loading': 'Loading…',

  'privacy.meta.title': 'Privacy Policy · Yiveno',
  'privacy.meta.description':
    'How Yiveno handles personal data for the Chromium extension (Edge and Chrome) and website: on-device Vault, cloud AI processing that is on by default and can be turned off, and optional cloud sync.',
  'privacy.title': 'Privacy Policy',
  'privacy.translation_note':
    'Convenience translation. If anything conflicts with the English text, the English version controls.',

  'terms.meta.title': 'Terms of Service · Yiveno',
  'terms.meta.description':
    'Terms of Service for the Yiveno Chromium extension (Microsoft Edge and Google Chrome) and website.',
  'terms.title': 'Terms of Service',
  'terms.translation_note':
    'Convenience translation. If anything conflicts with the English text, the English version controls.',

  'home.meta.title': 'Yiveno — Bring back the line you saved. Check it against the source.',
  'home.meta.description':
    'Highlight a line, add why it mattered, and later describe it in your own words. Yiveno helps surface the match—with your note and the original page attached. Edge & Chrome.',
  'home.hero.epithet': 'Highlights you can actually find again',
  'home.hero.title': 'Bring back the line you saved. Check it against the source.',
  'home.hero.sub':
    'Highlight a line, add why it mattered, and later describe it in your own words. Yiveno helps surface the match — with your note and the original page attached, so you can verify it instead of trusting a summary.',
  'home.hero.cta.chrome': 'Add to Chrome — free',
  'home.hero.cta.chrome_soon': 'Add to Chrome — coming soon',
  'home.hero.cta.edge': 'Add to Microsoft Edge — free',
  'home.hero.cta.edge_soon': 'Add to Microsoft Edge — coming soon',
  'home.hero.cta.note':
    'Free to start. Install, highlight your first line, done — no account needed to try.',
  'home.hero.cta.aria_chrome': 'Add Yiveno to Chrome — free',
  'home.hero.cta.aria_edge': 'Add Yiveno to Microsoft Edge — free',

  'home.geo.title_html':
    'A bookmark saves the whole page. <em class="home-kicker-em">Yiveno keeps the line—and why it mattered.</em>',
  'home.geo.lede':
    "Keep only what caught your eye, build a Vault you'll actually revisit, and let Yiveno help surface closest matches when you need them.",
  'home.geo.is_label': 'What it is',
  'home.geo.is_1': 'A private Vault for your web highlights and notes',
  'home.geo.is_2': 'Helps bring back related highlights from what you remember',
  'home.geo.not_label': "What it isn't",
  'home.geo.not_1': 'Not a full-page bookmark pile or heavy notes app',
  'home.geo.not_2': 'Not a chatbot that invents one answer when nothing fits',

  'home.org.title': 'Highlight as you read. Skip the filing.',
  'home.org.lede':
    'The loop: highlight with your note, grow your Vault, and bring related lines back later.',

  'home.flow.aria': 'How Yiveno works: highlight, build your Vault, then bring it back',
  'home.flow.steps_aria': 'Flow steps',
  'home.flow.tab_save': 'Highlight',
  'home.flow.tab_save_hint': 'Keep the line & your note',
  'home.flow.tab_forget': 'Build',
  'home.flow.tab_forget_hint': 'Your Vault over time',
  'home.flow.tab_recall': 'Bring back',
  'home.flow.tab_recall_hint': 'Describe what you remember',
  'home.flow.live_save': 'Highlight — keep the passage and add your own note.',
  'home.flow.live_forget':
    'Build — your Vault grows over time, and new highlights can surface older related ones.',
  'home.flow.live_recall':
    'Bring back — describe a clue; Yiveno helps surface your closest highlights.',
  'home.flow.toast_kicker': 'Saved to your Vault',
  'home.flow.toast_quote':
    '"Cold weather quietly drains lithium-ion cells — range drops before the pack looks empty."',
  'home.flow.toast_note_html': '<em>Your note</em> · check before winter trip',
  'home.flow.time_later': 'Months later',
  'home.flow.time_caption': 'As your Vault grows, new highlights can surface related older ones.',
  'home.flow.panel_chip': 'Side Panel',
  'home.flow.clue_label': 'Clue',
  'home.flow.clue_text': 'that line about batteries in winter',
  'home.flow.hit_closest': 'Closest',
  'home.flow.hit_nearby': 'Nearby',
  'home.flow.hit_title_1': 'Cold weather drains lithium-ion cells… · Your note',
  'home.flow.hit_title_2': 'Winter EV range highlight · Your note',

  'home.capture.title': 'Highlight the line. Add your take.',
  'home.capture.body':
    'Select the passage worth keeping and add a quick note on why it mattered. We save only what you highlight—not the whole page behind your back—straight into your Vault to revisit anytime.',
  'home.capture.tag': 'No folders required. Straight to your Vault.',

  'home.notebook.title': 'Your Vault',
  'home.notebook.lede': 'Highlights and notes you chose—ready to revisit.',
  'home.notebook.note_label': 'Note',
  'home.notebook.sr_summary':
    'Example Vault with three saved passages: two include a personal note, one is highlight-only.',
  'home.notebook.card_1_quote': '"The sea doesn\'t keep track of the things it\'s swallowed."',
  'home.notebook.card_1_note': 'remind me for the intro',
  'home.notebook.card_1_meta': 'example.com · highlighted last week',
  'home.notebook.card_2_quote':
    '"Cold weather quietly drains lithium-ion cells before the gauge looks empty."',
  'home.notebook.card_2_meta': 'guide.example · highlighted in winter',
  'home.notebook.card_3_quote': 'Keep overnight charge above 20% in freezing weather.',
  'home.notebook.card_3_note': 'parking lot tip',
  'home.notebook.card_3_meta': 'motors.example · highlighted last month',

  'home.examples.title_html':
    'Need a highlight back? <em class="home-kicker-em">Start with what you remember.</em>',
  'home.examples.body':
    'Describe what you remember in plain words. As your Vault grows, Yiveno helps surface your closest highlights—marks nearby topics clearly, and says so honestly when nothing fits.',
  'home.examples.panel_aria': 'Example of surfacing saved highlights with an everyday clue',
  'home.examples.panel_chip': 'Side Panel',
  'home.examples.clue_label': 'Clue',
  'home.examples.clue_text': 'that highlight about why batteries lose range in winter',
  'home.examples.rank_closest': 'Closest',
  'home.examples.rank_nearby': 'Nearby',
  'home.examples.card_1_title': '“Cold weather quietly drains lithium-ion cells…”',
  'home.examples.card_1_meta': 'Highlighted months ago · with your note',
  'home.examples.card_2_title': 'Keep battery above 20% overnight in freezing weather',
  'home.examples.card_2_meta': 'Highlighted last winter · your note',
  'home.examples.card_3_title': 'Cold-soak test findings on LFP vs. NMC cells',
  'home.examples.card_3_meta': 'Highlighted last year · nearby topic',
  'home.examples.caption':
    'Example from a growing Vault. Closest fits rise first—you pick, and we say so if nothing matches.',

  'home.install.title': 'Get Yiveno for your browser',
  'home.install.lede':
    'Browser extension for Microsoft Edge and Google Chrome. Highlight, add your notes, and revisit your Vault free—same core loop on both. Currently in private testing (Private trusted testers); first release for the United States and Canada (excluding Quebec); not available in Mainland China.',
  'home.install.chrome': 'Get for Chrome',
  'home.install.chrome_soon': 'Get for Chrome — coming soon',
  'home.install.edge': 'Get for Microsoft Edge',
  'home.install.edge_soon': 'Get for Microsoft Edge — coming soon',
  'home.install.edge_secondary': 'Microsoft Edge',
  'home.install.edge_secondary_soon': 'Microsoft Edge — coming soon',
  'home.install.cws_secondary': 'Chrome Web Store',
  'home.install.cws_secondary_soon': 'Chrome Web Store — coming soon',
  'home.install.note':
    'Not listed on the public stores yet. Currently private testing (Private trusted testers). We will not ask you to sideload a ZIP as the main install path.',

  'home.trust.title': 'Your highlights stay yours.',
  'home.trust.1':
    'AI is on by default: saving sends highlight text and notes to DeepInfra (US) for automatic organization and clue understanding and to Cloudflare Workers AI to help match related highlights — no training, default zero retention. Turn AI off anytime and no cloud AI calls are made.',
  'home.trust.2':
    'Export or delete your full Vault anytime—downgrading keeps everything yours, with no lock-in.',
  'home.trust.3':
    "We don't sell your highlights or notes. When a cloud feature needs a processor, it's named in our Privacy Policy — and your data is never used to train AI models.",
  'home.trust.4':
    'Storage stays on this device by default; cloud sync is optional. Your bookmarks list stays on this device, and while AI is on, bookmark titles and links are sent to help index them.',

  'faq.meta.title': 'FAQ · Yiveno',
  'faq.meta.description':
    "What Yiveno is and isn't, how highlighting and bringing notes back work, privacy defaults, Free vs Pro, and store status.",
  'faq.title': 'FAQ',
  'faq.lede_before':
    'Short answers about highlighting, your Vault, and bringing notes back. For bugs or account help, see',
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
  'faq.contact.install.title': 'Install status',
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
    'Yiveno is a browser extension for Microsoft Edge and Google Chrome that lets you highlight web passages, add your own notes, and keep them in a personal Vault. You can optionally import browser bookmarks into your on-device Vault—the bookmarks list stays on this device, and while AI is on, bookmark titles and links are sent to help index them. AI is on by default and can be turned off anytime in Settings. When you need something later, describe what you remember and Yiveno helps surface the closest highlights—you decide what fits.',
  'faq.what_isnt.q': "What isn't Yiveno?",
  'faq.what_isnt.a':
    'Yiveno is not a full-page bookmark manager, a full-featured notes app, or a chatbot that pretends to know one right answer. Your Vault is the reliable place to revisit what you kept; Yiveno does not silently grab whole webpages, and it does not promise highlights stay painted on every page after you refresh.',
  'faq.recall.q': 'How does bringing highlights back work?',
  'faq.recall.a':
    "Describe what you remember in plain words—you don't need an exact title. Because results depend on what you have collected over time, matches are helpful suggestions rather than a guarantee. Closest highlights appear first, nearby topics are clearly marked, and when nothing fits, Yiveno tells you honestly instead of making something up. Your own notes remain yours; any system-suggested links are only helpers.",
  'faq.data.q': 'Where is my data stored?',
  'faq.data.a':
    'Your highlights and notes are stored on this device by default—we do not silently grab full webpages. AI is on by default: saving sends highlight text and notes to DeepInfra (US) for automatic organization and clue understanding and to Cloudflare Workers AI to help match related highlights — no training, default zero retention. Turn AI off anytime and no cloud AI calls are made. Your bookmarks list stays on this device, and while AI is on, bookmark titles and links are sent to help index them. Signing in does not upload your Vault by itself; cloud sync is optional and tied to your account. You can export your full Vault anytime, and downgrading does not lock your data. We do not sell your highlights, and every processor is named in our Privacy Policy.',
  'faq.pricing.q': 'What is Free vs Pro?',
  'faq.pricing.a':
    'Free ($0) gives you the full highlight, note, Vault, export, and bring-back loop on your device—with the same matching capability as Pro. AI is on by default and can be turned off in Settings. Pro ($7.99/month or $59.99/year USD) is for cloud hosting, sync across devices, cloud backup, and more room for your Vault—not a smarter Find. If you cancel, your highlights and notes remain yours to view and export. Available in the United States and Canada (excluding Quebec); not available in Mainland China. Prices are listed in USD; Canadian checkout may convert to CAD.',
  'faq.install.q': 'Can I install Yiveno today?',
  'faq.install.a':
    'Not from the public Chrome Web Store or Microsoft Edge Add-ons yet. Currently in private testing (Private trusted testers); first release for the United States and Canada (excluding Quebec); not available in Mainland China. We will not ask you to sideload a ZIP as the main install path.'
} as const

export type WebsiteMessageKey = keyof typeof en
