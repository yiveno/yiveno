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
  'login.hint.extension': '把本机扩展接到你的账户。你存过的东西仍在本机——同步是可选的。',
  'login.connect_done.title': '扩展已接通',
  'login.connect_done.lede':
    '这台浏览器上的扩展已经接到你的账户。你可以关掉这个标签，回到扩展继续找东西。',
  'login.connect_done.guide': '账户、设备与套餐管理请在扩展设置 → 账户。',
  'login.connect_done.pricing': '查看定价',
  'login.hint.default': '用于账户与账单。你存过的东西仍在本机——同步是可选的。',
  /** 无 Connect / Subscribe 意图直访 /login：只出引导，不出表单 */
  'login.tool_guide.title': '登录只用于接通、结账或管账单',
  'login.tool_guide.lede':
    '官网不会一直保持登录。请从扩展里点接通，从定价页开始结账；若还没装扩展，也可从定价页底部的账单入口登录一次。',
  'login.tool_guide.connect': '在扩展：设置 → 账户 → 接通（或登录）。那会打开带正确参数的本页。',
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

  'login.error.connectFailed': '没能完成接通。请到扩展：设置 → 账户 → 登录，再试一次。',
  'login.error.connectUnreachable': '这个浏览器里好像还没装 Yiveno。请先安装，再从扩展里点登录。',
  'login.error.connectApiUnreachable':
    '连不上 Yiveno 服务。请检查网络，确认本机 API 已启动，再试一次。',
  'login.error.connectExpired': '这次接通已失效。请从扩展里再点一次登录。',
  'login.error.connectExtension': '没能完成接通。请到扩展：设置 → 账户 → 登录，再试一次。',
  'login.error.connectAccountMismatch':
    '这个浏览器里的扩展已经用另一个账号登录了。请先在扩展里退出，再点连接。',
  'login.status.signingIn': '正在登录…',
  'login.status.connectingExtension': '正在连接扩展…',
  'login.status.openingPortal': '正在打开账单…',
  'login.status.connectFailed': '官网已登录，但扩展没接上。请在侧栏点连接，或到设置里登录。',
  'login.status.connectAccountMismatch':
    '官网已登录，但这个浏览器里的扩展已经用另一个账号登录了。请先在扩展里退出，再点连接。',
  'login.error.noToken': '登录没完成。请再试一次。',
  'login.error.sessionError': '没法保存登录状态。请刷新后再试。',
  'login.error.authError': '登录意外失败了。请再试一次。',
  'login.error.oauthError': '没能用该账号完成登录。请再试一次，或改用邮箱。',
  'login.error.generic': '登录失败。请再试一次。',
  'login.error.turnstileNotConfigured':
    '邮箱登录的人机验证还没配好。请改用 Google / Microsoft，或请站点管理员完成配置。',
  'login.error.turnstileLoadFailed': '人机验证加载失败。请改用 Google / Microsoft。',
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
  'uninstall.meta.description': '卸载 Yiveno 扩展后可选填写反馈。官网登录与金库不受影响。',

  'uninstall.feedback.title': '是什么让你离开？',
  'uninstall.feedback.lede':
    '完全可选。一两句话能帮我们把「找到你存过的东西」做得更好——官网登录和金库都还在。',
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

  'uninstall.feedback.reason.didnt_find': '找不到我存过的东西',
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

  'uninstall.feedback.revokeFailed': '没能在后台完成退出。你的官网登录和金库没有变化。',

  'uninstall.done.title': '谢谢，这很有帮助',
  'uninstall.done.lede': '我们会用它把找东西体验做得更好。',
  'uninstall.done.closeHint': '可以关掉这个标签页了。',

  'nav.language': '语言',
  'nav.aria_primary': '主导航',
  'footer.pricing': '定价',
  'footer.faq': '常见问题',
  'footer.privacy': '隐私',
  'footer.terms': '条款',
  'footer.tagline': '· 找到你存过的。',
  'a11y.skip_to_content': '跳到正文',
  /** 长页滚动跳转胶囊（与扩展 ui_scroll_* 同义） */
  ui_scroll_jump_group: '滚动跳转',
  ui_scroll_to_top: '到顶部',
  ui_scroll_to_bottom: '到底部',

  'pricing.fx_note':
    '标价为美元（USD）。结账时总额可能按汇率显示为本地货币——不是单独的人民币套餐价。',
  'pricing.meta.title': '定价 · Yiveno',
  'pricing.meta.description':
    'Yiveno Free 与 Pro：本机找东西质量同档。Pro 增加库同步，以及更多云端线索协助额度。标价为美元。',
  'pricing.title': '定价',
  'pricing.lede':
    '找到你存过的：轻轻存下，得到一小份最相近的列表——你来选。Free 与 Pro 在本机找得一样好；Pro 同步你的库，并给你更多云端线索协助空间。',
  'pricing.cycle.aria': 'Pro 计费周期',
  'pricing.cycle.month': '按月',
  'pricing.cycle.year': '按年',
  'pricing.interval.month': '/月',
  'pricing.interval.year': '/年',
  'pricing.free.tier': 'Free',
  'pricing.free.desc': '在本机找你存过的东西。不同步到云。',
  'pricing.free.f1': '存摘录与书签',
  'pricing.free.f2': '在本机找到最相近的',
  'pricing.free.f3': '本机库、附注、导出',
  'pricing.free.f4': '登录后：每月一点云端线索协助',
  'pricing.pro.tier': 'Pro',
  'pricing.pro.desc': '与 Free 同档找东西质量，外加跨设备同步，以及更高的云端线索协助额度。',
  'pricing.pro.f1': '与 Free 同档找东西质量',
  'pricing.pro.f2': '跨设备云同步',
  'pricing.pro.f3': '更高的云端线索协助额度',
  'pricing.pro.f4': '更高的每日云端智能匹配次数上限',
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
    '找不到此账号的账单客户。若你已付款，请写信 support@yiveno.com。',
  'pricing.portal_return': '账单门户已关闭。有扩展时更方便：设置 → 账户 → 管理套餐。',
  'pricing.portal_entry': '已订阅但未装扩展？管理账单',

  'pricing.footnote':
    '路线图（暂不售卖）：Power User、Team。展示总额为税前标价。结账在登录后于我们的安全结账页完成。',

  'account.loading': '加载中…',

  'privacy.meta.title': '隐私政策 · Yiveno',
  'privacy.meta.description':
    'Yiveno 如何处理 Chromium 扩展（Edge 与 Chrome）与官网相关的个人数据：本机优先、可选云同步、账号与 AI。',
  'privacy.title': '隐私政策',
  'privacy.translation_note': '便利译本。若与英文正文冲突，以英文版为准。',

  'terms.meta.title': '服务条款 · Yiveno',
  'terms.meta.description':
    'Yiveno Chromium 扩展（Microsoft Edge 与 Google Chrome）与官网的服务条款。',
  'terms.title': '服务条款',
  'terms.translation_note': '便利译本。若与英文正文冲突，以英文版为准。',

  'home.meta.title': 'Yiveno — 找到你存过的',
  'home.meta.description':
    'Yiveno 按你记得的样子，帮你找到存过的东西。相近的在前——你来选。面向 Edge 与 Chrome 的 Chromium 扩展。',
  'home.hero.epithet': '那个找东西的',
  'home.hero.title': '找到你存过的。',
  'home.hero.sub':
    '不用记得标题。说出你记得的——相近的在前，你来选。我们正在做面向 Edge 与 Chrome 的浏览器扩展。',

  'home.geo.title_html': 'Yiveno 就是那个<em class="home-kicker-em">找到你存过的东西的。</em>',
  'home.geo.lede': '相近的排在前面——不是保证唯一答案。你来决定。',
  'home.geo.is_label': '它是什么',
  'home.geo.is_1': '帮你找自己存过的东西',
  'home.geo.is_2': '用你记得的话说出来就能找',
  'home.geo.not_label': '它不是什么',
  'home.geo.not_1': '不是书签管理器，也不是笔记应用',
  'home.geo.not_2': '不是总能押中那一条链接的聊天机器人',

  'home.org.title': '不必把一切都整理好。',
  'home.org.lede': '看这一圈：轻轻存下来，时间过去，再用自己的话去找。',

  'home.flow.aria': 'Yiveno 的感觉：存、放下，再找',
  'home.flow.steps_aria': '流程步骤',
  'home.flow.tab_save': '存',
  'home.flow.tab_save_hint': '轻轻记下',
  'home.flow.tab_forget': '放下',
  'home.flow.tab_forget_hint': '生活继续',
  'home.flow.tab_recall': '找',
  'home.flow.tab_recall_hint': '说出你记得的',
  'home.flow.live_save': '存——轻轻记下，附注可选。',
  'home.flow.live_forget': '放下——过几个月也还是你的。',
  'home.flow.live_recall': '找——说一句线索，相近的浮上来。',
  'home.flow.toast_kicker': '已存到 Yiveno',
  'home.flow.toast_quote': '「天冷会悄悄抽走锂离子电池的电——续航先掉，电量看起来还很多。」',
  'home.flow.toast_note_html': '<em>附注</em> · 冬天续航，以后看',
  'home.flow.time_later': '八个月后',
  'home.flow.time_caption': '没有文件夹。没有完美标题。仍是你的。',
  'home.flow.panel_chip': '侧栏',
  'home.flow.clue_label': '线索',
  'home.flow.clue_text': '冬天电池那篇',
  'home.flow.hit_closest': '最接近',
  'home.flow.hit_nearby': '附近',
  'home.flow.hit_title_1': '为什么锂离子电池在寒冷中会掉容量',
  'home.flow.hit_title_2': '电动车冬天续航小贴士——我留的笔记',

  'home.capture.title': '值得记得的，先存下来。',
  'home.capture.body':
    '一页、一段、一条讨论。想加一句只有你懂的附注也行。不用文件夹、不用标签、也不用先起标题。',
  'home.capture.tag': '先存。整理以后再说——或者永远不整理。',
  'home.capture.toast_kicker': '已存到 Yiveno',
  'home.capture.toast_quote': '「海不会记账，它吞下的那些。」',
  'home.capture.toast_note_label': '附注：',
  'home.capture.toast_note_body': '开场白用得上，提醒我',

  'home.examples.title_html': '记得大意就够。<em class="home-kicker-em">这样就行。</em>',
  'home.examples.body': '怎么记得就怎么说——日常、含糊也没关系。相近的会出现在侧栏里。',
  'home.examples.panel_aria': '用口语线索找到已存文章的示例',
  'home.examples.panel_chip': '侧栏',
  'home.examples.clue_label': '线索',
  'home.examples.clue_text': '冬天电池掉得快的那篇',
  'home.examples.rank_closest': '最接近',
  'home.examples.rank_nearby': '附近',
  'home.examples.card_1_title': '为什么锂离子电池在寒冷中会掉容量',
  'home.examples.card_1_meta': '八个月前存的 · 摘录',
  'home.examples.card_2_title': '电动车冬天续航小贴士——我留的笔记',
  'home.examples.card_2_meta': '去年冬天存的 · 附注',
  'home.examples.card_3_title': '电池化学科普（书签）',
  'home.examples.card_3_meta': '一年前存的 · 书签',
  'home.examples.caption': '不必记得确切标题——相近的在前，你来选。',

  'home.install.title': '把 Yiveno 装到你的浏览器',
  'home.install.lede':
    '面向 Microsoft Edge 与 Chrome 的 Chromium 扩展——找你存过的东西，体验一样。大陆桌面：上架后以 Edge 扩展商店为主路径。',
  'home.install.chrome': '获取 Chrome 版',
  'home.install.chrome_soon': '获取 Chrome 版 — 即将推出',
  'home.install.edge': '获取 Microsoft Edge 版',
  'home.install.edge_soon': '获取 Microsoft Edge 版 — 即将推出',
  'home.install.edge_secondary': 'Microsoft Edge',
  'home.install.edge_secondary_soon': 'Microsoft Edge — 即将推出',
  'home.install.cws_secondary': 'Chrome 应用商店',
  'home.install.cws_secondary_soon': 'Chrome 应用商店 — 即将推出',
  'home.install.note': '公开商店尚未上架。我们不会把侧载 ZIP 当作主要安装方式。',

  'home.trust.title': '你的记忆是你的。',
  'home.trust.1': '你存过的东西默认只在你这边——别人看不见。',
  'home.trust.2': '你可以随时彻底删掉存过的内容。',
  'home.trust.3': '我们不出售你的收藏，也不与第三方分享。',
  'home.trust.4': '我们不会用你存过的内容去训练公开模型。',

  'faq.meta.title': '常见问题 · Yiveno',
  'faq.meta.description':
    'Yiveno 是什么与不是什么、找东西怎么工作、隐私默认、Free / Pro、商店上架状态，以及如何联系我们。',
  'faq.title': '常见问题',
  'faq.lede_before': '关于「找到你存过的东西」的短答。遇到 bug 或账号问题，见',
  'faq.lede_contact': '联系',
  'faq.lede_after': '。',
  'faq.contact.title': '联系',
  'faq.contact.lede_before': '需要回复？发邮件给我们。不需要回复的产品想法，请用',
  'faq.contact.lede_after': '；或在卸载扩展时用可选表单。',
  'faq.contact.bugs.title': '缺陷与账号帮助',
  'faq.contact.bugs.body_before': '东西坏了、登不进去、同步问题或账单疑问：',
  'faq.contact.bugs.hint':
    '请写明你试过什么、浏览器（Edge 或 Chrome）与版本，以及扩展版本（如有）——说清楚一次，我们好一次回完。',
  'faq.contact.install.title': '安装可得性',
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
    'Yiveno 就是那个找到你存过的东西的。轻轻存下页面或段落，再说出你记得的内容来找。它给出一小份相近列表——你来选。它是面向 Microsoft Edge 与 Google Chrome 的 Chromium 浏览器扩展。',
  'faq.what_isnt.q': 'Yiveno 不是什么？',
  'faq.what_isnt.a':
    'Yiveno 的主承诺不是书签管理器、笔记应用、聊天机器人或 AI 整理工具。它不声称永远押中那一条链接；相近结果是建议，不是神谕。',
  'faq.recall.q': '找东西怎么工作？',
  'faq.recall.a':
    '用日常语言输入一条线索——不必记得确切标题。Yiveno 会排出与你记忆最贴近的相关内容。置顶建议只是建议；哪一条对，由你决定。',
  'faq.data.q': '我的数据存在哪里？',
  'faq.data.a':
    '默认情况下，你存下的内容留在本机（存在你浏览器本地）。登录本身不会上传金库。摘录云同步是可选的，并绑定账户。我们不出售你的收藏，也不用你存过的内容训练公开模型。',
  'faq.pricing.q': 'Free 和 Pro 有什么区别？',
  'faq.pricing.a':
    '本机找东西的质量，Free 与 Pro 相同。Free 为 $0。Pro 为每月 $7.99 或每年 $59.99（美元），并增加跨设备摘录同步，以及更高的云端线索协助额度。结账以美元标价；收据上的本地货币可能不同。',
  'faq.install.q': '现在能安装 Yiveno 吗？',
  'faq.install.a':
    '目前还不能从公开的 Chrome 应用商店或 Microsoft Edge 扩展商店安装。上架后，大陆桌面以 Edge 扩展商店为主。我们不会把侧载 ZIP 当作主要安装方式。'
} as const satisfies Record<WebsiteMessageKey, string>
