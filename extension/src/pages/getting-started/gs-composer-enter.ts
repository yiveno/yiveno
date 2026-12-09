/**
 * Getting Started composer：Enter 是否应提交。
 * IME 组字中（isComposing / keyCode 229）不提交，避免拼音选词误发。
 */
export function shouldSubmitGsComposerOnEnter(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>
): boolean {
  if (event.key !== 'Enter' || event.shiftKey) {
    return false
  }
  // 229 = IME 处理中的 keydown（部分浏览器组字结束前仍报 Enter）
  if (event.isComposing || event.keyCode === 229) {
    return false
  }
  return true
}
