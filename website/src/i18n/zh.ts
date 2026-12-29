/**
 * 官网产品面简体中文文案（与 `en.ts` 键对称）。
 * 覆盖：卸载、壳、Pricing/Account/Support、法律页壳键、`/login`、首页、FAQ。
 * Privacy/Terms 长文在 `components/legal/*` 双语 prose，不进本字典。
 * 口语简体；找/找到；禁止「搜索」；禁止默认「找回」。
 */
import type { WebsiteMessageKey } from './en'

export const zh = {
  'login.meta.title': '登录 · Yiveno',
  'login.meta.description': '登录 Yiveno 以管理账户与账单。你存过的东西仍在本机，除非你打开同步。',

  /** 扩展匿名 signup：/auth/turnstile 最小页（无登录要求） */
  'turnstile.meta.title': '人机验证 · Yiveno',
  'turnstile.meta.description': '完成一次快速人机验证，以便 Yiveno 扩展继续。',
  'checkout.meta.title': '结账 · Yiveno',
  'checkout.meta.description': '从 Yiveno 定价页开始结账。',
  'checkout.title': '结账',
  'checkout.lede': '订阅从定价页登录后开始。我们不会在未关联你的 Yiveno 账户时打开结账。',
  'checkout.cta': '前往定价',
  'auth.callback.meta.title': '正在登录 · Yiveno',
  'auth.callback.meta.description': '正在完成 Yiveno 登录。',
  'turnstile.status.loading': '正在准备快速验证…',
  'turnstile.status.ready':
    'Yiveno 正在做一次快速验证，验证通过后云端功能就能用了。这个标签页会在验证完成后自动关闭。',
  'turnstile.status.done': '验证完成，可以回到 Yiveno 了。这个标签页正在关闭。',
  'turnstile.status.timeout':
    '验证没有完成。可以关掉这个标签页——Yiveno 在本机照常可用，云端功能会等验证通过后再启用。之后可以在 Yiveno 设置里再试一次。',
  'turnstile.status.unavailable':
    '验证没能运行。可以关掉这个标签页——Yiveno 在本机照常可用，云端功能会等验证通过后再启用。之后可以在 Yiveno 设置里再试一次。',

  'login.title': '登录 Yiveno',
  'login.hint.redirecting': '正在继续…',
  'login.hint.subscribe': '登录后继续结账。完成后我们会把你带回定价页。',
  'login.hint.portal': '登录一次即可打开账单门户。我们不会在官网一直保持登录。',
  'login.hint.extension': '把本机扩展连接到你的账户。你存过的东西仍在本机——同步是可选的。',
  'login.connect_done.title': '扩展已连接',
  'login.connect_done.lede':
    '这台浏览器上的扩展已经连接到你的账户。你可以关掉这个标签，回到 Yiveno 继续使用。',
  'login.connect_done.guide': '账户、设备与套餐管理请在扩展：设置 → 账户。',
  'login.connect_done.pricing': '查看定价',
  'login.hint.default': '用于账户与账单。你存过的东西仍在本机——同步是可选的。',
  /** 无 Connect / Subscribe 意图直访 /login：只出引导，不出表单 */
  'login.tool_guide.title': '登录只用于连接、结账或管账单',
  'login.tool_guide.lede':
    '官网不会一直保持登录。请安装扩展后点连接，从定价页开始结账；已订阅但未装扩展时，也可在下方登录一次管理账单。',
  'login.tool_guide.connect': '在扩展：设置 → 账户 → 登录。那会打开带正确参数的本页。',
  'login.tool_guide.install': '安装扩展',
  'login.tool_guide.install_soon': '安装扩展 — 即将推出',
  'login.tool_guide.portal': '管理账单',
  'login.tool_guide.pricing': '查看定价',
  'login.tool_guide.home': '回首页',

  'login.email.label': '邮箱',
  'login.email.placeholder': 'you@example.com',
  'login.otp.label': '验证码',
  'login.turnstile.aria': '人机验证',
  'login.resend.aria': '重新发送登录验证码',
  'login.resend.beforeSeconds': '还有',
  'login.resend.afterSeconds': '秒可重发',
  'login.resend.idle': '重发',
  'login.resend.preparing': '准备中…',
  'login.useDifferentEmail': '换个邮箱',

  'login.cta.send': '发验证码到邮箱',
  'login.cta.sending': '发送中…',
  'login.cta.checking': '人机验证中…',
  'login.cta.verify': '验证并继续',
  'login.cta.verifying': '验证中…',

  'login.divider.or': '或',
  'login.oauth.groupAria': '用第三方账号登录',
  'login.oauth.google': '使用 Google 登录',
  'login.oauth.microsoft': '使用 Microsoft 登录',
  'login.oauth.redirecting': '正在跳转…',

  'login.toast.connectingExtension': '正在连接扩展…',
  'login.toast.extensionConnected': '扩展已连接',
  'login.toast.codeSent': '验证码已发到 {email}',
  'login.toast.newCodeSent': '新验证码已发到 {email}',
  'login.toast.resendWait': '请再等 {seconds} 秒再重新获取验证码。',
  'login.toast.botCheckPending': '正在进行人机验证…',
  'toast.dismiss': '关闭',

  'login.error.connectFailed': '没能完成连接。请到扩展：设置 → 账户 → 登录，再试一次。',
  'login.error.connectUnreachable': '这个浏览器里好像还没装 Yiveno。请先安装，再从扩展里点登录。',
  'login.error.connectApiUnreachable': '连不上 Yiveno 服务。请检查网络后再试。',
  'login.error.connectExpired': '这次连接已失效。请从扩展里再点一次登录。',
  'login.error.connectParamsIncomplete': '这个登录链接参数不完整。请从扩展里再点一次登录。',
  'login.error.intentExpired': '这次登录意图已过期。请从扩展里再点登录，或从定价页重新开始。',
  'login.error.connectExtension': '没能完成连接。请到扩展：设置 → 账户 → 登录，再试一次。',
  'login.error.connectAccountMismatch':
    '这个浏览器里的扩展已经用另一个账号登录了。请先在扩展里退出，再点连接。',
  'login.status.signingIn': '正在登录…',
  'login.status.connectingExtension': '正在连接扩展…',
  'login.status.openingPortal': '正在打开账单…',
  'login.status.connectFailed':
    '官网已登录，但扩展没接上。请在侧栏点连接，或到设置 → 账户 → 登录。',
  'login.status.connectAccountMismatch':
    '官网已登录，但这个浏览器里的扩展已经用另一个账号登录了。请先在扩展里退出，再点连接。',
  'login.error.noToken': '登录没完成。请再试一次。',
  'login.error.sessionError': '没法保存登录状态。请刷新后再试。',
  'login.error.authError': '登录意外失败了。请再试一次。',
  'login.error.oauthError': '没能用该账号完成登录。请再试一次，或改用邮箱。',
  'login.error.oauthRedirectBlocked': '打不开登录页。请检查网络后再试，或改用邮箱。',
  'login.error.generic': '登录失败。请再试一次。',
  'login.error.supabaseNotConfigured':
    '这个站点的登录还没就绪。稍后再试，或等配置完成后从扩展里点登录。',
  'login.error.networkUnreachable': '连不上登录服务。请检查网络后再试。',
  'login.error.turnstileNotConfigured':
    '邮箱登录的人机验证暂时不可用。请稍后再试，或改用 Google / Microsoft。',
  'login.error.turnstileLoadFailed': '人机验证加载失败。请改用 Google / Microsoft，或点下方重试。',
  'login.error.turnstileRetry': '重试人机验证',
  'login.error.botCheckExhausted':
    '人机验证多次失败。请改用 Google / Microsoft，或刷新后再试邮箱登录。',
  'login.error.checkSession': '没法确认登录状态。请刷新后再试。',
  'login.error.invalidEmail': '请输入有效的邮箱地址。',
  'login.error.botCheckPending': '人机验证还在进行。稍等一下再试。',
  'login.error.sendFailed': '验证码没发出去。请检查邮箱地址后再试。',
  'login.error.resendFailed': '没法重发验证码。请稍等一分钟再试。',
  'login.error.otpIncomplete': '请输入邮件里的 {digits} 位验证码。',
  'login.error.captcha': '人机验证没通过。刷新后再试，或改用 Google / Microsoft。',
  'login.error.sendEmailFailed': '邮件暂时发不出去。请稍等一分钟再试，或改用 Google / Microsoft。',
  'login.error.rateLimited': '尝试太多次了。请等一分钟再试。',
  'login.error.otpInvalid': '验证码无效或已过期。请重新获取一个。',

  'uninstall.meta.title': '简单说两句 · Yiveno',
  'uninstall.meta.description': '卸载 Yiveno 扩展后的可选反馈。你的账号与已同步的重点本不受影响。',

  'uninstall.feedback.title': '是什么让你离开？',
  'uninstall.feedback.lede':
    '完全可选。一两句话能帮我们把划重点和找回来做得更好——你的账号与已同步的重点本不受影响。',
  'uninstall.feedback.supportHintBefore': '遇到 bug 或账号问题？',
  'uninstall.feedback.supportHintLink': '发邮件到 support@yiveno.com',
  'uninstall.feedback.supportHintAfter': '——我们会在那里回复。',
  'uninstall.feedback.reasonsLegend': '离开原因（可多选）',
  'uninstall.feedback.reasonsAria': '离开原因 — 可多选',
  'uninstall.feedback.noteLabel': '还有别的吗？',
  'uninstall.feedback.optional': '（可选）',
  'uninstall.feedback.notePlaceholder': '一句话就够。',
  'uninstall.feedback.submit': '发送',
  'uninstall.feedback.submitting': '发送中…',
  'uninstall.feedback.honeypotLabel': '网站',

  'uninstall.feedback.reason.didnt_find': '需要时找不到我划的重点',
  'uninstall.feedback.reason.too_hard': '感觉难用或不好懂',
  'uninstall.feedback.reason.missing_feature': '缺了我需要的功能',
  'uninstall.feedback.reason.privacy': '隐私或权限让我不放心',
  'uninstall.feedback.reason.bugs_or_slow': '有 bug，或感觉很慢',
  'uninstall.feedback.reason.just_trying': '只是随便试试',
  'uninstall.feedback.reason.other': '都不是 — 我想自己写',
  'uninstall.feedback.customLabel': '你的原因',
  'uninstall.feedback.customPlaceholder': '几个字就行。',

  'uninstall.feedback.error.rateLimited': '这个网络请求太频繁了，稍后再试一次。',
  'uninstall.feedback.error.sendFailed': '没发出去 — 再试一次？',

  'uninstall.feedback.revokeFailed': '没能在后台完成退出。你的账号和已同步的重点本没有变化。',

  'uninstall.done.title': '谢谢，这很有帮助',
  'uninstall.done.lede': '我们会用它把 Yiveno 做得更好。',
  'uninstall.done.closeHint': '可以关掉这个标签页了。',

  'nav.language': '语言',
  'nav.aria_primary': '主导航',
  'footer.pricing': '定价',
  'footer.faq': '常见问题',
  'footer.privacy': '隐私',
  'footer.terms': '条款',
  'footer.tagline': '带回那一行，对回原文核对。',
  'a11y.skip_to_content': '跳到正文',
  /** 长页滚动跳转胶囊（与扩展 ui_scroll_* 同义） */
  ui_scroll_jump_group: '滚动跳转',
  ui_scroll_to_top: '到顶部',
  ui_scroll_to_bottom: '到底部',

  'pricing.meta.title': '定价 · Yiveno',
  'pricing.meta.description':
    'Yiveno Free 在本机提供完整的划重点、批注与找回循环。Pro 提供云托管、跨设备同步、云备份与更大的重点本空间。标价为美元。',
  'pricing.title': '定价',
  'pricing.lede':
    '免费版在本机完整跑通整个循环。Pro 增加云同步、备份和更大的重点本空间——不是更聪明的找回。',
  'pricing.region':
    '面向美国与加拿大（不含魁北克）；不支持中国大陆。标价为美元（USD）；加拿大结账可能换算为加元（CAD）。',
  'pricing.cycle.aria': 'Pro 计费周期',
  'pricing.cycle.month': '按月',
  'pricing.cycle.year': '按年',
  'pricing.interval.month': '/月',
  'pricing.interval.year': '/年',
  'pricing.free.tier': 'Free',
  'pricing.free.desc':
    '在本机完整体验划重点到找回的核心循环。无云同步。AI 默认开启，可在设置中关闭。',
  'pricing.free.f1': '划下网页重点并写下批注',
  'pricing.free.f2': '重点本随时回看，按大意带回相关重点',
  'pricing.free.f3': '本机重点本，随时完整导出',
  'pricing.free.f4': '与 Pro 完全一致的找回能力',
  'pricing.pro.tier': 'Pro',
  'pricing.pro.desc': '与 Free 相同的划重点与找回体验——外加云托管、跨设备同步与长期保全。',
  'pricing.pro.f1': '与 Free 一致的找回能力（不卖找得更准）',
  'pricing.pro.f2': '跨设备云托管与同步',
  'pricing.pro.f3': '云端备份快照，长期保全',
  'pricing.pro.f4': '更大的重点本空间',
  'pricing.pro.f5': '随时降级——重点本照样归你，不锁死数据',
  'pricing.pro.subscribe': '升级到 Pro',
  'pricing.pro.sign_in_subscribe': '登录后升级 Pro',
  'pricing.pro.opening': '打开中…',
  'pricing.pro.confirming': '正在确认订阅…',
  'pricing.plan.retry': '重试',
  'pricing.checkout.pending': '正在核对结账。若已付款，Pro 通常几秒内会在扩展里生效。',
  'pricing.checkout.failed': '付款未成功。你可以再试一次订阅。',
  'pricing.checkout.need_session':
    '结账回来时官网没有登录会话。若要确认 Pro，可从定价页短暂登录——我们不会一直保持登录。',
  'pricing.checkout.dismiss': '关闭',
  'pricing.error.already_pro': '此账号已是 Pro。请从订阅管理处处理。',
  'pricing.error.checkout_failed': '无法开始结账，请再试一次。',
  'pricing.error.portal_failed':
    '没法打开账单。若你已是 Pro，请再试一次——或到扩展设置 → 账户里管理套餐。',
  'pricing.error.portal_not_pro': '此账号还不是 Pro。请先上方升级；成为 Pro 后再管账单。',
  'pricing.error.portal_no_customer':
    '找不到此账号的订阅或账单记录。若你已付款，请写信 support@yiveno.com。',
  'pricing.portal_return': '账单门户已关闭。有扩展时更方便：设置 → 账户 → 管理套餐。',
  'pricing.portal_entry': '已订阅但未装扩展？管理账单',

  'pricing.footnote':
    '当前为私测（Private trusted testers）——尚未向公众开放付费方案；私测期间如有结账，仅限受邀的 Private trusted testers。面向美国与加拿大（不含魁北克）；不支持中国大陆。展示总额为税前美元标价；结账由 Dodo Payments 托管，登录后完成。订阅会自动续订，可随时取消。降级后本机重点本完整保留，可导出。',

  'account.loading': '加载中…',

  'privacy.meta.title': '隐私政策 · Yiveno',
  'privacy.meta.description':
    'Yiveno 如何处理 Chromium 扩展（Edge 与 Chrome）与官网相关的个人数据：本机重点本、默认开启且可关闭的云端 AI 处理，以及可选云同步。',
  'privacy.title': '隐私政策',
  'privacy.translation_note': '便利译本。若与英文正文冲突，以英文版为准。',

  'terms.meta.title': '服务条款 · Yiveno',
  'terms.meta.description':
    'Yiveno Chromium 扩展（Microsoft Edge 与 Google Chrome）与官网的服务条款。',
  'terms.title': '服务条款',
  'terms.translation_note': '便利译本。若与英文正文冲突，以英文版为准。',

  'home.meta.title': 'Yiveno — 带回你存下的那一行，还能对回原文核对。',
  'home.meta.description':
    '划下一行，写下它为什么重要；以后用自己的话描述，Yiveno 帮你找回相近的重点——连同你的批注和原文页面。支持 Edge 与 Chrome。',
  'home.hero.epithet': '你划下的重点，真的找得回来',
  'home.hero.title': '带回你存下的那一行，还能对回原文核对。',
  'home.hero.sub':
    '划下一行，写下它为什么重要；以后用自己的话描述它，Yiveno 帮你找回相近的重点——连同你的批注和原文页面一起，不用只信一段摘要。',
  'home.hero.cta.chrome': '免费添加到 Chrome',
  'home.hero.cta.chrome_soon': '添加到 Chrome — 即将推出',
  'home.hero.cta.edge': '免费添加到 Microsoft Edge',
  'home.hero.cta.edge_soon': '添加到 Microsoft Edge — 即将推出',
  'home.hero.cta.note': '免费开始。安装后划下第一句就完成第一步——试用无需账号。',
  'home.hero.cta.aria_chrome': '免费将 Yiveno 添加到 Chrome',
  'home.hero.cta.aria_edge': '免费将 Yiveno 添加到 Microsoft Edge',

  'home.geo.title_html':
    '书签存下整页。<em class="home-kicker-em">Yiveno 留下那一句，和你的判断。</em>',
  'home.geo.lede':
    '只留真正打动你的那一段，长成随时可翻的重点本；需要时，让 Yiveno 帮你找回相近的重点。',
  'home.geo.is_label': '它是什么',
  'home.geo.is_1': '存放网页重点与你个人批注的私密重点本',
  'home.geo.is_2': '按你记得的大意，帮你把相关重点带回来',
  'home.geo.not_label': '它不是什么',
  'home.geo.not_1': '不是整页书签囤积夹，也不是厚重笔记软件',
  'home.geo.not_2': '不是找不到也硬编一个答案的聊天机器人',

  'home.org.title': '随读随划。不用先归档。',
  'home.org.lede': '整个循环：划重点加批注、慢慢长成重点本，日后需要时把相关重点带回来。',

  'home.flow.aria': 'Yiveno 的循环：划重点、积累重点本，再带回来',
  'home.flow.steps_aria': '流程步骤',
  'home.flow.tab_save': '划重点',
  'home.flow.tab_save_hint': '留原话，写批注',
  'home.flow.tab_forget': '积累',
  'home.flow.tab_forget_hint': '重点本慢慢长起来',
  'home.flow.tab_recall': '带回来',
  'home.flow.tab_recall_hint': '写下你记得的大意',
  'home.flow.live_save': '划重点——留住那段话，顺手写下你的批注。',
  'home.flow.live_forget': '积累——重点本随时间变厚，新划重点时有时会浮出过去相关的重点。',
  'home.flow.live_recall': '带回来——描述一条线索，Yiveno 帮你找回相近的重点。',
  'home.flow.toast_kicker': '已收进重点本',
  'home.flow.toast_quote': '「天冷会悄悄抽走锂离子电池的电——续航先掉，电量看起来还很多。」',
  'home.flow.toast_note_html': '<em>你的批注</em> · 冬天出行前再看',
  'home.flow.time_later': '几个月后',
  'home.flow.time_caption': '随着重点本积累，划新重点时，过去相关的重点有时会浮现。',
  'home.flow.panel_chip': '侧栏',
  'home.flow.clue_label': '线索',
  'home.flow.clue_text': '冬天电池掉电那段重点',
  'home.flow.hit_closest': '最接近',
  'home.flow.hit_nearby': '附近',
  'home.flow.hit_title_1': '天冷会抽走锂离子电池的电… · 含批注',
  'home.flow.hit_title_2': '电动车冬天续航重点 · 你的批注',

  'home.capture.title': '划下那一句。写下你的判断。',
  'home.capture.body':
    '选中值得留下的那一段，顺手记一句你当时的判断。我们只存你划下的内容——绝不静默抓取整页——直接收进重点本，随时回看。',
  'home.capture.tag': '不用先建文件夹。直接收进重点本。',

  'home.notebook.title': '个人重点本',
  'home.notebook.lede': '你亲手划下的重点与批注，随时可翻。',
  'home.notebook.note_label': '批注',
  'home.notebook.sr_summary': '个人重点本示例：三条已存重点，两条含批注，一条仅划重点无批注。',
  'home.notebook.card_1_quote': '「海不会记账，它吞下的那些。」',
  'home.notebook.card_1_note': '开场白用得上',
  'home.notebook.card_1_meta': 'example.com · 上周划的重点',
  'home.notebook.card_2_quote': '「天冷会悄悄抽走锂离子电池的电，表显电量却还很多。」',
  'home.notebook.card_2_meta': 'guide.example · 冬天划的重点',
  'home.notebook.card_3_quote': '零下天气过夜，电量尽量留在 20% 以上。',
  'home.notebook.card_3_note': '停车场贴士',
  'home.notebook.card_3_meta': 'motors.example · 上个月划的重点',

  'home.examples.title_html':
    '要用时想找那段重点？<em class="home-kicker-em">从记得的大意开始。</em>',
  'home.examples.body':
    '用日常大白话描述你记得的大意。随着重点本积累，Yiveno 会帮你找回相近的重点和批注——近似项标明差异，找不到就诚实明说，绝不编造。',
  'home.examples.panel_aria': '用日常线索带回已存重点的示例',
  'home.examples.panel_chip': '侧栏',
  'home.examples.clue_label': '线索',
  'home.examples.clue_text': '冬天电池掉续航快的那段重点',
  'home.examples.rank_closest': '最接近',
  'home.examples.rank_nearby': '附近',
  'home.examples.card_1_title': '「天冷会悄悄抽走锂离子电池的电…」',
  'home.examples.card_1_meta': '几个月前划的重点 · 含批注',
  'home.examples.card_2_title': '零下天气过夜电量尽量留在 20% 以上',
  'home.examples.card_2_meta': '去年冬天划的重点 · 你的批注',
  'home.examples.card_3_title': '磷酸铁锂与三元锂低温静置测试结论',
  'home.examples.card_3_meta': '去年划的重点 · 相关主题',
  'home.examples.caption': '成熟重点本示例。相近重点排在前面——你来判断；没有匹配时会诚实明说。',

  'home.install.title': '把 Yiveno 装到你的浏览器',
  'home.install.lede':
    '面向 Microsoft Edge 与 Google Chrome 的浏览器扩展。免费体验划重点、写批注、回看重点本与找回的完整循环。当前为私测（Private trusted testers）；首发面向美国与加拿大（不含魁北克）；不支持中国大陆。',
  'home.install.chrome': '获取 Chrome 版',
  'home.install.chrome_soon': '获取 Chrome 版 — 即将推出',
  'home.install.edge': '获取 Microsoft Edge 版',
  'home.install.edge_soon': '获取 Microsoft Edge 版 — 即将推出',
  'home.install.edge_secondary': 'Microsoft Edge',
  'home.install.edge_secondary_soon': 'Microsoft Edge — 即将推出',
  'home.install.cws_secondary': 'Chrome 应用商店',
  'home.install.cws_secondary_soon': 'Chrome 应用商店 — 即将推出',
  'home.install.note':
    '公开商店尚未上架。当前为私测（Private trusted testers）。我们不会把侧载 ZIP 当作主要安装方式。',

  'home.trust.title': '你的重点本只归你。',
  'home.trust.1':
    'AI 默认开启：保存时，划重点原文与批注会发往 DeepInfra（美国）做整理与线索理解，并经 Cloudflare Workers AI 帮助匹配相近重点——不用于训练、默认零留存。可随时关闭 AI，关闭后不会发起云端 AI 调用。',
  'home.trust.2': '随时完整导出或彻底删除重点本——降级或离开，你的重点与批注照样归你、不锁死数据。',
  'home.trust.3':
    '我们不出售你的重点与批注。当云功能需要处理方时，会在隐私政策中列明——且你的数据不会被用于训练 AI 模型。',
  'home.trust.4':
    '存储默认留在本机；云同步可选。书签列表留在本机；开启 AI 时，书签标题与链接会外发以协助索引。',

  'faq.meta.title': '常见问题 · Yiveno',
  'faq.meta.description':
    'Yiveno 是什么与不是什么、划重点与找回如何工作、隐私默认、Free 与 Pro 区别、上架状态及联系我们。',
  'faq.title': '常见问题',
  'faq.lede_before': '关于划重点、重点本与需要时找回来的简短解答。遇到 bug 或账号问题，见',
  'faq.lede_contact': '联系',
  'faq.lede_after': '。',
  'faq.contact.title': '联系',
  'faq.contact.lede_before': '需要回复？发邮件给我们。不需要回复的产品想法，请用',
  'faq.contact.lede_after': '；或在卸载扩展时用可选表单。',
  'faq.contact.bugs.title': '故障与账号帮助',
  'faq.contact.bugs.body_before': '东西坏了、登不进去、同步问题或账单疑问：',
  'faq.contact.bugs.hint':
    '请写明你试过什么、浏览器（Edge 或 Chrome）与版本，以及扩展版本（如有）——写清楚细节，方便我们一次帮你排查。',
  'faq.contact.install.title': '安装状态',
  'faq.contact.install.body_before':
    'Yiveno 尚未上架公开的 Chrome 网上应用店或 Microsoft Edge 加载项。若希望公开上架时收到通知，请发邮件到',
  'faq.contact.install.body_after': '，主题写 "Install notify"。',
  'faq.contact.ideas.title': '产品想法',
  'faq.contact.ideas.body_before': '功能想法或「为什么离开」类留言（不期待回复）：',
  'faq.contact.privacy.title': '隐私',
  'faq.contact.privacy.body_before': '隐私相关问题：',
  'faq.contact.privacy.policy': '隐私政策',
  'faq.what_is.q': 'Yiveno 是什么？',
  'faq.what_is.a':
    'Yiveno 是一款面向 Microsoft Edge 与 Google Chrome 的浏览器扩展。阅读网页时划下重点、加上你自己的批注，统一收进个人重点本随时回看。你也可以选择把浏览器书签收录进本机重点本——书签列表留在本机；开启 AI 时，书签标题与链接会外发以协助索引。AI 默认开启，可随时在设置中关闭。日后需要时，用自己的话描述记得的大意，Yiveno 会帮你找回相近的重点，由你判断哪条合适。',
  'faq.what_isnt.q': 'Yiveno 不是什么？',
  'faq.what_isnt.a':
    'Yiveno 不是整页书签管理器、全功能笔记软件，也不是总装作知道唯一答案的聊天机器人。重点本与详情页是随时回看的可靠落脚点；它不会静默抓取网页全文，也不承诺刷新原网页后高亮始终停留在原处。',
  'faq.recall.q': '需要时找回来是怎么工作的？',
  'faq.recall.a':
    '用日常大白话描述你记得的大意，不必记得确切标题。找回结果取决于你长期积累的重点本内容，属于辅助建议而非效果担保：最相近的重点排在前面，近似项会标明差异；如果没有匹配，Yiveno 会诚实明说找不到，绝不编造。你的批注始终归你，系统推断出的关联仅作辅助。',
  'faq.data.q': '我的数据存在哪里？',
  'faq.data.a':
    '你的重点与批注默认存在本机浏览器中——我们不会静默抓取网页全文。AI 默认开启：保存时，划重点原文与批注会发往 DeepInfra（美国）做整理与线索理解，并经 Cloudflare Workers AI 帮助匹配相近重点——不用于训练、默认零留存。可随时关闭 AI，关闭后不会发起云端 AI 调用。书签列表留在本机；开启 AI 时，书签标题与链接会外发以协助索引。登录本身不会上传重点本；云同步完全可选并仅限你的账户。你可以随时完整导出重点本，降级也不会锁死数据。我们不出售你的重点，所有数据处理方都在隐私政策中具名披露。',
  'faq.pricing.q': 'Free 和 Pro 有什么区别？',
  'faq.pricing.a':
    'Free（$0）在本机完整提供划重点、写批注、重点本回看、导出与找回循环，找回能力与 Pro 完全一致。AI 默认开启，可在设置中关闭。Pro（每月 $7.99 或每年 $59.99，美元）卖的是云托管、跨设备同步、云端备份与更大的重点本空间，不是更聪明的找回。取消订阅或降级后，你的重点与批注仍归你随时回看与导出。面向美国与加拿大（不含魁北克）；不支持中国大陆。标价为美元；加拿大结账可能换算为加元。',
  'faq.install.q': '现在能安装 Yiveno 吗？',
  'faq.install.a':
    '目前还不能从公开的 Chrome 应用商店或 Microsoft Edge 扩展商店安装。当前为私测（Private trusted testers）；首发面向美国与加拿大（不含魁北克）；不支持中国大陆。我们不会把侧载 ZIP 当作主要安装方式。'
} as const satisfies Record<WebsiteMessageKey, string>
