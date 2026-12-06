/**
 * 经 @/core/dreaming/dreaming-constants 读开关（与 hybrid 同路径），用于 live-binding 探针。
 */
import {
  DREAMING_PREFER_READ_ENABLED,
  DREAMING_SEMANTIC_NOTE_MATCH_ENABLED
} from '@/core/dreaming/dreaming-constants'

export function readSwitches(): {
  preferReadEnabled: boolean
  semanticNoteMatchEnabled: boolean
} {
  return {
    preferReadEnabled: DREAMING_PREFER_READ_ENABLED,
    semanticNoteMatchEnabled: DREAMING_SEMANTIC_NOTE_MATCH_ENABLED
  }
}
