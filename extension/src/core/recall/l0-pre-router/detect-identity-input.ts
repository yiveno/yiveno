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
  '你用的什么模型'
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
  'what llm are you'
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
