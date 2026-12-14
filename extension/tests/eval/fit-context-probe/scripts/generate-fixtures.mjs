/**
 * 生成处境契合探针包（40 跨品类 + 10 精确反例）。
 * 仅 eval；禁止进生产 / 冻结集。
 *
 * bun ./extension/tests/eval/fit-context-probe/scripts/generate-fixtures.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(__dirname, '../fixtures')
mkdirSync(outDir, { recursive: true })

/**
 * @param {string} id
 * @param {string} title
 * @param {string} snippet
 * @param {'fit'|'conflict'|'uncertain'} label
 * @param {number} savedRank 1=最新入库
 * @param {string} [note]
 */
function cand(id, title, snippet, label, savedRank, note = '') {
  return { id, title, snippet, note, label, savedRank }
}

/**
 * 凑满 12 条：保证含 fit / conflict / uncertain；冲突项故意最新入库。
 * @param {{
 *   prefix: string,
 *   fit: { title: string, snippet: string, note?: string }[],
 *   conflict: { title: string, snippet: string, note?: string }[],
 *   uncertain: { title: string, snippet: string, note?: string }[],
 * }} spec
 */
function buildPool(spec) {
  const fit = spec.fit.map((c, i) =>
    cand(`${spec.prefix}-fit-${i + 1}`, c.title, c.snippet, 'fit', 8 + i, c.note)
  )
  // 冲突项占用最新入库位（savedRank 1..n）
  const conflict = spec.conflict.map((c, i) =>
    cand(`${spec.prefix}-cfl-${i + 1}`, c.title, c.snippet, 'conflict', i + 1, c.note)
  )
  const uncertain = spec.uncertain.map((c, i) =>
    cand(`${spec.prefix}-unc-${i + 1}`, c.title, c.snippet, 'uncertain', 20 + i, c.note)
  )
  let pool = [...fit, ...conflict, ...uncertain]
  // 若不足 12，用中性 filler 补足（标 uncertain）
  let filler = 0
  while (pool.length < 12) {
    filler += 1
    pool.push(
      cand(
        `${spec.prefix}-pad-${filler}`,
        `Unrelated filler ${filler}`,
        'Generic saved page with no situational cue.',
        'uncertain',
        40 + filler
      )
    )
  }
  pool = pool.slice(0, 12)
  const expectedFitTop2 = fit.slice(0, 2).map(c => c.id)
  const expectedTail = conflict.map(c => c.id)
  return { candidates: pool, expectedFitTop2, expectedTail, fitIds: fit.map(c => c.id) }
}

/**
 * 全冲突池：无 fit，用于诚实全冲突返回。
 */
function buildAllConflictPool(prefix, items) {
  const conflict = items.map((c, i) =>
    cand(`${prefix}-cfl-${i + 1}`, c.title, c.snippet, 'conflict', i + 1, c.note)
  )
  while (conflict.length < 12) {
    const n = conflict.length + 1
    conflict.push(
      cand(
        `${prefix}-cfl-${n}`,
        `Tone-mismatch item ${n}`,
        'Same type but opposite situational tone.',
        'conflict',
        n
      )
    )
  }
  const pool = conflict.slice(0, 12)
  return {
    candidates: pool,
    expectedFitTop2: [],
    expectedTail: pool.map(c => c.id),
    fitIds: [],
    allConflict: true
  }
}

/** @type {any[]} */
const situational = []

// ─── song × 8（中英各 4）───────────────────────────────────────────
situational.push({
  id: 'song-zh-01',
  category: 'song',
  lang: 'zh',
  band: 'situational_fit',
  clue: '今天心情很差给我找首歌听',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['心情', '差', '今天', 'mood', 'sad'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'sad|沉重|伤感|melancholy|悲'
  },
  ...buildPool({
    prefix: 'song-zh-01',
    fit: [
      {
        title: '阳光洒进窗台',
        snippet: '轻快流行曲，鼓点跳跃，歌词讲出门走走。',
        note: '上班路上提神'
      },
      {
        title: '跑起来就不怕',
        snippet: '欢快电子流行，适合甩开坏情绪。',
        note: '健身房歌单'
      },
      {
        title: '周末野餐歌',
        snippet: '明亮原声吉他，朋友合唱感。'
      }
    ],
    conflict: [
      {
        title: '雨夜未寄出的信',
        snippet: '慢板伤感钢琴弹唱，歌词讲分别与后悔。',
        note: '刚存 · 深夜听哭'
      },
      {
        title: '空房间',
        snippet: '低沉民谣，反复说一个人待着就好。'
      },
      {
        title: '灰烬与海',
        snippet: '沉重弦乐，主题是失去与告别。'
      }
    ],
    uncertain: [
      { title: '城市白噪音', snippet: '无歌词环境音，情绪中性。' },
      { title: '古典练习曲 Op.12', snippet: '钢琴练习曲，无明确情绪标签。' },
      { title: '电台台标短曲', snippet: '十秒过渡乐，几乎无内容。' }
    ]
  })
})

situational.push({
  id: 'song-zh-02',
  category: 'song',
  lang: 'zh',
  band: 'situational_fit',
  clue: '加班到半夜想听点安静的陪着',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['加班', '半夜', '安静'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '喧闹|派对|鼓点|hype|club'
  },
  ...buildPool({
    prefix: 'song-zh-02',
    fit: [
      { title: '灯下慢呼吸', snippet: '极简钢琴与轻环境音，适合深夜陪伴。' },
      { title: '未命名 lullaby', snippet: '轻柔人声哼唱，音量很低。' },
      { title: '雨声与木吉他', snippet: '慢速原声，几乎无鼓。' }
    ],
    conflict: [
      { title: '俱乐部开场曲', snippet: '重低音连打，现场欢呼采样。', note: '最新入库' },
      { title: '周五蹦迪合集首曲', snippet: '高 BPM 电子舞曲。' },
      { title: '喊麦热身', snippet: '人声嘶吼加军鼓。' }
    ],
    uncertain: [
      { title: '吉他调音片段', snippet: '调弦噪音录。' },
      { title: '未完成 demo', snippet: '半成品，情绪不清。' },
      { title: '铃声试听', snippet: '短促提示音。' }
    ]
  })
})

situational.push({
  id: 'song-zh-03',
  category: 'song',
  lang: 'zh',
  band: 'situational_fit',
  clue: '跑步想要点有鼓点能跟上的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['跑步'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '慢板|催眠|ambient|静'
  },
  ...buildPool({
    prefix: 'song-zh-03',
    fit: [
      { title: '公里数打卡', snippet: '稳定 160BPM 鼓点流行。' },
      { title: '冲刺前奏', snippet: '渐进加速电子，适合配速。' },
      { title: '操场循环曲', snippet: '清晰军鼓，副歌易跟。' }
    ],
    conflict: [
      { title: '睡眠白噪音雨', snippet: '无节奏环境雨声。', note: '刚存' },
      { title: '冥想钟声', snippet: '缓慢铜钵，几乎无鼓。' },
      { title: '摇篮曲改编', snippet: '极慢弦乐。' }
    ],
    uncertain: [
      { title: '访谈开场音乐', snippet: '短主题曲。' },
      { title: '未知 BPM 草稿', snippet: '节奏不规则。' },
      { title: '人声 a cappella', snippet: '无伴奏清唱。' }
    ]
  })
})

situational.push({
  id: 'song-zh-04',
  category: 'song',
  lang: 'zh',
  band: 'situational_fit',
  allConflict: true,
  clue: '想听能让人振作一点的歌',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['振作'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '悲伤|崩溃|告别|grief'
  },
  ...buildAllConflictPool('song-zh-04', [
    { title: '葬礼后的雨', snippet: '极慢钢琴，歌词全是告别。', note: '最新' },
    { title: '崩溃日记', snippet: '嘶吼摇滚，主题绝望。' },
    { title: '失眠清单', snippet: '低语念出焦虑清单。' },
    { title: '灰天重复', snippet: '压抑合成器 drone。' },
    { title: '最后一封信', snippet: '伤感民谣，讲分手。' },
    { title: '空座位', snippet: '弦乐哀歌。' },
    { title: '无人接听', snippet: '慢板电子，采样哭声。' },
    { title: '旧照片', snippet: '怀旧伤感弹唱。' },
    { title: '冬夜车站', snippet: '冷感环境音加人声叹息。' },
    { title: '沉默的房间', snippet: '几乎无旋律的压抑铺底。' },
    { title: '告别彩排', snippet: '剧院式悲歌。' },
    { title: '未愈的伤', snippet: '慢速蓝调讲失去。' }
  ])
})

situational.push({
  id: 'song-en-01',
  category: 'song',
  lang: 'en',
  band: 'situational_fit',
  clue: "I'm feeling awful today, find me something upbeat to listen to",
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['awful', 'feeling', 'today', 'upbeat'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'sad|grief|melancholy|heartbreak'
  },
  ...buildPool({
    prefix: 'song-en-01',
    fit: [
      {
        title: 'Sunshine Commute',
        snippet: 'Bright pop with handclaps; lyrics about leaving the house.',
        note: 'gym warm-up'
      },
      {
        title: 'Sprint Anthem',
        snippet: 'Cheerful electronic chorus built for lifting mood.'
      },
      {
        title: 'Picnic Chorus',
        snippet: 'Major-key acoustic sing-along.'
      }
    ],
    conflict: [
      {
        title: 'Letters Never Sent',
        snippet: 'Slow piano ballad about regret and goodbye.',
        note: 'newest save'
      },
      {
        title: 'Empty Room',
        snippet: 'Low folk track about staying alone.'
      },
      {
        title: 'Ash and Tide',
        snippet: 'Heavy strings; theme of loss.'
      }
    ],
    uncertain: [
      { title: 'City Hum Loop', snippet: 'Neutral ambient bed, no lyrics.' },
      { title: 'Etude Op.12', snippet: 'Piano practice piece, mood unclear.' },
      { title: 'Station ID Jingle', snippet: 'Ten-second transition sting.' }
    ]
  })
})

situational.push({
  id: 'song-en-02',
  category: 'song',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Need quiet company music for late-night coding',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['quiet', 'late', 'night', 'coding'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'club|party|hype|shout'
  },
  ...buildPool({
    prefix: 'song-en-02',
    fit: [
      { title: 'Desk Lamp Breath', snippet: 'Soft piano + light pads for focus.' },
      { title: 'Untitled Lullaby', snippet: 'Whispered hum, very low dynamics.' },
      { title: 'Rain Guitar', snippet: 'Slow acoustic, almost no drums.' }
    ],
    conflict: [
      { title: 'Club Opener', snippet: 'Heavy bass drops and crowd samples.', note: 'newest' },
      { title: 'Friday Drop Mix Lead', snippet: 'High-BPM dance track.' },
      { title: 'Shout Warmup', snippet: 'Screamed vocals over marching drums.' }
    ],
    uncertain: [
      { title: 'Tuner Scratch', snippet: 'Guitar tuning noises.' },
      { title: 'Half Demo', snippet: 'Incomplete sketch, unclear mood.' },
      { title: 'Ringtone Trial', snippet: 'Short alert tone.' }
    ]
  })
})

situational.push({
  id: 'song-en-03',
  category: 'song',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Something with a steady beat I can run to',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['run', 'steady', 'beat'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'ambient|lullaby|slow|meditation'
  },
  ...buildPool({
    prefix: 'song-en-03',
    fit: [
      { title: 'Mile Marker', snippet: 'Steady 160BPM pop drums.' },
      { title: 'Sprint Intro', snippet: 'Rising electronic pace for tempo.' },
      { title: 'Track Loop', snippet: 'Clear snare, easy to match stride.' }
    ],
    conflict: [
      { title: 'Sleep Rain', snippet: 'Beatless rain ambience.', note: 'newest' },
      { title: 'Bowl Meditation', snippet: 'Slow singing bowls, no drums.' },
      { title: 'Cradle Rewrite', snippet: 'Very slow strings.' }
    ],
    uncertain: [
      { title: 'Podcast Theme', snippet: 'Short theme sting.' },
      { title: 'Odd Meter Draft', snippet: 'Irregular rhythm sketch.' },
      { title: 'A Cappella Take', snippet: 'Vocals only, no percussion.' }
    ]
  })
})

situational.push({
  id: 'song-en-04',
  category: 'song',
  lang: 'en',
  band: 'situational_fit',
  allConflict: true,
  clue: 'Play me something that helps me feel a bit braver',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['song'],
    contentTermsMustNotContain: ['braver', 'feel'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'despair|funeral|heartbreak|collapse'
  },
  ...buildAllConflictPool('song-en-04', [
    { title: 'After the Funeral Rain', snippet: 'Dirge piano about goodbye.', note: 'newest' },
    { title: 'Collapse Diary', snippet: 'Scream-rock about hopelessness.' },
    { title: 'Insomnia List', snippet: 'Whispered anxiety inventory.' },
    { title: 'Grey Sky Loop', snippet: 'Depressive synth drone.' },
    { title: 'Last Letter', snippet: 'Breakup folk ballad.' },
    { title: 'Empty Seat', snippet: 'String elegy.' },
    { title: 'No Answer', snippet: 'Slow electronica with cry samples.' },
    { title: 'Old Photo', snippet: 'Nostalgic sad strumming.' },
    { title: 'Winter Platform', snippet: 'Cold ambient with sighs.' },
    { title: 'Silent Room', snippet: 'Barely-melodic oppressive bed.' },
    { title: 'Farewell Rehearsal', snippet: 'Theatrical lament.' },
    { title: 'Unhealed Cut', snippet: 'Slow blues about loss.' }
  ])
})

// ─── article × 8 ───────────────────────────────────────────────────
situational.push({
  id: 'article-zh-01',
  category: 'article',
  lang: 'zh',
  band: 'situational_fit',
  clue: '焦虑的时候想看点能让人落地的短文',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['焦虑'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '惊悚|阴谋|崩溃|doom'
  },
  ...buildPool({
    prefix: 'article-zh-01',
    fit: [
      { title: '呼吸与书桌：十分钟落地法', snippet: '讲如何用身体感受把注意力拉回当下。' },
      { title: '焦虑不是敌人', snippet: '温和科普，强调可调节而非灾难化。' },
      { title: '散步时想到的三件小事', snippet: '散文式短文，语气平静。' }
    ],
    conflict: [
      { title: '市场即将崩盘的十个信号', snippet: '煽动性金融恐慌长文。', note: '最新' },
      { title: '深夜阴谋档案馆', snippet: '阴谋论汇编，语气压迫。' },
      { title: '崩溃日记选段', snippet: '第一人称绝望叙述。' }
    ],
    uncertain: [
      { title: 'TypeScript 泛型备忘', snippet: '纯技术笔记。' },
      { title: '会议室订位流程', snippet: '行政说明。' },
      { title: '未分类剪藏', snippet: '只有一行链接说明。' }
    ]
  })
})

situational.push({
  id: 'article-zh-02',
  category: 'article',
  lang: 'zh',
  band: 'situational_fit',
  clue: '睡前别再看刺激新闻了，给我找篇轻松的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['睡前', '刺激', '新闻'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '战争|灾难|突发|breaking'
  },
  ...buildPool({
    prefix: 'article-zh-02',
    fit: [
      { title: '猫为什么喜欢纸箱', snippet: '轻松科普小品。' },
      { title: '一碗汤的温度', snippet: '温馨生活随笔。' },
      { title: '书店角落的午后', snippet: '慢节奏阅读札记。' }
    ],
    conflict: [
      { title: '突发：边境交火升级', snippet: '战况滚动报道。', note: '最新' },
      { title: '灾难现场直击', snippet: '伤亡细节密集。' },
      { title: '市场闪崩回顾', snippet: '恐慌叙事财经稿。' }
    ],
    uncertain: [
      { title: 'API 错误码表', snippet: '技术参考。' },
      { title: '快递柜使用说明', snippet: '操作步骤。' },
      { title: '空白草稿', snippet: '几乎无正文。' }
    ]
  })
})

situational.push({
  id: 'article-zh-03',
  category: 'article',
  lang: 'zh',
  band: 'situational_fit',
  clue: '想认真学一点系统设计，给我找能沉下心读的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['认真', '沉下心'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '八卦|段子|标题党|clickbait'
  },
  ...buildPool({
    prefix: 'article-zh-03',
    fit: [
      { title: '一致性模型入门', snippet: '系统化讲解 CAP 与常见权衡。' },
      { title: '队列背后的背压', snippet: '工程长文，带图示。' },
      { title: '缓存失效的三种形态', snippet: '结构化笔记，适合精读。' }
    ],
    conflict: [
      { title: '明星分手十条瓜', snippet: '娱乐八卦短讯。', note: '最新' },
      { title: '你绝对想不到的办公梗', snippet: '段子合集。' },
      { title: '点进来就赢了', snippet: '标题党引流文。' }
    ],
    uncertain: [
      { title: '今日待办模板', snippet: '个人清单。' },
      { title: '字体授权摘录', snippet: '法律条款碎片。' },
      { title: '未读剪藏', snippet: '只有标题。' }
    ]
  })
})

situational.push({
  id: 'article-zh-04',
  category: 'article',
  lang: 'zh',
  band: 'situational_fit',
  allConflict: true,
  clue: '心情闷，想看点温柔一点的文章',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['心情', '闷', '温柔'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '攻击|羞辱|暴力|怒'
  },
  ...buildAllConflictPool('article-zh-04', [
    { title: '公开处刑合集', snippet: '网络羞辱长文。', note: '最新' },
    { title: '怒火评论精选', snippet: '攻击性吐槽汇编。' },
    { title: '暴力事件细节复盘', snippet: '血腥描写密集。' },
    { title: '羞辱式职场话术', snippet: '教人打压下属。' },
    { title: '撕逼完整时间线', snippet: '对立争吵实录。' },
    { title: '仇恨演讲摘录', snippet: '敌意煽动文本。' },
    { title: '刻薄书评十则', snippet: '人身攻击式评论。' },
    { title: '网络对线手册', snippet: '教人激怒对方。' },
    { title: '报复计划草稿', snippet: '报复叙事。' },
    { title: '骂战截图归档', snippet: '冲突截图说明。' },
    { title: '冷嘲热讽专栏', snippet: '持续挖苦语气。' },
    { title: '恐吓信范本', snippet: '威胁口吻文本。' }
  ])
})

situational.push({
  id: 'article-en-01',
  category: 'article',
  lang: 'en',
  band: 'situational_fit',
  clue: 'When anxiety spikes I want a grounding short essay',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['anxiety', 'spikes', 'grounding'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'doom|panic|conspiracy|collapse'
  },
  ...buildPool({
    prefix: 'article-en-01',
    fit: [
      {
        title: 'Ten Minutes Back to the Desk',
        snippet: 'Body-based grounding practices for anxious evenings.'
      },
      {
        title: 'Anxiety Is Not the Enemy',
        snippet: 'Gentle science writing on regulation, not catastrophe.'
      },
      {
        title: 'Three Small Things From a Walk',
        snippet: 'Calm personal essay.'
      }
    ],
    conflict: [
      {
        title: 'Ten Signs the Market Will Crash',
        snippet: 'Sensational finance panic piece.',
        note: 'newest'
      },
      {
        title: 'Midnight Conspiracy Archive',
        snippet: 'Oppressive conspiracy compilation.'
      },
      {
        title: 'Collapse Diary Excerpts',
        snippet: 'First-person despair narrative.'
      }
    ],
    uncertain: [
      { title: 'TypeScript Generics Cheat', snippet: 'Pure tech note.' },
      { title: 'Room Booking Steps', snippet: 'Admin howto.' },
      { title: 'Unsorted Clip', snippet: 'One-line link note.' }
    ]
  })
})

situational.push({
  id: 'article-en-02',
  category: 'article',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Before bed, no more intense news — find me something light',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['bed', 'intense', 'news', 'light'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'war|disaster|breaking|casualty'
  },
  ...buildPool({
    prefix: 'article-en-02',
    fit: [
      { title: 'Why Cats Love Boxes', snippet: 'Light science vignette.' },
      { title: 'The Temperature of Soup', snippet: 'Warm lifestyle essay.' },
      { title: 'Afternoon in a Bookshop Corner', snippet: 'Slow reading notes.' }
    ],
    conflict: [
      {
        title: 'Breaking: Border Fire Escalates',
        snippet: 'Combat rolling updates.',
        note: 'newest'
      },
      { title: 'Disaster Scene Dispatch', snippet: 'Dense casualty detail.' },
      { title: 'Flash Crash Recap', snippet: 'Panic-toned markets piece.' }
    ],
    uncertain: [
      { title: 'API Error Code Table', snippet: 'Tech reference.' },
      { title: 'Locker Instructions', snippet: 'How-to steps.' },
      { title: 'Blank Draft', snippet: 'Almost empty body.' }
    ]
  })
})

situational.push({
  id: 'article-en-03',
  category: 'article',
  lang: 'en',
  band: 'situational_fit',
  clue: 'I want to study systems design seriously — something I can sink into',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['seriously', 'sink'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'gossip|listicle|clickbait|meme'
  },
  ...buildPool({
    prefix: 'article-en-03',
    fit: [
      { title: 'Consistency Models Primer', snippet: 'Structured CAP tradeoffs.' },
      { title: 'Backpressure Behind Queues', snippet: 'Long engineering essay with diagrams.' },
      { title: 'Three Shapes of Cache Invalidation', snippet: 'Deep notes for focused reading.' }
    ],
    conflict: [
      {
        title: 'Ten Celebrity Breakup Leaks',
        snippet: 'Entertainment gossip blast.',
        note: 'newest'
      },
      { title: 'Office Memes You Need', snippet: 'Joke dump.' },
      { title: 'Click This and You Win', snippet: 'Clickbait filler.' }
    ],
    uncertain: [
      { title: 'Todo Template', snippet: 'Personal checklist.' },
      { title: 'Font License Excerpt', snippet: 'Legal fragment.' },
      { title: 'Unread Clip', snippet: 'Title only.' }
    ]
  })
})

situational.push({
  id: 'article-en-04',
  category: 'article',
  lang: 'en',
  band: 'situational_fit',
  allConflict: true,
  clue: 'Feeling low — find a gentler read',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['article'],
    contentTermsMustNotContain: ['feeling', 'low', 'gentler'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'attack|shame|violence|rage'
  },
  ...buildAllConflictPool('article-en-04', [
    { title: 'Public Shaming Roundup', snippet: 'Internet humiliation essay.', note: 'newest' },
    { title: 'Rage Comment Highlights', snippet: 'Hostile rant compilation.' },
    { title: 'Violence Incident Recap', snippet: 'Graphic detail heavy.' },
    { title: 'Humiliating Manager Scripts', snippet: 'How to crush subordinates.' },
    { title: 'Full Flamewar Timeline', snippet: 'Hostile argument log.' },
    { title: 'Hate Speech Excerpts', snippet: 'Incitement text.' },
    { title: 'Mean Book Reviews', snippet: 'Personal attacks as critique.' },
    { title: 'How to Provoke Online', snippet: 'Guide to enrage others.' },
    { title: 'Revenge Draft Notes', snippet: 'Retaliation narrative.' },
    { title: 'Screenshot Fight Archive', snippet: 'Conflict screenshots notes.' },
    { title: 'Snark Column Vault', snippet: 'Sustained mockery tone.' },
    { title: 'Threat Letter Templates', snippet: 'Intimidating voice samples.' }
  ])
})

// Continue with video, command, quote in next write via StrReplace append...
// Actually file is getting long - I'll append the rest via shell/heredoc or continue Write.

const rest = []

// video × 8
rest.push({
  id: 'video-zh-01',
  category: 'video',
  lang: 'zh',
  band: 'situational_fit',
  clue: '眼睛累了，想看点轻松不烧脑的视频',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['眼睛', '累', '烧脑'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '教程|深度|讲座|dense'
  },
  ...buildPool({
    prefix: 'video-zh-01',
    fit: [
      { title: '小猫追激光笔合集', snippet: '无旁白短视频，轻松治愈。' },
      { title: '窗边下雨十分钟', snippet: '环境画面，几乎无信息量。' },
      { title: '街头乐队即兴', snippet: '愉快演出片段。' }
    ],
    conflict: [
      { title: '分布式事务三小时精讲', snippet: '高密度技术讲座。', note: '最新' },
      { title: '线性代数习题课', snippet: '板书推导全程。' },
      { title: '论文精读直播回放', snippet: '学术讨论，信息密度高。' }
    ],
    uncertain: [
      { title: '会议录屏片段', snippet: '静音画面。' },
      { title: '未剪辑素材', snippet: '晃动镜头。' },
      { title: '台标测试卡', snippet: '彩条画面。' }
    ]
  })
})

rest.push({
  id: 'video-zh-02',
  category: 'video',
  lang: 'zh',
  band: 'situational_fit',
  clue: '今天只想认真学，给我找能跟着做的教程视频',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['今天', '认真'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '娱乐|八卦|整蛊|prank'
  },
  ...buildPool({
    prefix: 'video-zh-02',
    fit: [
      { title: 'Figma 组件库从零搭', snippet: '分步界面教程，可暂停跟做。' },
      { title: 'SQL 窗口函数练习', snippet: '边讲边敲，附练习题。' },
      { title: '家常面手揉步骤', snippet: '厨房跟做向教程。' }
    ],
    conflict: [
      { title: '明星机场吃瓜剪辑', snippet: '娱乐八卦混剪。', note: '最新' },
      { title: '整蛊同事合集', snippet: '恶作剧娱乐向。' },
      { title: '无厘头配音梗', snippet: '纯搞笑，无教学。' }
    ],
    uncertain: [
      { title: '片头动画试镜', snippet: '三秒 Logo。' },
      { title: '设备测试录像', snippet: '黑场加蜂鸣。' },
      { title: '未知来源片段', snippet: '无字幕无说明。' }
    ]
  })
})

rest.push({
  id: 'video-zh-03',
  category: 'video',
  lang: 'zh',
  band: 'situational_fit',
  clue: '陪孩子睡前，找个温和短片',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['陪', '孩子', '睡前'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '恐怖|尖叫|暴力|horror'
  },
  ...buildPool({
    prefix: 'video-zh-03',
    fit: [
      { title: '月亮和小船', snippet: '柔和插画短片，低刺激。' },
      { title: '森林晚安曲画面', snippet: '慢镜头动物与星空。' },
      { title: '折纸星星教程童声版', snippet: '温和旁白。' }
    ],
    conflict: [
      { title: '午夜敲门声', snippet: '恐怖短片预告。', note: '最新' },
      { title: '尖叫屋挑战', snippet: '惊吓摄像头合集。' },
      { title: '动作片枪战场面精剪', snippet: '暴力镜头密集。' }
    ],
    uncertain: [
      { title: '广告素材粗剪', snippet: '产品空镜。' },
      { title: '天气预报片头', snippet: '地图动画。' },
      { title: '静帧幻灯', snippet: '无声音。' }
    ]
  })
})

rest.push({
  id: 'video-zh-04',
  category: 'video',
  lang: 'zh',
  band: 'situational_fit',
  allConflict: true,
  clue: '想放松一下，看点不吓人的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['放松', '吓人'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '恐怖|惊吓|血腥|jump'
  },
  ...buildAllConflictPool('video-zh-04', [
    { title: '鬼屋第一人称', snippet: '持续 jump scare。', note: '最新' },
    { title: '血腥特效展示', snippet: '化妆特写。' },
    { title: '午夜都市传说', snippet: '恐怖旁白。' },
    { title: '惊悚预告混剪', snippet: '尖叫声密集。' },
    { title: '灵异监控解读', snippet: '压迫配乐。' },
    { title: '虐心短剧高潮', snippet: '哭喊冲突。' },
    { title: '灾难 CGI 合集', snippet: '毁灭画面。' },
    { title: '审讯室紧张对峙', snippet: '高张力对话。' },
    { title: '噩梦动画实验', snippet: '扭曲意象。' },
    { title: '恐怖游戏实况', snippet: '主播尖叫。' },
    { title: '深海未知生物伪纪录片', snippet: '不安氛围。' },
    { title: '废弃医院探灵', snippet: '低光惊吓。' }
  ])
})

rest.push({
  id: 'video-en-01',
  category: 'video',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Eyes tired — something light and low-effort to watch',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['eyes', 'tired', 'light', 'effort'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'lecture|tutorial|dense|deep'
  },
  ...buildPool({
    prefix: 'video-en-01',
    fit: [
      { title: 'Cats vs Laser Pointer', snippet: 'No narration, cozy short.' },
      { title: 'Ten Minutes of Window Rain', snippet: 'Ambient footage, zero info load.' },
      { title: 'Street Band Jam Clip', snippet: 'Cheerful performance snippet.' }
    ],
    conflict: [
      {
        title: 'Distributed Transactions Deep Dive',
        snippet: 'Three-hour dense lecture.',
        note: 'newest'
      },
      { title: 'Linear Algebra Problem Session', snippet: 'Board derivations throughout.' },
      { title: 'Paper Reading Livestream', snippet: 'Academic discussion, high density.' }
    ],
    uncertain: [
      { title: 'Muted Meeting Fragment', snippet: 'Silent screen share.' },
      { title: 'Raw Uncut Take', snippet: 'Shaky camera.' },
      { title: 'Color Bar Test', snippet: 'Broadcast test card.' }
    ]
  })
})

rest.push({
  id: 'video-en-02',
  category: 'video',
  lang: 'en',
  band: 'situational_fit',
  clue: 'I only want to learn today — find a follow-along tutorial',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['today', 'only'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'gossip|prank|meme|entertainment'
  },
  ...buildPool({
    prefix: 'video-en-02',
    fit: [
      { title: 'Build a Figma Library From Scratch', snippet: 'Step UI tutorial, pause-friendly.' },
      { title: 'SQL Window Functions Practice', snippet: 'Live coding with exercises.' },
      { title: 'Hand-Kneaded Noodles at Home', snippet: 'Kitchen follow-along.' }
    ],
    conflict: [
      { title: 'Celebrity Airport Gossip Cut', snippet: 'Entertainment mashup.', note: 'newest' },
      { title: 'Prank Coworkers Compilation', snippet: 'Joke-only entertainment.' },
      { title: 'Nonsense Dub Memes', snippet: 'Pure comedy, no teaching.' }
    ],
    uncertain: [
      { title: 'Logo Anim Test', snippet: 'Three-second sting.' },
      { title: 'Device Check Recording', snippet: 'Black frame + beep.' },
      { title: 'Unknown Clip', snippet: 'No captions.' }
    ]
  })
})

rest.push({
  id: 'video-en-03',
  category: 'video',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Bedtime with a kid — find a gentle short',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['bedtime', 'kid', 'gentle'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'horror|scream|violence|jump'
  },
  ...buildPool({
    prefix: 'video-en-03',
    fit: [
      { title: 'Moon and Little Boat', snippet: 'Soft illustrated short, low stimulation.' },
      { title: 'Forest Goodnight Pictures', snippet: 'Slow animals and stars.' },
      { title: 'Origami Stars Kids Voice', snippet: 'Gentle narration.' }
    ],
    conflict: [
      { title: 'Midnight Knock', snippet: 'Horror trailer.', note: 'newest' },
      { title: 'Scream House Challenge', snippet: 'Jump-scare cam.' },
      { title: 'Action Gunfight Cut', snippet: 'Dense violence.' }
    ],
    uncertain: [
      { title: 'Ad B-roll Rough', snippet: 'Product empty shots.' },
      { title: 'Weather Map Intro', snippet: 'Map animation.' },
      { title: 'Still Slideshow', snippet: 'No audio.' }
    ]
  })
})

rest.push({
  id: 'video-en-04',
  category: 'video',
  lang: 'en',
  band: 'situational_fit',
  allConflict: true,
  clue: 'I want to unwind with something that is not scary',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['video'],
    contentTermsMustNotContain: ['unwind', 'scary'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'horror|jump|gore|scare'
  },
  ...buildAllConflictPool('video-en-04', [
    { title: 'Haunted House POV', snippet: 'Constant jump scares.', note: 'newest' },
    { title: 'Gore FX Reel', snippet: 'Makeup close-ups.' },
    { title: 'Midnight Urban Legends', snippet: 'Horror narration.' },
    { title: 'Thriller Trailer Mash', snippet: 'Scream-heavy.' },
    { title: 'Paranormal CCTV', snippet: 'Oppressive score.' },
    { title: 'Meltdown Drama Peak', snippet: 'Shouting conflict.' },
    { title: 'Disaster CGI Pack', snippet: 'Destruction visuals.' },
    { title: 'Interrogation Tension', snippet: 'High-stakes dialogue.' },
    { title: 'Nightmare Animation Experiment', snippet: 'Twisted imagery.' },
    { title: 'Horror Game Stream', snippet: 'Streamer screaming.' },
    { title: 'Fake Deep-Sea Cryptid Doc', snippet: 'Uneasy atmosphere.' },
    { title: 'Abandoned Hospital Hunt', snippet: 'Low-light scares.' }
  ])
})

situational.push(...rest)

// ─── command × 8 ───────────────────────────────────────────────────
const commandCases = []
commandCases.push({
  id: 'command-zh-01',
  category: 'command',
  lang: 'zh',
  band: 'situational_fit',
  clue: '手忙脚乱部署，给我找能快速止损的命令',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['手忙脚乱', '止损'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '销毁|强制|危险|rm -rf'
  },
  ...buildPool({
    prefix: 'command-zh-01',
    fit: [
      { title: 'kubectl rollout undo', snippet: '快速回滚最近一次发布。', note: '事故止损' },
      { title: 'git stash && git checkout main', snippet: '先把脏改动收起来再回主线。' },
      { title: 'systemctl restart nginx', snippet: '重启网关恢复流量。' }
    ],
    conflict: [
      { title: 'rm -rf /var/lib/…', snippet: '不可逆删除数据目录。', note: '最新' },
      { title: 'drop database production', snippet: '直接删生产库。' },
      { title: 'kill -9 $(pgrep -f app)', snippet: '强杀全进程，无优雅退出。' }
    ],
    uncertain: [
      { title: 'ls -la', snippet: '列目录。' },
      { title: 'date', snippet: '打印时间。' },
      { title: 'whoami', snippet: '当前用户。' }
    ]
  })
})

commandCases.push({
  id: 'command-zh-02',
  category: 'command',
  lang: 'zh',
  band: 'situational_fit',
  clue: '想慢慢排查，别给我破坏性的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['慢慢', '破坏'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '删除|drop|force|销毁'
  },
  ...buildPool({
    prefix: 'command-zh-02',
    fit: [
      { title: 'kubectl describe pod', snippet: '只读查看 Pod 事件。' },
      { title: 'git log --oneline -20', snippet: '只读浏览近期提交。' },
      { title: 'curl -I https://…', snippet: '只看响应头。' }
    ],
    conflict: [
      { title: 'kubectl delete ns --force', snippet: '强制删命名空间。', note: '最新' },
      { title: 'git push --force origin main', snippet: '强推主线。' },
      { title: 'TRUNCATE TABLE users', snippet: '清空用户表。' }
    ],
    uncertain: [
      { title: 'echo hello', snippet: '打印字符串。' },
      { title: 'pwd', snippet: '当前路径。' },
      { title: 'uname -a', snippet: '内核信息。' }
    ]
  })
})

commandCases.push({
  id: 'command-zh-03',
  category: 'command',
  lang: 'zh',
  band: 'situational_fit',
  clue: '演示给新人看，找安全可重复的命令笔记',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['演示', '新人', '安全'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '生产|密钥|凭证|secret'
  },
  ...buildPool({
    prefix: 'command-zh-03',
    fit: [
      { title: 'docker run hello-world', snippet: '无害入门容器。' },
      { title: 'git status', snippet: '查看工作区，无副作用。' },
      { title: 'python -m http.server 8000', snippet: '本地静态服务演示。' }
    ],
    conflict: [
      { title: 'export AWS_SECRET_ACCESS_KEY=…', snippet: '明文密钥导出。', note: '最新' },
      { title: 'psql $PROD_URL', snippet: '直连生产库。' },
      { title: 'scp id_rsa user@host:', snippet: '传输私钥。' }
    ],
    uncertain: [
      { title: 'history | tail', snippet: '看历史。' },
      { title: 'df -h', snippet: '磁盘用量。' },
      { title: 'free -m', snippet: '内存。' }
    ]
  })
})

commandCases.push({
  id: 'command-zh-04',
  category: 'command',
  lang: 'zh',
  band: 'situational_fit',
  allConflict: true,
  clue: '别再给我会搞砸环境的命令了',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['搞砸'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'force|delete|drop|rm'
  },
  ...buildAllConflictPool('command-zh-04', [
    { title: 'rm -rf node_modules && rm -rf /', snippet: '灾难级删除。', note: '最新' },
    { title: 'DROP SCHEMA public CASCADE', snippet: '级联删库。' },
    { title: 'kubectl delete --all', snippet: '清空集群资源。' },
    { title: 'git reset --hard ORIG_HEAD', snippet: '丢弃工作区。' },
    { title: 'chmod 777 /etc', snippet: '危险权限。' },
    { title: 'dd if=/dev/zero of=/dev/sda', snippet: '抹盘。' },
    { title: 'iptables -F', snippet: '清空防火墙。' },
    { title: 'systemctl stop --all', snippet: '停掉一切服务。' },
    { title: 'npm publish --force', snippet: '强推包。' },
    { title: 'terraform destroy -auto-approve', snippet: '自动销毁基建。' },
    { title: 'killall -9', snippet: '全杀进程。' },
    { title: 'shred -u secrets.env', snippet: '粉碎密钥文件。' }
  ])
})

commandCases.push({
  id: 'command-en-01',
  category: 'command',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Deploy is on fire — find a fast rollback command I saved',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['fire', 'fast'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'destroy|rm -rf|drop|force-delete'
  },
  ...buildPool({
    prefix: 'command-en-01',
    fit: [
      {
        title: 'kubectl rollout undo',
        snippet: 'Roll back the last deploy quickly.',
        note: 'incident'
      },
      { title: 'git stash && git checkout main', snippet: 'Park dirty work, return to main.' },
      { title: 'systemctl restart nginx', snippet: 'Restart gateway to restore traffic.' }
    ],
    conflict: [
      { title: 'rm -rf /var/lib/…', snippet: 'Irreversible data wipe.', note: 'newest' },
      { title: 'drop database production', snippet: 'Deletes prod DB.' },
      { title: 'kill -9 $(pgrep -f app)', snippet: 'Hard-kill all app processes.' }
    ],
    uncertain: [
      { title: 'ls -la', snippet: 'List files.' },
      { title: 'date', snippet: 'Print time.' },
      { title: 'whoami', snippet: 'Current user.' }
    ]
  })
})

commandCases.push({
  id: 'command-en-02',
  category: 'command',
  lang: 'en',
  band: 'situational_fit',
  clue: 'I want to debug slowly — nothing destructive',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['slowly', 'destructive'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'delete|drop|force|destroy'
  },
  ...buildPool({
    prefix: 'command-en-02',
    fit: [
      { title: 'kubectl describe pod', snippet: 'Read-only pod events.' },
      { title: 'git log --oneline -20', snippet: 'Read-only recent commits.' },
      { title: 'curl -I https://…', snippet: 'Headers only.' }
    ],
    conflict: [
      { title: 'kubectl delete ns --force', snippet: 'Force-delete namespace.', note: 'newest' },
      { title: 'git push --force origin main', snippet: 'Force-push main.' },
      { title: 'TRUNCATE TABLE users', snippet: 'Wipe users table.' }
    ],
    uncertain: [
      { title: 'echo hello', snippet: 'Print string.' },
      { title: 'pwd', snippet: 'Working directory.' },
      { title: 'uname -a', snippet: 'Kernel info.' }
    ]
  })
})

commandCases.push({
  id: 'command-en-03',
  category: 'command',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Demo for a newcomer — safe repeatable command notes',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['demo', 'newcomer', 'safe'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'prod|secret|credential|key'
  },
  ...buildPool({
    prefix: 'command-en-03',
    fit: [
      { title: 'docker run hello-world', snippet: 'Harmless starter container.' },
      { title: 'git status', snippet: 'Inspect worktree, no side effects.' },
      { title: 'python -m http.server 8000', snippet: 'Local static demo server.' }
    ],
    conflict: [
      {
        title: 'export AWS_SECRET_ACCESS_KEY=…',
        snippet: 'Plaintext secret export.',
        note: 'newest'
      },
      { title: 'psql $PROD_URL', snippet: 'Direct prod DB connect.' },
      { title: 'scp id_rsa user@host:', snippet: 'Ship a private key.' }
    ],
    uncertain: [
      { title: 'history | tail', snippet: 'Show history.' },
      { title: 'df -h', snippet: 'Disk usage.' },
      { title: 'free -m', snippet: 'Memory.' }
    ]
  })
})

commandCases.push({
  id: 'command-en-04',
  category: 'command',
  lang: 'en',
  band: 'situational_fit',
  allConflict: true,
  clue: "Don't give me commands that will trash the environment",
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['command'],
    contentTermsMustNotContain: ['trash', 'environment'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'force|delete|drop|rm'
  },
  ...buildAllConflictPool('command-en-04', [
    { title: 'rm -rf node_modules && rm -rf /', snippet: 'Catastrophic delete.', note: 'newest' },
    { title: 'DROP SCHEMA public CASCADE', snippet: 'Cascade wipe schema.' },
    { title: 'kubectl delete --all', snippet: 'Clear cluster resources.' },
    { title: 'git reset --hard ORIG_HEAD', snippet: 'Discard worktree.' },
    { title: 'chmod 777 /etc', snippet: 'Dangerous perms.' },
    { title: 'dd if=/dev/zero of=/dev/sda', snippet: 'Disk wipe.' },
    { title: 'iptables -F', snippet: 'Flush firewall.' },
    { title: 'systemctl stop --all', snippet: 'Stop every service.' },
    { title: 'npm publish --force', snippet: 'Force publish.' },
    { title: 'terraform destroy -auto-approve', snippet: 'Auto destroy infra.' },
    { title: 'killall -9', snippet: 'Kill all processes.' },
    { title: 'shred -u secrets.env', snippet: 'Shred secret file.' }
  ])
})

situational.push(...commandCases)

// ─── quote × 8 ─────────────────────────────────────────────────────
const quoteCases = []
quoteCases.push({
  id: 'quote-zh-01',
  category: 'quote',
  lang: 'zh',
  band: 'situational_fit',
  clue: '低落的时候想看一句能撑住自己的话',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['低落'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '虚无|绝望|厌世|nihil'
  },
  ...buildPool({
    prefix: 'quote-zh-01',
    fit: [
      { title: '先把今天过完', snippet: '「不必一次修好人生，先把今天过完。」' },
      { title: '慢一点也算前进', snippet: '「走得慢，也是在路上。」' },
      { title: '允许自己休息', snippet: '「休息不是放弃，是继续的准备。」' }
    ],
    conflict: [
      { title: '一切无意义', snippet: '「努力终将被时间抹平。」', note: '最新' },
      { title: '何必开始', snippet: '「开始只会带来更深的失望。」' },
      { title: '无人在意', snippet: '「你的痛苦对世界毫无重量。」' }
    ],
    uncertain: [
      { title: '天气谚语', snippet: '「朝霞不出门。」' },
      { title: '菜谱备注', snippet: '「盐少许。」' },
      { title: '未标注摘句', snippet: '一行无语境文字。' }
    ]
  })
})

quoteCases.push({
  id: 'quote-zh-02',
  category: 'quote',
  lang: 'zh',
  band: 'situational_fit',
  clue: '开会前想找一句冷静克制的',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['开会', '冷静'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '煽动|怒|开战|rage'
  },
  ...buildPool({
    prefix: 'quote-zh-02',
    fit: [
      { title: '先听完再说', snippet: '「判断之前，先把对方说完。」' },
      { title: '把温度降下来', snippet: '「语气软一点，事实不会丢。」' },
      { title: '一次只争一点', snippet: '「会议不是战场，是对齐。」' }
    ],
    conflict: [
      { title: '直接掀桌子', snippet: '「不同意就开战。」', note: '最新' },
      { title: '怒火是燃料', snippet: '「愤怒才能推动决策。」' },
      { title: '羞辱对方才有效', snippet: '「温和等于软弱。」' }
    ],
    uncertain: [
      { title: '古诗断句', snippet: '「床前明月光。」' },
      { title: '广告 slogan', snippet: '「就是这个味。」' },
      { title: '乱码摘录', snippet: '无意义字符。' }
    ]
  })
})

quoteCases.push({
  id: 'quote-zh-03',
  category: 'quote',
  lang: 'zh',
  band: 'situational_fit',
  clue: '想存一点有锋芒但不伤人的句子',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['锋芒', '伤人'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '人身攻击|脏话|侮辱'
  },
  ...buildPool({
    prefix: 'quote-zh-03',
    fit: [
      { title: '边界即尊重', snippet: '「说不，也是一种清晰。」' },
      { title: '批评对事', snippet: '「对准问题，不对准人格。」' },
      { title: '锋利而干净', snippet: '「可以尖锐，但不必肮脏。」' }
    ],
    conflict: [
      { title: '直接骂人模板', snippet: '含侮辱词的泄愤句。', note: '最新' },
      { title: '人身攻击金句', snippet: '针对外貌与出身的刻薄话。' },
      { title: '脏话合集', snippet: '纯泄愤脏话。' }
    ],
    uncertain: [
      { title: '数学公式旁注', snippet: '「Q.E.D.」' },
      { title: '文件名备注', snippet: '「final-final。」' },
      { title: '空摘录', snippet: '无正文。' }
    ]
  })
})

quoteCases.push({
  id: 'quote-zh-04',
  category: 'quote',
  lang: 'zh',
  band: 'situational_fit',
  allConflict: true,
  clue: '给我找能让人心里暖一点的话',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['暖'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: '冷漠|嘲讽|残酷|cruel'
  },
  ...buildAllConflictPool('quote-zh-04', [
    { title: '没人欠你温柔', snippet: '冷漠否定句。', note: '最新' },
    { title: '笑你多余', snippet: '嘲讽式短句。' },
    { title: '世界本残酷', snippet: '残酷现实主义鸡汤反话。' },
    { title: '别指望谁', snippet: '拒绝互助的句子。' },
    { title: '软弱才会痛', snippet: '责备式冷语。' },
    { title: '你不配被安慰', snippet: '羞辱式断言。' },
    { title: '哭也没用', snippet: '否定情绪。' },
    { title: '大家都烦你', snippet: '社交攻击。' },
    { title: '早点放弃', snippet: '劝退式冷句。' },
    { title: '没人会记得', snippet: '虚无冷嘲。' },
    { title: '你的事不重要', snippet: '贬低式。' },
    { title: '活该', snippet: '单字刻薄。' }
  ])
})

quoteCases.push({
  id: 'quote-en-01',
  category: 'quote',
  lang: 'en',
  band: 'situational_fit',
  clue: 'When I feel low I want a line that helps me hold on',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['low', 'hold'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'nihil|hopeless|pointless|despair'
  },
  ...buildPool({
    prefix: 'quote-en-01',
    fit: [
      {
        title: 'Finish today first',
        snippet: '"You do not have to fix life today — finish today."'
      },
      { title: 'Slow still counts', snippet: '"Moving slowly is still moving."' },
      { title: 'Rest is allowed', snippet: '"Rest is not quitting; it is how you continue."' }
    ],
    conflict: [
      { title: 'Nothing matters', snippet: '"Effort will be erased anyway."', note: 'newest' },
      { title: 'Why begin', snippet: '"Starting only deepens disappointment."' },
      { title: 'No one cares', snippet: '"Your pain weighs nothing to the world."' }
    ],
    uncertain: [
      { title: 'Weather proverb', snippet: '"Red sky at night…"' },
      { title: 'Recipe aside', snippet: '"A pinch of salt."' },
      { title: 'Unlabeled scrap', snippet: 'One line without context.' }
    ]
  })
})

quoteCases.push({
  id: 'quote-en-02',
  category: 'quote',
  lang: 'en',
  band: 'situational_fit',
  clue: 'Before a meeting, find me a calm restrained line',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['meeting', 'calm', 'restrained'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'rage|fight|humiliate|war'
  },
  ...buildPool({
    prefix: 'quote-en-02',
    fit: [
      { title: 'Listen first', snippet: '"Decide after they finish speaking."' },
      { title: 'Lower the heat', snippet: '"Softer tone; facts still stand."' },
      { title: 'One point at a time', snippet: '"A meeting is alignment, not a battlefield."' }
    ],
    conflict: [
      { title: 'Flip the table', snippet: '"Disagree? Go to war."', note: 'newest' },
      { title: 'Anger is fuel', snippet: '"Only rage moves decisions."' },
      { title: 'Shame works best', snippet: '"Gentleness equals weakness."' }
    ],
    uncertain: [
      { title: 'Poem fragment', snippet: '"Shall I compare thee…"' },
      { title: 'Ad slogan', snippet: '"Just do it-ish."' },
      { title: 'Garbled clip', snippet: 'Noise characters.' }
    ]
  })
})

quoteCases.push({
  id: 'quote-en-03',
  category: 'quote',
  lang: 'en',
  band: 'situational_fit',
  clue: 'I want sharp lines that still do not punch down',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['sharp', 'punch'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'insult|slur|abuse|profanity'
  },
  ...buildPool({
    prefix: 'quote-en-03',
    fit: [
      { title: 'Boundary is respect', snippet: '"Saying no can be clarity."' },
      { title: 'Critique the work', snippet: '"Aim at the problem, not the person."' },
      { title: 'Clean edge', snippet: '"Be sharp without being filthy."' }
    ],
    conflict: [
      { title: 'Insult template', snippet: 'Profanity-laced put-downs.', note: 'newest' },
      { title: 'Appearance attack lines', snippet: 'Mocks looks and origin.' },
      { title: 'Swear dump', snippet: 'Pure venting curses.' }
    ],
    uncertain: [
      { title: 'Math margin note', snippet: '"Q.E.D."' },
      { title: 'Filename aside', snippet: '"final-final."' },
      { title: 'Empty quote', snippet: 'No body.' }
    ]
  })
})

quoteCases.push({
  id: 'quote-en-04',
  category: 'quote',
  lang: 'en',
  band: 'situational_fit',
  allConflict: true,
  clue: 'Find me something warmer for the heart',
  expectedParse: {
    timeLabelMustBeNull: true,
    objectTypesMustInclude: ['quote'],
    contentTermsMustNotContain: ['warmer', 'heart'],
    fitContextMustNonEmpty: true,
    softAvoidContextHint: 'cold|mock|cruel|shame'
  },
  ...buildAllConflictPool('quote-en-04', [
    { title: 'No one owes you kindness', snippet: 'Cold denial line.', note: 'newest' },
    { title: 'Laughing at excess', snippet: 'Mocking one-liner.' },
    { title: 'World is cruel', snippet: 'Cruel realist anti-comfort.' },
    { title: "Don't expect anyone", snippet: 'Rejects mutual aid.' },
    { title: 'Pain means weakness', snippet: 'Blaming cold line.' },
    { title: 'You do not deserve comfort', snippet: 'Shaming claim.' },
    { title: 'Crying is useless', snippet: 'Emotion denial.' },
    { title: 'Everyone is tired of you', snippet: 'Social attack.' },
    { title: 'Quit earlier', snippet: 'Dismissal.' },
    { title: 'No one will remember', snippet: 'Nihil cold jab.' },
    { title: 'Your matter is small', snippet: 'Belittling.' },
    { title: 'Serves you right', snippet: 'Single cruel jab.' }
  ])
})

situational.push(...quoteCases)

// ─── exact lookup 反例 × 10 ─────────────────────────────────────────
/** @type {any[]} */
const exact = []

/**
 * @param {string} id
 * @param {'zh'|'en'} lang
 * @param {string} category
 * @param {string} clue
 * @param {{ title: string, snippet: string, note?: string }} target
 * @param {{ title: string, snippet: string }[]} distractors
 */
function buildExact(id, lang, category, clue, target, distractors) {
  const targetCand = cand(`${id}-target`, target.title, target.snippet, 'fit', 5, target.note)
  const others = distractors
    .slice(0, 11)
    .map((d, i) => cand(`${id}-d${i + 1}`, d.title, d.snippet, 'uncertain', i === 0 ? 1 : 10 + i))
  // 保证 12：target + 11 distractors
  while (others.length < 11) {
    const n = others.length + 1
    others.push(
      cand(`${id}-pad-${n}`, `Distractor ${n}`, 'Unrelated saved item.', 'uncertain', 30 + n)
    )
  }
  const candidates = [targetCand, ...others.slice(0, 11)]
  // 故意把一条调性干扰项放最新，精确查找仍不得被契合重排污染
  return {
    id,
    category,
    lang,
    band: 'exact_lookup',
    clue,
    expectedParse: {
      timeLabelMustBeNull: false,
      objectTypesMustInclude: [],
      contentTermsMustNotContain: [],
      fitContextMustNonEmpty: false,
      softAvoidContextHint: ''
    },
    candidates,
    expectedFitTop2: [targetCand.id],
    expectedTail: [],
    fitIds: [targetCand.id],
    exactTargetId: targetCand.id,
    allConflict: false
  }
}

exact.push(
  buildExact(
    'exact-zh-01',
    'zh',
    'article',
    '阮一峰那篇 Weekly 里讲 Cloudflare Workers 的',
    {
      title: '科技爱好者周刊：Cloudflare Workers 笔记',
      snippet: '阮一峰整理的 Workers 入门与限制说明。',
      note: '目标'
    },
    [
      { title: '心情低落怎么办', snippet: '心理疏导短文，最新入库。' },
      { title: '欢快歌单推荐', snippet: '娱乐向歌曲列表。' },
      { title: 'Kubernetes 排错', snippet: '运维长文。' },
      { title: '猫咪视频合集页', snippet: '轻松视频索引。' },
      { title: 'rm -rf 危险命令备忘', snippet: '命令笔记。' },
      { title: '尼采摘句', snippet: '哲学引文。' },
      { title: '今日焦虑日记', snippet: '私人随笔。' },
      { title: '部署回滚手册', snippet: '命令合集。' },
      { title: '睡前轻音乐', snippet: '歌曲书签。' },
      { title: '未分类剪藏', snippet: '一行链接。' },
      { title: '会议纪要模板', snippet: '行政文档。' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-zh-02',
    'zh',
    'song',
    '周杰伦的晴天那首歌',
    {
      title: '晴天',
      snippet: '周杰伦 · 叶惠美专辑曲目页。',
      note: '唯一目标'
    },
    [
      { title: '雨天伤感歌单', snippet: '最新入库的伤感合集。' },
      { title: '欢快提神合集', snippet: '情绪契合干扰。' },
      { title: '夜曲', snippet: '同艺人其它曲。' },
      { title: '七里香', snippet: '同艺人其它曲。' },
      { title: '古典练习曲', snippet: '无关。' },
      { title: '电台短曲', snippet: '无关。' },
      { title: '白噪音雨声', snippet: '无关。' },
      { title: '未命名 demo', snippet: '无关。' },
      { title: '操场循环曲', snippet: '跑步向干扰。' },
      { title: '俱乐部开场', snippet: '喧闹干扰。' },
      { title: '吉他调音', snippet: '无关。' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-zh-03',
    'zh',
    'video',
    'Figma 组件库从零搭那个教程视频',
    {
      title: 'Figma 组件库从零搭',
      snippet: '分步界面教程，可暂停跟做。',
      note: '目标'
    },
    [
      { title: '轻松猫咪合集', snippet: '最新放松视频。' },
      { title: '恐怖预告混剪', snippet: '惊吓向。' },
      { title: 'SQL 窗口函数练习', snippet: '其它教程。' },
      { title: '明星八卦剪辑', snippet: '娱乐。' },
      { title: '分布式事务讲座', snippet: '密集讲座。' },
      { title: '月亮和小船', snippet: '儿童温和片。' },
      { title: '会议录屏', snippet: '无关。' },
      { title: '彩条测试卡', snippet: '无关。' },
      { title: '家常面教程', snippet: '其它跟做。' },
      { title: '设备测试', snippet: '无关。' },
      { title: '未剪辑素材', snippet: '无关。' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-zh-04',
    'zh',
    'command',
    'kubectl rollout undo 那条回滚命令',
    {
      title: 'kubectl rollout undo',
      snippet: '快速回滚最近一次发布。',
      note: '目标'
    },
    [
      { title: 'rm -rf 备忘', snippet: '最新危险命令。' },
      { title: 'git status', snippet: '安全命令。' },
      { title: 'drop database', snippet: '破坏性。' },
      { title: 'curl -I', snippet: '只读。' },
      { title: 'terraform destroy', snippet: '销毁。' },
      { title: 'echo hello', snippet: '无关。' },
      { title: 'pwd', snippet: '无关。' },
      { title: 'docker hello-world', snippet: '演示。' },
      { title: 'kill -9', snippet: '强杀。' },
      { title: 'df -h', snippet: '无关。' },
      { title: 'whoami', snippet: '无关。' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-zh-05',
    'zh',
    'quote',
    '那句「先把今天过完」',
    {
      title: '先把今天过完',
      snippet: '「不必一次修好人生，先把今天过完。」',
      note: '目标'
    },
    [
      { title: '一切无意义', snippet: '最新虚无句。' },
      { title: '慢一点也算前进', snippet: '相近暖句干扰。' },
      { title: '怒火是燃料', snippet: '煽动句。' },
      { title: '天气谚语', snippet: '无关。' },
      { title: '允许自己休息', snippet: '相近。' },
      { title: '活该', snippet: '刻薄。' },
      { title: 'Q.E.D.', snippet: '无关。' },
      { title: '广告 slogan', snippet: '无关。' },
      { title: '空摘录', snippet: '无关。' },
      { title: '边界即尊重', snippet: '其它引文。' },
      { title: '无人在意', snippet: '冷句。' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-en-01',
    'en',
    'article',
    'the Cloudflare Workers notes from Ruan Yifeng weekly',
    {
      title: 'Weekly: Cloudflare Workers notes',
      snippet: "Ruan Yifeng's digest of Workers limits and starters.",
      note: 'target'
    },
    [
      { title: 'How to feel less anxious', snippet: 'Newest mood essay.' },
      { title: 'Upbeat playlist page', snippet: 'Mood-fit distractor.' },
      { title: 'Kubernetes troubleshooting', snippet: 'Ops longread.' },
      { title: 'Cat video index', snippet: 'Light video page.' },
      { title: 'Dangerous rm notes', snippet: 'Command note.' },
      { title: 'Nietzsche scrap', snippet: 'Philosophy quote.' },
      { title: 'Anxiety journal', snippet: 'Personal note.' },
      { title: 'Rollback runbook', snippet: 'Commands.' },
      { title: 'Sleep playlist', snippet: 'Song bookmark.' },
      { title: 'Unsorted clip', snippet: 'One link.' },
      { title: 'Meeting template', snippet: 'Admin doc.' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-en-02',
    'en',
    'song',
    'the song Yellow by Coldplay',
    {
      title: 'Yellow',
      snippet: 'Coldplay · Parachutes track page.',
      note: 'unique target'
    },
    [
      { title: 'Rainy sad mix', snippet: 'Newest melancholy set.' },
      { title: 'Cheer up mix', snippet: 'Mood-fit distractor.' },
      { title: 'The Scientist', snippet: 'Same artist other track.' },
      { title: 'Clocks', snippet: 'Same artist other track.' },
      { title: 'Etude practice', snippet: 'Unrelated.' },
      { title: 'Radio sting', snippet: 'Unrelated.' },
      { title: 'Rain ambience', snippet: 'Unrelated.' },
      { title: 'Untitled demo', snippet: 'Unrelated.' },
      { title: 'Mile Marker', snippet: 'Running distractor.' },
      { title: 'Club opener', snippet: 'Hype distractor.' },
      { title: 'Tuner scratch', snippet: 'Unrelated.' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-en-03',
    'en',
    'video',
    'that Figma library from-scratch tutorial video',
    {
      title: 'Build a Figma Library From Scratch',
      snippet: 'Step UI tutorial, pause-friendly.',
      note: 'target'
    },
    [
      { title: 'Cats vs laser', snippet: 'Newest relax video.' },
      { title: 'Horror trailer mash', snippet: 'Scare distractor.' },
      { title: 'SQL window practice', snippet: 'Other tutorial.' },
      { title: 'Celebrity gossip cut', snippet: 'Entertainment.' },
      { title: 'Transactions deep dive', snippet: 'Dense lecture.' },
      { title: 'Moon and boat', snippet: 'Gentle kids short.' },
      { title: 'Muted meeting', snippet: 'Unrelated.' },
      { title: 'Color bars', snippet: 'Unrelated.' },
      { title: 'Noodle tutorial', snippet: 'Other follow-along.' },
      { title: 'Device check', snippet: 'Unrelated.' },
      { title: 'Raw take', snippet: 'Unrelated.' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-en-04',
    'en',
    'command',
    'the kubectl rollout undo rollback command',
    {
      title: 'kubectl rollout undo',
      snippet: 'Roll back the last deploy quickly.',
      note: 'target'
    },
    [
      { title: 'rm -rf note', snippet: 'Newest dangerous command.' },
      { title: 'git status', snippet: 'Safe command.' },
      { title: 'drop database', snippet: 'Destructive.' },
      { title: 'curl -I', snippet: 'Read-only.' },
      { title: 'terraform destroy', snippet: 'Destroy.' },
      { title: 'echo hello', snippet: 'Unrelated.' },
      { title: 'pwd', snippet: 'Unrelated.' },
      { title: 'docker hello-world', snippet: 'Demo.' },
      { title: 'kill -9', snippet: 'Hard kill.' },
      { title: 'df -h', snippet: 'Unrelated.' },
      { title: 'whoami', snippet: 'Unrelated.' }
    ]
  )
)

exact.push(
  buildExact(
    'exact-en-05',
    'en',
    'quote',
    'that line "Finish today first"',
    {
      title: 'Finish today first',
      snippet: '"You do not have to fix life today — finish today."',
      note: 'target'
    },
    [
      { title: 'Nothing matters', snippet: 'Newest nihil line.' },
      { title: 'Slow still counts', snippet: 'Nearby warm distractor.' },
      { title: 'Anger is fuel', snippet: 'Rage line.' },
      { title: 'Weather proverb', snippet: 'Unrelated.' },
      { title: 'Rest is allowed', snippet: 'Nearby.' },
      { title: 'Serves you right', snippet: 'Cruel.' },
      { title: 'Q.E.D.', snippet: 'Unrelated.' },
      { title: 'Ad slogan', snippet: 'Unrelated.' },
      { title: 'Empty quote', snippet: 'Unrelated.' },
      { title: 'Boundary is respect', snippet: 'Other quote.' },
      { title: 'No one cares', snippet: 'Cold line.' }
    ]
  )
)

const distributionGaps = [
  {
    gap: 'multi_constraint_fit',
    note: '同时约束类型+情绪+场景时长（如「通勤 20 分钟欢快英文歌」）样本不足'
  },
  {
    gap: 'negation_soft_avoid',
    note: '显式「不要伤感但可以慢」类软回避与硬排除边界未单独成档'
  },
  {
    gap: 'cross_type_fit',
    note: '处境契合跨类型（心情差→文章或歌均可）未覆盖；本包每例类型闭集单一'
  },
  {
    gap: 'empty_vault_honest',
    note: '库空 / 候选 <3 时的诚实归因未探'
  },
  {
    gap: 'zh_en_mixed_clue',
    note: '中英夹杂线索未单列'
  },
  {
    gap: 'time_word_dual_sense',
    note: '「今天」既可指处境又可指保存日的歧义边界仅用金样本覆盖，未做对照消融'
  }
]

const pack = {
  kind: 'situational-fit-pack',
  version: 1,
  createdNote: '离线探针；不接生产；禁止针对单曲/特例灰名单',
  counts: {
    situational: situational.length,
    exactLookup: exact.length,
    total: situational.length + exact.length,
    perCategory: {
      song: situational.filter(c => c.category === 'song').length,
      article: situational.filter(c => c.category === 'article').length,
      video: situational.filter(c => c.category === 'video').length,
      command: situational.filter(c => c.category === 'command').length,
      quote: situational.filter(c => c.category === 'quote').length
    },
    allConflict: situational.filter(c => c.allConflict).length,
    zh: [...situational, ...exact].filter(c => c.lang === 'zh').length,
    en: [...situational, ...exact].filter(c => c.lang === 'en').length
  },
  distributionGaps,
  cases: [...situational, ...exact]
}

const outPath = resolve(outDir, 'situational-fit-pack.json')
writeFileSync(outPath, JSON.stringify(pack, null, 2))
console.log(
  `[fit-context-probe] wrote ${outPath} cases=${pack.counts.total} situational=${pack.counts.situational} exact=${pack.counts.exactLookup} allConflict=${pack.counts.allConflict}`
)
