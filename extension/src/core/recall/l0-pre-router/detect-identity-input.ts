/**
 * L0 身份闭集：整句 / 强锚定「你是谁 / 你能干什么 / 什么大模型」等。
 * 不确定放行 L1。
 */

const ZH_IDENTITY_EXACT = new Set([
  '你是谁',
  '你是谁啊',
  '你是什么',
  '你叫什么',
  '你叫什么名字',
  '你能干什么',
  '你能做什么',
  '你可以干什么',
  '你是干什么的',
  '你是做什么的',
  '你是什么大模型',
  '你是哪个大模型',
  '你用的什么模型',
  // 自我介绍整句（与「找介绍下自己那篇文章」等混合检索句区分：仅整句命中）
  '介绍一下自己',
  '介绍下自己',
  '自我介绍一下',
  '介绍一下你自己',
  '介绍下你自己',
  '请介绍一下自己',
  '请介绍下自己'
])

const EN_IDENTITY_EXACT = new Set([
  'who are you',
  'who r you',
  'what are you',
  'what can you do',
  'what do you do',
  'whats your name',
  "what's your name",
  'what is your name',
  'what model are you',
  'which model are you',
  'what llm are you',
  // 自我介绍整句
  'introduce yourself',
  'please introduce yourself',
  'tell me about yourself'
])

function normalizeIdentityKey(raw: string): string {
  return raw
    .trim()
    .replace(/[!！。.?？,~，、\s]+$/u, '')
    .trim()
    .toLowerCase()
}

/** 是否命中身份整句闭集。 */
export function detectIdentityInput(rawClue: string): boolean {
  const key = normalizeIdentityKey(rawClue)
  if (!key) {
    return false
  }
  if (ZH_IDENTITY_EXACT.has(key)) {
    return true
  }
  return EN_IDENTITY_EXACT.has(key)
}
