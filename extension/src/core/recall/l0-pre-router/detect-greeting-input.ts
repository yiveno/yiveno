/**
 * L0 寒暄闭集：整句高精度匹配；不确定放行 L1。
 */

const ZH_GREETING_EXACT = new Set([
  '你好',
  '您好',
  '嗨',
  '哈喽',
  '谢谢',
  '谢谢你',
  '多谢',
  '拜拜',
  '再见',
  '早安',
  '晚安'
])

const EN_GREETING_EXACT = new Set([
  'hi',
  'hello',
  'hey',
  'thanks',
  'thank you',
  'ty',
  'bye',
  'goodbye',
  'good bye',
  'good morning',
  'good evening',
  'good night'
])

/** 剥尾标点后的整句键。 */
function normalizeGreetingKey(raw: string): string {
  return raw
    .trim()
    .replace(/[!！。.?？,~，、\s]+$/u, '')
    .trim()
    .toLowerCase()
}

/** 是否命中寒暄整句闭集。 */
export function detectGreetingInput(rawClue: string): boolean {
  const key = normalizeGreetingKey(rawClue)
  if (!key) {
    return false
  }
  if (ZH_GREETING_EXACT.has(key)) {
    return true
  }
  return EN_GREETING_EXACT.has(key)
}
