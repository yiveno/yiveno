/**
 * Vite alias：@/core/recall/understand/complete-recall-framing-nlg
 * E1-01 允许排除 framing LLM polish：直接抛错，上层降级规则 framing，零 LLM 调用。
 */

export async function completeRecallFramingNlgWithLlm(_input: unknown): Promise<never> {
  throw new Error('rag_memorysim_skip_framing_llm_polish')
}
