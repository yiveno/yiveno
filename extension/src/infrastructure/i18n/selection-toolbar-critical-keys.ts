/**
 * 划词浮层冷启动关键 i18n key（content / boot 共用；无 Zod）。
 */

import type { MessageKey } from '@/infrastructure/i18n/message-keys'

export const SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS = [
  'context_menu_save_selection',
  'selection_toolbar_add_note',
  'selection_toolbar_note_placeholder',
  'common_cancel',
  'selection_toolbar_note_save',
  'selection_toolbar_try_recall',
  'selection_toolbar_open_recall_failed',
  'selection_toolbar_selection_gone',
  'selection_toolbar_saving',
  'selection_toolbar_failed',
  'selection_toolbar_saved',
  'selection_toolbar_saved_duplicate',
  'selection_toolbar_saved_hint_generic',
  'selection_toolbar_save_ritual_confirm',
  'selection_toolbar_save_ritual_confirm_count',
  'selection_toolbar_save_ritual_failed',
  'region_capture_hint',
  'region_capture_empty',
  'region_capture_confirm_empty',
  'region_capture_confirm_aria',
  'region_capture_confirm_input_aria',
  'region_capture_undo',
  'region_capture_undoing',
  'region_capture_undone',
  'selection_toolbar_opening_recall',
  'selection_toolbar_capture_echo_with_note',
  'selection_toolbar_capture_echo_excerpt',
  'selection_toolbar_capture_echo_open_aria',
  'type_label_excerpt',
  'type_label_bookmark',
  'app_toast_dismiss'
] as const satisfies readonly MessageKey[]
