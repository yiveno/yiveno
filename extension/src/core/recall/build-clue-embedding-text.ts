/**
 * 从口语 clue / ParsedRecallClue 拼 embedding 请求文本。
 */

import { RECALL_GENERIC_CLUE_TERMS } from '@/core/recall/keyword-filter'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

const MAX_TOTAL = 2000

/** 仅 CJK 锚点时最多并入的拉丁 bridge 数（纠错十五/十六）。 */
const CJK_ONLY_LATIN_BRIDGE_CAP = 3
/** 媒体单主题 CJK 锚：只补 1 个直译 bridge，防向量拉偏（纠错十六）。 */
const CJK_MEDIA_SINGLE_TOPIC_LATIN_BRIDGE_CAP = 1

function termIsCjkOnlyAnchor(term: string): boolean {
  return /[\u3400-\u9fff]/.test(term) && !/[A-Za-z]/.test(term)
}

/** 电影类表面（仅这些才拼 movie 提示）。 */
const MOVIE_HINT_TERMS = new Set(['movie', 'movies', 'film', 'films'])
/** 一般视频表面（拼 video，不硬抬成 movie）。 */
const VIDEO_HINT_TERMS = new Set(['video', 'videos'])

/**
 * 有非泛词 contentTerms 时：只用锚点词（+ 可选类型提示），不拼整句口语。
 * 整句含 review/saved 等会把向量拉向无关「Weekly review」/小品影评，冲淡 atomic/bomb。
 * 非电影视频：仅线索含电影类词才拼 movie；一般拼 video。
 */
export function buildClueEmbeddingText(input: {
  effectiveClue?: string
  parsed?: ParsedRecallClue
  rawClue: string
}): string {
  const effective = (input.effectiveClue?.trim() || input.rawClue.trim()).trim()
  const terms = input.parsed?.contentTerms?.map(term => term.trim()).filter(Boolean) ?? []
  const specificTerms = terms.filter(term => !RECALL_GENERIC_CLUE_TERMS.has(term.toLowerCase()))

  let joined: string
  if (specificTerms.length > 0) {
    const hints: string[] = []
    const wantsMovie =
      terms.some(term => MOVIE_HINT_TERMS.has(term.toLowerCase())) ||
      /\b(movie|film)s?\b/i.test(effective) ||
      /电影|影片/.test(effective)
    const wantsVideo =
      input.parsed?.objectTypes?.includes('video') === true ||
      terms.some(term => VIDEO_HINT_TERMS.has(term.toLowerCase())) ||
      /\bvideos?\b/i.test(effective) ||
      /视频/.test(effective)
    if (wantsMovie) {
      hints.push('movie')
    } else if (wantsVideo) {
      hints.push('video')
    }
    const embedTerms = [...specificTerms]
    const bridgeRaw = input.parsed?.bridgeTerms?.map(term => term.trim()).filter(Boolean) ?? []
    // 有任一纯 CJK 锚即可补拉丁桥（混脚本也补）；剔泛词与已出现词
    if (embedTerms.length > 0 && embedTerms.some(termIsCjkOnlyAnchor) && bridgeRaw.length > 0) {
      const presentFolded = new Set(embedTerms.map(term => term.toLowerCase()))
      const latinBridges = bridgeRaw.filter(term => {
        if (!/[A-Za-z]/.test(term)) {
          return false
        }
        const folded = term.toLowerCase()
        if (RECALL_GENERIC_CLUE_TERMS.has(folded)) {
          return false
        }
        if (presentFolded.has(folded)) {
          return false
        }
        return true
      })
      const cjkCount = embedTerms.filter(termIsCjkOnlyAnchor).length
      const mediaSingleTopic = (wantsMovie || wantsVideo) && embedTerms.every(termIsCjkOnlyAnchor)
      const bridgeCap = mediaSingleTopic
        ? CJK_MEDIA_SINGLE_TOPIC_LATIN_BRIDGE_CAP
        : Math.min(CJK_ONLY_LATIN_BRIDGE_CAP, Math.max(2, cjkCount))
      // 桥数 ≤ cap：字典序归一，防 LLM 顺序颠倒抖向量；超出则保模型序取前 cap
      const selected =
        latinBridges.length <= bridgeCap
          ? [...latinBridges].sort((left, right) => left.localeCompare(right))
          : latinBridges.slice(0, bridgeCap)
      for (const term of selected) {
        if (!embedTerms.includes(term)) {
          embedTerms.push(term)
          presentFolded.add(term.toLowerCase())
        }
      }
    }
    joined = [...new Set([...embedTerms, ...hints])].join(' ').trim()
  } else if (terms.length > 0) {
    joined = terms.join(' ').trim()
  } else {
    joined = effective
  }

  if (!joined) {
    return ''
  }
  return joined.length <= MAX_TOTAL ? joined : joined.slice(0, MAX_TOTAL)
}
