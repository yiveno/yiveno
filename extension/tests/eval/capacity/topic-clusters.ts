/**
 * 容量语料主题簇：Top5 / 次级15 / 长尾。
 * 禁止均匀主题（会掩盖语义拥挤）。
 */

import { CAPACITY_CLUSTER_SHARE } from './constants'

export type CapacityClusterBucket =
  | 'top5' // 主业簇
  | 'mid15' // 次级簇
  | 'longTail' // 长尾簇

export type CapacityCluster = {
  id: string
  bucket: CapacityClusterBucket
  /** 英文主题锚 */
  enLabel: string
  /** 中文主题锚 */
  zhLabel: string
  /** embedding / 近重复共享锚 */
  embedAnchor: string
  /** 簇内标题/正文词面池（英） */
  enTokens: readonly string[]
  /** 簇内标题/正文词面池（中） */
  zhTokens: readonly string[]
}

function c(
  id: string,
  bucket: CapacityClusterBucket,
  en: string,
  zh: string,
  enTokens: readonly string[],
  zhTokens: readonly string[]
): CapacityCluster {
  return {
    id,
    bucket,
    enLabel: en,
    zhLabel: zh,
    embedAnchor: `capacity-cluster::${id}`,
    enTokens,
    zhTokens
  }
}

/** Top 5 主业簇。 */
export const CAPACITY_TOP5_CLUSTERS: readonly CapacityCluster[] = [
  c(
    'top-retrieval',
    'top5',
    'dense retrieval baselines',
    '稠密检索基线',
    ['retrieval', 'embedding', 'ann', 'rerank', 'bm25', 'hybrid'],
    ['检索', '向量', '近邻', '重排', '倒排', '融合']
  ),
  c(
    'top-frontend',
    'top5',
    'frontend architecture notes',
    '前端架构笔记',
    ['vue', 'component', 'reactivity', 'bundle', 'vite', 'typescript'],
    ['组件', '响应式', '打包', '类型', '路由', '状态']
  ),
  c(
    'top-privacy',
    'top5',
    'privacy and local-first',
    '隐私与本地优先',
    ['privacy', 'local-first', 'indexeddb', 'consent', 'encryption'],
    ['隐私', '本机', '同意', '加密', '导出', '同步']
  ),
  c(
    'top-product',
    'top5',
    'product discovery loops',
    '产品发现闭环',
    ['capture', 'recall', 'vault', 'clue', 'neighborhood'],
    ['入库', '找东西', '金库', '线索', '邻域', '回响']
  ),
  c(
    'top-ops',
    'top5',
    'reliability and ops runbooks',
    '可靠性运维手册',
    ['latency', 'quota', 'circuit-breaker', 'timeout', 'retry'],
    ['延迟', '配额', '熔断', '超时', '重试', '观测']
  )
]

/** 次级 15 簇。 */
export const CAPACITY_MID15_CLUSTERS: readonly CapacityCluster[] = [
  c(
    'mid-nlp',
    'mid15',
    'nlp tokenization',
    '自然语言分词',
    ['token', 'lemma', 'stem'],
    ['分词', '词干', '切词']
  ),
  c(
    'mid-eval',
    'mid15',
    'evaluation harness',
    '评测脚手架',
    ['metric', 'gold', 'must'],
    ['指标', '金标', '门禁']
  ),
  c(
    'mid-auth',
    'mid15',
    'auth and otp',
    '鉴权与 OTP',
    ['otp', 'device', 'session'],
    ['验证码', '设备', '会话']
  ),
  c(
    'mid-sync',
    'mid15',
    'cloud sync excerpts',
    '摘录云同步',
    ['cursor', 'paginate', 'pull'],
    ['游标', '分页', '拉取']
  ),
  c(
    'mid-design',
    'mid15',
    'design tokens',
    '设计 token',
    ['token', 'palette', 'type'],
    ['色板', '字体', '间距']
  ),
  c(
    'mid-i18n',
    'mid15',
    'cn-na i18n',
    '中英 UI 文案',
    ['locale', 'zh_CN', 'message'],
    ['文案', '双语', '键']
  ),
  c(
    'mid-bookmark',
    'mid15',
    'bookmark ingest',
    '书签灌库',
    ['bookmark', 'tombstone', 'import'],
    ['书签', '墓碑', '导入']
  ),
  c(
    'mid-echo',
    'mid15',
    'on-capture echo',
    '保存时回响',
    ['echo', 'anchor', 'disturb'],
    ['回响', '锚点', '打扰']
  ),
  c(
    'mid-dream',
    'mid15',
    'dreaming propositions',
    'Dreaming 命题',
    ['proposition', 'note', 'compile'],
    ['命题', '编译', '引用']
  ),
  c(
    'mid-mcp',
    'mid15',
    'mcp smoke scope',
    'MCP 冒烟范围',
    ['snapshot', 'devtools', 'tab'],
    ['快照', '标签', '控制台']
  ),
  c(
    'mid-worker',
    'mid15',
    'cloudflare worker ai',
    'Worker AI 路由',
    ['worker', 'bge', 'hosted'],
    ['路由', '托管', '配额']
  ),
  c(
    'mid-billing',
    'mid15',
    'pro billing gates',
    'Pro 付费门禁',
    ['dodo', 'pro', 'stock'],
    ['付费', '同步', '导出']
  ),
  c(
    'mid-a11y',
    'mid15',
    'accessibility labels',
    '无障碍标签',
    ['aria', 'label', 'focus'],
    ['读屏', '焦点', '标签']
  ),
  c(
    'mid-perf',
    'mid15',
    'perf budgets',
    '性能预算',
    ['p95', 'heap', 'fps'],
    ['延迟', '堆内存', '卡顿']
  ),
  c(
    'mid-logging',
    'mid15',
    'flow logging',
    '业务流日志',
    ['flow', 'scope', 'preview'],
    ['日志', '作用域', '预览']
  )
]

/** 长尾簇（固定 20 个；条目按份额摊到这些簇，簇内仍 Zipf）。 */
export const CAPACITY_LONGTAIL_CLUSTERS: readonly CapacityCluster[] = Array.from(
  { length: 20 },
  (_, i) => {
    const n = i + 1
    return c(
      `tail-${String(n).padStart(2, '0')}`,
      'longTail',
      `long-tail topic ${n}`,
      `长尾主题 ${n}`,
      [`tail${n}`, `niche-${n}`, `edge-${n}`],
      [`长尾${n}`, `冷门${n}`, `边缘${n}`]
    )
  }
)

export const CAPACITY_ALL_CLUSTERS: readonly CapacityCluster[] = [
  ...CAPACITY_TOP5_CLUSTERS,
  ...CAPACITY_MID15_CLUSTERS,
  ...CAPACITY_LONGTAIL_CLUSTERS
]

export function clusterById(id: string): CapacityCluster {
  const hit = CAPACITY_ALL_CLUSTERS.find(row => row.id === id)
  if (!hit) throw new Error(`unknown capacity cluster: ${id}`)
  return hit
}

/**
 * 按份额把 index∈[0,total) 映射到簇：先占 Top5 50%、再 mid 30%、再 longTail 20%；
 * 桶内按 Zipf 权重抽簇（非均匀）。
 */
export function assignClusterForIndex(
  index: number,
  total: number,
  zipfPick: (list: readonly CapacityCluster[]) => CapacityCluster
): CapacityCluster {
  if (total <= 0) throw new Error('assignClusterForIndex: total<=0')
  const ratio = index / total
  const topEnd = CAPACITY_CLUSTER_SHARE.top5
  const midEnd = topEnd + CAPACITY_CLUSTER_SHARE.mid15
  if (ratio < topEnd) return zipfPick(CAPACITY_TOP5_CLUSTERS)
  if (ratio < midEnd) return zipfPick(CAPACITY_MID15_CLUSTERS)
  return zipfPick(CAPACITY_LONGTAIL_CLUSTERS)
}
