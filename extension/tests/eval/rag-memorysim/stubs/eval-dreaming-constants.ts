/**
 * Vite alias：@/core/dreaming/dreaming-constants
 * E2：eval 内可显式翻 prefer-read / 语义命题开关；默认 OFF（Current 臂保持生产双关）。
 * 不改生产字面量。
 */

export {
  DREAMING_ALARM_NAME,
  DREAMING_ALARM_PERIOD_MINUTES,
  DREAMING_SCHEMA_VERSION,
  DREAMING_MAX_PROPOSITIONS_PER_SOURCE,
  DREAMING_PROPOSITION_MAX_CHARS,
  DREAMING_COMPILE_BATCH_SIZE,
  DREAMING_COMPILE_MAX_BATCHES_PER_TICK,
  DREAMING_SEMANTIC_NOTE_MATCH_MIN_SIMILARITY,
  DREAMING_PROPOSITION_EMBED_MAX_BATCH,
  DREAMING_PROPOSITION_EMBED_BACKFILL_BATCH_LIMIT,
  LINK_STATUS_SWEEP_ALARM_NAME,
  LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES,
  LINK_STATUS_STALE_FAILURE_THRESHOLD,
  LINK_STATUS_SWEEP_BATCH_LIMIT,
  LINK_STATUS_SWEEP_GAP_MS,
  LINK_STATUS_CHECK_TIMEOUT_MS
} from '../../../../src/core/dreaming/dreaming-constants'

/** 生产默认 OFF；Dreaming-Sem / MemorySim 臂开跑前翻 ON（ESM live binding）。 */
export let DREAMING_PREFER_READ_ENABLED = false
export let DREAMING_SEMANTIC_NOTE_MATCH_ENABLED = false

export function setEvalDreamingSwitches(input: {
  preferReadEnabled: boolean
  semanticNoteMatchEnabled: boolean
}): void {
  DREAMING_PREFER_READ_ENABLED = input.preferReadEnabled
  DREAMING_SEMANTIC_NOTE_MATCH_ENABLED = input.semanticNoteMatchEnabled
}

export function resetEvalDreamingSwitches(): void {
  DREAMING_PREFER_READ_ENABLED = false
  DREAMING_SEMANTIC_NOTE_MATCH_ENABLED = false
}

export function getEvalDreamingSwitches(): {
  preferReadEnabled: boolean
  semanticNoteMatchEnabled: boolean
} {
  return {
    preferReadEnabled: DREAMING_PREFER_READ_ENABLED,
    semanticNoteMatchEnabled: DREAMING_SEMANTIC_NOTE_MATCH_ENABLED
  }
}
