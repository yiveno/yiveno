/**
 * 闭集槽位词典：时间 / 对象类型 / 行为 / 附注指向。
 *
 * **角色（ADR-021）：** 产品语言 → 闭集枚举；规则 parse 与 LLM grounding **共用**唯一词表。
 * **允许扩：** 仅产品文档已明示的闭集槽位新 surface（全用户同一规则）。
 * **禁止：** 内容/专名/同义灰名单冒充听懂；把本表当第二套口语 NLU 养大（ADR-005）。
 *
 * 规范见产品文档 §0.1.1「市场语言与 Recall Language Strategy」+ §0.1.4 规则层角色：
 * T1 英语为一级语料；surface 优先真实用户口语；canonical 一律英文 slug。
 */

import { normalizeRecallText } from '@/core/recall/keyword-filter'
import type { RecallBehaviorHint, RecallObjectType } from '@/core/recall/parse-recall-clue-types'

/** 词典条目：surface 为用户口语中的词面。 */
export type RecallLexiconEntry<T extends string> = {
  surface: string
  value: T
  /**
   * 仅用于线索解析；条目类型匹配不用。
   * 歧义口语（如 clip）查询侧要认，正文/标题扫到则易假阳性。
   */
  clueOnly?: boolean
}

/**
 * 相对时间标签（解析后再换成具体 ISO 窗）。
 * - today：今天
 * - yesterday：昨天
 * - day_before_yesterday：前天
 * - last_week：上周
 * - recent：最近
 * - a_while_ago：前一阵（约数周；口语 a while ago）
 * - last_month：大约一个月前
 * - few_months_ago：几个月前（a few months back 等）
 * - long_ago：很久以前
 */
export type RecallRelativeTimeLabel =
  | 'today' // 今天
  | 'yesterday' // 昨天
  | 'day_before_yesterday' // 前天
  | 'last_week' // 上周
  | 'recent' // 最近
  | 'a_while_ago' // 前一阵（约数周）
  | 'last_month' // 大约一个月前
  | 'few_months_ago' // 几个月前
  | 'long_ago' // 很久以前

/** 各对象类型的 canonical 英文词面。 */
export const RECALL_OBJECT_TYPE_CANONICAL_SURFACES: Record<RecallObjectType, string> = {
  poem: 'poem',
  article: 'article',
  song: 'song',
  video: 'video',
  code: 'code',
  command: 'command',
  page: 'page',
  password: 'password',
  quote: 'quote',
  bookmark: 'bookmark'
}

/** 时间词：真实口语优先（长 phrase 由 parser 按长度优先匹配）。 */
export const RECALL_TIME_LEXICON: RecallLexiconEntry<RecallRelativeTimeLabel>[] = [
  { surface: 'day before yesterday', value: 'day_before_yesterday' },
  // 「几天前 / 那天」在英语里常指近几天（含 2–5 天），对齐 recent 窗，勿误入 a_while_ago（排除近 3 天）
  { surface: 'a few days ago', value: 'recent' },
  { surface: 'few days ago', value: 'recent' },
  { surface: 'the other day', value: 'recent' },
  { surface: 'earlier this week', value: 'recent' },
  { surface: 'last few days', value: 'recent' },
  // month 级：须长于「a while ago」，避免 few months 被短 surface 抢走
  { surface: 'a couple of months ago', value: 'few_months_ago' },
  { surface: 'couple of months ago', value: 'few_months_ago' },
  { surface: 'a few months ago', value: 'few_months_ago' },
  { surface: 'a few months back', value: 'few_months_ago' },
  { surface: 'couple months ago', value: 'few_months_ago' },
  { surface: 'couple months back', value: 'few_months_ago' },
  { surface: 'few months ago', value: 'few_months_ago' },
  { surface: 'few months back', value: 'few_months_ago' },
  { surface: 'about a month ago', value: 'last_month' },
  { surface: 'a month ago', value: 'last_month' },
  { surface: 'last month', value: 'last_month' },
  // NA：「a while back」常偏数月；与「a while ago」（数周）分立
  { surface: 'a while back', value: 'few_months_ago' },
  { surface: 'yesterday', value: 'yesterday' },
  { surface: 'today', value: 'today' },
  { surface: 'last week', value: 'last_week' },
  { surface: 'recently', value: 'recent' },
  // 糊远距：须长于「a while ago」/「long ago」，避免短 surface 抢先
  { surface: 'a long time ago', value: 'long_ago' },
  { surface: 'some time ago', value: 'a_while_ago' },
  { surface: 'a while ago', value: 'a_while_ago' },
  { surface: 'long ago', value: 'long_ago' },

  // 中文 surface（与英文同权；不新增槽位）
  { surface: '昨天', value: 'yesterday' },
  { surface: '今天', value: 'today' },
  { surface: '前天', value: 'day_before_yesterday' },
  { surface: '上周', value: 'last_week' },
  { surface: '最近几天', value: 'recent' },
  { surface: '前几天', value: 'recent' },
  { surface: '前些天', value: 'recent' },
  { surface: '最近', value: 'recent' },
  { surface: '上个月', value: 'last_month' },
  { surface: '一个月前', value: 'last_month' },
  { surface: '几个月前', value: 'few_months_ago' },
  { surface: '前几个月', value: 'few_months_ago' },
  { surface: '很久以前', value: 'long_ago' },
  { surface: '好久以前', value: 'long_ago' },
  // 糊过去（低置信软排）：长于「以前」的复合先登记；裸「以前/之前/上次」兜底
  { surface: '去年或前年', value: 'long_ago' },
  { surface: '前年', value: 'long_ago' },
  { surface: '去年', value: 'long_ago' },
  { surface: '前一阵', value: 'a_while_ago' },
  { surface: '前段时间', value: 'a_while_ago' },
  { surface: '之前', value: 'a_while_ago' },
  { surface: '以前', value: 'a_while_ago' },
  { surface: '上次', value: 'a_while_ago' }
]

/**
 * 「去年/前年」后紧跟季节 → 绝对季节表达，不得就近套 long_ago（R7）。
 * 例：去年夏天 / 前年冬天。规则 parse 与 LLM grounding 共用。
 */
export function isChineseYearSeasonCompound(normalizedClue: string): boolean {
  return /(?:去年|前年)(?:春天|夏天|秋天|冬天|[春夏秋冬])/.test(normalizedClue)
}

/** 裸年尺度 surface：季节复合时从词典命中里剔除。 */
export function isYearScaleTimeSurfaceBlockedBySeason(
  surface: string,
  normalizedClue: string
): boolean {
  if (!isChineseYearSeasonCompound(normalizedClue)) {
    return false
  }
  return surface === '去年' || surface === '前年' || surface === '去年或前年'
}

/**
 * 对象类型词：闭集 objectType 的用户口语 surface（§0.1.4 槽位接地）。
 *
 * 审计（2026-11-06 · ADR-021 波次4）：
 * - **已删：** `story`（体裁≠类型）；`playlist`/`recording`（≠ song）；裸 `login`（易把登录页钉成 password）
 * - **保留：** 形态变体（poetry/poems）；产品格式口语（docs/readme/tutorial→article）；
 *   `youtube`/`youtube video` = **线索侧**视频类型口语，≠ 条目 enrichment 的 host→类型表（ADR-005）
 */
export const RECALL_OBJECT_TYPE_LEXICON: RecallLexiconEntry<RecallObjectType>[] = [
  // poem
  { surface: 'poetry', value: 'poem' },
  { surface: 'verses', value: 'poem' },
  { surface: 'verse', value: 'poem' },
  { surface: 'poems', value: 'poem' },
  { surface: 'poem', value: 'poem' },

  // article
  { surface: 'blog post', value: 'article' },
  { surface: 'write-up', value: 'article' },
  { surface: 'writeup', value: 'article' },
  // documentation/docs/tutorial/readme：产品格式口语仅线索侧（1-102-3 追加轮二）；
  // 条目侧不作 article 软证据/规则打标，文档站书签走 carrier-only 兜底进池排真文章后
  { surface: 'documentation', value: 'article', clueOnly: true },
  { surface: 'articles', value: 'article' },
  { surface: 'article', value: 'article' },
  { surface: 'tutorial', value: 'article', clueOnly: true },
  { surface: 'readme', value: 'article', clueOnly: true },
  { surface: 'blog', value: 'article' },
  { surface: 'docs', value: 'article', clueOnly: true },
  { surface: 'post', value: 'article' },
  { surface: 'essay', value: 'article' },

  // song
  // track/tracks：线索侧可指曲目；条目 enrichment 勿用（Order tracking / music track generator 假阳性）
  { surface: 'tracks', value: 'song', clueOnly: true },
  { surface: 'track', value: 'song', clueOnly: true },
  { surface: 'songs', value: 'song' },
  { surface: 'song', value: 'song' },
  // music / 音乐：clueOnly（纠错十九 · S3）——线索解析仍认；条目 enrichment / 硬门表面不用
  // 防 Lyria / 合成音乐引擎误钉；条目侧硬门靠 tags / 非 clueOnly 表面，与词典解耦
  { surface: 'music', value: 'song', clueOnly: true },

  // video（与 song 分立：movie/film 口语归 video）
  { surface: 'youtube video', value: 'video' },
  { surface: 'movies', value: 'video' },
  { surface: 'movie', value: 'video' },
  { surface: 'films', value: 'video' },
  { surface: 'film', value: 'video' },
  { surface: 'videos', value: 'video' },
  { surface: 'video', value: 'video' },
  { surface: 'youtube', value: 'video' },
  // documentary：线索侧子体裁；clueOnly 防标题含 documentary 的 X 帖 enrichment 误钉 video
  { surface: 'documentaries', value: 'video', clueOnly: true },
  { surface: 'documentary', value: 'video', clueOnly: true },
  // clip：口语线索可指视频；条目侧不用（标题 “clip 1201” 等假阳性）
  { surface: 'clip', value: 'video', clueOnly: true },

  // code（长表面优先：code docs 勿被 docs→article 抢走）
  { surface: 'source code', value: 'code' },
  { surface: 'code snippet', value: 'code' },
  { surface: 'code docs', value: 'code' },
  { surface: 'code doc', value: 'code' },
  { surface: 'snippet', value: 'code' },
  { surface: 'repository', value: 'code' },
  { surface: 'gist', value: 'code' },
  { surface: 'repo', value: 'code' },
  { surface: 'code', value: 'code' },

  // command
  { surface: 'terminal command', value: 'command' },
  { surface: 'shell command', value: 'command' },
  { surface: 'cli command', value: 'command' },
  { surface: 'command', value: 'command' },

  // page（强表面才进 objectTypes / typeAnchor；弱 page/site/link 仅 clueOnly 剥词，不撑硬门）
  { surface: 'web page', value: 'page' },
  { surface: 'webpage', value: 'page' },
  { surface: 'website', value: 'page' },
  { surface: 'link', value: 'page', clueOnly: true },
  { surface: 'site', value: 'page', clueOnly: true },
  { surface: 'page', value: 'page', clueOnly: true },

  // password（勿加裸 login：登录页 ≠ 密码条目）
  { surface: 'credentials', value: 'password' },
  { surface: 'login info', value: 'password' },
  { surface: 'password', value: 'password' },

  // quote（划重点/重点 = 载体维 quote · Q11 A4）
  { surface: 'highlight', value: 'quote' },
  { surface: 'quotation', value: 'quote' },
  { surface: 'excerpts', value: 'quote' },
  { surface: 'excerpt', value: 'quote' },
  { surface: 'quote', value: 'quote' },
  { surface: 'passage', value: 'quote' },

  // bookmark（语料类型；匹配 MemoryItem.type，勿与 page/article 主题混淆）
  { surface: 'bookmarks', value: 'bookmark' },
  { surface: 'bookmark', value: 'bookmark' },

  // 中文 surface（与英文同权；不新增槽位）
  // 刻意不加裸「歌」（误伤歌颂）；不加「收藏」（会抢行为「刚收藏」）
  { surface: '诗', value: 'poem' },
  { surface: '诗歌', value: 'poem' },
  { surface: '诗句', value: 'poem' },
  { surface: '文章', value: 'article' },
  { surface: '博客', value: 'article' },
  { surface: '帖子', value: 'article' },
  { surface: '散文', value: 'article' },
  // 歌曲：clueOnly（纠错八）——线索解析仍认类型；条目 enrichment / 硬门词面不用（防心情摘录误钉）
  { surface: '歌曲', value: 'song', clueOnly: true },
  { surface: '歌词', value: 'song', clueOnly: true },
  { surface: '唱歌', value: 'song' },
  { surface: '听歌', value: 'song' },
  // 与英文 music 同口径 clueOnly（纠错十九 · S3）；纯约束「来点音乐」仍由线索侧 collectLexiconHits 产 song
  { surface: '音乐', value: 'song', clueOnly: true },
  // 量词/「的」+歌：认类型锚；裸「歌」仍不进表（误伤歌颂/歌剧/歌手）
  { surface: '一首歌', value: 'song', clueOnly: true },
  { surface: '首歌', value: 'song', clueOnly: true },
  { surface: '个歌', value: 'song', clueOnly: true },
  { surface: '的歌', value: 'song', clueOnly: true },
  { surface: '找歌', value: 'song', clueOnly: true },
  { surface: '视频', value: 'video' },
  { surface: '电影', value: 'video' },
  { surface: '影片', value: 'video' },
  // 纪录片：与 documentary 同口径 clueOnly（条目 enrichment 不钉）
  { surface: '纪录片', value: 'video', clueOnly: true },
  { surface: '代码文档', value: 'code' },
  { surface: '代码片段', value: 'code' },
  { surface: '源码', value: 'code' },
  { surface: '代码', value: 'code' },
  { surface: '命令', value: 'command' },
  { surface: '指令', value: 'command' },
  // 网页/页面：资产 kind 型 type-only 须进 objectTypes（I3）；不再 clueOnly 弱剥
  { surface: '页面', value: 'page' },
  { surface: '网页', value: 'page' },
  { surface: '网站', value: 'page' },
  { surface: '链接', value: 'page', clueOnly: true },
  { surface: '密码', value: 'password' },
  { surface: '口令', value: 'password' },
  { surface: '划重点', value: 'quote' },
  { surface: '的重点', value: 'quote' },
  { surface: '重点', value: 'quote' },
  { surface: '引文', value: 'quote' },
  { surface: '摘录', value: 'quote' },
  { surface: '金句', value: 'quote' },
  { surface: '书签', value: 'bookmark' }
]

/**
 * 语义类型锚扩展登记（尚未并入 RecallObjectType 硬门闭集 · 备忘，勿 export）：
 * 图片/照片/image/photo · 书/本书/book · 播客/podcast
 * → 当前走 objectTypeOther → contentTerms（R7），**不**冒充硬筛通解。
 * 日后扩硬门须先改产品文档再并入 RecallObjectType + 证据规则。
 */

/**
 * 行为词：闭集 behaviorHint 口语。
 * 审计：已删 `opened recently` / `just opened`（近因 ≠ often_opened；近因靠时间槽/ soft rank）。
 */
export const RECALL_BEHAVIOR_LEXICON: RecallLexiconEntry<RecallBehaviorHint>[] = [
  // half_read
  { surface: "didn't finish reading", value: 'half_read' },
  { surface: 'didnt finish reading', value: 'half_read' },
  { surface: "didn't finish", value: 'half_read' },
  { surface: 'didnt finish', value: 'half_read' },
  { surface: 'never finished reading', value: 'half_read' },
  { surface: 'never finished', value: 'half_read' },
  { surface: 'stopped halfway through', value: 'half_read' },
  { surface: 'only got halfway through', value: 'half_read' },
  { surface: 'halfway through', value: 'half_read' },
  { surface: 'read halfway', value: 'half_read' },
  { surface: 'half read', value: 'half_read' },
  { surface: 'did not finish', value: 'half_read' },
  { surface: 'not finished', value: 'half_read' },

  // often_opened（频次；非「刚打开」）
  { surface: 'played on repeat', value: 'often_opened' },
  { surface: 'listened to a lot', value: 'often_opened' },
  { surface: 'kept opening', value: 'often_opened' },
  { surface: 'opened a bunch', value: 'often_opened' },
  { surface: 'opened many times', value: 'often_opened' },
  { surface: 'opened repeatedly', value: 'often_opened' },
  { surface: 'looped many times', value: 'often_opened' },
  { surface: 'kept playing', value: 'often_opened' },
  { surface: 'played a lot', value: 'often_opened' },
  { surface: 'on repeat', value: 'often_opened' },

  // recently_saved
  { surface: 'recently collected', value: 'recently_saved' },
  { surface: 'just bookmarked', value: 'recently_saved' },
  { surface: 'just collected', value: 'recently_saved' },
  { surface: 'saved it earlier', value: 'recently_saved' },
  { surface: 'saved earlier', value: 'recently_saved' },
  { surface: 'just saved', value: 'recently_saved' },
  { surface: 'just stored', value: 'recently_saved' },
  { surface: 'newly saved', value: 'recently_saved' },
  { surface: 'newly collected', value: 'recently_saved' },

  // 中文 surface（与英文同权；不新增槽位）
  { surface: '没看完', value: 'half_read' },
  { surface: '没读完', value: 'half_read' },
  { surface: '看了一半', value: 'half_read' },
  { surface: '读了一半', value: 'half_read' },
  { surface: '常听', value: 'often_opened' },
  { surface: '经常听', value: 'often_opened' },
  { surface: '反复听', value: 'often_opened' },
  { surface: '经常看', value: 'often_opened' },
  { surface: '反复看', value: 'often_opened' },
  { surface: '刚保存', value: 'recently_saved' },
  { surface: '刚收藏', value: 'recently_saved' },
  { surface: '刚存', value: 'recently_saved' },
  { surface: '刚刚保存', value: 'recently_saved' }
]

/** 附注指向词：命中则 noteHint=true。 */
export const RECALL_NOTE_HINT_LEXICON: RecallLexiconEntry<'note'>[] = [
  { surface: 'left a note', value: 'note' },
  { surface: 'made a note', value: 'note' },
  { surface: 'wrote down', value: 'note' },
  { surface: 'jotted down', value: 'note' },
  { surface: 'noted down', value: 'note' },
  { surface: 'my note', value: 'note' },
  { surface: 'i wrote', value: 'note' },
  { surface: 'i noted', value: 'note' },
  { surface: 'annotation', value: 'note' },
  { surface: 'note', value: 'note' },

  // 中文 surface（刻意不加裸「笔记」，避免误伤「笔记本」）
  // 「批注」= 产品术语表正式叫法；「附注/备注」保留作口语别名以点亮 noteHint
  { surface: '加了批注', value: 'note' },
  { surface: '写了批注', value: 'note' },
  { surface: '我的批注', value: 'note' },
  { surface: '批注', value: 'note' },
  { surface: '加了附注', value: 'note' },
  { surface: '写了附注', value: 'note' },
  { surface: '我的附注', value: 'note' },
  { surface: '附注', value: 'note' },
  { surface: '我的笔记', value: 'note' },
  { surface: '做的笔记', value: 'note' },
  { surface: '记笔记', value: 'note' },
  { surface: '备注', value: 'note' },
  { surface: '我写的', value: 'note' },
  { surface: '我记的', value: 'note' }
]

/**
 * 剥除后不再进入 contentTerms 的填充词（整词匹配）。
 * 召回场景里常见的起手式 / 虚词；ASCII filler 需满足近似词边界。
 */
export const RECALL_CLUE_FILLER_SURFACES: string[] = [
  // 起手式
  'im looking for',
  "i'm looking for",
  'looking for',
  'trying to find',
  'trying to remember',
  'help me remember',
  'need to find',
  'where is',
  'where is the',

  // 定冠 + 类型（类型词本身由 object lexicon 处理）
  'a song',
  'a poem',
  'an article',
  'a page',
  'a quote',
  'a video',
  'the song',
  'the article',
  'the page',
  'the quote',
  'the video',
  'that one',
  'the one',
  'that',

  // 动作虚词（bookmark 已迁入 objectTypes，勿再当 filler 剥掉类型信号）
  'bookmarked',
  'collected',
  'collect',
  'saved',
  'save',
  'store',
  'stored',
  'watched',
  'watching',
  'watch',
  'listened to',
  'listening to',
  'listen to',
  'listened',
  'listening',
  'listen',
  'viewed',
  'view',
  'saw',
  'read',
  'find',
  'find me',
  'help me find',
  'show me',

  // 定冠 + 复数类型（与 lexicon 对齐，避免残留进 contentTerms）
  'the videos',
  'videos',
  'the movies',
  'movies',
  'films',
  'the films',

  // 介词 / 代词 / 弱关系词
  'related to',
  'related',
  'about',
  'put',
  'few',
  'i was',
  'the',
  'a',
  'an',
  'my',
  'i',

  // 中文起手式 / 指示词 / 量词（勿把「一个缓解心情」整块当内容词）
  '帮我找一个',
  '帮我找一篇',
  '帮我找',
  '找一下',
  '我想找',
  '帮我找一下',
  '找一个',
  '找一篇',
  '找个',
  '找篇',
  '一篇',
  '那篇',
  '这篇',
  '那首',
  '这首',
  '那部',
  '这部',
  '那张',
  '这张',
  '那条',
  '这条',
  '那本',
  '这本',
  '一个',
  '那个',
  '这个',
  // 附注框残留动作（附注 surface 占位后常见；勿把「我加了…逻辑学」粘成整块）
  '我加了',
  '我写了',
  '我记了',
  // 行为句骨架（存过/看过/收藏过/读过；勿粘成「我存过晨昏线为什」）
  // 个人金库意图动词：不进硬 content（类型·时间仍硬约束）
  '我存过',
  '我看过',
  '我收藏过',
  '我读过',
  '我存的',
  '我看的',
  '我收藏的',
  '我划的',
  '我划',
  '存的', // 「存的播客」→ 剥框留类型/主题残片
  '存过',
  '看过',
  '听过',
  '收藏过',
  '读过',
  '划的',
  '划',
  '收藏',
  '找找',
  '哪篇', // 「随便哪篇…都行」量词框
  // 听/找 残留动作（类型词剥后常见；勿把整句 CJK 实体当内容词）
  '来听',
  '想听',
  '听听',
  '听一听',
  // 看/讲 框（视频泛找：「想看漫威」「讲数学的视频」；更长优先）
  '想看看',
  '想看',
  '看看',
  '来看',
  '去看',
  '来讲',
  '去讲',
  '讲讲',

  // 中文 how-to / 疑问意图框（闭集产品槽；更长优先）
  // 剥开后留下实体/主题块；禁止整句 CJK 作单一 topic 锚（2026-12-19）
  // 「为什么」须整框剥：单字「么」先剥会留下「为什」粘在主题上（晨昏线为什）
  '为什么会',
  '为什么要',
  '为什么',
  '为何',
  '为啥',
  '怎么解决',
  '怎么思考',
  '怎么处理',
  '怎么设置',
  '怎么写作',
  '怎么理解',
  '怎么证明',
  '怎么实现',
  '怎么配置',
  '怎么打开',
  '怎么关闭',
  '怎么暂停',
  '怎么写',
  '怎么设',
  '怎么做',
  '怎么看',
  '怎么办',
  '怎么样',
  '怎么会',
  '怎么找',
  '怎样',
  '如何',
  '怎么',
  '是不是',
  '真的是',
  '是',
  '吗',
  '呢',
  '么',
  '呀',
  '吧'
]

/**
 * 状态 / 情绪闭集（规则路径从 contentTerms 剥离，不参与硬佐证）。
 * 通用处境语义（心情/开心/难过/累/焦虑类）——禁止按歌曲等具体类型加特例。
 * 更长 surface 优先（mask 时排序）。刻意不加 stress/压力/down 等易当主题词的字面，
 * 避免「讲压力的文章」被剥成类型邻域乱推。LLM 路径由 fitContext 承接；本表仅规则垫片。
 */
export const RECALL_STATUS_EMOTION_SURFACES: string[] = [
  // 中文复合
  '心情很差',
  '心情不好',
  '心情不错',
  '心情很好',
  '心情差',
  '心情好',
  '情绪低落',
  '情绪不好',
  // 中文词干（用户处境 / 调性诉求，非主题专名）
  '心情',
  '情绪',
  '缓解',
  '安慰',
  '开心',
  '高兴',
  '快乐',
  '愉快',
  '难过',
  '伤心',
  '悲伤',
  '郁闷',
  '沮丧',
  '疲惫',
  '疲劳',
  '焦虑',
  '紧张',
  '烦躁',
  '崩溃',
  '无聊',
  '寂寞',
  '孤独',
  '难受',
  '烦',
  '累',
  '困',
  // 英文复合（明确用户处境；裸 bored/tired/sad 常是库内主题词，不得剥）
  'in a bad mood',
  'feeling sad',
  'feeling down',
  'feeling anxious',
  'feeling tired',
  'feeling lonely',
  'feeling upset',
  'feeling happy',
  'feeling bored',
  'bad mood',
  'good mood',
  // 英文词干：仅不易单独当主题的处境标记
  'mood',
  'feelings',
  'unhappy',
  'depressed',
  'exhausted',
  'drained',
  'anxious',
  'nervous',
  'frustrated',
  'overwhelmed'
]

function emotionSurfaceAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/.test(char))
}

/**
 * 线索原文按情绪/状态闭集子串扫描 → fitContext 短语（LLM 与规则路径同口径）。
 */
export function salvageEmotionFitPhrasesFromClue(clue: string): string[] {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return []
  }
  const ordered = [...RECALL_STATUS_EMOTION_SURFACES].sort((a, b) => b.length - a.length)
  const occupied = new Array<boolean>(normalized.length).fill(false)
  const out: string[] = []
  const seen = new Set<string>()
  for (const surface of ordered) {
    const needle = normalizeRecallText(surface)
    if (!needle) {
      continue
    }
    const isAsciiNeedle = /^[a-z0-9 ]+$/.test(needle)
    let from = 0
    while (from < normalized.length) {
      const index = normalized.indexOf(needle, from)
      if (index < 0) {
        break
      }
      const end = index + needle.length
      const before = index > 0 ? normalized[index - 1] : undefined
      const after = end < normalized.length ? normalized[end] : undefined
      const boundaryOk =
        !isAsciiNeedle ||
        (!emotionSurfaceAsciiWordChar(before) && !emotionSurfaceAsciiWordChar(after))
      if (boundaryOk && !occupied.slice(index, end).some(Boolean)) {
        for (let i = index; i < end; i += 1) {
          occupied[i] = true
        }
        if (!seen.has(needle)) {
          seen.add(needle)
          out.push(needle)
        }
        break
      }
      from = index + 1
    }
  }
  return out
}

/**
 * 规则路径 contentTerms 整词噪声：状态剥净后仍可能留下的起手/发令残片。
 * 仅整词剔除（不子串），避免误伤「找周杰伦的晴天」类实体块。
 */
export const RECALL_RULES_CONTENT_RESIDUAL_NOISE: string[] = [
  '找',
  '想',
  '我', // 附注/人称框剥净后残留（「我加了附注…」→ 勿当主题）
  // 类型肯定/否定框：类型表面被词典占走后残留（「不要视频，要文章」→ 勿把「不要/要」当主题）
  '不要',
  '别给我',
  '别要',
  '排除',
  '不是',
  '别',
  '要',
  '那', // 「那视频也行」类型占位后指示残留（整词；不子串）
  '现在',
  '有点',
  '真的',
  '好想',
  // how-to / 看讲框剥净后可能残留的意图动词 / 结构助词（整词剔除；不子串）
  '解决',
  '思考',
  '处理',
  '设置',
  '写作',
  '理解',
  '证明',
  '实现',
  '配置',
  // 疑问框剥净后常见谓词残块（「…为什么会移动」→ 勿把「移动」当主题）
  '移动',
  '变化',
  '出现',
  '消失',
  '运转',
  '为什', // 「为什么」被单字「么」误剥时的残块
  '看看',
  '想看',
  '讲',
  '的',
  '看',
  '听',
  '存',
  '文档',
  'im',
  "i'm",
  'need',
  'wanna',
  'gimme',
  'pls',
  'please'
]

/**
 * 中文内容词上的观看/讲解框前缀（更长优先）。
 * 用于 sticky 块「讲哲学论证」「想看漫威」剥成可对标题的主题锚；
 * 单字「讲」仅当剥后剩余 ≥2 字，避免「讲座」被剖成「座」。
 */
export const RECALL_CHINESE_CONTENT_FRAMING_PREFIXES: string[] = [
  '想看看',
  '想看',
  '看看',
  '来看',
  '去看',
  '来讲',
  '去讲',
  '讲讲',
  '讲',
  // 找框：「找晨昏线」剥成主题（单字「找」仅当剥后剩余 ≥2）
  '找找',
  '找'
]
