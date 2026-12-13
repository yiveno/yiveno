/**
 * L0 操作闭集：明确操作请求整句 / 强锚定；只给出口不执行。
 * 删除类 → delete_refused；不确定放行 L1。
 */

export type L0ActionExit =
  | 'settings' // 设置
  | 'export' // 导出
  | 'billing' // 升级 / 计费
  | 'vault' // 金库
  | 'delete_refused' // 删除类拒绝

type ActionMatch = {
  exit: L0ActionExit
  patterns: readonly RegExp[]
}

/**
 * 整句或强锚定操作请求（高精度）。
 * 顺序：删除优先于通用「清空」歧义以外的词面。
 */
const ACTION_MATCHES: readonly ActionMatch[] = [
  {
    exit: 'delete_refused',
    patterns: [
      /^清空(?:全部|所有|库|金库)?[!！。.?？]*$/u,
      /^删除(?:全部|所有|库|一切)?[!！。.?？]*$/u,
      /^把库(?:清空|删掉|删了)[!！。.?？]*$/u,
      /^delete\s+(?:everything|all|my\s+(?:vault|library|data))[!!.?]*$/i,
      /^clear\s+(?:everything|all|my\s+(?:vault|library))[!!.?]*$/i,
      /^wipe\s+(?:everything|my\s+vault)[!!.?]*$/i
    ]
  },
  {
    exit: 'export',
    patterns: [
      /^导出全部[!！。.?？]*$/u,
      /^导出(?:所有|全部)?(?:数据|备份)?[!！。.?？]*$/u,
      /^export(?:\s+all)?(?:\s+(?:data|backup))?[!!.?]*$/i,
      /^backup\s+(?:everything|all|my\s+data)[!!.?]*$/i
    ]
  },
  {
    exit: 'settings',
    patterns: [
      /^改设置[!！。.?？]*$/u,
      /^打开设置[!！。.?？]*$/u,
      /^设置[!！。.?？]*$/u,
      /^settings[!!.?]*$/i,
      /^open\s+settings[!!.?]*$/i,
      /^change\s+settings[!!.?]*$/i
    ]
  },
  {
    exit: 'billing',
    patterns: [
      /^升级\s*pro[!！。.?？]*$/iu,
      /^开通\s*pro[!！。.?？]*$/iu,
      /^upgrade(?:\s+to)?\s*pro[!!.?]*$/i,
      /^go\s+pro[!!.?]*$/i
    ]
  },
  {
    exit: 'vault',
    patterns: [
      /^打开金库[!！。.?？]*$/u,
      /^看金库[!！。.?？]*$/u,
      /^金库[!！。.?？]*$/u,
      /^open\s+(?:the\s+)?vault[!!.?]*$/i,
      /^vault[!!.?]*$/i
    ]
  }
]

/** 命中操作闭集则返回出口；否则 null。 */
export function detectActionInput(rawClue: string): L0ActionExit | null {
  const clue = rawClue.trim()
  if (!clue) {
    return null
  }
  for (const match of ACTION_MATCHES) {
    for (const pattern of match.patterns) {
      if (pattern.test(clue)) {
        return match.exit
      }
    }
  }
  return null
}
