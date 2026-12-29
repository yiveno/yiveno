/**
 * 删除碎纸仪式契约（共享层）：判定入口、失败不碎编排、纸条参数、真实文本切片。
 * Vault.vue / Detail.vue / locales 接线断言见同目录 wiring 测（随 UI 面合入）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const physics = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-ritual-physics.ts'),
  'utf8'
)
const listPlay = readFileSync(resolve(import.meta.dirname, 'delete-shredder-list-play.ts'), 'utf8')
const detailPlay = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-detail-play.ts'),
  'utf8'
)
const orchestrate = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-vault-orchestrate.ts'),
  'utf8'
)
const detailRitual = readFileSync(resolve(import.meta.dirname, 'DetailShredderRitual.vue'), 'utf8')

describe('delete-shredder-ritual 契约（共享层）', () => {
  it('判定入口统一走 interfaceAnimationEnabled()', () => {
    expect(orchestrate).toContain('interfaceAnimationEnabled()')
    expect(detailRitual).toContain('interfaceAnimationEnabled()')
  })

  it('列表编排：API 失败 markFailed 不 play；整批仪式未完前不提前 removeLocally', () => {
    expect(orchestrate).toContain("outcome === 'fail'")
    expect(orchestrate).toContain('markFailed')
    expect(orchestrate).toContain('isSlotInVisibleScrollViewport')
    expect(orchestrate).toContain('playListRowShred')
    expect(orchestrate).toMatch(/if \(outcome === 'fail'\)[\s\S]*?continue/)
    expect(orchestrate).toContain('Promise.all(activeRuntimes.map(r => r.done))')
    expect(orchestrate).toMatch(
      /for \(const id of succeededIds\)\s*\{\s*hooks\.removeLocally\(id\)/
    )
  })

  it('列表 play：先解 contentVisibility 再锁槽 + fixed portal 凹槽底板；startDelay 只推迟开播', () => {
    expect(listPlay).toContain('contentVisibility')
    expect(listPlay).toMatch(/contentVisibility = 'visible'[\s\S]*?getBoundingClientRect\(\)/)
    expect(listPlay).toContain('style.height = `${slotH.toFixed(1)}px`')
    expect(listPlay).toContain('style.minHeight = `${slotH.toFixed(1)}px`')
    expect(listPlay).toContain("classList.add('dsr-vault-slot', 'dsr-vault-slot--shredding')")
    expect(listPlay).toContain('dsr-vault-portal')
    expect(listPlay).toContain('dsr-vault-portal--dropping')
    expect(listPlay).toContain('--dsr-slot-well-bg')
    expect(listPlay).toContain("style.position = 'fixed'")
    expect(listPlay).toContain('document.body')
    expect(listPlay).toContain('append(cutlinesEl, stripsEl, floorEl)')
    expect(listPlay).toMatch(/appendChild\(portal\)[\s\S]*?startDelay/)
  })

  it('详情仪式：真实内容零偏移零缩放直接喂入 + 底部固定三明治进纸口 + 4 相位全宽切丝 + 堆层 + failure → restored', () => {
    expect(detailRitual).toContain('position: fixed')
    expect(detailRitual).toContain('resolveRealContentTargets')
    expect(detailRitual).toContain('applyRealContentShift')
    expect(detailRitual).not.toContain('dsr-detail-paper-proxy')
    expect(detailRitual).toContain('dsr-detail-back-dock')
    expect(detailRitual).toContain('dsr-detail-pile-layer')
    expect(detailRitual).toContain('for (let col = phaseSlot; col < colCount; col += 4)')
    expect(detailRitual).toContain("emit('restored')")
    expect(detailRitual).toContain("emit('done')")
    expect(detailRitual).toContain("finalOutcome === 'failure'")
  })

  it('纸条参数上限与真实文本切片（禁重复拼接）', () => {
    expect(physics).toContain('STRIP_TARGET_WIDTH_PX = 8.2')
    expect(physics).toContain('LIST_CUTLINES_MS = 300')
    expect(physics).toContain('LIST_STRIP_STAGGER_STEP_MS = 36')
    expect(physics).toContain('LIST_STRIP_DROOP_MS = 650')
    expect(physics).toContain('LIST_PILE_DWELL_MS = 350')
    expect(physics).toContain('STRIP_OPACITY_LOCKED = 1')
    expect(physics).toContain('DETAIL_STRIP_MAX_ROT_DEG = 1.8')
    expect(physics).toContain('DETAIL_STRIP_MAX_DRIFT_PX = 1.8')
    expect(physics).toContain('LIST_BATCH_TOTAL_CAP_MS = 3000')
    expect(physics).toContain('DETAIL_LONG_TOTAL_CAP_MS = 1800')
    expect(listPlay).toContain('禁止重复拼接')
    expect(detailPlay).toContain('禁止重复拼接')
    expect(detailPlay).not.toMatch(/\$\{band\.text\}.*\$\{band\.text\}/)
  })
})
