/**
 * 保存时回响选区长度上限（无 Zod）。
 * content 包与消息 schema 共用，避免划词 IIFE 静态拖入 memory-messages。
 */

/** content 发送前截断到此；契约硬顶与之对齐（超长选区不再静默 20k 丢）。 */
export const CAPTURE_ECHO_SELECTED_TEXT_MAX = 10_000
