import { describe, expect, it } from 'vitest'

import { toggleDetailExportSelection } from '@/infrastructure/recall/detail-export-selection'

describe('detail-export-selection', () => {
  it('toggleDetailExportSelection 无条数上限', () => {
    let selected = new Set<string>()
    for (let i = 0; i < 8; i += 1) {
      const id = `00000000-0000-4000-8000-00000000000${i}`
      selected = toggleDetailExportSelection(selected, id)
    }
    expect(selected.size).toBe(8)
  })

  it('toggleDetailExportSelection 再点取消', () => {
    let selected = toggleDetailExportSelection(new Set(), 'a')
    expect([...selected]).toEqual(['a'])
    selected = toggleDetailExportSelection(selected, 'a')
    expect(selected.size).toBe(0)
  })
})
