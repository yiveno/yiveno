/**
 * 2B-0：生成探针四象限 + 校准包 fixture（合成 · 确定性种子）。
 * 运行：bun ./extension/tests/eval/reranker-2b0/scripts/generate-fixtures.mjs
 *
 * 标注纪律见 ../README.md；合成 ≠ 真实库分布，差异写入 meta.distributionGap。
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const fixturesDir = resolve(root, 'fixtures')
mkdirSync(fixturesDir, { recursive: true })

/** 简易 PRNG（mulberry32） */
function mulberry32(seed) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function padLong(text, minLen = 1600) {
  if (text.length >= minLen) return text
  const filler =
    ' Additional clinical and behavioral context elaborates mechanisms, measurement caveats, and practical notes for personal archives. '
  let out = text
  let i = 0
  while (out.length < minLen) {
    out += filler + `(§${i++}) `
  }
  return out
}

/** EN 正例主题池 */
const EN_POS_THEMES = [
  {
    q: 'songs that ease anxiety and lift mood',
    title: 'Gentle playlist for calming nerves',
    excerpt:
      'A shortlist of soft acoustic songs that ease anxiety and gently lift mood after a stressful day at work.',
    note: 'saved for evening wind-down',
    terms: ['songs', 'anxiety', 'mood']
  },
  {
    q: 'recipe for weeknight tomato pasta',
    title: '15-minute tomato pasta',
    excerpt:
      'Weeknight tomato pasta: saute garlic, add crushed tomatoes, finish with basil and pasta water for a quick dinner.',
    note: 'tuesday default',
    terms: ['tomato', 'pasta', 'weeknight']
  },
  {
    q: 'notes on deep work focus blocks',
    title: 'Deep work schedule sketch',
    excerpt:
      'Deep work focus blocks of ninety minutes with phone in another room; protect mornings for writing.',
    note: 'calendar template',
    terms: ['deep', 'work', 'focus']
  },
  {
    q: 'hiking trail near the lake with shade',
    title: 'Shaded lakeside trail guide',
    excerpt:
      'The shaded lakeside hiking trail stays cool past noon; pack water and watch for muddy patches after rain.',
    note: 'weekend option',
    terms: ['hiking', 'trail', 'lake', 'shade']
  },
  {
    q: 'how to reset sleep schedule after travel',
    title: 'Post-travel sleep reset',
    excerpt:
      'Reset sleep schedule after travel with morning light, fixed wake time, and short naps only before 2pm.',
    note: 'jet lag checklist',
    terms: ['sleep', 'schedule', 'travel']
  }
]

/** ZH 正例主题池 */
const ZH_POS_THEMES = [
  {
    q: '缓解心情的歌 压力大时听',
    title: '舒缓歌单：缓解心情',
    excerpt: '压力大时听的缓解心情的歌，偏轻柔民谣与钢琴，睡前也能放低音量循环。',
    note: '晚间减压用',
    terms: ['缓解', '心情', '歌']
  },
  {
    q: '周末快手番茄意面做法',
    title: '番茄意面快手做法',
    excerpt: '周末快手番茄意面：蒜末小火出香，加番茄丁与少许糖，面条捞入收汁即可。',
    note: '二人份',
    terms: ['番茄', '意面', '快手']
  },
  {
    q: '深度工作时间块怎么排',
    title: '深度工作时间块笔记',
    excerpt: '深度工作时间块建议九十分钟一段，手机放另一房间，上午留给写作。',
    note: '日历模板',
    terms: ['深度', '工作', '时间块']
  },
  {
    q: '湖边有树荫的徒步路线',
    title: '湖边遮荫徒步路线',
    excerpt: '湖边有树荫的徒步路线中午也不晒，雨后注意泥泞，记得带水。',
    note: '周末备选',
    terms: ['湖边', '树荫', '徒步']
  },
  {
    q: '出差后怎么调整睡眠作息',
    title: '出差后睡眠作息调整',
    excerpt: '出差后调整睡眠作息：早起晒太阳、固定起床点、下午两点后不午睡。',
    note: '时差清单',
    terms: ['睡眠', '作息', '出差']
  }
]

/** 词面重合硬负例：共享词面但意图相反（须能过词面佐证门） */
const EN_HARD_NEGS = [
  {
    q: 'songs that ease anxiety and lift mood',
    title: 'Neural pressure and mood disorders review',
    excerpt:
      'Neural pressure under chronic stress and mood disorders: HPA axis notes. Mentions songs only as a metaphor in animal mood studies, not playlists that ease anxiety.',
    note: 'clinical PDF',
    terms: ['songs', 'mood', 'anxiety'],
    theme: 'mood_vs_neural'
  },
  {
    q: 'recipe for weeknight tomato pasta',
    title: 'Tomato genetics and pasta industry logistics',
    excerpt:
      'Tomato breeding genetics and industrial pasta logistics for weeknight supermarket restocking; not a home cooking recipe.',
    note: 'agri report',
    terms: ['tomato', 'pasta', 'weeknight']
  },
  {
    q: 'notes on deep work focus blocks',
    title: 'Construction: deep foundation work blocks',
    excerpt:
      'Civil engineering deep foundation work and concrete focus blocks on a job site; unrelated to personal deep work focus schedules.',
    note: 'site memo',
    terms: ['deep', 'work', 'focus', 'blocks']
  },
  {
    q: 'hiking trail near the lake with shade',
    title: 'Lake algae bloom shade research',
    excerpt:
      'Research on lake algae blooms casting shade on underwater plants; hiking trail access is closed—not a recreation guide.',
    note: 'ecology paper',
    terms: ['hiking', 'trail', 'lake', 'shade']
  },
  {
    q: 'how to reset sleep schedule after travel',
    title: 'Train sleepers and travel schedule logistics',
    excerpt:
      'Overnight train sleep carriages and freight travel schedule resets for logistics crews—not personal circadian sleep advice.',
    note: 'ops brief',
    terms: ['sleep', 'schedule', 'travel']
  }
]

const ZH_HARD_NEGS = [
  {
    q: '缓解心情的歌 压力大时听',
    title: '神经压迫与心情障碍综述',
    excerpt:
      '慢性压力下的神经压迫与心情障碍：HPA 轴笔记。文中「歌」仅作动物心情研究隐喻，并非缓解心情的歌单。',
    note: '临床 PDF',
    terms: ['缓解', '心情', '歌'],
    theme: 'mood_vs_neural'
  },
  {
    q: '周末快手番茄意面做法',
    title: '番茄育种与意面产业链物流',
    excerpt: '番茄育种与周末商超意面补货物流，不是家庭快手番茄意面做法。',
    note: '产业报告',
    terms: ['番茄', '意面', '快手']
  },
  {
    q: '深度工作时间块怎么排',
    title: '深基坑施工工作块记录',
    excerpt: '工地深基坑施工的工作块与混凝土浇筑计划，与个人深度工作时间块无关。',
    note: '工地备忘',
    terms: ['深度', '工作', '时间块']
  },
  {
    q: '湖边有树荫的徒步路线',
    title: '湖藻暴发遮荫研究',
    excerpt: '湖边藻类暴发对水下植物的遮荫研究；徒步路线封闭，不是休闲指南。',
    note: '生态论文',
    terms: ['湖边', '树荫', '徒步']
  },
  {
    q: '出差后怎么调整睡眠作息',
    title: '列车卧铺与出差班次调度',
    excerpt: '列车卧铺与货运出差班次的睡眠车厢调度，不是个人睡眠作息调整建议。',
    note: '运营简报',
    terms: ['睡眠', '作息', '出差']
  }
]

const BANDS = ['exact', 'semi_vague', 'vague', 'false_memory']

function cloneTheme(theme, i, lang) {
  const suffix = lang === 'zh' ? `（变体${i}）` : ` (variant ${i})`
  return {
    ...theme,
    q: `${theme.q}${i === 0 ? '' : suffix}`,
    title: `${theme.title}${i === 0 ? '' : suffix}`,
    excerpt: i % 3 === 0 ? padLong(theme.excerpt) : theme.excerpt,
    hitWindow: theme.excerpt.slice(0, 220)
  }
}

function makePair({
  id,
  quadrant,
  label,
  band,
  query,
  title,
  excerpt,
  note,
  terms,
  theme,
  hitWindow
}) {
  return {
    id,
    quadrant,
    label,
    band: band ?? null,
    query,
    doc: {
      title,
      excerpt,
      note: note ?? '',
      hitWindow: hitWindow ?? excerpt.slice(0, 220)
    },
    contentTerms: terms,
    meta: {
      longExcerpt: excerpt.length >= 1500,
      theme: theme ?? null,
      passesLexicalEvidenceGate: true
    }
  }
}

function expandPairs(themes, hardNegs, quadrant, countPos, countNeg, seed, lang) {
  const rnd = mulberry32(seed)
  /** @type {ReturnType<typeof makePair>[]} */
  const out = []
  for (let i = 0; i < countPos; i++) {
    const base = themes[i % themes.length]
    const t = cloneTheme(base, Math.floor(i / themes.length), lang)
    const band = BANDS[i % BANDS.length]
    let q = t.q
    let excerpt = t.excerpt
    if (band === 'semi_vague') {
      q =
        lang === 'zh'
          ? `好像是${base.q.split(' ')[0] || base.q}相关的那条`
          : `that thing about ${base.terms[0]}`
    } else if (band === 'vague') {
      q = lang === 'zh' ? '之前存过的那个有用的东西' : 'that useful thing I saved before'
    } else if (band === 'false_memory') {
      q =
        lang === 'zh'
          ? `${base.terms[0]}……记得标题里有个不存在的词「闪星」`
          : `${base.terms[0]}… I swear the title mentioned a fake word "starflash"`
    }
    if (rnd() < 0.25) excerpt = padLong(excerpt)
    out.push(
      makePair({
        id: `${quadrant}-pos-${String(i + 1).padStart(3, '0')}`,
        quadrant,
        label: 'pos',
        band,
        query: q,
        title: t.title,
        excerpt,
        note: t.note,
        terms: t.terms,
        hitWindow: t.hitWindow
      })
    )
  }
  for (let i = 0; i < countNeg; i++) {
    const base = hardNegs[i % hardNegs.length]
    const n = Math.floor(i / hardNegs.length)
    const title = n === 0 ? base.title : `${base.title} #${n + 1}`
    let excerpt = n % 2 === 0 ? padLong(base.excerpt) : base.excerpt
    out.push(
      makePair({
        id: `${quadrant}-neg-${String(i + 1).padStart(3, '0')}`,
        quadrant,
        label: 'hard_neg',
        band: null,
        query: base.q,
        title,
        excerpt,
        note: base.note,
        terms: base.terms,
        theme: base.theme ?? 'lexical_overlap_intent_mismatch',
        hitWindow: excerpt.slice(0, 220)
      })
    )
  }
  return out
}

/** ZH query → EN doc 正例 / 硬负 */
function expandZhEn(countPos, countNeg, seed) {
  const rnd = mulberry32(seed)
  const out = []
  for (let i = 0; i < countPos; i++) {
    const zh = ZH_POS_THEMES[i % ZH_POS_THEMES.length]
    const en = EN_POS_THEMES[i % EN_POS_THEMES.length]
    const band = BANDS[i % BANDS.length]
    let excerpt = i % 4 === 0 ? padLong(en.excerpt) : en.excerpt
    out.push(
      makePair({
        id: `zh_en-pos-${String(i + 1).padStart(3, '0')}`,
        quadrant: 'zh_en',
        label: 'pos',
        band,
        query: zh.q,
        title: en.title,
        excerpt,
        note: en.note,
        terms: zh.terms,
        theme: 'crosslingual_aligned',
        hitWindow: excerpt.slice(0, 220)
      })
    )
  }
  for (let i = 0; i < countNeg; i++) {
    const zh = ZH_HARD_NEGS[i % ZH_HARD_NEGS.length]
    const en = EN_HARD_NEGS[i % EN_HARD_NEGS.length]
    let excerpt = i % 2 === 0 ? padLong(en.excerpt) : en.excerpt
    if (rnd() < 0.1) excerpt = padLong(excerpt + ' ' + en.excerpt)
    out.push(
      makePair({
        id: `zh_en-neg-${String(i + 1).padStart(3, '0')}`,
        quadrant: 'zh_en',
        label: 'hard_neg',
        band: null,
        query: zh.q,
        title: en.title,
        excerpt,
        note: en.note,
        terms: zh.terms,
        theme: zh.theme ?? 'zh_query_en_hard_neg',
        hitWindow: excerpt.slice(0, 220)
      })
    )
  }
  return out
}

function expandMixed(countPos, countNeg, seed) {
  const rnd = mulberry32(seed)
  const out = []
  for (let i = 0; i < countPos; i++) {
    const en = EN_POS_THEMES[i % EN_POS_THEMES.length]
    const zh = ZH_POS_THEMES[i % ZH_POS_THEMES.length]
    const band = BANDS[i % BANDS.length]
    const query = i % 2 === 0 ? `${zh.q} / ${en.terms[0]}` : `${en.q}（${zh.terms[0]}）`
    const excerpt =
      i % 3 === 0 ? padLong(`${zh.excerpt} ${en.excerpt}`) : `${zh.excerpt} ${en.excerpt}`
    out.push(
      makePair({
        id: `mixed-pos-${String(i + 1).padStart(3, '0')}`,
        quadrant: 'mixed',
        label: 'pos',
        band,
        query,
        title: `${zh.title} · ${en.title}`,
        excerpt,
        note: `${zh.note}; ${en.note}`,
        terms: [...zh.terms.slice(0, 2), ...en.terms.slice(0, 2)],
        theme: 'mixed_cn_en',
        hitWindow: excerpt.slice(0, 220)
      })
    )
  }
  for (let i = 0; i < countNeg; i++) {
    const zh = ZH_HARD_NEGS[i % ZH_HARD_NEGS.length]
    const en = EN_HARD_NEGS[i % EN_HARD_NEGS.length]
    const query = `${zh.q} ${en.terms[0]}`
    let excerpt = `${zh.excerpt} ${en.excerpt}`
    if (rnd() < 0.5) excerpt = padLong(excerpt)
    out.push(
      makePair({
        id: `mixed-neg-${String(i + 1).padStart(3, '0')}`,
        quadrant: 'mixed',
        label: 'hard_neg',
        band: null,
        query,
        title: `${zh.title} / ${en.title}`,
        excerpt,
        note: `${zh.note}; ${en.note}`,
        terms: [...zh.terms.slice(0, 2), ...en.terms.slice(0, 1)],
        theme: 'mixed_hard_neg',
        hitWindow: excerpt.slice(0, 220)
      })
    )
  }
  return out
}

// —— 探针集：四象限各 20 正 + 20 硬负 ——
const probePairs = [
  ...expandPairs(EN_POS_THEMES, EN_HARD_NEGS, 'en_en', 20, 20, 20261214, 'en'),
  ...expandPairs(ZH_POS_THEMES, ZH_HARD_NEGS, 'zh_zh', 20, 20, 20261215, 'zh'),
  ...expandZhEn(20, 20, 20261216),
  ...expandMixed(20, 20, 20261217)
]

// —— 校准包：≥100 硬负（中英各半）+ ≥200 正例 ——
const calPosEn = expandPairs(EN_POS_THEMES, EN_HARD_NEGS, 'en_en', 60, 0, 42, 'en')
const calPosZh = expandPairs(ZH_POS_THEMES, ZH_HARD_NEGS, 'zh_zh', 50, 0, 43, 'zh')
const calPosZhEn = expandZhEn(50, 0, 44)
const calPosMixed = expandMixed(40, 0, 45)
const calNegEn = expandPairs(EN_POS_THEMES, EN_HARD_NEGS, 'en_en', 0, 50, 46, 'en')
const calNegZh = expandPairs(ZH_POS_THEMES, ZH_HARD_NEGS, 'zh_zh', 0, 50, 47, 'zh')

const calibrationPairs = [
  ...calPosEn,
  ...calPosZh,
  ...calPosZhEn,
  ...calPosMixed,
  ...calNegEn,
  ...calNegZh
].map((p, idx) => ({
  ...p,
  id: `cal-${String(idx + 1).padStart(4, '0')}-${p.label}`
}))

/** 校准用候选集：每条正例配 1 gold + 4 hard_neg + 5 filler → 模拟 R@5 */
function buildCandidateSets(pairs, seed) {
  const rnd = mulberry32(seed)
  const negs = pairs.filter(p => p.label === 'hard_neg')
  const poss = pairs.filter(p => p.label === 'pos')
  return poss.map((gold, i) => {
    const distractors = []
    for (let k = 0; k < 4; k++) {
      distractors.push(negs[(i * 4 + k) % negs.length])
    }
    const fillers = []
    for (let k = 0; k < 5; k++) {
      const other = poss[(i + 3 + k) % poss.length]
      fillers.push({
        ...other,
        id: `${other.id}-filler-${k}`,
        label: 'filler',
        meta: { ...other.meta, filler: true }
      })
    }
    const candidates = [gold, ...distractors, ...fillers]
    // 打乱但保留 gold id
    for (let a = candidates.length - 1; a > 0; a--) {
      const b = Math.floor(rnd() * (a + 1))
      ;[candidates[a], candidates[b]] = [candidates[b], candidates[a]]
    }
    return {
      clueId: gold.id,
      query: gold.query,
      band: gold.band,
      goldId: gold.id,
      candidateIds: candidates.map(c => c.id),
      candidates: candidates.map(c => ({
        id: c.id,
        label: c.id === gold.id ? 'gold' : c.label,
        band: c.band,
        doc: c.doc,
        contentTerms: c.contentTerms
      }))
    }
  })
}

const probeMeta = {
  kind: 'reranker-2b0-probe-quadrants',
  seed: 20261214,
  model: '@cf/baai/bge-reranker-base',
  frozenSetsUntouched: ['validation-2026-12-07-v2', 'E3-holdout'],
  counts: {
    total: probePairs.length,
    byQuadrant: Object.fromEntries(
      ['en_en', 'zh_zh', 'zh_en', 'mixed'].map(q => [
        q,
        {
          pos: probePairs.filter(p => p.quadrant === q && p.label === 'pos').length,
          hard_neg: probePairs.filter(p => p.quadrant === q && p.label === 'hard_neg').length
        }
      ])
    ),
    longExcerpt: probePairs.filter(p => p.meta.longExcerpt).length,
    moodVsNeural: probePairs.filter(p => p.meta.theme === 'mood_vs_neural').length
  },
  distributionGap: [
    '合成模板扩写，非真实个人库词频 / 长度分布',
    '硬负例刻意词面重合+意图错位，真实负例更多样且更弱词面',
    '跨语种正例按主题对齐人工配对，非平行语料',
    'vague / false_memory 线索为规则改写，非真人标注'
  ]
}

const calMeta = {
  kind: 'reranker-2b0-calibration-pack',
  seed: 42,
  model: '@cf/baai/bge-reranker-base',
  frozenSetsUntouched: ['validation-2026-12-07-v2', 'E3-holdout'],
  counts: {
    total: calibrationPairs.length,
    pos: calibrationPairs.filter(p => p.label === 'pos').length,
    hard_neg: calibrationPairs.filter(p => p.label === 'hard_neg').length,
    hardNegEn: calNegEn.length,
    hardNegZh: calNegZh.length,
    byBand: Object.fromEntries(
      BANDS.map(b => [b, calibrationPairs.filter(p => p.band === b).length])
    ),
    longExcerpt: calibrationPairs.filter(p => p.meta.longExcerpt).length
  },
  acceptanceGates: {
    exactKillMax: 0.01,
    deltaPosFalseAbsMaxPp: 2,
    deltaRAt5MinPp: -1,
    fmRescueDropMaxPp: 2,
    hardNegAbstainMin: 0.65
  },
  distributionGap: probeMeta.distributionGap,
  generation: {
    method: 'deterministic-template-expansion',
    annotationDiscipline:
      '正例=主题对齐；硬负=共享 contentTerms 但意图错位且声明可过词面佐证门；禁止内容别名灰名单；不碰冻结集',
    humanReview: '本批为合成狗粮；上线前须真实库抽检，不得用本包数字对外宣称 §5.9'
  }
}

const candidateSets = buildCandidateSets(calibrationPairs, 99)

writeFileSync(
  resolve(fixturesDir, 'probe-quadrants.json'),
  JSON.stringify({ meta: probeMeta, pairs: probePairs }, null, 2)
)
writeFileSync(
  resolve(fixturesDir, 'calibration-pack.json'),
  JSON.stringify({ meta: calMeta, pairs: calibrationPairs, candidateSets }, null, 2)
)

console.log(
  JSON.stringify(
    {
      probe: probeMeta.counts,
      calibration: calMeta.counts,
      candidateSets: candidateSets.length
    },
    null,
    2
  )
)
