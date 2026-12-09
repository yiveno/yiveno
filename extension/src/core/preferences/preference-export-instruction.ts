/**
 * 「从常用 AI 导入」导出指令模板（中英随界面语言）。
 * 键名闭集；含推断标注、去聊天化、带日期规则。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'

/** 模板块键（中文面）。 */
export const PREFERENCE_IMPORT_SECTION_KEYS_ZH = [
  '关注主题',
  '常看信息源',
  '工作与研究方向',
  '其他偏好',
  '敏感信息'
] as const

/** 模板块键（英文面）。 */
export const PREFERENCE_IMPORT_SECTION_KEYS_EN = [
  'Topics I follow',
  'Sources I read',
  'Work and research',
  'Other preferences',
  'Sensitive'
] as const

/** 是否敏感块（默认不勾选）。 */
export function isPreferenceImportSensitiveSection(key: string): boolean {
  const normalized = key.trim().toLowerCase()
  return (
    normalized === '敏感信息' ||
    normalized === 'sensitive' ||
    normalized === 'sensitive information'
  )
}

const ZH_TEMPLATE = `请根据我们的聊天记录，整理一份「我的偏好说明」供我导入 Yiveno。只输出下列五个标题下的条目，不要寒暄、不要解释、不要写聊天语气。

规则：
1. 每条独占一行；一行一个短事实或偏好，不要段落。
2. 去掉聊天化用语（如「我觉得」「哈哈」「你上次说」）；写成可独立阅读的陈述。
3. 若某条是你根据对话推断、而非我明确说过的，在行末加「（推断）」。
4. 能确定大致时间时，在行末用括号标注日期或月份（如「2024-11」或「2025 年初」）；不确定则省略。
5. 「敏感信息」只放我明确提过、且不宜默认导入的内容（健康、财务、住址、证件、人际隐私等）；没有则写「无」。
6. 不要编造；没有内容的标题下写「无」。

关注主题：
- …

常看信息源：
- …

工作与研究方向：
- …

其他偏好：
- …

敏感信息：
- 无`

const EN_TEMPLATE = `Based on our chat history, prepare a preference summary I can import into Yiveno. Output only the five headings below with bullet lines. No greetings, no explanations, no chatty tone.

Rules:
1. One short fact or preference per line; no paragraphs.
2. Remove chatty phrasing (e.g. "I think", "haha", "you said last time"); write standalone statements.
3. If a line is your inference rather than something I clearly said, append " (inferred)" at the end of the line.
4. When you can tell an approximate date, append it in parentheses (e.g. "2024-11" or "early 2025"); omit if unsure.
5. Under "Sensitive", only include things I clearly mentioned that should not be imported by default (health, finance, address, IDs, private relationships, etc.). If none, write "None".
6. Do not invent; if a heading has nothing, write "None".

Topics I follow:
- …

Sources I read:
- …

Work and research:
- …

Other preferences:
- …

Sensitive:
- None`

/**
 * 按 UI locale 返回可复制的导出指令全文。
 * zh_CN → 中文模板；其余（含 en / system 已解析为 en）→ 英文。
 */
export function buildPreferenceExportInstruction(locale: UiLocaleId): string {
  return locale === 'zh_CN' ? ZH_TEMPLATE : EN_TEMPLATE
}
