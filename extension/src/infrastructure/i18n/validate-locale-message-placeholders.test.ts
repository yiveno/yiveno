import { describe, expect, it } from 'vitest'

import {
  collectNamedPlaceholdersInMessage,
  validateLocaleMessagesPlaceholders
} from '@/infrastructure/i18n/validate-locale-message-placeholders'

describe('validate-locale-message-placeholders', () => {
  it('收集 message 内 $NAME$', () => {
    expect(collectNamedPlaceholdersInMessage('a $total$ b $bookmarks$')).toEqual([
      'total',
      'bookmarks'
    ])
  })

  it('大小写不敏感：$DONE$ 对齐 placeholders.done', () => {
    const issues = validateLocaleMessagesPlaceholders(
      {
        k: {
          message: '$DONE$ of $TOTAL$',
          placeholders: {
            done: { content: '$1' },
            total: { content: '$2' }
          }
        }
      },
      'en'
    )
    expect(issues).toHaveLength(0)
  })

  it('红探针：message 引用 $highlights$ 但 placeholders 仅 excerpts → 报错', () => {
    const issues = validateLocaleMessagesPlaceholders(
      {
        vault_batch_delete_confirm_body: {
          message: 'Delete $total$ ($highlights$ highlights, $bookmarks$ bookmarks)',
          placeholders: {
            total: { content: '$1' },
            excerpts: { content: '$2' },
            bookmarks: { content: '$3' }
          }
        }
      },
      'en'
    )
    expect(issues).toEqual([
      expect.objectContaining({
        messageKey: 'vault_batch_delete_confirm_body',
        placeholder: 'highlights'
      })
    ])
  })
})
